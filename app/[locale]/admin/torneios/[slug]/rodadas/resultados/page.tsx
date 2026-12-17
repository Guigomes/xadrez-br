'use client';

import { use } from 'react';
import { TournamentResultsPanel } from '@/components/admin/arbiter-rounds';
import { PageSpinner } from '@/components/ui/spinner';
import { useMyTournamentRole } from '@/lib/hooks/use-staff';
import { useTournament } from '@/lib/hooks/use-tournament';

export default function TournamentResultsPage({ params, searchParams }: {
  params: Promise<{ slug: string }>;
  searchParams: Promise<{ group?: string }>;
}) {
  const { slug } = use(params);
  const { group } = use(searchParams);
  const tournament = useTournament(slug);
  const role = useMyTournamentRole(tournament.data?.id ?? '');

  if (tournament.isLoading || (tournament.data && role.isLoading)) return <PageSpinner />;
  if (tournament.isError || role.isError) return <p role="alert">Não foi possível carregar o painel de resultados.</p>;
  if (tournament.data?.mode !== 'native' || (role.data !== 'organizer' && role.data !== 'arbiter')) {
    return <p>O painel de resultados não está disponível para este torneio.</p>;
  }
  return <TournamentResultsPanel key={group ?? ''} tournament={tournament.data} initialGroupId={group} isOrganizer={role.data === 'organizer'} showBack />;
}
