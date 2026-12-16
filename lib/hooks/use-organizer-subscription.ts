'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { createClient } from '@/lib/supabase/client';
import type { OrganizerSubscriptionStatus } from '@/lib/billing/organizer';

export function useOrganizerSubscription(slug: string, tournamentId: string) {
  return useQuery({
    queryKey: ['organizer-subscription', tournamentId],
    enabled: !!tournamentId,
    staleTime: 10_000,
    refetchInterval: 30_000,
    queryFn: async (): Promise<OrganizerSubscriptionStatus> => {
      const response = await fetch(`/api/admin/tournaments/${encodeURIComponent(slug)}/organizer-subscription`, { cache: 'no-store' });
      const body = await response.json();
      if (!response.ok) throw new Error(body.error ?? 'Não foi possível verificar a assinatura.');
      return body;
    },
  });
}

/** Torna o torneio Premium (RPC upgrade_tournament_to_premium): só sobe, nunca volta ao padrão. */
export function useUpgradeTournamentPremium(tournamentId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async () => {
      const { data, error } = await createClient().rpc('upgrade_tournament_to_premium', { p_tournament_id: tournamentId });
      if (error) throw new Error(error.message.includes('PREMIUM_REQUIRED')
        ? 'Este torneio só pode virar Premium com assinatura ativa do Organizador ou com o teste gratuito (cota disponível).'
        : error.message);
      return data as string;
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['organizer-subscription', tournamentId] });
      qc.invalidateQueries({ queryKey: ['trials'] });
    },
  });
}
