'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { createClient } from '@/lib/supabase/client';
import type { StaffRole } from '@/types/database';

const supabase = createClient();

export interface StaffRow {
  id: string;
  user_id: string;
  role: StaffRole;
  /** pending = convidado, ainda sem acesso; accepted = na equipe; declined = recusou. */
  status: 'pending' | 'accepted' | 'declined';
  full_name: string | null;
  email: string | null;
  /** Árbitro pode gerar e publicar rodada nova (organizador sempre pode). */
  can_publish_rounds: boolean;
  /** Árbitro pode encerrar rodada (organizador sempre pode). */
  can_finish_rounds: boolean;
}

export interface BoardArbiterRow {
  id: string;
  pairing_group_id: string;
  board_number: number;
  user_id: string;
}

export function useMyTournamentRole(tournamentId: string) {
  return useQuery({
    queryKey: ['my-role', tournamentId],
    enabled: !!tournamentId,
    queryFn: async (): Promise<'organizer' | 'arbiter' | null> => {
      const { data, error } = await supabase.rpc('get_my_tournament_role', {
        p_tournament_id: tournamentId,
      });
      if (error) throw error;
      // A RPC devolve `text`; a app restringe ao union.
      return data as 'organizer' | 'arbiter' | null;
    },
  });
}

export function useStaff(tournamentId: string) {
  return useQuery({
    queryKey: ['staff', tournamentId],
    enabled: !!tournamentId,
    queryFn: async (): Promise<StaffRow[]> => {
      const { data, error } = await supabase.rpc('get_tournament_staff', {
        p_tournament_id: tournamentId,
      });
      if (error) throw error;
      return (data ?? []) as StaffRow[];
    },
  });
}

export interface StaffCandidate {
  id: string;
  full_name: string | null;
  email: string | null;
}

/**
 * Autocomplete de candidato a membro da equipe — busca por nome OU e-mail a
 * partir do 3º caractere (mesmo padrão de usePlayerSearch). user_profiles tem
 * RLS de self-read, então a busca passa por RPC security definer gated por
 * organizador (migration 062).
 */
export function useStaffCandidates(tournamentId: string, query: string) {
  return useQuery({
    queryKey: ['staff-candidates', tournamentId, query.trim()],
    enabled: !!tournamentId && query.trim().length >= 3,
    staleTime: 60_000,
    queryFn: async (): Promise<StaffCandidate[]> => {
      const { data, error } = await supabase.rpc('search_staff_candidates', {
        p_tournament_id: tournamentId, p_query: query.trim(),
      });
      if (error) throw error;
      return data ?? [];
    },
  });
}

/**
 * Convida para a equipe (migration 20261116120000). Vai pela rota do servidor
 * e não direto na RPC porque o push do convite precisa das chaves VAPID.
 * O membro entra como pendente e só ganha acesso quando aceitar.
 */
export function useInviteStaff(tournamentId: string, slug: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ email, role, canPublishRounds = false, canFinishRounds = false }: {
      email: string; role: StaffRole; canPublishRounds?: boolean; canFinishRounds?: boolean;
    }) => {
      const res = await fetch(`/api/admin/tournaments/${encodeURIComponent(slug)}/staff`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, role, canPublishRounds, canFinishRounds }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error ?? 'Não foi possível enviar o convite.');
      return json as { ok: true; invited: boolean };
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['staff', tournamentId] });
      qc.invalidateQueries({ queryKey: ['staff-candidates', tournamentId] });
    },
  });
}

/** Muda o que um árbitro da equipe pode fazer nas rodadas (só o organizador). */
export function useSetStaffRoundPermissions(tournamentId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ staffId, canPublish, canFinish }: { staffId: string; canPublish: boolean; canFinish: boolean }) => {
      const { error } = await supabase.rpc('set_staff_round_permissions', {
        p_staff_id: staffId, p_can_publish: canPublish, p_can_finish: canFinish,
      });
      if (error) throw new Error(error.message.replace(/^[A-Z_]+:\s*/, ''));
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['staff', tournamentId] });
      qc.invalidateQueries({ queryKey: ['my-round-permissions', tournamentId] });
    },
  });
}

export interface MyRoundPermissions { canPublish: boolean; canFinish: boolean }

/**
 * O que a conta logada pode fazer nas rodadas deste torneio. Organizador, dono e Dev podem tudo;
 * árbitro depende do que o organizador marcou. A decisão final é do banco (can_manage_rounds):
 * isto só esconde o que daria erro.
 */
export function useMyRoundPermissions(tournamentId: string) {
  return useQuery({
    queryKey: ['my-round-permissions', tournamentId],
    enabled: !!tournamentId,
    staleTime: 60_000,
    queryFn: async (): Promise<MyRoundPermissions> => {
      const { data, error } = await supabase.rpc('get_my_round_permissions', { p_tournament_id: tournamentId });
      if (error) throw error;
      const row = Array.isArray(data) ? data[0] : data;
      return { canPublish: !!row?.can_publish, canFinish: !!row?.can_finish };
    },
  });
}

export function useRemoveStaff(tournamentId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (staffId: string) => {
      const { error } = await supabase.rpc('remove_staff', { p_staff_id: staffId });
      if (error) throw error;
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['staff', tournamentId] });
      qc.invalidateQueries({ queryKey: ['board-arbiters'] });
    },
  });
}

export function boardArbitersOptions(groupId: string) {
  return {
    queryKey: ['board-arbiters', groupId],
    enabled: !!groupId,
    queryFn: async (): Promise<BoardArbiterRow[]> => {
      const { data, error } = await supabase
        .from('board_arbiters')
        .select('id, pairing_group_id, board_number, user_id')
        .eq('pairing_group_id', groupId);
      if (error) throw error;
      return data ?? [];
    },
  };
}

export function useBoardArbiters(groupId: string) {
  return useQuery(boardArbitersOptions(groupId));
}

async function changeBoardArbiter(groupId: string, boardNumber: number, userId: string | null) {
  const args = { p_group_id: groupId, p_board_number: boardNumber };
  const { error } = userId === null
    ? await supabase.rpc('unassign_board_arbiter', args)
    : await supabase.rpc('assign_board_arbiter', { ...args, p_user_id: userId });
  if (error) throw error;
}

export function useChangeBoardArbiter() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ groupId, boardNumber, userId }: { groupId: string; boardNumber: number; userId: string | null }) =>
      changeBoardArbiter(groupId, boardNumber, userId),
    onSuccess: (_, { groupId }) => qc.invalidateQueries({ queryKey: ['board-arbiters', groupId] }),
  });
}

export function useAssignBoard(groupId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ boardNumber, userId }: { boardNumber: number; userId: string }) => changeBoardArbiter(groupId, boardNumber, userId),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['board-arbiters', groupId] }),
  });
}

export function useUnassignBoard(groupId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (boardNumber: number) => changeBoardArbiter(groupId, boardNumber, null),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['board-arbiters', groupId] }),
  });
}

export interface StaffInvite {
  id: string;
  tournament_id: string;
  tournament_name: string;
  tournament_slug: string;
  role: StaffRole;
  invited_by_name: string | null;
  created_at: string;
}

/** Convites de equipe pendentes da conta logada. */
export function useMyStaffInvites(enabled = true) {
  return useQuery({
    queryKey: ['my-staff-invites'],
    enabled,
    // Roda em toda página (selo do header): sem refetch a cada navegação.
    staleTime: 60_000,
    queryFn: async (): Promise<StaffInvite[]> => {
      const { data, error } = await supabase.rpc('get_my_staff_invites');
      if (error) throw error;
      return (data ?? []) as StaffInvite[];
    },
  });
}

export function useRespondStaffInvite() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ staffId, accept }: { staffId: string; accept: boolean }) => {
      const { error } = await supabase.rpc('respond_staff_invite', {
        p_staff_id: staffId, p_accept: accept,
      });
      if (error) throw error;
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['my-staff-invites'] });
      qc.invalidateQueries({ queryKey: ['my-role'] });
    },
  });
}
