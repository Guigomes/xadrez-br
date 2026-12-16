import { NextResponse, type NextRequest } from 'next/server';
import { authDevice, signalLive } from '@/lib/scoresheet/server';
import {
  PROPOSED_RESULTS, asPlies, asTimes, buildPgn, mergePlyTimes, parseEvents, parsePlies,
  type ProposedResult,
} from '@/lib/scoresheet/live';

type Side = { full_name: string } | { full_name: string }[] | null;
type TP = { players: Side } | { players: Side }[] | null;

function name(tp: TP): string {
  const row = Array.isArray(tp) ? tp[0] : tp;
  const p = row?.players;
  return (Array.isArray(p) ? p[0] : p)?.full_name ?? '?';
}

/**
 * Tablet envia a partida inteira (lista de meio-lances) e os eventos do registro ainda não
 * enviados. Grava o estado atual, avisa quem acompanha e, com resultado, grava o PGN da mesa e
 * deixa o resultado PROPOSTO para o árbitro confirmar (o resultado oficial não muda aqui).
 */
export async function POST(request: NextRequest) {
  const auth = await authDevice(request);
  if (!auth.ok) return auth.response;
  const { admin, device } = auth;

  const body = await request.json().catch(() => null);
  const pairingId = typeof body?.pairingId === 'string' ? body.pairingId : '';
  const plies = parsePlies(body?.plies);
  const events = parseEvents(body?.events);
  const status = body?.status === 'finished' ? 'finished' : 'playing';
  const result = PROPOSED_RESULTS.includes(body?.result) ? (body.result as ProposedResult) : null;
  if (!/^[0-9a-f-]{36}$/i.test(pairingId) || !plies || !events || (status === 'finished' && !result)) {
    return NextResponse.json({ error: 'Dados da súmula inválidos.' }, { status: 400 });
  }

  // A partida tem de ser a da mesa deste tablet, numa rodada já publicada.
  const { data: pairing } = await admin
    .from('pairings')
    .select('id, tournament_id, board_number, rounds!inner(round_number, status, pairing_group_id), white:tournament_players!pairings_white_tp_id_fkey(players(full_name)), black:tournament_players!pairings_black_tp_id_fkey(players(full_name)), tournaments!inner(name)')
    .eq('id', pairingId)
    .maybeSingle();
  const round = pairing ? (Array.isArray(pairing.rounds) ? pairing.rounds[0] : pairing.rounds) : null;
  if (
    !pairing || !round || pairing.tournament_id !== device.tournament_id
    || pairing.board_number !== device.board_number || round.pairing_group_id !== device.pairing_group_id
    || round.status === 'draft'
  ) {
    return NextResponse.json({ error: 'Esta partida não é da mesa deste tablet.', code: 'WRONG_BOARD' }, { status: 409 });
  }

  const { data: existing } = await admin.from('live_games')
    .select('plies, ply_times, version').eq('pairing_id', pairingId).maybeSingle();
  const now = Date.now();
  const times = mergePlyTimes(asPlies(existing?.plies), asTimes(existing?.ply_times), plies, now);
  const version = (existing?.version ?? 0) + 1;

  const { error: upsertError } = await admin.from('live_games').upsert({
    pairing_id: pairingId,
    tournament_id: device.tournament_id,
    device_id: device.id,
    plies,
    ply_times: times,
    version,
    status,
    proposed_result: status === 'finished' ? result : null,
    updated_at: new Date(now).toISOString(),
  });
  if (upsertError) return NextResponse.json({ error: 'Falha ao gravar a súmula.' }, { status: 500 });

  if (events.length) {
    await admin.from('live_game_events').upsert(
      events.map((e) => ({
        pairing_id: pairingId, device_id: device.id, seq: e.seq, kind: e.kind, payload: e.payload as never,
        client_at: e.at ? new Date(e.at).toISOString() : null,
      })),
      { onConflict: 'device_id,pairing_id,seq', ignoreDuplicates: true },
    );
  }

  if (status === 'finished' && result) {
    // Não sobrescreve um PGN anexado à mão pelo organizador.
    const { data: pgnRow } = await admin.from('pairing_pgns').select('source').eq('pairing_id', pairingId).maybeSingle();
    if (!pgnRow || pgnRow.source === 'scoresheet') {
      const t = Array.isArray(pairing.tournaments) ? pairing.tournaments[0] : pairing.tournaments;
      const pgn = buildPgn({
        event: t?.name ?? 'Torneio', date: new Date(now).toISOString().slice(0, 10).replace(/-/g, '.'),
        round: round.round_number, board: pairing.board_number ?? 0,
        white: name(pairing.white as TP), black: name(pairing.black as TP), result, plies,
      });
      await admin.from('pairing_pgns').upsert({ pairing_id: pairingId, pgn, source: 'scoresheet', updated_at: new Date(now).toISOString() });
    }
  }

  await signalLive(admin, device.tournament_id);
  return NextResponse.json({ version, receivedSeq: events.reduce((m, e) => Math.max(m, e.seq), 0) });
}
