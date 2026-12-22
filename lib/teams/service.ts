// Geração do rascunho de rodada em torneio de duplas (fase 1: todos contra todos).
// Chamado por generateRoundDraft (lib/pairing/service.ts) quando format = 'team'.
import type { SupabaseClient } from '@supabase/supabase-js';
import { roundRobinTotalRounds } from '@/lib/pairing/berger';
import { buildTeamRoundRobinRound, colorHistory, type TeamSeed } from './round';

export class TeamGenerateError extends Error {
  constructor(public code: string, message: string) { super(message); }
}

export interface TeamGenerateResult {
  roundId: string;
  roundNumber: number;
  boards: Array<{ board: number | null; whiteTp: string; blackTp: string | null; byeKind: string | null }>;
}

export async function generateTeamRoundDraft(
  supabase: SupabaseClient,
  t: { id: string },
  group: { id: string; rounds_count: number | null; board_offset?: number | null },
  rounds: Array<{ id: string; round_number: number; status: string }>,
  target: number,
): Promise<TeamGenerateResult> {
  const { error: seedErr } = await supabase.rpc('seed_tournament_teams', { p_tournament_id: t.id });
  if (seedErr) throw new TeamGenerateError('SEED_FAILED', seedErr.message);

  const [{ data: teamRows, error: teamErr }, { data: tps }] = await Promise.all([
    supabase.from('tournament_teams')
      .select('id, name, initial_ranking, tournament_team_members(member_order, tournament_player_id)')
      .eq('tournament_id', t.id),
    supabase.from('tournament_players').select('id').eq('tournament_id', t.id),
  ]);
  if (teamErr) throw new TeamGenerateError('LOAD_FAILED', teamErr.message);

  const teams: TeamSeed[] = [];
  for (const row of (teamRows ?? []) as any[]) {
    const members = [...(row.tournament_team_members ?? [])]
      .sort((a: any, b: any) => a.member_order - b.member_order)
      .map((m: any) => m.tournament_player_id as string);
    if (members.length !== 2) {
      throw new TeamGenerateError('INCOMPLETE_TEAM', `A dupla "${row.name}" precisa de 2 enxadristas.`);
    }
    if (!row.initial_ranking) throw new TeamGenerateError('NO_RANKING', 'Duplas sem ranking inicial.');
    teams.push({ id: row.id, startno: row.initial_ranking, members: [members[0], members[1]] });
  }
  if (teams.length < 2) throw new TeamGenerateError('NO_PLAYERS', 'Monte pelo menos 2 duplas em Participantes antes de gerar a rodada.');

  const inTeam = new Set(teams.flatMap((x) => x.members));
  const loose = (tps ?? []).filter((tp: any) => !inTeam.has(tp.id)).length;
  if (loose > 0) {
    throw new TeamGenerateError('PLAYERS_WITHOUT_TEAM',
      `${loose} enxadrista${loose === 1 ? ' está' : 's estão'} sem dupla. Monte as duplas em Participantes antes de gerar a rodada.`);
  }

  // Todos contra todos: o número de rodadas sai do número de duplas e fica gravado no grupo.
  const total = roundRobinTotalRounds(teams.length);
  if (group.rounds_count !== total) {
    const { error } = await supabase.from('pairing_groups').update({ rounds_count: total }).eq('id', group.id);
    if (error) throw new TeamGenerateError('SAVE_FAILED', error.message);
  }
  if (target > total) throw new TeamGenerateError('INVALID_ROUND', `O torneio tem ${total} rodadas.`);

  const priorRoundIds = rounds.filter((r) => r.round_number < target).map((r) => r.id);
  const roundNumberById = new Map(rounds.map((r) => [r.id, r.round_number]));
  let history = new Map();
  if (priorRoundIds.length) {
    const { data: prior } = await supabase
      .from('pairings').select('round_id, white_tp_id, black_tp_id, is_bye').in('round_id', priorRoundIds);
    history = colorHistory((prior ?? []).map((p: any) => ({
      roundNumber: roundNumberById.get(p.round_id)!, whiteTpId: p.white_tp_id, blackTpId: p.black_tp_id, isBye: p.is_bye,
    })));
  }

  const round = buildTeamRoundRobinRound(teams, target, history);
  const offset = group.board_offset ?? 0;
  const pairings = round.pairings.map((p) => ({ ...p, board: p.board == null ? null : p.board + offset }));

  const { data: roundId, error: rpcErr } = await supabase.rpc('save_team_round_draft', {
    p_group_id: group.id,
    p_round_number: target,
    p_pairings: pairings,
    p_matches: round.matches,
  });
  if (rpcErr) throw new TeamGenerateError('SAVE_FAILED', rpcErr.message);

  return {
    roundId: roundId as string,
    roundNumber: target,
    boards: pairings.map((p) => ({ board: p.board, whiteTp: p.white_tp, blackTp: p.black_tp, byeKind: p.bye_kind })),
  };
}
