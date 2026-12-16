import { NextResponse, type NextRequest } from 'next/server';
import { createAdminClient, createClient } from '@/lib/supabase/server';
import { asPlies, asTimes, visiblePlies } from '@/lib/scoresheet/live';

type Side = { full_name: string } | { full_name: string }[] | null;
type TP = { rating: number | null; players: Side } | { rating: number | null; players: Side }[] | null;

function side(tp: TP) {
  const row = Array.isArray(tp) ? tp[0] : tp;
  const p = row?.players;
  return { name: (Array.isArray(p) ? p[0] : p)?.full_name ?? '?', rating: row?.rating ?? null };
}

/**
 * Partidas da súmula eletrônica das rodadas abertas, com o atraso do torneio. Torneio com
 * transmissão só para contas logadas responde sem cache; aberta a todos, cache curto na CDN
 * (o aviso por Broadcast faz o cliente buscar de novo).
 */
export async function GET(_request: NextRequest, { params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const admin = createAdminClient();
  const { data: t } = await admin.from('tournaments')
    .select('id, status, live_scoresheets, live_delay_minutes')
    .eq('slug', slug).maybeSingle();
  if (!t || !t.live_scoresheets || t.status === 'draft') {
    return NextResponse.json({ error: 'Transmissão não disponível.' }, { status: 404 });
  }
  const isPublic = t.live_scoresheets === 'public';
  if (!isPublic) {
    const session = await createClient();
    const { data: { user } } = await session.auth.getUser();
    if (!user || user.is_anonymous) {
      return NextResponse.json({ error: 'Entre na sua conta para acompanhar.', code: 'LOGIN_REQUIRED' }, { status: 401, headers: { 'Cache-Control': 'no-store' } });
    }
  }

  const { data: rows, error } = await admin.from('live_games')
    .select('pairing_id, plies, ply_times, status, proposed_result, updated_at, pairings!inner(board_number, result, rounds!inner(round_number, status, pairing_group_id, pairing_groups(name, sort_order)), white:tournament_players!pairings_white_tp_id_fkey(rating, players(full_name)), black:tournament_players!pairings_black_tp_id_fkey(rating, players(full_name)))')
    .eq('tournament_id', t.id)
    .in('pairings.rounds.status', ['pending', 'ongoing']);
  if (error) return NextResponse.json({ error: 'Falha ao carregar as partidas.' }, { status: 500 });

  const now = Date.now();
  const games = (rows ?? []).map((r) => {
    const p = Array.isArray(r.pairings) ? r.pairings[0] : r.pairings;
    const round = p ? (Array.isArray(p.rounds) ? p.rounds[0] : p.rounds) : null;
    const group = round ? (Array.isArray(round.pairing_groups) ? round.pairing_groups[0] : round.pairing_groups) : null;
    const all = asPlies(r.plies);
    const shown = visiblePlies(all, asTimes(r.ply_times), t.live_delay_minutes, now);
    const finishedVisible = r.status === 'finished' && shown.length === all.length;
    return {
      id: r.pairing_id,
      group: group?.name ?? null,
      groupOrder: group?.sort_order ?? 0,
      round: round?.round_number ?? null,
      board: p?.board_number ?? null,
      white: side(p?.white as TP),
      black: side(p?.black as TP),
      plies: shown,
      result: finishedVisible ? (p?.result && p.result !== '*' ? p.result : r.proposed_result) : null,
    };
  }).filter((g) => g.round !== null)
    .sort((a, b) => a.groupOrder - b.groupOrder || (a.board ?? 0) - (b.board ?? 0));

  return NextResponse.json(
    { tournamentId: t.id, delayMinutes: t.live_delay_minutes, games },
    { headers: { 'Cache-Control': isPublic ? 'public, s-maxage=3, stale-while-revalidate=10' : 'private, no-store' } },
  );
}
