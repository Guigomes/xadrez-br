'use client';

import { useState } from 'react';
import { Link, useRouter } from '@/i18n/navigation';
import { Button } from '@/components/ui/button';
import { Modal } from '@/components/ui/modal';
import { useGenerateRound, useGroups } from '@/lib/hooks/use-native-rounds';
import { useMyTournamentRole } from '@/lib/hooks/use-staff';
import { useTournament, useTournamentRounds } from '@/lib/hooks/use-tournament';
import { groupRounds, groupSystem } from '@/lib/pairing/group-system';
import { nextRoundAction, roundPreparationHref } from '@/lib/utils/round-navigation';

export function RoundFinishNotice({ slug, tournamentId, roundId, selectedGroupId }: {
  slug: string; tournamentId: string; roundId: string; selectedGroupId?: string;
}) {
  const router = useRouter();
  const { data: tournament } = useTournament(slug);
  const { data: rounds } = useTournamentRounds(tournamentId);
  const { data: groups } = useGroups(tournamentId);
  const { data: role } = useMyTournamentRole(tournamentId);
  const closed = rounds?.find((round) => round.id === roundId && round.status === 'finished');
  const groupId = closed?.pairing_group_id ?? '';
  const generate = useGenerateRound(slug, tournamentId, groupId);
  const [celebrationClosed, setCelebrationClosed] = useState(false);

  if (!closed || tournament?.mode !== 'native' || (selectedGroupId && selectedGroupId !== groupId)) return null;
  const groupRoundsList = (rounds ?? []).filter((round) => round.pairing_group_id === closed.pairing_group_id);
  // Um link antigo não deve anunciar como nova a classificação de uma rodada já superada.
  if (groupRoundsList.some((round) => round.round_number > closed.round_number && round.status !== 'draft')) return null;

  const group = groups?.find((group) => group.id === groupId);
  const finished = tournament.status === 'finished';
  const action = role === 'organizer' && group
    ? nextRoundAction(groupRoundsList, closed, groupRounds(group, tournament), tournament.status)
    : null;
  const next = closed.round_number + 1;

  const reportHref = `/admin/torneios/${slug}/relatorio`;
  return (
    <>
    {finished && role === 'organizer' && !celebrationClosed && (
      <Modal title="Torneio encerrado!" brandHeader={{ label: 'Parabéns', icon: '🏆' }} onClose={() => setCelebrationClosed(true)} describedBy="tournament-finished-detail">
        <div id="tournament-finished-detail" className="space-y-3 text-sm text-gray-700 dark:text-gray-300">
          <p className="text-base font-semibold text-gray-900 dark:text-gray-100">Seu torneio foi concluído com sucesso. Parabéns pela organização!</p>
          <p>A classificação final já está publicada. No <strong>Relatório</strong> você encontra o resumo do torneio e o arquivo TRF para enviar à CBX.</p>
        </div>
        <div className="mt-5 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <Button type="button" variant="secondary" className="min-h-11" onClick={() => setCelebrationClosed(true)}>Ver classificação final</Button>
          <a href={`/torneios/${slug}/painel?exibir=podio`} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-11 items-center justify-center rounded-lg border border-brand-300 px-4 text-sm font-semibold text-brand-700 hover:bg-brand-50 dark:border-brand-700 dark:text-brand-300 dark:hover:bg-brand-950">
            Apresentar pódio na TV
          </a>
          <Link href={reportHref} className="inline-flex min-h-11 items-center justify-center rounded-lg bg-brand-600 px-4 text-sm font-semibold text-white hover:bg-brand-700">
            Abrir o Relatório
          </Link>
        </div>
      </Modal>
    )}
    <section aria-labelledby="round-finish-heading" className="mb-5 rounded-xl border border-brand-200 bg-brand-50 p-4 dark:border-brand-800 dark:bg-brand-950/40 sm:p-5">
      <div role="status">
        <h2 id="round-finish-heading" className="font-semibold text-gray-900 dark:text-gray-100">Rodada {closed.round_number} encerrada</h2>
        <p className="mt-1 text-sm text-gray-700 dark:text-gray-300">
          {finished ? <>O torneio terminou. Veja abaixo a classificação final. O arquivo TRF para a CBX está no <Link href={reportHref} className="font-semibold underline">Relatório</Link>.</>
            : group && groups && groups.length > 1 ? `A classificação de ${group.name} foi atualizada.`
            : 'A classificação foi atualizada.'}
        </p>
      </div>
      {action && (
        <div className="mt-3 flex flex-wrap gap-2">
          {action === 'generate' ? (
            <Button type="button" className="min-h-11" loading={generate.isPending || generate.isSuccess} onClick={() => {
              generate.mutate(next, { onSuccess: ({ roundNumber }) => router.push(roundPreparationHref(slug, groupId, roundNumber)) });
            }}>
              Gerar próxima rodada
            </Button>
          ) : (
            <Link href={roundPreparationHref(slug, groupId, next)} className="inline-flex min-h-11 items-center rounded-lg bg-brand-600 px-4 text-sm font-semibold text-white hover:bg-brand-700">
              Abrir rascunho da próxima rodada
            </Link>
          )}
          {groupSystem(group, tournament) === 'swiss' && (
            <Link href={roundPreparationHref(slug, groupId, next, true)} prefetch={false} className="inline-flex min-h-11 items-center rounded-lg border border-brand-300 bg-white px-4 text-sm font-semibold text-brand-700 hover:bg-brand-100 dark:border-brand-700 dark:bg-gray-900 dark:text-brand-300 dark:hover:bg-brand-950">
              Marcar ausências
            </Link>
          )}
        </div>
      )}
      {generate.isError && <p role="alert" className="mt-3 text-sm text-red-600 dark:text-red-400">{generate.error.message}</p>}
    </section>
    </>
  );
}
