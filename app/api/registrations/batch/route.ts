import { randomUUID } from 'node:crypto';
import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { createAdminClient, createClient } from '@/lib/supabase/server';
import { isRegistrationPaymentEnabled } from '@/lib/data/registration-payment';
import { registrationErrorMessage, type BatchRegistrationResult } from '@/lib/teacher/batch-registration';

// Inscrição em lote dos alunos do professor (docs/plano-perfil-professor.md, etapa 5).
// Uma inscrição por aluno, cada uma pelo mesmo caminho da individual (POST /api/registrations):
// INSERT com o cliente da sessão, sujeito à RLS e aos gatilhos de janela, vagas, fila,
// comprovante e CBX obrigatório. Os dados do aluno vêm do banco
// (get_my_students_for_tournament, que também exige o plano Professor), nunca do pedido.
// Aluno que já participa ou já tem inscrição é pulado e listado.

const uuid = z.string().uuid();
const schema = z.object({
  tournament_id: uuid,
  email: z.string().email().nullable().optional(),
  phone: z.string().max(40).nullable().optional(),
  students: z.array(z.object({
    account_player_id: uuid.nullable().optional(),
    player_id: uuid.nullable().optional(),
    category_id: uuid.nullable().optional(),
    // Comprovante já enviado pelo formulário ao bucket, um por aluno.
    payment_receipt_path: z.string().max(300).nullable().optional(),
  }).strict()).min(1).max(100),
}).strict();

export async function POST(request: NextRequest) {
  const parsed = schema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: 'Dados de inscrição inválidos.' }, { status: 400 });
  }
  const { tournament_id: tournamentId, students: requested } = parsed.data;
  const email = parsed.data.email || null;
  const phone = parsed.data.phone?.trim() || null;

  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user || user.is_anonymous) {
    return NextResponse.json({ error: 'Entre na sua conta para inscrever seus alunos.' }, { status: 401 });
  }
  if (requested.some((s) => s.payment_receipt_path && !s.payment_receipt_path.startsWith(`${tournamentId}/`))) {
    return NextResponse.json({ error: 'Comprovante inválido.' }, { status: 400 });
  }

  const [{ data: tournament }, { data: students, error: studentsError }, paymentOn] = await Promise.all([
    supabase.from('tournaments').select('accept_online_payment, is_free').eq('id', tournamentId).maybeSingle(),
    supabase.rpc('get_my_students_for_tournament', { p_tournament_id: tournamentId }),
    isRegistrationPaymentEnabled(),
  ]);
  if (studentsError) {
    if (studentsError.message.includes('PLAN_REQUIRED')) {
      return NextResponse.json({ error: 'A inscrição em lote é do plano Professor.' }, { status: 403 });
    }
    return NextResponse.json({ error: 'Não foi possível carregar seus alunos.' }, { status: 500 });
  }
  if (!tournament) return NextResponse.json({ error: 'Torneio não encontrado.' }, { status: 404 });
  // Cada inscrição paga online abre o próprio checkout: em lote não dá. Um aluno por vez.
  if (tournament.accept_online_payment && !tournament.is_free && paymentOn) {
    return NextResponse.json({ error: 'Este torneio cobra a inscrição online: inscreva um aluno por vez.' }, { status: 400 });
  }

  const results: BatchRegistrationResult[] = [];
  const inserted: { id: string; index: number }[] = [];
  const done = new Set<string>();
  for (const item of requested) {
    const student = (students ?? []).find((s) => item.account_player_id
      ? s.account_player_id === item.account_player_id
      : !s.account_player_id && !!item.player_id && s.player_id === item.player_id);
    if (!student) {
      results.push({ account_player_id: item.account_player_id ?? null, player_id: item.player_id ?? null, full_name: '', outcome: 'error', message: 'Aluno não encontrado.' });
      continue;
    }
    const base = { account_player_id: student.account_player_id, player_id: student.player_id, full_name: student.full_name };
    const key = student.account_player_id ?? student.player_id!;
    if (done.has(key)) continue;
    done.add(key);
    if (student.situation) {
      results.push({ ...base, outcome: 'skipped', message: student.situation === 'participant' ? 'Já participa do torneio.' : 'Já tem inscrição neste torneio.' });
      continue;
    }

    const id = randomUUID();
    const { error } = await supabase.from('tournament_registrations').insert({
      id,
      tournament_id: tournamentId,
      full_name: student.full_name,
      birth_year: student.birth_year,
      sex: student.sex as 'm' | 'w' | null,
      city: student.city,
      state: student.state,
      club_or_school: student.club_or_school,
      federation: student.federation || 'BRA',
      cbx_id: student.cbx_id || null,
      fide_id: student.fide_id || null,
      category_id: item.category_id ?? null,
      payment_receipt_path: item.payment_receipt_path ?? null,
      email,
      phone,
      // Ficha da conta: o banco marca 'student' e a aprovação liga só a ficha. Enxadrista do
      // cadastro sem ficha: inscrição de outra pessoa, que não liga a conta ao enxadrista.
      account_player_id: student.account_player_id,
      registrant_choice: student.account_player_id ? 'student' : 'other',
    });
    if (error) {
      results.push({ ...base, outcome: 'error', message: registrationErrorMessage(error.message) });
      continue;
    }
    inserted.push({ id, index: results.length });
    results.push({ ...base, outcome: 'registered' });
  }

  if (inserted.length) {
    const { data: rows } = await createAdminClient().from('tournament_registrations')
      .select('id, is_waitlisted').in('id', inserted.map((r) => r.id));
    for (const { id, index } of inserted) {
      if (rows?.find((r) => r.id === id)?.is_waitlisted) results[index].outcome = 'waitlisted';
    }
    // Telefone do contato fica salvo na conta, como na inscrição individual.
    if (phone) await supabase.from('user_profiles').update({ phone }).eq('id', user.id);
  }

  return NextResponse.json({ results }, { status: 200, headers: { 'Cache-Control': 'no-store' } });
}
