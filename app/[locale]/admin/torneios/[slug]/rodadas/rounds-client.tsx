'use client';

import { Suspense } from 'react';
import { useTournament } from '@/lib/hooks/use-tournament';
import { useMyRoundPermissions, useMyTournamentRole } from '@/lib/hooks/use-staff';
import { PageSpinner } from '@/components/ui/spinner';
import { TournamentResultsPanel } from '@/components/admin/arbiter-rounds';
import { NativeRounds } from '@/components/admin/native-rounds';
import { RoundsList } from '@/components/tournament/rounds-list';
import type { Tournament } from '@/types/database';

export function AdminRoundsClient({ slug, nativeTournamentId, initialGroupId }: { slug: string; nativeTournamentId?: string; initialGroupId?: string }) {
  const { data: tournament, isLoading } = useTournament(slug);
  const role = useMyTournamentRole(nativeTournamentId ?? (tournament?.mode === 'native' ? tournament.id : ''));

  if (isLoading) return <PageSpinner />;
  if (!tournament) return <p>Torneio não encontrado.</p>;

  // Torneio nativo: fluxo de pareamento próprio (F4) no lugar das importações.
  if (tournament.mode === 'native') {
    if (role.isLoading) return <PageSpinner />;
    if (role.isError) {
      return <p role="alert" className="mt-4 text-sm text-red-600 dark:text-red-400">Não foi possível verificar seu papel no torneio. Atualize a página para tentar novamente.</p>;
    }
    if (role.data === 'arbiter') return <ArbiterRounds tournament={tournament} initialGroupId={initialGroupId} />;
    return <ManageRounds tournament={tournament} />;
  }

  // Torneio importado sem rodada em andamento (nenhuma publicada ainda, ou
  // torneio encerrado): mesma lista que o público vê. Com rodada atual, page.tsx
  // já redirecionou direto pra ela, igual ao público.
  return (
    <div className="max-w-3xl">
      <RoundsList slug={slug} basePath={`/admin/torneios/${slug}/rodadas`} />
    </div>
  );
}

/**
 * Árbitro: sem a permissão de publicar rodada nova, a aba é o painel de resultados (Só minhas
 * mesas). Com ela, vê a mesma gestão do organizador para gerar e publicar; NativeRounds já
 * esconde o que o banco recusaria e tem o atalho para o painel de resultados.
 */
function ArbiterRounds({ tournament, initialGroupId }: { tournament: Tournament; initialGroupId?: string }) {
  const { data: perms, isLoading } = useMyRoundPermissions(tournament.id);
  if (isLoading) return <PageSpinner />;
  if (perms?.canPublish) return <ManageRounds tournament={tournament} />;
  return <TournamentResultsPanel key={initialGroupId ?? ''} tournament={tournament} initialGroupId={initialGroupId} />;
}

function ManageRounds({ tournament }: { tournament: Tournament }) {
  return (
    <div className="max-w-3xl">
      <p className="text-sm text-gray-500 dark:text-gray-400 mb-4">Rodadas e pareamento</p>
      {/* Suspense obrigatório: NativeRounds lê ?round= via useSearchParams
          (pra reabrir o card certo ao voltar do painel de resultados), e sem
          a fronteira o build de produção recusa a página. */}
      <Suspense fallback={<PageSpinner />}>
        <NativeRounds tournament={tournament} />
      </Suspense>
    </div>
  );
}
