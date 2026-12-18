'use client';

import { useMutation, useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query';
import { createClient } from '@/lib/supabase/client';
import { tournamentKeys } from './use-tournament';
import { applyPairingResult, resultMutationKey, type ResultSubmission } from '../utils/round-results';
import type { Round, PairingGroup, TablesUpdate, RoundPairingRow } from '@/types/database';

const supabase = createClient();

export function useGroups(tournamentId: string) {
  return useQuery({
    queryKey: ['pairing-groups', tournamentId],
    enabled: !!tournamentId,
    queryFn: async (): Promise<PairingGroup[]> => {
      const { data, error } = await supabase
        .from('pairing_groups').select('*')
        .eq('tournament_id', tournamentId).order('sort_order');
      if (error) throw error;
      // pairing_system: o check do banco só aceita swiss/round_robin; tiebreak_order: chaves válidas (check).
      return (data ?? []) as PairingGroup[];
    },
  });
}

export function groupRoundsQueryOptions(groupId: string) {
  return {
    queryKey: ['group-rounds', groupId],
    enabled: !!groupId,
    queryFn: async (): Promise<Round[]> => {
      const { data, error } = await supabase
        .from('rounds').select('*')
        .eq('pairing_group_id', groupId).order('round_number');
      if (error) throw error;
      return data ?? [];
    },
  };
}

export function useGroupRounds(groupId: string) {
  return useQuery(groupRoundsQueryOptions(groupId));
}

export function invalidateRoundQueries(qc: QueryClient, tournamentId: string, groupId: string) {
  qc.invalidateQueries({ queryKey: ['group-rounds', groupId] });
  qc.invalidateQueries({ queryKey: ['pairing-groups', tournamentId] });
  qc.invalidateQueries({ queryKey: ['pairings'] });
  qc.invalidateQueries({ queryKey: tournamentKeys.rounds(tournamentId) });
  qc.invalidateQueries({ queryKey: tournamentKeys.players(tournamentId) });
  qc.invalidateQueries({ queryKey: tournamentKeys.standings(tournamentId) });
  // finish_round também pode encerrar o torneio, não só a rodada.
  qc.invalidateQueries({ queryKey: tournamentKeys.all });
}

function useInvalidate(tournamentId: string, groupId: string) {
  const qc = useQueryClient();
  return () => invalidateRoundQueries(qc, tournamentId, groupId);
}

export function useCreateDefaultGroup(tournamentId: string) {
  const invalidate = useInvalidate(tournamentId, '');
  return useMutation({
    mutationFn: async (name: string) => {
      const { error } = await supabase
        .from('pairing_groups')
        .insert({ tournament_id: tournamentId, name, sort_order: 0 });
      if (error) throw error;
    },
    onSuccess: invalidate,
  });
}

/** Mensagem das travas do grupo (migration 20261210120000) sem o código do banco. */
export function groupErrorMessage(error: { message?: string }): string {
  const message = error.message ?? '';
  if (message.includes('GROUP_SYSTEM_LOCKED')) return 'O grupo já tem rodada publicada: o sistema de emparceiramento não pode mais mudar.';
  if (message.includes('GROUP_ROUNDS_BELOW_PUBLISHED')) return message.replace(/^.*GROUP_ROUNDS_BELOW_PUBLISHED:\s*/, 'O número de rodadas não pode ficar abaixo do que já foi publicado: ');
  return message || 'Não foi possível salvar o grupo.';
}

export function useCreateGroup(tournamentId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ name, rounds_count, sort_order, pairing_system, tiebreak_order }: {
      name: string; rounds_count?: number | null; sort_order?: number;
      pairing_system?: 'swiss' | 'round_robin' | null; tiebreak_order?: string[] | null;
    }) => {
      const { data, error } = await supabase.from('pairing_groups').insert({
        tournament_id: tournamentId,
        name: name.trim(),
        rounds_count: rounds_count ?? null,
        sort_order: sort_order ?? 0,
        pairing_system: pairing_system ?? null,
        tiebreak_order: tiebreak_order ?? null,
      }).select().single();
      if (error) throw new Error(groupErrorMessage(error));
      return data;
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ['pairing-groups', tournamentId] }),
  });
}

export function useUpdateGroup(tournamentId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ id, name, rounds_count, sort_order, pairing_system, tiebreak_order }: {
      id: string; name?: string; rounds_count?: number | null; sort_order?: number;
      pairing_system?: 'swiss' | 'round_robin' | null; tiebreak_order?: string[] | null;
    }) => {
      const patch: TablesUpdate<'pairing_groups'> = {};
      if (name !== undefined) patch.name = name.trim();
      if (rounds_count !== undefined) patch.rounds_count = rounds_count;
      if (sort_order !== undefined) patch.sort_order = sort_order;
      if (pairing_system !== undefined) patch.pairing_system = pairing_system;
      if (tiebreak_order !== undefined) patch.tiebreak_order = tiebreak_order;
      const { error } = await supabase.from('pairing_groups').update(patch).eq('id', id);
      if (error) throw new Error(groupErrorMessage(error));
    },
    onSuccess: (_data, vars) => {
      qc.invalidateQueries({ queryKey: ['pairing-groups', tournamentId] });
      // Trocar o sistema apaga os rascunhos do grupo (migration 20261210120000).
      if (vars.pairing_system !== undefined) qc.invalidateQueries({ queryKey: ['group-rounds', vars.id] });
      // O banco reordena a classificação ao mudar o desempate (trigger da migration 20261210130000).
      if (vars.tiebreak_order !== undefined) qc.invalidateQueries({ queryKey: ['standings'] });
    },
  });
}

export function useDeleteGroup(tournamentId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (id: string) => {
      const { error } = await supabase.from('pairing_groups').delete().eq('id', id);
      if (error) throw error;
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['pairing-groups', tournamentId] });
      qc.invalidateQueries({ queryKey: tournamentKeys.players(tournamentId) });
    },
  });
}

export function useRequestedByes(tournamentId: string, roundNumber: number) {
  return useQuery({
    queryKey: ['requested-byes', tournamentId, roundNumber],
    enabled: !!tournamentId && roundNumber > 0,
    queryFn: async (): Promise<Set<string>> => {
      const { data, error } = await supabase
        .from('requested_byes').select('tp_id')
        .eq('tournament_id', tournamentId).eq('round_number', roundNumber);
      if (error) throw error;
      return new Set((data ?? []).map((r) => r.tp_id));
    },
  });
}

export function useToggleRequestedBye(tournamentId: string, roundNumber: number) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ tpId, requested }: { tpId: string; requested: boolean }) => {
      if (requested) {
        const { error } = await supabase.from('requested_byes')
          .insert({ tournament_id: tournamentId, tp_id: tpId, round_number: roundNumber });
        if (error) throw error;
      } else {
        const { error } = await supabase.from('requested_byes')
          .delete().eq('tp_id', tpId).eq('round_number', roundNumber);
        if (error) throw error;
      }
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ['requested-byes', tournamentId, roundNumber] }),
  });
}

export function useGenerateRound(tournamentSlug: string, tournamentId: string, groupId: string) {
  const invalidate = useInvalidate(tournamentId, groupId);
  return useMutation({
    mutationFn: async (roundNumber?: number) => {
      const res = await fetch(
        `/api/admin/tournaments/${tournamentSlug}/groups/${groupId}/rounds/generate`,
        { method: 'POST', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(roundNumber ? { roundNumber } : {}) },
      );
      const body = await res.json();
      if (!res.ok) throw new Error(body.error ?? 'Falha ao gerar rodada');
      return body as { roundId: string; roundNumber: number };
    },
    onSuccess: invalidate,
  });
}

function roundRpc(name: 'publish_round' | 'finish_round' | 'reopen_round') {
  return async (roundId: string) => {
    const { error } = await supabase.rpc(name, { p_round_id: roundId });
    if (error) throw error;
  };
}

export const roundTransitionMutationKey = (tournamentId: string) => ['round-transition', tournamentId] as const;

export function useRoundTransition(tournamentId: string, groupId: string) {
  const invalidate = useInvalidate(tournamentId, groupId);
  return useMutation({
    mutationKey: roundTransitionMutationKey(tournamentId),
    mutationFn: async ({ action, roundId }: { action: 'publish' | 'finish' | 'reopen'; roundId: string }) =>
      roundRpc(`${action}_round` as any)(roundId),
    onSuccess: (_, { action, roundId }) => {
      if (action !== 'reopen') {
        // Notify only after the RPC succeeds; delivery never delays the UI.
        void fetch(`/api/admin/rounds/${roundId}/notify`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ event: action === 'publish' ? 'published' : 'finished' }),
        }).catch(() => undefined);
      }
      invalidate();
    },
  });
}

export function useReturnRoundToDraft(tournamentId: string, groupId: string) {
  const qc = useQueryClient();
  const invalidate = useInvalidate(tournamentId, groupId);
  return useMutation({
    mutationFn: async ({ roundId, discardResults }: { roundId: string; discardResults: boolean }) => {
      const { data, error } = await supabase.rpc('return_round_to_draft', {
        p_round_id: roundId, p_discard_results: discardResults,
      });
      if (error) throw error;
      return data;
    },
    onSuccess: (_, { roundId }) => {
      invalidate();
      qc.invalidateQueries({ queryKey: ['round', roundId] });
      qc.invalidateQueries({ queryKey: ['audit-log', tournamentId] });
      qc.invalidateQueries({ queryKey: ['draft-warnings', roundId] });
      qc.invalidateQueries({ queryKey: ['pairing-history', roundId] });
    },
    // A result may have arrived while the confirmation dialog was open.
    onError: async (_, { roundId }) => {
      invalidate();
      await qc.invalidateQueries({ queryKey: tournamentKeys.pairings(roundId) });
    },
  });
}

/** Reabre uma rodada encerrada que não é a última, apagando as seguintes (exige confirmação no banco). */
export function useReopenRoundDiscardingNext(tournamentId: string, groupId: string) {
  const qc = useQueryClient();
  const invalidate = useInvalidate(tournamentId, groupId);
  return useMutation({
    mutationFn: async ({ roundId }: { roundId: string }) => {
      const { data, error } = await supabase.rpc('reopen_round_discarding_next', {
        p_round_id: roundId, p_confirm: true,
      });
      if (error) throw error;
      return data as number;
    },
    onSuccess: (_, { roundId }) => {
      invalidate();
      qc.invalidateQueries({ queryKey: ['round', roundId] });
      qc.invalidateQueries({ queryKey: ['audit-log', tournamentId] });
      qc.invalidateQueries({ queryKey: ['requested-byes', tournamentId] });
    },
  });
}

export function useDraftWarnings(tournamentSlug: string, roundId: string, enabled: boolean) {
  return useQuery({
    queryKey: ['draft-warnings', roundId],
    enabled: enabled && !!roundId,
    queryFn: async () => {
      const res = await fetch(`/api/admin/tournaments/${tournamentSlug}/rounds/${roundId}/warnings`);
      const body = await res.json();
      if (!res.ok) throw new Error(body.error ?? 'Falha ao calcular avisos');
      return body.warnings as Array<{ code: string; board?: number | null; gap?: number }>;
    },
  });
}

export function useOverridePairing(tournamentId: string, groupId: string, roundId: string) {
  const qc = useQueryClient();
  const invalidate = useInvalidate(tournamentId, groupId);
  return useMutation({
    mutationFn: async ({ moves, justification }: {
      moves: Array<{ pairing_id: string; white_tp: string; black_tp: string | null }>;
      justification: string;
    }) => {
      const { error } = await supabase.rpc('override_pairing_players', {
        p_round_id: roundId, p_moves: moves, p_justification: justification,
      });
      if (error) throw error;
    },
    onSuccess: () => {
      invalidate();
      qc.invalidateQueries({ queryKey: ['pairings', roundId] });
      qc.invalidateQueries({ queryKey: ['pairing-history', roundId] });
      qc.invalidateQueries({ queryKey: ['draft-warnings', roundId] });
    },
  });
}

export interface PairingOverrideEntry {
  id: number;
  created_at: string;
  actor_name: string | null;
  justification: string;
  moves: Array<{ board: number | null; white_name: string; black_name: string }>;
}

export function usePairingHistory(roundId: string, enabled: boolean) {
  return useQuery({
    queryKey: ['pairing-history', roundId],
    enabled: enabled && !!roundId,
    queryFn: async (): Promise<PairingOverrideEntry[]> => {
      const { data, error } = await supabase
        .from('audit_log')
        .select('id, created_at, payload')
        .eq('entity_id', roundId)
        .eq('action', 'override_pairing')
        .order('created_at', { ascending: false });
      if (error) throw error;
      return (data ?? []).map((r: any) => ({
        id: r.id,
        created_at: r.created_at,
        actor_name: r.payload?.actor_name ?? null,
        justification: r.payload?.justification ?? '',
        moves: r.payload?.moves ?? [],
      }));
    },
  });
}

/** Falha passageira: tempo esgotado no banco (57014), trava (55P03) ou rede. */
export function isTransientSaveError(error: unknown): boolean {
  const e = error as { code?: string; message?: string } | null;
  if (!e) return false;
  if (e.code === '57014' || e.code === '55P03') return true;
  return /failed to fetch|networkerror|load failed|statement timeout/i.test(e.message ?? '');
}

export function useSetResult(tournamentId: string, groupId: string, roundId: string) {
  return useResultMutation<ResultSubmission>(tournamentId, resultMutationKey(roundId), () => ({ groupId, roundId }));
}

type ResultScope = { groupId: string; roundId: string };
export type ArbiterResultSubmission = ResultSubmission & ResultScope;
export const arbiterResultMutationKey = (tournamentId: string) => ['arbiter-round-result', tournamentId] as const;

export function useSetArbiterResult(tournamentId: string) {
  return useResultMutation<ArbiterResultSubmission>(tournamentId, arbiterResultMutationKey(tournamentId), (submission) => submission);
}

function useResultMutation<T extends ResultSubmission>(
  tournamentId: string, mutationKey: readonly string[], getScope: (submission: T) => ResultScope,
) {
  const qc = useQueryClient();
  return useMutation({
    mutationKey,
    // Gravar o mesmo resultado de novo não muda nada, então dá para repetir quando o banco
    // estoura o tempo ou a rede cai. Na simulação do torneio escolar (12/2026), com dois
    // árbitros lançando rápido em 6 categorias, 3 de 24 lançamentos voltaram com 57014
    // (statement timeout de 8 s) num pico do banco compartilhado. A mesa segue "Salvando…".
    retry: (failureCount, error) => failureCount < 3 && isTransientSaveError(error),
    retryDelay: (attempt) => 1000 * 2 ** attempt,
    mutationFn: async ({ pairingId, result }: T) => {
      const { error } = await supabase.rpc('set_pairing_result', {
        p_pairing_id: pairingId, p_result: result,
      });
      if (error) throw error;
    },
    onSuccess: (_, submission) => {
      const { pairingId, result } = submission;
      const { groupId, roundId } = getScope(submission);
      // Keep the confirmed value when the pending UI overlay disappears.
      // Other in-flight boards stay in their own overlays, even during refetch.
      qc.setQueryData<RoundPairingRow[]>(tournamentKeys.pairings(roundId), (rows) => rows?.map(
        (pairing) => pairing.pairing_id === pairingId ? applyPairingResult(pairing, result) : pairing,
      ));
      // Push delivery must not hold the result button in its saving state.
      if (result !== '*') {
        void fetch(`/api/admin/rounds/${roundId}/notify`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ event: 'result', pairingId }),
        }).catch(() => undefined);
      }
      invalidateRoundQueries(qc, tournamentId, groupId);
    },
  });
}

/** Gera o rascunho da próxima rodada de um grupo (mesma rota do botão de cada grupo). */
export async function generateNextRoundForGroup(tournamentSlug: string, groupId: string) {
  const res = await fetch(`/api/admin/tournaments/${tournamentSlug}/groups/${groupId}/rounds/generate`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}',
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(body.error ?? 'Falha ao gerar a rodada');
  return body as { roundId: string; roundNumber: number };
}

/** Publica um rascunho e avisa os inscritos (o aviso nunca atrasa nem derruba a publicação). */
export async function publishRoundById(roundId: string) {
  await roundRpc('publish_round')(roundId);
  void fetch(`/api/admin/rounds/${roundId}/notify`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ event: 'published' }),
  }).catch(() => undefined);
}

/** Encerra uma rodada e avisa quem acompanha (o aviso nunca atrasa nem derruba o encerramento). */
export async function finishRoundById(roundId: string) {
  await roundRpc('finish_round')(roundId);
  void fetch(`/api/admin/rounds/${roundId}/notify`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ event: 'finished' }),
  }).catch(() => undefined);
}

/** Ausências pedidas de uma rodada em todos os grupos do torneio (para checar rascunhos desatualizados). */
export async function fetchRequestedByeIds(tournamentId: string, roundNumber: number): Promise<Set<string>> {
  const { data, error } = await supabase
    .from('requested_byes').select('tp_id')
    .eq('tournament_id', tournamentId).eq('round_number', roundNumber);
  if (error) throw error;
  return new Set((data ?? []).map((r) => r.tp_id));
}
