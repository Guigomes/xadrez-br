import 'server-only';
import { NextResponse, type NextRequest } from 'next/server';
import { createAdminClient } from '@/lib/supabase/server';
import { requireUser } from '@/lib/api/guards';
import { sha256 } from './live';

type Admin = ReturnType<typeof createAdminClient>;

export type ScoresheetDevice = {
  id: string;
  tournament_id: string;
  label: string | null;
  pairing_group_id: string | null;
  board_number: number | null;
};

/**
 * Tablet da súmula pela credencial (`Authorization: Bearer <segredo>`). Só o hash do segredo
 * fica no banco. Tablet revogado não entra.
 */
export async function authDevice(request: NextRequest): Promise<
  { ok: true; admin: Admin; device: ScoresheetDevice } | { ok: false; response: NextResponse }
> {
  const header = request.headers.get('authorization') ?? '';
  const secret = header.startsWith('Bearer ') ? header.slice(7).trim() : '';
  if (secret.length < 20 || secret.length > 200) {
    return { ok: false, response: NextResponse.json({ error: 'Tablet não identificado.' }, { status: 401 }) };
  }
  const admin = createAdminClient();
  const { data: device, error } = await admin
    .from('scoresheet_devices')
    .select('id, tournament_id, label, pairing_group_id, board_number, revoked_at')
    .eq('secret_hash', sha256(secret))
    .maybeSingle();
  if (error) return { ok: false, response: NextResponse.json({ error: 'Falha ao verificar o tablet.' }, { status: 503 }) };
  if (!device || device.revoked_at) {
    return { ok: false, response: NextResponse.json({ error: 'Este tablet foi desligado do torneio.', code: 'DEVICE_REVOKED' }, { status: 401 }) };
  }
  return { ok: true, admin, device };
}

export type CurrentGame = {
  pairingId: string;
  roundId: string;
  roundNumber: number;
  board: number;
  white: { name: string; rating: number | null };
  black: { name: string; rating: number | null };
  officialResult: string;
};

type PlayerJoin = { rating: number | null; players: { full_name: string } | { full_name: string }[] | null } | null;

function side(tp: PlayerJoin | PlayerJoin[]): { name: string; rating: number | null } {
  const row = Array.isArray(tp) ? tp[0] : tp;
  const p = row?.players;
  const player = Array.isArray(p) ? p[0] : p;
  return { name: player?.full_name ?? '?', rating: row?.rating ?? null };
}

/**
 * Partida da mesa do tablet na rodada publicada mais recente do grupo (rascunho e rodada
 * encerrada não contam). Null quando não há rodada aberta ou a mesa não existe nela.
 */
export async function currentGame(admin: Admin, device: ScoresheetDevice): Promise<CurrentGame | null> {
  if (!device.pairing_group_id || !device.board_number) return null;
  const { data: round } = await admin
    .from('rounds')
    .select('id, round_number')
    .eq('tournament_id', device.tournament_id)
    .eq('pairing_group_id', device.pairing_group_id)
    .in('status', ['pending', 'ongoing'])
    .order('round_number', { ascending: false })
    .limit(1)
    .maybeSingle();
  if (!round) return null;
  const { data: pairing } = await admin
    .from('pairings')
    .select('id, board_number, result, is_bye, white:tournament_players!pairings_white_tp_id_fkey(rating, players(full_name)), black:tournament_players!pairings_black_tp_id_fkey(rating, players(full_name))')
    .eq('round_id', round.id)
    .eq('board_number', device.board_number)
    .maybeSingle();
  if (!pairing || pairing.is_bye) return null;
  return {
    pairingId: pairing.id,
    roundId: round.id,
    roundNumber: round.round_number,
    board: device.board_number,
    white: side(pairing.white as PlayerJoin),
    black: side(pairing.black as PlayerJoin),
    officialResult: pairing.result,
  };
}

/**
 * Quem gerencia o torneio (dono, co-organizador ou árbitro aceito, `is_tournament_manager`).
 * A leitura do torneio usa a sessão, então rascunho alheio dá 404.
 */
export async function requireManager(slug: string): Promise<
  | { ok: true; admin: Admin; userId: string; tournament: { id: string; mode: string; name: string } }
  | { ok: false; response: NextResponse }
> {
  const gate = await requireUser();
  if (!gate.ok) return gate;
  const { data: tournament } = await gate.supabase
    .from('tournaments').select('id, mode, name').eq('slug', slug).maybeSingle();
  if (!tournament) return { ok: false, response: NextResponse.json({ error: 'Torneio não encontrado.' }, { status: 404 }) };
  const { data: isManager, error } = await gate.supabase.rpc('is_tournament_manager', { p_tournament_id: tournament.id });
  if (error) return { ok: false, response: NextResponse.json({ error: 'Não foi possível verificar a permissão.' }, { status: 503 }) };
  if (!isManager) return { ok: false, response: NextResponse.json({ error: 'Sem permissão.' }, { status: 403 }) };
  return { ok: true, admin: createAdminClient(), userId: gate.user.id, tournament };
}

/** Avisa quem acompanha que algo mudou (o cliente consulta de novo). Falha não derruba a gravação. */
export async function signalLive(admin: Admin, tournamentId: string): Promise<void> {
  const { error } = await admin.rpc('scoresheet_live_signal', { p_tournament_id: tournamentId });
  if (error) console.warn('[scoresheet] sinal ao vivo falhou', error.message);
}
