// Leitura das duplas e dos confrontos publicados no servidor (TV e rota da foto do
// pódio). Funciona com o cliente anônimo: as tabelas de duplas seguem a mesma
// visibilidade dos participantes e os confrontos só aparecem com a rodada publicada.
import type { SupabaseClient } from '@supabase/supabase-js';
import { computeTeamStandings, type TeamMatchInput, type TeamPrimaryScore, type TeamStandingRow } from './standings';

export interface LoadedTeamMember {
  tpId: string;
  playerId: string | null;
  name: string;
  fideName: string | null;
  title: string | null;
}

export interface LoadedTeam {
  id: string;
  name: string;
  members: LoadedTeamMember[];
}

export interface TeamTournamentData {
  teams: LoadedTeam[];
  matches: TeamMatchInput[];
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type AnyClient = SupabaseClient<any, any, any>;

export async function loadTeamTournament(client: AnyClient, tournamentId: string): Promise<TeamTournamentData> {
  const [teamsResult, matchesResult] = await Promise.all([
    client.from('tournament_teams')
      .select('id, name, initial_ranking, created_at, tournament_team_members(member_order, tournament_player_id, tournament_players(player_id, player:players(full_name, fide_name, title)))')
      .eq('tournament_id', tournamentId),
    client.from('team_matches')
      .select('id, team_a_id, team_b_id, round:rounds!inner(round_number, status), pairings(white_tp_id, black_tp_id, result, white_points, black_points, is_bye)')
      .eq('tournament_id', tournamentId)
      .neq('round.status', 'draft'),
  ]);
  if (teamsResult.error) throw new Error('Não foi possível carregar as duplas.');
  if (matchesResult.error) throw new Error('Não foi possível carregar os confrontos.');

  /* eslint-disable @typescript-eslint/no-explicit-any */
  const teams: LoadedTeam[] = (teamsResult.data ?? [])
    .sort((a: any, b: any) => (a.initial_ranking ?? 1e9) - (b.initial_ranking ?? 1e9) || String(a.created_at).localeCompare(String(b.created_at)))
    .map((row: any) => ({
      id: row.id,
      name: row.name,
      members: [...(row.tournament_team_members ?? [])]
        .sort((a: any, b: any) => a.member_order - b.member_order)
        .map((m: any) => ({
          tpId: m.tournament_player_id,
          playerId: m.tournament_players?.player_id ?? null,
          name: m.tournament_players?.player?.full_name ?? '—',
          fideName: m.tournament_players?.player?.fide_name ?? null,
          title: m.tournament_players?.player?.title ?? null,
        })),
    }));
  const matches: TeamMatchInput[] = (matchesResult.data ?? []).map((m: any) => ({
    id: m.id,
    roundNumber: m.round?.round_number ?? 0,
    teamA: m.team_a_id,
    teamB: m.team_b_id,
    games: (m.pairings ?? []).map((p: any) => ({
      whiteTpId: p.white_tp_id,
      blackTpId: p.black_tp_id,
      result: p.result,
      whitePoints: p.white_points == null ? null : Number(p.white_points),
      blackPoints: p.black_points == null ? null : Number(p.black_points),
      isBye: p.is_bye,
    })),
  }));
  /* eslint-enable @typescript-eslint/no-explicit-any */
  return { teams, matches };
}

export function teamStandingsFrom(data: TeamTournamentData, primary: TeamPrimaryScore): TeamStandingRow[] {
  return computeTeamStandings(
    data.teams.map((t) => ({ id: t.id, name: t.name, members: t.members.map((m) => m.tpId) })),
    data.matches,
    primary,
  );
}
