import { NextRequest, NextResponse } from 'next/server';
import { requireUser } from '@/lib/api/guards';
import { createAdminClient } from '@/lib/supabase/server';
import { fetchCbxProfile } from '@/lib/cbx/profile';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** Intervalo mínimo entre consultas do mesmo enxadrista à CBX: cada clique de visitante não vira uma ida ao site deles. */
export const CBX_REFRESH_COOLDOWN_MS = 60 * 60 * 1000;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

/**
 * Atualiza os ratings (clássico, rápido, blitz) de um enxadrista direto no perfil público dele na CBX.
 * Qualquer conta logada pode pedir; a gravação usa o cliente administrativo e só mexe nos três ratings.
 */
export async function POST(_request: NextRequest, { params }: { params: Promise<{ playerId: string }> }) {
  const { playerId } = await params;
  if (!UUID.test(playerId)) return NextResponse.json({ error: 'Enxadrista não encontrado.' }, { status: 404 });
  const gate = await requireUser();
  if (!gate.ok) return gate.response;

  const admin = createAdminClient();
  const { data: player, error } = await admin.from('players')
    .select('cbx_id, cbx_rating_checked_at, rating_std, rating_rpd, rating_blz').eq('id', playerId).maybeSingle();
  if (error) return NextResponse.json({ error: 'Não foi possível consultar o enxadrista.' }, { status: 500 });
  if (!player) return NextResponse.json({ error: 'Enxadrista não encontrado.' }, { status: 404 });
  if (!player.cbx_id) return NextResponse.json({ error: 'Este enxadrista não tem ID CBX cadastrado.' }, { status: 400 });

  const current = {
    ratingStd: player.rating_std, ratingRpd: player.rating_rpd, ratingBlz: player.rating_blz,
    checkedAt: player.cbx_rating_checked_at,
  };
  if (player.cbx_rating_checked_at) {
    const age = Date.now() - new Date(player.cbx_rating_checked_at).getTime();
    if (age >= 0 && age < CBX_REFRESH_COOLDOWN_MS) {
      return NextResponse.json({ ...current, fromCache: true, retryInMinutes: Math.ceil((CBX_REFRESH_COOLDOWN_MS - age) / 60_000) });
    }
  }

  let cbx: Awaited<ReturnType<typeof fetchCbxProfile>>;
  try {
    cbx = await fetchCbxProfile(player.cbx_id);
  } catch (e) {
    const message = (e as Error).name === 'AbortError'
      ? 'A CBX demorou demais para responder. Tente de novo em instantes.'
      : 'Não foi possível falar com a CBX agora. Tente de novo em instantes.';
    return NextResponse.json({ error: message }, { status: 502 });
  }
  if (!cbx) return NextResponse.json({ error: 'O ID CBX deste enxadrista não foi encontrado no site da CBX.' }, { status: 404 });
  // Página sem nenhum rating não apaga o que já está salvo (pode ser mudança no site deles).
  if (cbx.ratingStd == null && cbx.ratingRpd == null && cbx.ratingBlz == null) {
    return NextResponse.json({ error: 'A CBX não mostrou rating para este enxadrista.' }, { status: 422 });
  }

  const checkedAt = new Date().toISOString();
  const { error: updateError } = await admin.from('players').update({
    rating_std: cbx.ratingStd, rating_rpd: cbx.ratingRpd, rating_blz: cbx.ratingBlz, cbx_rating_checked_at: checkedAt,
  }).eq('id', playerId);
  if (updateError) return NextResponse.json({ error: 'Não foi possível salvar os ratings.' }, { status: 500 });

  return NextResponse.json({
    ratingStd: cbx.ratingStd, ratingRpd: cbx.ratingRpd, ratingBlz: cbx.ratingBlz, checkedAt, fromCache: false,
  });
}
