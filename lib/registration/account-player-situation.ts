import type { SupabaseClient } from '@supabase/supabase-js';

/**
 * Enxadristas da conta que já estão num torneio: participante (pelo cadastro ligado à ficha)
 * ou com inscrição não rejeitada, feita por qualquer conta (pela ficha, pelo cadastro ou pelo
 * mesmo ID CBX/FIDE). Mesma regra de get_my_students_for_tournament (inscrição em lote).
 */
export type AccountPlayerSituation = 'participant' | 'registered';

export interface SituationPlayer {
  id: string;
  player_id: string | null;
  cbx_id: string | null;
  fide_id: string | null;
}

export interface SituationRegistration {
  account_player_id: string | null;
  player_id: string | null;
  cbx_id: string | null;
  fide_id: string | null;
}

const filled = (value: string | null | undefined) => (value ?? '').trim() || null;

export function accountPlayerSituations(
  players: SituationPlayer[],
  registrations: SituationRegistration[],
  participantPlayerIds: Iterable<string>,
): Map<string, AccountPlayerSituation> {
  const participants = new Set(participantPlayerIds);
  const out = new Map<string, AccountPlayerSituation>();
  for (const p of players) {
    if (p.player_id && participants.has(p.player_id)) { out.set(p.id, 'participant'); continue; }
    const cbx = filled(p.cbx_id);
    const fide = filled(p.fide_id);
    const registered = registrations.some((r) =>
      r.account_player_id === p.id
      || (!!p.player_id && r.player_id === p.player_id)
      || (!!cbx && filled(r.cbx_id) === cbx)
      || (!!fide && filled(r.fide_id) === fide));
    if (registered) out.set(p.id, 'registered');
  }
  return out;
}

/** Lê do banco (cliente de serviço) a situação dos enxadristas da conta no torneio. */
export async function loadAccountPlayerSituations(
  admin: SupabaseClient,
  tournamentId: string,
  players: SituationPlayer[],
): Promise<Map<string, AccountPlayerSituation>> {
  if (!players.length) return new Map();
  const ids = players.map((p) => p.id);
  const playerIds = players.flatMap((p) => (p.player_id ? [p.player_id] : []));
  // IDs CBX/FIDE só com dígitos entram no filtro (montado como texto para o PostgREST).
  const digits = (value: string | null) => { const v = filled(value); return v && /^\d+$/.test(v) ? [v] : []; };
  const cbx = players.flatMap((p) => digits(p.cbx_id));
  const fide = players.flatMap((p) => digits(p.fide_id));
  const or = [
    `account_player_id.in.(${ids.join(',')})`,
    ...(playerIds.length ? [`player_id.in.(${playerIds.join(',')})`] : []),
    ...(cbx.length ? [`cbx_id.in.(${cbx.join(',')})`] : []),
    ...(fide.length ? [`fide_id.in.(${fide.join(',')})`] : []),
  ].join(',');
  const [registrations, participants] = await Promise.all([
    admin.from('tournament_registrations').select('account_player_id, player_id, cbx_id, fide_id')
      .eq('tournament_id', tournamentId).neq('status', 'rejected').or(or),
    playerIds.length
      ? admin.from('tournament_players').select('player_id').eq('tournament_id', tournamentId).in('player_id', playerIds)
      : Promise.resolve({ data: [] as { player_id: string }[], error: null }),
  ]);
  if (registrations.error) throw registrations.error;
  if (participants.error) throw participants.error;
  return accountPlayerSituations(
    players,
    (registrations.data ?? []) as SituationRegistration[],
    (participants.data ?? []).map((r) => r.player_id as string),
  );
}
