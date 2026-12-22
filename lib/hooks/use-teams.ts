'use client';

// Duplas de um torneio por equipes (docs/plano-torneio-duplas.md).
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { createClient } from '@/lib/supabase/client';
import type { TeamMatchInput } from '@/lib/teams/standings';

// Criado na primeira consulta: testes que só renderizam os componentes não têm as chaves do Supabase.
let client: ReturnType<typeof createClient> | null = null;
const db = () => (client ??= createClient());

export const teamKeys = {
  teams: (tournamentId: string) => ['tournament-teams', tournamentId] as const,
  roundMatches: (roundId: string) => ['team-matches', 'round', roundId] as const,
  standings: (tournamentId: string) => ['team-matches', 'standings', tournamentId] as const,
};

export interface TeamMember {
  tpId: string;
  order: number;
  name: string;
  rating: number | null;
}

export interface TournamentTeam {
  id: string;
  name: string;
  initialRanking: number | null;
  members: TeamMember[];
}

const TEAM_ERRORS: Record<string, string> = {
  TEAM_LOCKED: 'As duplas não podem mudar depois que a 1ª rodada é publicada.',
  NOT_TEAM_TOURNAMENT: 'Este torneio não é de duplas.',
  INVALID_MEMBER: 'O enxadrista não é deste torneio.',
};

function teamError(e: { message?: string; code?: string } | null): Error {
  const msg = e?.message ?? '';
  const known = Object.keys(TEAM_ERRORS).find((k) => msg.includes(k));
  if (known) return new Error(TEAM_ERRORS[known]);
  if (e?.code === '23505') return new Error('Já existe uma dupla com esse nome, ou o enxadrista já está em outra dupla.');
  return new Error('Não foi possível salvar a dupla. Tente de novo.');
}

export function useTournamentTeams(tournamentId: string) {
  return useQuery({
    queryKey: teamKeys.teams(tournamentId),
    enabled: !!tournamentId,
    queryFn: async (): Promise<TournamentTeam[]> => {
      const { data, error } = await db()
        .from('tournament_teams')
        .select('id, name, initial_ranking, created_at, tournament_team_members(member_order, tournament_player_id, tournament_players(player:players(full_name, rating_std)))')
        .eq('tournament_id', tournamentId);
      if (error) throw error;
      return (data ?? [])
        .map((row: any) => ({
          id: row.id,
          name: row.name,
          initialRanking: row.initial_ranking,
          createdAt: row.created_at as string,
          members: [...(row.tournament_team_members ?? [])]
            .sort((a: any, b: any) => a.member_order - b.member_order)
            .map((m: any) => ({
              tpId: m.tournament_player_id,
              order: m.member_order,
              name: m.tournament_players?.player?.full_name ?? '—',
              rating: m.tournament_players?.player?.rating_std ?? null,
            })),
        }))
        .sort((a, b) => (a.initialRanking ?? 1e9) - (b.initialRanking ?? 1e9) || a.createdAt.localeCompare(b.createdAt))
        .map(({ createdAt: _c, ...team }) => team);
    },
    staleTime: 30_000,
  });
}

export function useCreateTeam(tournamentId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ name, members }: { name: string; members: [string, string] }) => {
      const { data: team, error } = await db()
        .from('tournament_teams').insert({ tournament_id: tournamentId, name: name.trim() })
        .select('id').single();
      if (error) throw teamError(error);
      const { error: mErr } = await db().from('tournament_team_members').insert(
        members.map((tp, i) => ({ team_id: team.id, tournament_player_id: tp, member_order: i + 1 })),
      );
      if (mErr) {
        await db().from('tournament_teams').delete().eq('id', team.id);
        throw teamError(mErr);
      }
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: teamKeys.teams(tournamentId) }),
  });
}

export function useRenameTeam(tournamentId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ teamId, name }: { teamId: string; name: string }) => {
      const { error } = await db().from('tournament_teams').update({ name: name.trim() }).eq('id', teamId);
      if (error) throw teamError(error);
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: teamKeys.teams(tournamentId) }),
  });
}

export function useDeleteTeam(tournamentId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (teamId: string) => {
      const { error } = await db().from('tournament_teams').delete().eq('id', teamId);
      if (error) throw teamError(error);
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: teamKeys.teams(tournamentId) }),
  });
}

export interface RoundTeamMatch {
  id: string;
  matchNumber: number;
  teamA: string;
  teamB: string | null;
  crossed: boolean;
  /** pairing_id → número da partida no confronto (1 ou 2). */
  games: Array<{ pairingId: string; game: number }>;
}

/** Confrontos de uma rodada (os resultados vêm de useRoundPairings, que já atualiza ao lançar). */
export function useRoundTeamMatches(roundId: string, enabled = true) {
  return useQuery({
    queryKey: teamKeys.roundMatches(roundId),
    enabled: !!roundId && enabled,
    queryFn: async (): Promise<RoundTeamMatch[]> => {
      const { data, error } = await db()
        .from('team_matches')
        .select('id, match_number, team_a_id, team_b_id, crossed, pairings(id, team_game)')
        .eq('round_id', roundId)
        .order('match_number');
      if (error) throw error;
      return (data ?? []).map((m: any) => ({
        id: m.id,
        matchNumber: m.match_number,
        teamA: m.team_a_id,
        teamB: m.team_b_id,
        crossed: m.crossed,
        games: (m.pairings ?? [])
          .map((p: any) => ({ pairingId: p.id, game: p.team_game ?? 0 }))
          .sort((a: any, b: any) => a.game - b.game),
      }));
    },
    staleTime: 60_000,
  });
}

/** Confrontos de rodadas publicadas, com as partidas, para a classificação das duplas. */
export function useTeamMatchesForStandings(tournamentId: string, { finished = false } = {}) {
  return useQuery({
    queryKey: teamKeys.standings(tournamentId),
    enabled: !!tournamentId,
    queryFn: async (): Promise<TeamMatchInput[]> => {
      const { data, error } = await db()
        .from('team_matches')
        .select('id, team_a_id, team_b_id, round:rounds!inner(round_number, status), pairings(white_tp_id, black_tp_id, result, white_points, black_points, is_bye)')
        .eq('tournament_id', tournamentId)
        .neq('round.status', 'draft');
      if (error) throw error;
      return (data ?? []).map((m: any) => ({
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
    },
    staleTime: finished ? 5 * 60_000 : 15_000,
    refetchInterval: finished ? false : 30_000,
  });
}
