'use client';

import { useQuery, useMutation, useQueryClient, type QueryClient } from '@tanstack/react-query';
import { createClient } from '@/lib/supabase/client';
import { compareParticipantOrder } from '@/lib/utils/chess';
import type {
  Tournament, TournamentFormValues, Round, StandingRow, RoundPairingRow,
} from '@/types/database';

const supabase = createClient();

// ============================================================
// Query keys
// ============================================================
export const tournamentKeys = {
  all:         ['tournaments'] as const,
  lists:       () => [...tournamentKeys.all, 'list'] as const,
  list:        (filters: Record<string, unknown>) => [...tournamentKeys.lists(), filters] as const,
  detail:      (slug: string) => [...tournamentKeys.all, 'detail', slug] as const,
  categories:  (id: string)  => [...tournamentKeys.all, id, 'categories'] as const,
  players:     (id: string)  => [...tournamentKeys.all, id, 'players'] as const,
  rounds:      (id: string)  => [...tournamentKeys.all, id, 'rounds'] as const,
  standings:   (id: string)  => [...tournamentKeys.all, id, 'standings'] as const,
  pairings:    (roundId: string) => ['pairings', roundId] as const,
  playerHistory: (tid: string, tpId: string) => ['player-history', tid, tpId] as const,
};

// ============================================================
// Public hooks
// ============================================================

export function useTournament(slug: string) {
  return useQuery({
    queryKey: tournamentKeys.detail(slug),
    queryFn: async (): Promise<Tournament | null> => {
      // get_tournament_by_slug (migration 040) corrige status vencido por
      // data (inscrição encerrada / torneio iniciado) antes de retornar.
      const { data, error } = await supabase
        .rpc('get_tournament_by_slug', { p_slug: slug });
      if (error) throw error;
      // tiebreak_order é `text[]` no banco; a app restringe a TiebreakKey[].
      return data as unknown as Tournament | null;
    },
    staleTime: 60_000,
    // O status do torneio muda sozinho por baixo do usuário: por data
    // (next_status_by_date) e no auto-encerramento da última rodada
    // (finish_round, migration 036). Sem repolar, a classificação continuava
    // anunciando "atualiza a cada 30 segundos" num torneio já encerrado, e o
    // card de encerramento só aparecia depois de um F5.
    refetchInterval: 60_000,
  });
}

export function useTournamentPlayers(tournamentId: string) {
  return useQuery({
    queryKey: tournamentKeys.players(tournamentId),
    enabled: !!tournamentId,
    queryFn: async () => {
      const { data, error } = await supabase
        .from('tournament_players')
        .select(`
          *,
          player:players(*),
          category:tournament_categories(name)
        `)
        .eq('tournament_id', tournamentId)
        .order('initial_ranking', { ascending: true, nullsFirst: false });
      if (error) throw error;
      // Enquanto o seed não foi gerado (initial_ranking todo null), a ordem
      // do banco não significa nada — reordena por rating/nome (chess.ts).
      return (data ?? []).sort(compareParticipantOrder);
    },
    staleTime: 60_000,
  });
}

export function useSetPlayerCheckin(tournamentId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({ id, checkedIn }: { id: string; checkedIn: boolean }) => {
      const { error } = await supabase.rpc('set_player_checkin', {
        p_tournament_player_id: id,
        p_checked_in: checkedIn,
      });
      if (error) throw error;
    },
    onSuccess: () => queryClient.invalidateQueries({ queryKey: tournamentKeys.players(tournamentId) }),
  });
}

/**
 * Interruptor global do check-in (`app_settings.checkin_enabled`). Só vale `true` quando a chave
 * está ligada: enquanto carrega, o check-in fica escondido (nada pisca na tela).
 */
export function useCheckinEnabled() {
  return useQuery({
    queryKey: ['checkin-enabled'],
    queryFn: async (): Promise<boolean> => {
      const { data, error } = await supabase.rpc('checkin_enabled');
      return error || typeof data !== 'boolean' ? true : data;
    },
    staleTime: 5 * 60_000,
  });
}

/**
 * Interruptor global do pagamento online de inscrição (`app_settings.registration_payment_enabled`).
 * Só vale `true` quando a chave está ligada.
 */
export function useRegistrationPaymentEnabled() {
  return useQuery({
    queryKey: ['registration-payment-enabled'],
    queryFn: async (): Promise<boolean> => {
      const { data, error } = await supabase.rpc('registration_payment_enabled');
      return error || typeof data !== 'boolean' ? true : data;
    },
    staleTime: 5 * 60_000,
  });
}

export function useTournamentRounds(tournamentId: string) {
  return useQuery({
    queryKey: tournamentKeys.rounds(tournamentId),
    enabled: !!tournamentId,
    queryFn: async (): Promise<Round[]> => {
      const { data, error } = await supabase
        .from('rounds')
        .select('*')
        .eq('tournament_id', tournamentId)
        .order('round_number');
      if (error) throw error;
      return data ?? [];
    },
    staleTime: 30_000,
    refetchInterval: 30_000,
  });
}

/**
 * `finished`: torneio encerrado não muda mais. Lê da rota com cache
 * (`/api/public/tournaments/[id]/standings`) em vez de baixar a classificação inteira
 * direto do Supabase, e para de repolar a cada 30 s. Se a rota recusar (404/503),
 * cai na leitura normal.
 */
export function useTournamentStandings(tournamentId: string, options?: { finished?: boolean }) {
  const finished = options?.finished === true;
  return useQuery({
    queryKey: tournamentKeys.standings(tournamentId),
    enabled: !!tournamentId,
    queryFn: async (): Promise<StandingRow[]> => {
      if (finished) {
        try {
          const res = await fetch(`/api/public/tournaments/${tournamentId}/standings`);
          if (res.ok) return (await res.json()) as StandingRow[];
        } catch {
          // Sem a rota, lê direto abaixo.
        }
      }
      const { data, error } = await supabase.rpc('get_tournament_standings', {
        p_tournament_id: tournamentId,
      });
      if (error) throw error;
      // O RPC devolve `sex` como text; o domínio só admite 'm' | 'w' | null.
      return (data ?? []) as StandingRow[];
    },
    staleTime: finished ? Infinity : 30_000,
    refetchInterval: finished ? false : 30_000,
  });
}

/** Even a double WO / zero-point bye is a recorded result, with no games played. */
export function useGroupHasResults(tournamentId: string, groupId: string | null, enabled: boolean) {
  return useQuery({
    queryKey: [...tournamentKeys.standings(tournamentId), 'has-results', groupId],
    enabled: enabled && !!tournamentId,
    queryFn: async () => {
      let query = supabase.from('pairings')
        .select('id, round:rounds!inner(status,pairing_group_id)')
        .eq('tournament_id', tournamentId)
        .neq('result', '*')
        .neq('round.status', 'draft');
      if (groupId) query = query.eq('round.pairing_group_id', groupId);
      const { data, error } = await query.limit(1);
      if (error) throw error;
      return !!data?.length;
    },
    staleTime: 30_000,
    refetchInterval: 30_000,
  });
}

export function roundPairingsOptions(roundId: string) {
  return {
    queryKey: tournamentKeys.pairings(roundId),
    enabled: !!roundId,
    queryFn: async (): Promise<RoundPairingRow[]> => {
      const { data, error } = await supabase.rpc('get_round_pairings', {
        p_round_id: roundId,
      });
      if (error) throw error;
      return data ?? [];
    },
    staleTime: 60_000,
    refetchInterval: 60_000,
  };
}

export function useRoundPairings(roundId: string) {
  return useQuery(roundPairingsOptions(roundId));
}

export interface RoundSection {
  roundId: string;
  status: 'draft' | 'pending' | 'ongoing' | 'finished';
  groupId: string | null;
  groupName: string | null;
}

/**
 * Uma "rodada N" pode ser várias linhas em `rounds` — uma por grupo de
 * emparceiramento (migration 007). Resolve todas as seções dessa rodada,
 * com status efetivo (rodada 'ongoing' sem nenhum resultado pendente conta
 * como encerrada — cobre estado desatualizado) e nome do grupo já resolvido,
 * ordenado do mesmo jeito que a visão geral (SUB7 < SUB9 < ...). Usado por
 * components/tournament/round-detail-view.tsx — público e organizador de
 * torneio importado veem exatamente o mesmo, então a lógica mora uma vez só.
 */
export function useRoundSections(tournamentId: string, roundNumber: number) {
  return useQuery({
    queryKey: ['round-sections', tournamentId, roundNumber],
    enabled: !!tournamentId && Number.isFinite(roundNumber) && roundNumber >= 1,
    queryFn: async (): Promise<RoundSection[] | null> => {
      const { data: roundsRaw, error: rErr } = await supabase
        .from('rounds')
        .select('id, status, pairing_group_id')
        .eq('tournament_id', tournamentId)
        .eq('round_number', roundNumber);
      if (rErr) throw rErr;
      const rounds = roundsRaw ?? [];
      if (rounds.length === 0) return null;

      const roundIds = rounds.map((r) => r.id as string);
      const { data: pendingPairings, error: pErr } = await supabase
        .from('pairings')
        .select('round_id')
        .in('round_id', roundIds)
        .eq('result', '*');
      if (pErr) throw pErr;
      const pendingRoundIds = new Set((pendingPairings ?? []).map((p: any) => p.round_id as string));

      const groupIds = rounds.map((r) => r.pairing_group_id as string | null).filter((id): id is string => !!id);
      let groupNameById = new Map<string, string>();
      if (groupIds.length > 0) {
        const { data: groups, error: gErr } = await supabase
          .from('pairing_groups').select('id, name').in('id', groupIds);
        if (gErr) throw gErr;
        groupNameById = new Map((groups ?? []).map((g: any) => [g.id as string, g.name as string]));
      }

      return rounds
        .map((r) => {
          const groupId = r.pairing_group_id as string | null;
          const rawStatus = r.status as RoundSection['status'];
          const status: RoundSection['status'] =
            rawStatus === 'ongoing' && !pendingRoundIds.has(r.id as string) ? 'finished' : rawStatus;
          return {
            roundId: r.id as string,
            status,
            groupId,
            groupName: groupId ? (groupNameById.get(groupId) ?? null) : null,
          };
        })
        .sort((a, b) => {
          const an = parseInt(a.groupName?.match(/\d+/)?.[0] ?? '999', 10);
          const bn = parseInt(b.groupName?.match(/\d+/)?.[0] ?? '999', 10);
          if (an !== bn) return an - bn;
          return (a.groupName ?? '').localeCompare(b.groupName ?? '');
        });
    },
    staleTime: 30_000,
    refetchInterval: 60_000,
  });
}

export function usePlayerHistory(tournamentId: string, tpId: string) {
  return useQuery({
    queryKey: tournamentKeys.playerHistory(tournamentId, tpId),
    enabled: !!tournamentId && !!tpId,
    queryFn: async () => {
      const { data, error } = await supabase.rpc('get_player_tournament_history', {
        p_tournament_id: tournamentId,
        p_tp_id: tpId,
      });
      if (error) throw error;
      return data ?? [];
    },
    staleTime: 60_000,
    refetchInterval: 60_000,
  });
}

// ============================================================
// Admin mutations
// ============================================================

export function useUpdateTournament(tournamentId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (values: Omit<Partial<TournamentFormValues>, 'end_date'> & { start_date_pending?: boolean; end_date?: string | null }) => {
      const { data, error } = await supabase
        .from('tournaments')
        .update(values)
        .eq('id', tournamentId)
        .select()
        .single();
      if (error) throw error;
      return data;
    },
    onSuccess: (data) => {
      qc.invalidateQueries({ queryKey: tournamentKeys.lists() });
      qc.invalidateQueries({ queryKey: tournamentKeys.detail(data.slug) });
    },
  });
}

export function useDeleteTournament(slug: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async () => {
      const res = await fetch(`/api/admin/tournaments/${slug}`, { method: 'DELETE' });
      if (!res.ok) {
        const data = await res.json();
        throw new Error(data.error ?? 'Erro ao excluir.');
      }
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: tournamentKeys.lists() });
      qc.removeQueries({ queryKey: tournamentKeys.detail(slug) });
    },
  });
}

export function invalidateTournamentPlayerLists(qc: QueryClient, tournamentId: string) {
  return Promise.all([
    qc.invalidateQueries({ queryKey: tournamentKeys.players(tournamentId) }),
    qc.invalidateQueries({ queryKey: ['registrations', tournamentId] }),
    qc.invalidateQueries({ queryKey: ['organizer-subscription', tournamentId] }),
  ]);
}

export function useAddTournamentPlayer(tournamentId: string, { refetchOnSettled = true } = {}) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ account_player_id: accountPlayerId, ...payload }: {
      player_id: string; category_id?: string; initial_ranking?: number; pairing_group_id?: string;
      /** Ficha da conta (aluno) de onde veio o enxadrista: fica registrada na inscrição. */
      account_player_id?: string;
    }) => {
      const { data: tournament } = await supabase.from('tournaments').select('max_participants').eq('id', tournamentId).single();
      if (tournament?.max_participants) {
        const [{ count: active }, { count: pending }] = await Promise.all([
          supabase.from('tournament_players').select('id', { count: 'exact', head: true }).eq('tournament_id', tournamentId).eq('status', 'active'),
          supabase.from('tournament_registrations').select('id', { count: 'exact', head: true }).eq('tournament_id', tournamentId).eq('status', 'pending').eq('is_waitlisted', false),
        ]);
        if ((active ?? 0) + (pending ?? 0) >= tournament.max_participants) {
          throw new Error('O limite de participantes foi atingido. Libere uma vaga antes de cadastrar outro enxadrista.');
        }
      }
      const { data, error } = await supabase
        .from('tournament_players')
        .insert({ tournament_id: tournamentId, ...payload, current_score: 0 })
        .select()
        .single();
      if (error) throw error;
      // Incluído direto pelo organizador: também aparece na aba Inscrições, já aprovada.
      const { error: regError } = await supabase.rpc('record_direct_registration', {
        p_tournament_player_id: data.id,
        ...(accountPlayerId ? { p_account_player_id: accountPlayerId } : {}),
      });
      if (regError) throw new Error('O enxadrista entrou como participante, mas a inscrição aprovada não foi registrada. Tente de novo mais tarde.');
      return data;
    },
    onSettled: refetchOnSettled ? () => invalidateTournamentPlayerLists(qc, tournamentId) : undefined,
  });
}

/** Remove only this event's participant. FK restrictions preserve all linked games. */
export function useDeleteTournamentPlayer(tournamentId: string) {
  const qc = useQueryClient();
  return useMutation({
    retry: false,
    mutationFn: async (tpId: string) => {
      if (!tournamentId || !tpId) throw new Error('Participante inválido.');
      const { data, error } = await supabase.from('tournament_players')
        .delete().eq('id', tpId).eq('tournament_id', tournamentId)
        .select('id').maybeSingle();
      if (error?.code === '23503') {
        throw new Error('Este participante tem partidas vinculadas, inclusive em rascunho, e não pode ser excluído. Marque ausência nas próximas rodadas para preservar o histórico.');
      }
      if (error?.code === '42501' || (!error && !data)) {
        throw new Error('Participante não encontrado neste torneio ou você não tem permissão para excluí-lo.');
      }
      if (error) throw new Error('Não foi possível excluir o participante. Tente novamente.');
      return data!.id;
    },
    onSuccess: async () => {
      await Promise.all([
        qc.invalidateQueries({ queryKey: tournamentKeys.players(tournamentId) }),
        qc.invalidateQueries({ queryKey: tournamentKeys.standings(tournamentId) }),
        qc.invalidateQueries({ queryKey: tournamentKeys.lists() }),
        qc.invalidateQueries({ queryKey: ['registrations', tournamentId] }),
        qc.invalidateQueries({ queryKey: ['requested-byes', tournamentId] }),
        qc.invalidateQueries({ queryKey: ['organizer-subscription', tournamentId] }),
      ]);
    },
  });
}

/** Corrige um tournament_player sem grupo (ex.: adicionado antes de o torneio virar nativo). */
export function useAssignPlayerGroup(tournamentId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ tpId, groupId }: { tpId: string; groupId: string }) => {
      const { error } = await supabase
        .from('tournament_players')
        .update({ pairing_group_id: groupId })
        .eq('id', tpId);
      if (error) throw error;
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: tournamentKeys.players(tournamentId) }),
  });
}

/**
 * Correção manual da classificação de um participante — sobrescreve o que
 * derive_player_category calculou. Escolha deliberada: "Gerar classificações"
 * (refresh_tournament_categories, 035) reprocessa todo mundo e some com essa
 * correção sem aviso — é assim de propósito, não uma omissão.
 */
/**
 * Aponta um participante do torneio para OUTRO cadastro de enxadrista — usado quando o
 * organizador troca o ID CBX por um que já pertence a um enxadrista existente (o ID é único
 * em `players`, então em vez de duplicar o ID o participante passa a ser esse enxadrista).
 * Mesa, resultado e classificação ficam no `tournament_players`, então nada se perde.
 */
export function useRelinkTournamentPlayer(tournamentId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ tpId, playerId }: { tpId: string; playerId: string }) => {
      const { error } = await supabase
        .from('tournament_players')
        .update({ player_id: playerId })
        .eq('id', tpId);
      if (error) {
        if (error.code === '23505') throw new Error('Esse enxadrista já é participante deste torneio.');
        throw error;
      }
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: tournamentKeys.players(tournamentId) });
      qc.invalidateQueries({ queryKey: tournamentKeys.standings(tournamentId) });
    },
  });
}

export function useSetPlayerCategory(tournamentId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ tpId, categoryId }: { tpId: string; categoryId: string | null }) => {
      const { error } = await supabase
        .from('tournament_players')
        .update({ category_id: categoryId })
        .eq('id', tpId);
      if (error) throw error;
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: tournamentKeys.players(tournamentId) });
      qc.invalidateQueries({ queryKey: tournamentKeys.standings(tournamentId) });
    },
  });
}
