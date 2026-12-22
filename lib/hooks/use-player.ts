'use client';

import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { createClient } from '@/lib/supabase/client';
import { tournamentKeys } from './use-tournament';
import { teamKeys } from './use-teams';
import type { Player, PlayerFormValues } from '@/types/database';

const supabase = createClient();

export const playerKeys = {
  all:    ['players'] as const,
  lists:  () => [...playerKeys.all, 'list'] as const,
  search: (q: string) => [...playerKeys.lists(), q] as const,
  detail: (id: string) => [...playerKeys.all, id] as const,
  tournaments: (id: string) => [...playerKeys.all, id, 'tournaments'] as const,
};

export type PlayerSearchResult = Pick<Player, 'id' | 'full_name' | 'state' | 'rating_std' | 'cbx_id' | 'fide_id' | 'title'>;

export type ParticipantNameMatch = Pick<Player,
  'id' | 'full_name' | 'birth_year' | 'sex' | 'state' | 'city' | 'fide_id' | 'cbx_id' | 'federation' | 'rating_std'>;

export function useParticipantNameSearch(query: string, cbxId?: string) {
  const words = query.replace(/[%_*,()\\]/g, ' ').trim().split(/\s+/).filter(Boolean);
  return useQuery({
    queryKey: [...playerKeys.lists(), 'participant-name', words, cbxId],
    queryFn: async ({ signal }): Promise<ParticipantNameMatch[]> => {
      let req = supabase.from('players')
        .select('id, full_name, birth_year, sex, state, city, fide_id, cbx_id, federation, rating_std')
        .eq('is_test', false);
      if (cbxId) req = req.eq('cbx_id', cbxId);
      for (const word of words) req = req.ilike('full_name', `%${word}%`);
      const { data, error } = await req.order('full_name').order('id').limit(6).abortSignal(signal);
      if (error) throw error;
      return (data ?? []) as ParticipantNameMatch[];
    },
    staleTime: 60_000,
    enabled: words.join('').length >= 3,
  });
}

export function usePlayerSearch(query: string) {
  return useQuery({
    queryKey: playerKeys.search(query),
    queryFn: async (): Promise<PlayerSearchResult[]> => {
      if (!query.trim()) return [];
      // Só as colunas que o card de resultado da busca mostra.
      const q = query.trim();
      let req = supabase.from('players').select('id, full_name, state, rating_std, cbx_id, fide_id, title').eq('is_test', false);
      if (/^\d{2,}$/.test(q)) {
        // número: ID CBX ou FIDE
        req = req.or(`cbx_id.eq.${q},fide_id.eq.${q}`);
      } else {
        // várias palavras, em qualquer ordem ("silva miguel" acha "Miguel Oliveira Silva")
        for (const word of q.split(/\s+/).filter((w) => w.length >= 2)) req = req.ilike('full_name', `%${word.replace(/[%_,()]/g, ' ')}%`);
      }
      const { data, error } = await req.order('full_name').limit(30);
      if (error) throw error;
      return (data ?? []) as PlayerSearchResult[];
    },
    staleTime: 60_000,
    enabled: query.trim().length >= 2,
  });
}

export function usePlayer(playerId: string) {
  return useQuery({
    queryKey: playerKeys.detail(playerId),
    queryFn: async (): Promise<Player | null> => {
      const { data, error } = await supabase
        .from('players')
        .select('*')
        .eq('id', playerId)
        .single();
      if (error) throw error;
      return data as Player | null;
    },
    staleTime: 300_000,
  });
}

/** Versão da foto do perfil público, ou null quando a conta vinculada não autorizou (RLS só devolve as autorizadas). */
export function usePlayerProfilePhoto(playerId: string) {
  return useQuery({
    queryKey: ['player-profile-photo', playerId],
    queryFn: async (): Promise<string | null> => {
      const { data, error } = await supabase.from('player_photo_permissions')
        .select('photo_updated_at').eq('player_id', playerId).maybeSingle();
      if (error) throw error;
      return data?.photo_updated_at ?? null;
    },
    staleTime: 300_000,
  });
}

export function usePlayerTournaments(playerId: string) {
  return useQuery({
    queryKey: playerKeys.tournaments(playerId),
    queryFn: async () => {
      const { data, error } = await supabase
        .from('tournament_players')
        .select(`
          *,
          tournament:tournaments(id, slug, name, status, start_date, end_date, registration_end_date, registration_closes_by_date, city, state)
        `)
        .eq('player_id', playerId)
        .order('created_at', { ascending: false });
      if (error) throw error;
      return data ?? [];
    },
    staleTime: 60_000,
  });
}

/**
 * Cadastra um enxadrista — ou reaproveita, se o ID CBX informado já existir.
 * O ID CBX é a chave de deduplicação: sem essa checagem, cadastrar o mesmo
 * enxadrista em dois torneios criaria dois registros de players duplicados
 * (players/page.tsx não pede mais pra buscar por nome antes de cadastrar).
 */
export function useCreatePlayer() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (values: PlayerFormValues) => {
      const cbxId = values.cbx_id?.trim();
      if (cbxId) {
        const { data: existing, error: findError } = await supabase
          .from('players').select('*').eq('cbx_id', cbxId).eq('is_test', false)
          .order('updated_at', { ascending: false }).limit(1).maybeSingle(); // mesmo critério de /api/players/cbx-lookup
        if (findError) throw findError;
        if (existing) return existing;
      }
      const { data, error } = await supabase
        .from('players')
        .insert(values)
        .select()
        .single();
      if (error) throw error;
      return data;
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: playerKeys.lists() }),
  });
}

/** Id do enxadrista que já usa esse ID CBX (mesmo critério de /api/players/cbx-lookup), se houver. */
export async function findPlayerIdByCbx(cbxId: string): Promise<string | null> {
  const { data, error } = await supabase
    .from('players').select('id').eq('cbx_id', cbxId).eq('is_test', false)
    .order('updated_at', { ascending: false }).limit(1).maybeSingle();
  if (error) throw error;
  return data?.id ?? null;
}

/** Edita os dados cadastrais de um enxadrista já existente (nome, nascimento, IDs...). */
export function useUpdatePlayer(tournamentId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ id, patch }: { id: string; patch: Partial<PlayerFormValues> }) => {
      const { data, error } = await supabase
        .from('players')
        .update(patch)
        .eq('id', id)
        .select()
        .single();
      if (error) throw error;
      return data;
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: tournamentKeys.players(tournamentId) });
      // O nome automático da dupla acompanha o do enxadrista (gatilho players_sync_team_name).
      qc.invalidateQueries({ queryKey: teamKeys.teams(tournamentId) });
    },
  });
}

export interface CbxRatingResult {
  ratingStd: number | null;
  ratingRpd: number | null;
  ratingBlz: number | null;
  checkedAt: string;
  fromCache: boolean;
  playerName: string | null;
}

/**
 * Consulta o rating do enxadrista na CBX pelo ID CBX cadastrado — a rota faz o
 * scraping e o cache de 30 dias (app/api/admin/players/[playerId]/cbx-rating).
 * `tournamentId` só serve pra saber qual lista de participantes invalidar
 * depois — use-player.ts não tem esse contexto sozinho.
 */
export function useSyncCbxRating(tournamentId: string, { refetchOnSuccess = true } = {}) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (playerId: string): Promise<CbxRatingResult> => {
      const res = await fetch(`/api/admin/players/${playerId}/cbx-rating`, { method: 'POST' });
      const body = await res.json();
      if (!res.ok) throw new Error(body.error ?? 'Falha ao consultar rating na CBX');
      return body as CbxRatingResult;
    },
    onSuccess: refetchOnSuccess ? () => qc.invalidateQueries({ queryKey: tournamentKeys.players(tournamentId) }) : undefined,
  });
}

export interface CbxRefreshResult {
  ratingStd: number | null;
  ratingRpd: number | null;
  ratingBlz: number | null;
  checkedAt: string | null;
  /** true quando a CBX foi consultada há pouco e o site devolveu o que já tinha. */
  fromCache: boolean;
  retryInMinutes?: number;
}

/** Atualiza os ratings do perfil direto na CBX (POST /api/players/[id]/cbx-refresh, com intervalo mínimo de 1 h). */
export function useRefreshCbxRatings(playerId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (): Promise<CbxRefreshResult> => {
      const res = await fetch(`/api/players/${playerId}/cbx-refresh`, { method: 'POST' });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(body.error ?? 'Não foi possível atualizar na CBX.');
      return body as CbxRefreshResult;
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: playerKeys.detail(playerId) }),
  });
}
