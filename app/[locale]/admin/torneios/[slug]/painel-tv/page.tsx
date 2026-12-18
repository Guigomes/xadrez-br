'use client';

import { use } from 'react';
import { TvSettingsForm } from '@/components/admin/tv-settings-form';
import { PageSpinner } from '@/components/ui/spinner';
import { useMyTournamentRole } from '@/lib/hooks/use-staff';
import { useTournament } from '@/lib/hooks/use-tournament';

/** "Configurar o painel" da TV: só para quem organiza (a gravação segue o update do torneio). */
export default function TvSettingsPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = use(params);
  const tournament = useTournament(slug);
  const role = useMyTournamentRole(tournament.data?.id ?? '');

  if (tournament.isLoading || (tournament.data && role.isLoading)) return <PageSpinner />;
  if (tournament.isError || role.isError) return <p role="alert">Não foi possível carregar a configuração do painel.</p>;
  if (!tournament.data) return <p>Torneio não encontrado.</p>;
  if (role.data !== 'organizer') return <p>Só a organização do torneio configura o Painel para TV.</p>;
  return <div className="mx-auto max-w-3xl"><TvSettingsForm tournament={tournament.data} /></div>;
}
