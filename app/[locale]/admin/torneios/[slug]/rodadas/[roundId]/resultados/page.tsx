'use client';

// Painel mobile do árbitro (F6): lançamento rápido de resultados por mesa.
import { use, useEffect, useMemo, useRef, useState } from 'react';
import { useRouter, Link } from '@/i18n/navigation';
import { useMutationState, useQuery } from '@tanstack/react-query';
import { createClient } from '@/lib/supabase/client';
import { useTournament, useRoundPairings } from '@/lib/hooks/use-tournament';
import { useGroups, useSetResult, useRoundTransition } from '@/lib/hooks/use-native-rounds';
import {
  useMyTournamentRole, useMyRoundPermissions, useStaff, useBoardArbiters, useAssignBoard, useUnassignBoard,
} from '@/lib/hooks/use-staff';
import { useUser } from '@/lib/hooks/use-auth';
import { PageSpinner } from '@/components/ui/spinner';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { ResultBoardCard, useBoardResultSubmit, useWarnWhileSaving } from '@/components/admin/result-board-card';
import { afterRoundFinishHref } from '@/lib/utils/round-navigation';
import { ongoingResultPairingIds, previewRoundResults, resultMutationKey, type EnteredResult, type ResultSubmission } from '@/lib/utils/round-results';
import type { Round, RoundPairingRow } from '@/types/database';

type BoardFilter = 'all' | 'mine' | 'ongoing';
type BoardExit = 'waiting' | 'closing';

export default function ArbiterResultsPage({ params }: { params: Promise<{ slug: string; roundId: string }> }) {
  const { slug, roundId } = use(params);
  const router = useRouter();
  const { data: tournament, isLoading } = useTournament(slug);
  const { data: groups } = useGroups(tournament?.id ?? '');

  const { data: round } = useQuery({
    queryKey: ['round', roundId],
    queryFn: async (): Promise<Round | null> => {
      const supabase = createClient();
      const { data } = await supabase.from('rounds').select('*').eq('id', roundId).single();
      return data;
    },
  });

  const { data: pairings, isLoading: loadingPairings } = useRoundPairings(roundId);
  const setResult = useSetResult(tournament?.id ?? '', round?.pairing_group_id ?? '', roundId);
  const pendingResults = useMutationState({
    filters: { mutationKey: resultMutationKey(roundId), exact: true, status: 'pending' },
    select: (mutation) => mutation.state.variables as ResultSubmission,
  });
  useWarnWhileSaving(pendingResults.length > 0);
  const transition = useRoundTransition(tournament?.id ?? '', round?.pairing_group_id ?? '');
  const { user } = useUser();
  const { data: myRole } = useMyTournamentRole(tournament?.id ?? '');
  const { data: roundPerms } = useMyRoundPermissions(tournament?.id ?? '');
  // Mesa só vai para quem aceitou o convite (pendente ainda não arbitra).
  const { data: allStaff } = useStaff(tournament?.id ?? '');
  const staff = allStaff?.filter((s) => s.status === 'accepted');
  const groupId = round?.pairing_group_id ?? '';
  const boardGroupName = (groups?.length ?? 0) > 1 && tournament?.board_numbering !== 'continuous'
    ? groups?.find((group) => group.id === groupId)?.name : null;
  const { data: boardArbiters } = useBoardArbiters(groupId);
  const assignBoard = useAssignBoard(groupId);
  const unassignBoard = useUnassignBoard(groupId);

  const arbiterByBoard = useMemo(
    () => new Map((boardArbiters ?? []).map((b) => [b.board_number, b.user_id])),
    [boardArbiters],
  );
  const staffName = (userId: string) =>
    staff?.find((s) => s.user_id === userId)?.full_name
    ?? staff?.find((s) => s.user_id === userId)?.email
    ?? (userId === tournament?.created_by ? 'Organizador' : 'Árbitro');
  const [error, setError] = useState('');
  // null = automático: árbitro com mesa atribuída neste grupo abre em "Minhas".
  const [filterChoice, setFilterChoice] = useState<BoardFilter | null>(null);
  const currentFilterChoice = useRef<BoardFilter | null>(null);
  const [boardExits, setBoardExits] = useState<Partial<Record<string, BoardExit>>>({});
  const exitTimers = useRef(new Map<string, ReturnType<typeof setTimeout>>());
  useEffect(() => {
    const timers = exitTimers.current;
    return () => { timers.forEach(clearTimeout); timers.clear(); };
  }, []);

  const games = useMemo(
    () => previewRoundResults(pairings ?? [], pendingResults).filter((p) => !p.is_bye),
    [pairings, pendingResults],
  );
  const savingIds = new Set(pendingResults.map((entry) => entry.pairingId));
  const ongoingIds = ongoingResultPairingIds(pairings ?? [], pendingResults);
  const myBoards = new Set((boardArbiters ?? []).filter((b) => b.user_id === user?.id).map((b) => b.board_number));
  const myGames = games.filter((game) => game.board_number != null && myBoards.has(game.board_number));
  const filter = filterChoice ?? (myGames.length > 0 && myRole !== 'organizer' ? 'mine' : 'all');
  const onlyOngoing = filter === 'ongoing';
  const visibleGames = onlyOngoing ? games.filter((game) => ongoingIds.has(game.pairing_id) || boardExits[game.pairing_id])
    : filter === 'mine' ? myGames : games;
  const { submit, submitting, boardRefs, boardErrors } = useBoardResultSubmit(games, (submission) => setResult.mutateAsync(submission));
  const done = games.filter((p) => p.result !== '*').length;
  const allDone = games.length > 0 && done === games.length;

  function chooseFilter(next: BoardFilter) {
    currentFilterChoice.current = next;
    setFilterChoice(next);
  }

  function clearBoardExit(pairingId: string) {
    const timer = exitTimers.current.get(pairingId);
    if (timer !== undefined) clearTimeout(timer);
    exitTimers.current.delete(pairingId);
    setBoardExits((previous) => {
      const next = { ...previous };
      delete next[pairingId];
      return next;
    });
  }

  async function submitBoard(pairing: RoundPairingRow, result: EnteredResult) {
    const id = pairing.pairing_id;
    if (pairing.result === result || submitting.current.has(id)) return;
    setError('');
    const shouldExit = onlyOngoing && pairing.result === '*';
    if (shouldExit) setBoardExits((previous) => ({ ...previous, [id]: 'waiting' }));
    const saved = await submit(pairing, result, () => !onlyOngoing && currentFilterChoice.current !== 'ongoing');
    if (!shouldExit) return;
    if (!saved || currentFilterChoice.current !== 'ongoing' || window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      clearBoardExit(id);
      return;
    }
    setBoardExits((previous) => ({ ...previous, [id]: 'closing' }));
    // Fallback for a transition interrupted by switching filters or leaving the screen.
    exitTimers.current.set(id, setTimeout(() => clearBoardExit(id), 250));
  }

  // Espera as mesas atribuídas: o filtro inicial ("Minhas" ou "Todas") depende delas.
  if (isLoading || loadingPairings || (!!groupId && boardArbiters === undefined)) return <PageSpinner />;
  if (!tournament || !round) return <p>Rodada não encontrada.</p>;

  return (
    <div className="max-w-lg mx-auto pb-24">
      <div className="sticky top-0 z-10 bg-gray-50 dark:bg-gray-950 py-3 mb-3 border-b border-gray-200 dark:border-gray-800">
        <div className="flex items-center justify-between gap-2">
          <div className="min-w-0">
            <h1 className="font-bold text-gray-900 dark:text-gray-100 truncate">
              Rodada {round.round_number}
            </h1>
            <p className="text-xs text-gray-500 dark:text-gray-400">{tournament.name}</p>
          </div>
          <Badge className={allDone
            ? 'bg-green-100 text-green-800 dark:bg-green-900/30 dark:text-green-300'
            : 'bg-amber-100 text-amber-800 dark:bg-amber-900/30 dark:text-amber-300'}>
            {done}/{games.length}
          </Badge>
        </div>
        {/* progress bar */}
        <div className="mt-2 h-1.5 rounded-full bg-gray-200 dark:bg-gray-800 overflow-hidden">
          <div
            className="h-full bg-brand-600 transition-all"
            style={{ width: games.length ? `${(done / games.length) * 100}%` : 0 }}
          />
        </div>
        {round.status !== 'draft' && (
          <div role="group" aria-label="Filtrar mesas" className={`mt-3 grid gap-2 ${myGames.length > 0 ? 'grid-cols-3' : 'grid-cols-2'}`}>
            {myGames.length > 0 && (
              <Button
                type="button"
                variant={filter === 'mine' ? 'primary' : 'secondary'}
                aria-pressed={filter === 'mine'}
                className="h-11 min-w-0 px-2 tabular-nums"
                onClick={() => chooseFilter('mine')}
              >
                Minhas <span className="text-xs opacity-75">({myGames.length})</span>
              </Button>
            )}
            <Button
              type="button"
              variant={filter === 'all' ? 'primary' : 'secondary'}
              aria-pressed={filter === 'all'}
              className="h-11 min-w-0 px-2 tabular-nums"
              onClick={() => chooseFilter('all')}
            >
              Todas <span className="text-xs opacity-75">({games.length})</span>
            </Button>
            <Button
              type="button"
              variant={filter === 'ongoing' ? 'primary' : 'secondary'}
              aria-pressed={filter === 'ongoing'}
              className="h-11 min-w-0 px-2 tabular-nums"
              onClick={() => chooseFilter('ongoing')}
            >
              <span className="truncate">{myGames.length > 0 ? 'Pendentes' : 'Em andamento'}</span> <span className="text-xs opacity-75">({ongoingIds.size})</span>
            </Button>
          </div>
        )}
      </div>

      {error && (
        <p className="mb-3 rounded-lg bg-red-50 dark:bg-red-950/30 px-4 py-3 text-sm text-red-600 dark:text-red-400">
          {error}
        </p>
      )}

      {round.status === 'draft' && (
        <p className="mb-3 rounded-lg bg-purple-50 dark:bg-purple-950/30 px-4 py-3 text-sm text-purple-700 dark:text-purple-300">
          Esta rodada ainda é um rascunho — publique antes de lançar resultados.
        </p>
      )}

      <div className={onlyOngoing ? '[overflow-anchor:none]' : 'space-y-3'}>
        {onlyOngoing && visibleGames.length === 0 && (
          <div role="status" className="card p-6 text-center">
            <p className="font-medium text-gray-900 dark:text-gray-100">Nenhuma mesa em andamento.</p>
            <p className="mt-1 text-sm text-gray-500 dark:text-gray-400">
              {games.length > 0 ? 'Todos os resultados já foram confirmados.' : 'Não há mesas nesta rodada.'}
            </p>
            {games.length > 0 && (
              <Button type="button" variant="secondary" className="mt-4" onClick={() => chooseFilter('all')}>
                Ver todas as mesas
              </Button>
            )}
          </div>
        )}
        {visibleGames.map((p) => {
          const boardNumber = p.board_number;
          const assignedTo = boardNumber != null ? arbiterByBoard.get(boardNumber) : undefined;
          const isMine = assignedTo === user?.id;
          const locked = !!assignedTo && !isMine && myRole !== 'organizer';
          const exit = onlyOngoing ? boardExits[p.pairing_id] : undefined;
          const closing = exit === 'closing';
          const card = (
            <ResultBoardCard
              key={p.pairing_id}
              pairing={p}
              boardGroupName={boardGroupName}
              saving={savingIds.has(p.pairing_id)}
              busy={transition.isPending || !!exit}
              canEnter={round.status !== 'draft' && round.status !== 'finished' && !locked}
              locked={locked}
              assignedTo={assignedTo}
              isMine={isMine}
              isOrganizer={myRole === 'organizer'}
              canAssignSelf={!!myRole}
              selfUserId={user?.id}
              staff={staff}
              staffName={staffName}
              assignBusy={assignBoard.isPending || unassignBoard.isPending}
              onSubmit={(result) => { void submitBoard(p, result); }}
              onAssign={(userId) => boardNumber != null && assignBoard.mutate({ boardNumber, userId })}
              onUnassign={() => boardNumber != null && unassignBoard.mutate(boardNumber)}
              error={boardErrors[p.pairing_id]}
              cardRef={(el) => { boardRefs.current[p.pairing_id] = el; }}
            />
          );
          if (!onlyOngoing) return card;
          return (
            <div
              key={p.pairing_id}
              inert={closing || undefined}
              className={`grid transition-[grid-template-rows,opacity] duration-200 ease-out motion-reduce:transition-none ${closing ? 'grid-rows-[0fr] opacity-0' : 'grid-rows-[1fr] opacity-100'}`}
              onTransitionEnd={(event) => {
                if (closing && event.target === event.currentTarget && event.propertyName === 'grid-template-rows') clearBoardExit(p.pairing_id);
              }}
            >
              <div className={`min-h-0 ${closing ? 'overflow-hidden' : ''}`}>
                <div className="pb-3">{card}</div>
              </div>
            </div>
          );
        })}
      </div>

      {/* rodapé fixo */}
      <div className="fixed bottom-0 left-0 right-0 bg-white dark:bg-gray-950 border-t border-gray-200 dark:border-gray-800 p-3">
        <div className="max-w-lg mx-auto flex gap-2">
          <Link
            href={`/admin/torneios/${slug}/rodadas?${new URLSearchParams({ group: groupId, round: roundId })}`}
            className="flex-1 inline-flex items-center justify-center rounded-lg border border-gray-200 dark:border-gray-700 px-4 h-11 text-sm font-medium text-gray-600 dark:text-gray-400"
          >
            ← Rodadas
          </Link>
          {round.status === 'ongoing' && roundPerms?.canFinish !== false && (
            <Button
              className="flex-1 h-11"
              disabled={!allDone || pendingResults.length > 0}
              loading={transition.isPending}
              onClick={async () => {
                if (submitting.current.size > 0) return;
                setError('');
                try {
                  await transition.mutateAsync({ action: 'finish', roundId });
                  router.push(myRole === 'arbiter'
                    ? `/admin/torneios/${slug}/rodadas`
                    : afterRoundFinishHref(slug, groupId, round.id));
                } catch (e: any) { setError(e.message); }
              }}
            >
              {pendingResults.length > 0 ? 'Salvando…' : allDone ? 'Encerrar rodada' : `Faltam ${games.length - done}`}
            </Button>
          )}
        </div>
      </div>
    </div>
  );
}
