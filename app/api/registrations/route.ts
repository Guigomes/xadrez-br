import { randomUUID } from 'node:crypto';
import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { createAdminClient, createClient } from '@/lib/supabase/server';
import { loadAccountPlayerSituations } from '@/lib/registration/account-player-situation';

const optionalText = z.string().nullable().optional();
const schema = z.object({
  tournament_id: z.string().uuid(),
  full_name: z.string().trim().min(5).max(200),
  category_id: z.string().uuid().nullable().optional(),
  birth_year: z.number().int().min(1900).max(new Date().getFullYear()).nullable().optional(),
  sex: z.enum(['m', 'w']).nullable().optional(),
  city: optionalText,
  state: optionalText,
  club_or_school: optionalText,
  federation: z.string().length(3).transform((value) => value.toUpperCase()).default('BRA'),
  fide_id: z.string().regex(/^\d*$/).nullable().optional(),
  cbx_id: z.string().regex(/^\d*$/).nullable().optional(),
  email: z.string().email().nullable().optional(),
  phone: optionalText,
  cpf_cnpj: z.string().regex(/^\d*$/).nullable().optional(),
  payment_receipt_path: optionalText,
  // Enxadrista da conta escolhido no formulário (o banco confere que é da conta que envia).
  account_player_id: z.string().uuid().nullable().optional(),
  // "Outra pessoa" digitada à mão: salvar como enxadrista da conta para as próximas inscrições.
  save_to_account: z.boolean().optional(),
}).strict();

export async function POST(request: NextRequest) {
  const parsed = schema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: 'Dados de inscrição inválidos.' }, { status: 400 });
  }

  const supabase = await createClient();
  const { save_to_account: saveToAccount, ...fields } = parsed.data;
  const { data: { user } } = await supabase.auth.getUser();
  const signedIn = !!user && !user.is_anonymous;

  // Enxadrista da conta que já está no torneio (inscrição de qualquer conta ou participante):
  // não cria outra inscrição. O formulário já o esconde; isto cobre a tela aberta há tempo.
  if (signedIn && fields.account_player_id) {
    const admin = createAdminClient();
    const { data: ficha } = await admin.from('account_players').select('id, full_name, player_id, cbx_id, fide_id')
      .eq('id', fields.account_player_id).eq('user_id', user!.id).maybeSingle();
    if (ficha) {
      const situation = (await loadAccountPlayerSituations(admin, fields.tournament_id, [ficha]).catch(() => null))?.get(ficha.id);
      if (situation) {
        return NextResponse.json({
          error: situation === 'participant'
            ? `${ficha.full_name} já participa deste torneio.`
            : `${ficha.full_name} já tem inscrição neste torneio.`,
        }, { status: 409 });
      }
    }
  }

  // "Outra pessoa" com "salvar na conta": vira enxadrista da conta antes da inscrição, para a
  // aprovação ligar o enxadrista a esta conta (migration 20261130120000).
  let createdAccountPlayer: string | null = null;
  if (signedIn && saveToAccount && !fields.account_player_id) {
    const { data: created } = await supabase.from('account_players').insert({
      user_id: user!.id,
      relation: 'other',
      full_name: fields.full_name,
      birth_year: fields.birth_year ?? null,
      sex: fields.sex ?? null,
      city: fields.city ?? null,
      state: fields.state ?? null,
      club_or_school: fields.club_or_school ?? null,
      federation: fields.federation,
      cbx_id: fields.cbx_id || null,
      fide_id: fields.fide_id || null,
    }).select('id').single();
    // Já existe na conta (mesmo CBX/FIDE) ou falhou: segue a inscrição sem a ficha nova.
    createdAccountPlayer = created?.id ?? null;
  }

  // Generate the ID here: the caller cannot use this endpoint to read an
  // existing registration. Keep the INSERT subject to the caller's RLS and
  // triggers (registration window, capacity, payment and account identity).
  const id = randomUUID();
  const accountPlayerId = fields.account_player_id ?? createdAccountPlayer;
  const { error } = await supabase.from('tournament_registrations')
    .insert({
      ...fields,
      id,
      account_player_id: accountPlayerId,
      // Logado sem enxadrista da conta = inscrição de outra pessoa: a aprovação não liga
      // esta conta ao enxadrista. Anônimo não tem conta para ligar.
      registrant_choice: accountPlayerId ? 'account_player' : signedIn ? 'other' : null,
    });
  // Do not chain .select(): anonymous participants may create registrations,
  // but only organizers may read their private details.
  if (error) {
    if (createdAccountPlayer) await supabase.from('account_players').delete().eq('id', createdAccountPlayer);
    if (error.message.includes('ACCOUNT_PLAYER_NOT_OWNED')) {
      return NextResponse.json({ error: 'Enxadrista não encontrado na sua conta.' }, { status: 403 });
    }
    return NextResponse.json({ error: error.message }, {
      status: error.code === '42501' ? 403 : 400,
    });
  }

  // Telefone do contato fica salvo na conta e preenche a próxima inscrição. Falha aqui não
  // atrapalha a inscrição, que já foi feita.
  const accountPhone = fields.phone?.trim();
  if (signedIn && accountPhone && accountPhone.length <= 40) {
    await supabase.from('user_profiles').update({ phone: accountPhone })
      .eq('id', user!.id);
  }

  // Read only the confirmation of this successful INSERT, never user-supplied
  // IDs or contact information. No public SELECT policy is needed.
  const { data: registration, error: readError } = await createAdminClient()
    .from('tournament_registrations')
    .select('id, payment_status, is_waitlisted')
    .eq('id', id)
    .single();
  if (readError || !registration) {
    return NextResponse.json({ error: 'Não foi possível confirmar a inscrição. Consulte a organização antes de tentar novamente.' }, { status: 500 });
  }

  return NextResponse.json(registration, {
    status: 201,
    headers: { 'Cache-Control': 'no-store' },
  });
}
