'use client';

import { useState } from 'react';
import { useMutationState, useQueries } from '@tanstack/react-query';
import { Link, useRouter } from '@/i18n/navigation';
import { useUser } from '@/lib/hooks/use-auth';
import {
  arbiterResultMutationKey, roundTransitionMutationKey, useGroups, useRoundTransition, useSetArbiterResult, type ArbiterResultSubmission,
} from '@/lib/hooks/use-native-rounds';
import { boardArbitersOptions, useChangeBoardArbiter, useMyRoundPermissions, useStaff } from '@/lib/hooks/use-staff';
import { roundPairingsOptions, useTournamentRounds } from '@/lib/hooks/use-tournament';
import { compareGroupNames } from '@/lib/utils/chess';
import { ongoingResultPairingIds, previewRoundResults } from '@/lib/utils/round-results';
import { afterRoundFinishHref } from '@/lib/utils/round-navigation';
import { pendingRoundResultsError } from '@/lib/utils/rounds';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { EmptyState } from '@/components/ui/empty-state';
import { PageSpinner } from '@/components/ui/spinner';
import { Switch } from '@/components/ui/switch';
import { ResultBoardCard, useBoardResultSubmit, useWarnWhileSaving } from './result-board-card';
import type { Round, Tournament } from '@/types/database';

/** Lista de resultados do torneio, mesmo com grupos em rodadas diferentes. */
export function TournamentResultsPanel({ tournament, initialGroupId = '', isOrganizer = false, showBack = false }: {
  tournament: Tournament; initialGroupId?: string; isOrganizer?: boolean; showBack?: boolean;
}) {
  const router = useRouter();
  const { user, loading: loadingUser } = useUser();
  const groupsQuery = useGroups(tournament.id);
  const roundsQuery = useTournamentRounds(tournament.id);
  const { data: staff } = useStaff(tournament.id);
  const setResult = useSetArbiterResult(tournament.id);
  const changeAssignment = useChangeBoardArbiter();
  const [filter, setFilter] = useState<'mine' | 'all'>(isOrganizer ? 'all' : 'mine');
  const [onlyPending, setOnlyPending] = useState(false);
  const [groupFilter, setGroupFilter] = useState(initialGroupId);

  const groups = groupsQuery.data ?? [];
  const selectedGroupId = groups.some(({ id }) => id === groupFilter) ? groupFilter : '';
  const activeByGroup = new Map<string, Round>();
  for (const round of roundsQuery.data ?? []) {
    if (round.status !== 'ongoing' || !round.pairing_group_id) continue;
    const previous = activeByGroup.get(round.pairing_group_id);
    if (!previous || round.round_number > previous.round_number) activeByGroup.set(round.pairing_group_id, round);
  }
  const active = groups.flatMap((group) => {
    const round = activeByGroup.get(group.id);
    return round && (!selectedGroupId || selectedGroupId === group.id) ? [{ group, round }] : [];
  });
  const pairings = useQueries({ queries: active.map(({ round }) => roundPairingsOptions(round.id)) });
  const assignments = useQueries({ queries: active.map(({ group }) => boardArbitersOptions(group.id)) });
  const pending = useMutationState({
    filters: { mutationKey: arbiterResultMutationKey(tournament.id), exact: true, status: 'pending' },
    select: (mutation) => mutation.state.variables as ArbiterResultSubmission,
  });
  const transitioningRounds = new Set(useMutationState({
    filters: { mutationKey: roundTransitionMutationKey(tournament.id), exact: true, status: 'pending' },
    select: (mutation) => (mutation.state.variables as { roundId: string }).roundId,
  }));
  useWarnWhileSaving(pending.length > 0);

  const savingIds = new Set(pending.map(({ pairingId }) => pairingId));
  const sections = active.map(({ group, round }, i) => {
    const pendingHere = pending.filter(({ roundId }) => roundId === round.id);
    const byBoard = new Map(assignments[i].data?.map(({ board_number, user_id }) => [board_number, user_id]));
    const confirmed = pairings[i].data ?? [];
    const games = previewRoundResults(confirmed, pendingHere).filter((game) => !game.is_bye);
    return { group, round, byBoard, games, pendingIds: ongoingResultPairingIds(confirmed, pendingHere), saving: pendingHere.length > 0 };
  });
  const scopedBoards = sections.flatMap(({ group, round, byBoard, games, pendingIds }) => games.map((game) => ({
    game, group, round, pending: pendingIds.has(game.pairing_id),
    assignedTo: game.board_number == null ? undefined : byBoard.get(game.board_number),
  }))).filter(({ assignedTo }) => filter === 'all' || (!!user && assignedTo === user.id))
    .sort((a, b) => (a.game.board_number ?? Infinity) - (b.game.board_number ?? Infinity)
      || compareGroupNames(a.group.name, b.group.name));
  const pendingCount = scopedBoards.filter(({ pending }) => pending).length;
  const boards = onlyPending ? scopedBoards.filter(({ pending }) => pending) : scopedBoards;
  const boardById = new Map(boards.map((board) => [board.game.pairing_id, board]));
  const { submit, submitting, boardRefs, boardErrors } = useBoardResultSubmit(boards.map(({ game }) => game), async (submission) => {
    const board = boardById.get(submission.pairingId);
    if (board) await setResult.mutateAsync({ ...submission, groupId: board.group.id, roundId: board.round.id });
  });

  if (loadingUser || groupsQuery.isLoading || roundsQuery.isLoading) return <PageSpinner />;
  if (groupsQuery.isError || roundsQuery.isError) {
    return <p role="alert" className="mt-4 text-sm text-red-600 dark:text-red-400">Não foi possível carregar as rodadas. Atualize a página para tentar novamente.</p>;
  }

  const loadingBoards = [...pairings, ...assignments].some(({ isPending }) => isPending);
  const boardsError = [...pairings, ...assignments].some(({ isError }) => isError);
  const history = (roundsQuery.data ?? []).filter((round) => round.status === 'finished'
    && (!selectedGroupId || round.pairing_group_id === selectedGroupId))
    .sort((a, b) => b.round_number - a.round_number);
  const groupNames = new Map(groups.map(({ id, name }) => [id, name]));
  const staffNames = new Map(staff?.filter(({ status }) => status === 'accepted').map((member) => [member.user_id, member.full_name || member.email]));
  const acceptedStaff = staff?.filter(({ status }) => status === 'accepted');
  const staffName = (id: string) => staffNames.get(id) ?? (id === tournament.created_by ? 'Organizador' : 'Árbitro');

  return (
    <div className="mx-auto max-w-lg pb-10">
      <header className="sticky top-0 z-10 mb-4 space-y-3 border-b border-gray-200 bg-gray-50 py-3 dark:border-gray-800 dark:bg-gray-950">
        <div>
          {showBack && <Link href={`/admin/torneios/${tournament.slug}/rodadas`}
            className="mb-1 inline-flex min-h-11 items-center text-sm font-medium text-brand-700 hover:underline dark:text-brand-300">← Rodadas</Link>}
          <h1 className="font-bold text-gray-900 dark:text-gray-100">Lançar resultados</h1>
          <p className="text-sm text-gray-500 dark:text-gray-400">Mesas das rodadas em andamento, por número.</p>
        </div>
        <div role="group" aria-label="Filtrar mesas" className="grid grid-cols-2 gap-2">
          <Button type="button" variant={filter === 'mine' ? 'primary' : 'secondary'} aria-pressed={filter === 'mine'} className="min-h-11" onClick={() => setFilter('mine')}>
            Só minhas mesas
          </Button>
          <Button type="button" variant={filter === 'all' ? 'primary' : 'secondary'} aria-pressed={filter === 'all'} className="min-h-11" onClick={() => setFilter('all')}>
            Todas as mesas
          </Button>
        </div>
        {groups.length > 1 && (
          <label className="flex items-center gap-2 text-sm font-semibold text-gray-700 dark:text-gray-200">
            Grupo
            <select value={selectedGroupId} onChange={(event) => setGroupFilter(event.target.value)} className="min-h-11 min-w-0 flex-1 rounded-lg border border-gray-300 bg-white px-3 font-normal dark:border-gray-700 dark:bg-gray-900">
              <option value="">Todos os grupos</option>
              {groups.map(({ id, name }) => <option key={id} value={id}>{name}</option>)}
            </select>
          </label>
        )}
        <Switch checked={onlyPending} onChange={setOnlyPending} label={`Só pendentes (${pendingCount})`} />
      </header>

      {loadingBoards ? <PageSpinner /> : boardsError ? (
        <p role="alert" className="text-sm text-red-600 dark:text-red-400">Não foi possível carregar as mesas. Atualize a página para tentar novamente.</p>
      ) : active.length === 0 ? (
        tournament.status === 'finished'
          ? <EmptyState icon="🏁" title="Torneio encerrado" description="Consulte os resultados em Rodadas encerradas." />
          : <EmptyState icon="⏳" title="Nenhuma rodada em andamento" description="As mesas aparecem aqui quando uma rodada é publicada." />
      ) : (
        <>
          {boards.length === 0 && (onlyPending && scopedBoards.length > 0 ? (
            <EmptyState icon="✓" title="Nenhuma mesa pendente" description="Todos os resultados deste filtro foram lançados." />
          ) : filter === 'mine' ? (
            <EmptyState icon="♟" title="Nenhuma mesa atribuída a você" description="Veja todas as mesas para acompanhar os resultados ou assumir uma mesa livre." action={
              <Button type="button" variant="secondary" onClick={() => setFilter('all')}>Ver todas as mesas</Button>
            } />
          ) : <EmptyState icon="♟" title="Nenhuma mesa para lançar" />)}
          {changeAssignment.isError && <p role="alert" className="mb-3 text-sm text-red-600 dark:text-red-400">Não foi possível alterar a atribuição dessa mesa.</p>}
          <section aria-label="Mesas em andamento" className="space-y-3">
            {boards.map(({ game, group, round, assignedTo }) => {
              const isMine = !!user && assignedTo === user.id;
              const locked = !!assignedTo && !isMine && !isOrganizer;
              const boardGroupName = groups.length > 1 && tournament.board_numbering !== 'continuous' ? group.name : null;
              const changeArbiter = (userId: string | null) => {
                if (game.board_number != null) changeAssignment.mutate({ groupId: group.id, boardNumber: game.board_number, userId });
              };
              return (
                <ResultBoardCard
                  key={game.pairing_id} pairing={game} boardGroupName={boardGroupName}
                  roundLabel={groups.length > 1 && !boardGroupName ? `${group.name} · Rodada ${round.round_number}` : `Rodada ${round.round_number}`}
                  saving={savingIds.has(game.pairing_id)} busy={transitioningRounds.has(round.id)} canEnter={!locked} locked={locked}
                  assignedTo={assignedTo} isMine={isMine} isOrganizer={isOrganizer} canAssignSelf={!!user}
                  selfUserId={user?.id} staff={acceptedStaff} staffName={staffName} assignBusy={changeAssignment.isPending}
                  onSubmit={(result) => { void submit(game, result, () => !onlyPending); }} onAssign={changeArbiter} onUnassign={() => changeArbiter(null)}
                  error={boardErrors[game.pairing_id]} cardRef={(el) => { boardRefs.current[game.pairing_id] = el; }}
                />
              );
            })}
          </section>
          <div className="mt-6 space-y-2">
            <h2 className="font-semibold text-gray-900 dark:text-gray-100">Progresso das rodadas</h2>
            {sections.map(({ group, round, games, saving }) => (
              <ArbiterRoundProgress key={round.id} tournamentId={tournament.id} groupId={group.id} groupName={group.name}
                round={round} total={games.length} done={games.filter(({ result }) => result !== '*').length}
                saving={saving} hasUnconfirmedResult={() => games.some(({ pairing_id }) => submitting.current.has(pairing_id))}
                onFinished={isOrganizer ? () => router.push(afterRoundFinishHref(tournament.slug, group.id, round.id)) : undefined} />
            ))}
          </div>
        </>
      )}

      {history.length > 0 && (
        <details className="card mt-6 p-4">
          <summary className="cursor-pointer font-semibold">Rodadas encerradas</summary>
          <ul className="mt-2 divide-y divide-gray-200 dark:divide-gray-800">
            {history.map((round) => (
              <li key={round.id}>
                <Link href={`/admin/torneios/${tournament.slug}/rodadas/${round.id}/resultados`} className="flex min-h-11 items-center text-sm font-medium text-brand-700 hover:underline dark:text-brand-400">
                  Rodada {round.round_number}{round.pairing_group_id ? ` · ${groupNames.get(round.pairing_group_id) ?? 'Grupo'}` : ''}
                </Link>
              </li>
            ))}
          </ul>
        </details>
      )}
    </div>
  );
}

function ArbiterRoundProgress({ tournamentId, groupId, groupName, round, total, done, saving, hasUnconfirmedResult, onFinished }: {
  tournamentId: string; groupId: string; groupName: string; round: Round; total: number; done: number; saving: boolean;
  hasUnconfirmedResult: () => boolean; onFinished?: () => void;
}) {
  const transition = useRoundTransition(tournamentId, groupId);
  const { data: perms } = useMyRoundPermissions(tournamentId);
  const allDone = total > 0 && total === done;
  // Árbitro sem a permissão de encerrar só acompanha o andamento; o organizador encerra.
  if (perms?.canFinish === false) {
    return (
      <section aria-label={`${groupName}, rodada ${round.round_number}`} className="card p-3">
        <div className="flex items-center justify-between gap-2 text-sm font-semibold">
          <span>{groupName} · Rodada {round.round_number}</span>
          <Badge>{done}/{total}</Badge>
        </div>
        <p role="status" className="mt-2 text-xs text-gray-500 dark:text-gray-400">
          {allDone ? 'Todos os resultados foram lançados. O organizador encerra a rodada.' : 'O organizador encerra a rodada quando todos os resultados estiverem lançados.'}
        </p>
      </section>
    );
  }
  return (
    <section aria-label={`${groupName}, rodada ${round.round_number}`} className="card p-3">
      <div className="mb-2 flex items-center justify-between gap-2 text-sm font-semibold">
        <span>{groupName} · Rodada {round.round_number}</span>
        <Badge>{done}/{total}</Badge>
      </div>
      <Button type="button" className="min-h-11 w-full" variant={allDone ? 'primary' : 'secondary'}
        disabled={!allDone || saving} loading={transition.isPending} onClick={async () => {
          if (hasUnconfirmedResult()) return;
          // mutateAsync, não mutate com onSuccess: encerrar tira a rodada de "em andamento" e este
          // cartão sai da tela quando a lista recarrega. O onSuccess do mutate não roda num
          // componente desmontado e o organizador ficava no painel em vez de ir à classificação.
          try {
            await transition.mutateAsync({ action: 'finish', roundId: round.id });
          } catch {
            return; // o erro aparece abaixo do botão (transition.isError)
          }
          onFinished?.();
        }}>
        {saving ? 'Salvando…' : allDone ? `Encerrar rodada ${round.round_number} do ${groupName}` : `Faltam ${total - done} para encerrar o ${groupName}`}
      </Button>
      {transition.isError && <p role="alert" className="mt-2 text-sm text-red-600 dark:text-red-400">
        {pendingRoundResultsError(transition.error.message) ?? 'Não foi possível encerrar a rodada. Tente novamente.'}
      </p>}
    </section>
  );
}
