'use client';

// "Minhas mesas": todas as categorias com rodada em andamento numa tela só.
// Num torneio por categorias o árbitro costuma ter mesas em todos os grupos;
// sem esta tela ele trocava de grupo e de página a cada categoria, a cada rodada
// (achado na simulação do torneio escolar, docs/qa/simulacao-torneio-escolar.md).
import { use, useMemo, useState } from 'react';
import { useMutationState, useQuery } from '@tanstack/react-query';
import { Link } from '@/i18n/navigation';
import { createClient } from '@/lib/supabase/client';
import { useTournament, useTournamentRounds, useRoundPairings } from '@/lib/hooks/use-tournament';
import { useGroups, useSetResult, useRoundTransition } from '@/lib/hooks/use-native-rounds';
import {
  useMyTournamentRole, useStaff, useBoardArbiters, useAssignBoard, useUnassignBoard, type StaffRow,
} from '@/lib/hooks/use-staff';
import { useUser } from '@/lib/hooks/use-auth';
import { PageSpinner } from '@/components/ui/spinner';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { EmptyState } from '@/components/ui/empty-state';
import { ResultBoardCard, useBoardResultSubmit, useWarnWhileSaving } from '@/components/admin/result-board-card';
import { compareGroupNames } from '@/lib/utils/chess';
import { previewRoundResults, resultMutationKey, type ResultSubmission } from '@/lib/utils/round-results';
import type { Round, Tournament } from '@/types/database';

type Filter = 'mine' | 'all';

export default function MyBoardsPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = use(params);
  const { data: tournament, isLoading } = useTournament(slug);
  const tournamentId = tournament?.id ?? '';
  const { data: rounds, isLoading: loadingRounds } = useTournamentRounds(tournamentId);
  const { data: groups } = useGroups(tournamentId);
  const { data: myRole } = useMyTournamentRole(tournamentId);
  const { user } = useUser();
  const { data: allStaff } = useStaff(tournamentId);
  const staff = allStaff?.filter((s) => s.status === 'accepted');

  // Mesas do usuário no torneio inteiro, só para escolher o filtro inicial.
  const { data: myAssignments } = useQuery({
    queryKey: ['board-arbiters', 'tournament', tournamentId, user?.id],
    enabled: !!tournamentId && !!user?.id,
    queryFn: async () => {
      const { count, error } = await createClient()
        .from('board_arbiters').select('id', { count: 'exact', head: true })
        .eq('tournament_id', tournamentId).eq('user_id', user!.id);
      if (error) throw error;
      return count ?? 0;
    },
  });
  const [filterChoice, setFilterChoice] = useState<Filter | null>(null);
  const filter: Filter = filterChoice ?? ((myAssignments ?? 0) > 0 && myRole !== 'organizer' ? 'mine' : 'all');

  const sections = useMemo(() => {
    const byGroup = new Map<string, Round[]>();
    for (const r of rounds ?? []) {
      if (!r.pairing_group_id) continue;
      byGroup.set(r.pairing_group_id, [...(byGroup.get(r.pairing_group_id) ?? []), r]);
    }
    return (groups ?? [])
      .map((g) => {
        const groupRounds = (byGroup.get(g.id) ?? []).sort((a, b) => b.round_number - a.round_number);
        return {
          group: g,
          ongoing: groupRounds.find((r) => r.status === 'ongoing'),
          latest: groupRounds[0],
        };
      })
      .sort((a, b) => compareGroupNames(a.group.name, b.group.name));
  }, [rounds, groups]);

  // Espera saber se há mesas atribuídas: sem isso o filtro abriria em "Todas" e pularia para "Minhas".
  if (isLoading || (!!tournament && loadingRounds) || (!!user?.id && myAssignments === undefined)) return <PageSpinner />;
  if (!tournament) return <p>Torneio não encontrado.</p>;

  const active = sections.filter((s) => s.ongoing);
  const waiting = sections.filter((s) => !s.ongoing);

  if (tournament.status === 'finished') {
    return <EmptyState icon="🏁" title="Torneio encerrado" description="Não há mais rodadas para lançar." />;
  }

  return (
    <div className="mx-auto max-w-lg pb-10">
      <div className="sticky top-0 z-10 mb-3 border-b border-gray-200 bg-gray-50 py-3 dark:border-gray-800 dark:bg-gray-950">
        <h1 className="font-bold text-gray-900 dark:text-gray-100">Mesas da rodada</h1>
        <p className="text-xs text-gray-500 dark:text-gray-400">
          {active.length === 0
            ? 'Nenhuma categoria com rodada em andamento.'
            : `${active.length} ${active.length === 1 ? 'categoria em andamento' : 'categorias em andamento'}`}
        </p>
        {active.length > 0 && (
          <div role="group" aria-label="Filtrar mesas" className="mt-3 grid grid-cols-2 gap-2">
            <Button
              type="button"
              variant={filter === 'mine' ? 'primary' : 'secondary'}
              aria-pressed={filter === 'mine'}
              className="h-11"
              onClick={() => setFilterChoice('mine')}
            >
              Só minhas mesas
            </Button>
            <Button
              type="button"
              variant={filter === 'all' ? 'primary' : 'secondary'}
              aria-pressed={filter === 'all'}
              className="h-11"
              onClick={() => setFilterChoice('all')}
            >
              Todas as mesas
            </Button>
          </div>
        )}
      </div>

      {active.length === 0 && (
        <EmptyState
          icon="⏳"
          title="Nenhuma rodada em andamento"
          description="Quando uma rodada for publicada, as mesas aparecem aqui, todas as categorias juntas."
        />
      )}

      <div className="space-y-6">
        {active.map(({ group, ongoing }) => (
          <RoundBoardsSection
            key={ongoing!.id}
            slug={slug}
            tournament={tournament}
            round={ongoing!}
            groupName={group.name}
            filter={filter}
            myRole={myRole ?? null}
            userId={user?.id}
            staff={staff}
          />
        ))}
      </div>

      {waiting.length > 0 && (
        <section className="mt-8">
          <h2 className="mb-2 text-sm font-semibold text-gray-700 dark:text-gray-300">Sem rodada em andamento</h2>
          <ul className="space-y-2">
            {waiting.map(({ group, latest }) => {
              const next = !latest ? 1 : latest.status === 'finished' ? latest.round_number + 1 : latest.round_number;
              const roundsCount = group.rounds_count ?? tournament.rounds_count;
              const done = !!latest && latest.status === 'finished' && latest.round_number >= roundsCount;
              return (
                <li key={group.id} className="card flex items-center justify-between gap-3 px-4 py-3">
                  <div className="min-w-0">
                    <p className="font-medium text-gray-900 dark:text-gray-100">{group.name}</p>
                    <p className="text-xs text-gray-500 dark:text-gray-400">
                      {done ? 'Todas as rodadas encerradas'
                        : latest?.status === 'draft' ? `Rodada ${latest.round_number} em rascunho, falta publicar`
                        : `Rodada ${next} ainda não gerada`}
                    </p>
                  </div>
                  {!done && (
                    <Link
                      href={`/admin/torneios/${slug}/rodadas?${new URLSearchParams({ group: group.id })}`}
                      className="shrink-0 text-sm font-medium text-brand-600 hover:underline dark:text-brand-400"
                    >
                      {latest?.status === 'draft' ? 'Publicar' : 'Gerar rodada'}
                    </Link>
                  )}
                </li>
              );
            })}
          </ul>
        </section>
      )}
    </div>
  );
}

function RoundBoardsSection({
  slug, tournament, round, groupName, filter, myRole, userId, staff,
}: {
  slug: string;
  tournament: Tournament;
  round: Round;
  groupName: string;
  filter: Filter;
  myRole: 'organizer' | 'arbiter' | null;
  userId?: string;
  staff?: StaffRow[];
}) {
  const groupId = round.pairing_group_id ?? '';
  const { data: pairings, isLoading } = useRoundPairings(round.id);
  const setResult = useSetResult(tournament.id, groupId, round.id);
  const pendingResults = useMutationState({
    filters: { mutationKey: resultMutationKey(round.id), exact: true, status: 'pending' },
    select: (mutation) => mutation.state.variables as ResultSubmission,
  });
  useWarnWhileSaving(pendingResults.length > 0);
  const transition = useRoundTransition(tournament.id, groupId);
  const { data: boardArbiters } = useBoardArbiters(groupId);
  const assignBoard = useAssignBoard(groupId);
  const unassignBoard = useUnassignBoard(groupId);
  const [error, setError] = useState('');

  const arbiterByBoard = useMemo(
    () => new Map((boardArbiters ?? []).map((b) => [b.board_number, b.user_id])),
    [boardArbiters],
  );
  const games = useMemo(
    () => previewRoundResults(pairings ?? [], pendingResults).filter((p) => !p.is_bye),
    [pairings, pendingResults],
  );
  const { submit, submitting, boardRefs, boardErrors } = useBoardResultSubmit(games, (submission) => setResult.mutateAsync(submission));

  const savingIds = new Set(pendingResults.map((entry) => entry.pairingId));
  const myGames = games.filter((g) => g.board_number != null && arbiterByBoard.get(g.board_number) === userId);
  const visible = filter === 'mine' ? myGames : games;
  const done = games.filter((p) => p.result !== '*').length;
  const allDone = games.length > 0 && done === games.length;
  const myDone = myGames.filter((p) => p.result !== '*').length;
  const staffName = (id: string) =>
    staff?.find((s) => s.user_id === id)?.full_name
    ?? staff?.find((s) => s.user_id === id)?.email
    ?? (id === tournament.created_by ? 'Organizador' : 'Árbitro');

  async function finish() {
    if (submitting.current.size > 0) return;
    setError('');
    try {
      await transition.mutateAsync({ action: 'finish', roundId: round.id });
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Não foi possível encerrar a rodada.');
    }
  }

  return (
    <section aria-label={`${groupName}, rodada ${round.round_number}`}>
      <div className="mb-2 flex items-center justify-between gap-2">
        <h2 className="font-semibold text-gray-900 dark:text-gray-100">
          {groupName} <span className="font-normal text-gray-500 dark:text-gray-400">· Rodada {round.round_number}</span>
        </h2>
        <Badge className={allDone
          ? 'bg-green-100 text-green-800 dark:bg-green-900/30 dark:text-green-300'
          : 'bg-amber-100 text-amber-800 dark:bg-amber-900/30 dark:text-amber-300'}>
          {done}/{games.length}
        </Badge>
      </div>

      {isLoading ? (
        <PageSpinner />
      ) : (
        <div className="space-y-3">
          {filter === 'mine' && myGames.length === 0 && (
            <p className="card px-4 py-3 text-sm text-gray-500 dark:text-gray-400">
              Nenhuma mesa sua neste grupo.{' '}
              <Link
                href={`/admin/torneios/${slug}/rodadas/${round.id}/resultados`}
                className="font-medium text-brand-600 hover:underline dark:text-brand-400"
              >
                Ver as mesas
              </Link>
            </p>
          )}
          {filter === 'mine' && myGames.length > 0 && myDone === myGames.length && !allDone && (
            <p className="text-xs text-green-700 dark:text-green-400">Suas mesas estão lançadas. Faltam {games.length - done} de outros árbitros.</p>
          )}
          {visible.map((p) => {
            const boardNumber = p.board_number;
            const assignedTo = boardNumber != null ? arbiterByBoard.get(boardNumber) : undefined;
            const isMine = assignedTo === userId;
            const locked = !!assignedTo && !isMine && myRole !== 'organizer';
            return (
              <ResultBoardCard
                key={p.pairing_id}
                pairing={p}
                saving={savingIds.has(p.pairing_id)}
                busy={transition.isPending}
                canEnter={!locked}
                locked={locked}
                assignedTo={assignedTo}
                isMine={isMine}
                isOrganizer={myRole === 'organizer'}
                canAssignSelf={!!myRole}
                selfUserId={userId}
                staff={staff}
                staffName={staffName}
                assignBusy={assignBoard.isPending || unassignBoard.isPending}
                onSubmit={(result) => submit(p, result)}
                onAssign={(id) => boardNumber != null && assignBoard.mutate({ boardNumber, userId: id })}
                onUnassign={() => boardNumber != null && unassignBoard.mutate(boardNumber)}
                error={boardErrors[p.pairing_id]}
                cardRef={(el) => { boardRefs.current[p.pairing_id] = el; }}
              />
            );
          })}
          {error && (
            <p role="alert" className="rounded-lg bg-red-50 px-4 py-3 text-sm text-red-600 dark:bg-red-950/30 dark:text-red-400">{error}</p>
          )}
          <Button
            className="h-11 w-full"
            variant={allDone ? 'primary' : 'secondary'}
            disabled={!allDone || pendingResults.length > 0}
            loading={transition.isPending}
            onClick={finish}
          >
            {pendingResults.length > 0 ? 'Salvando…'
              : allDone ? `Encerrar rodada ${round.round_number} do ${groupName}`
              : `Faltam ${games.length - done} para encerrar o ${groupName}`}
          </Button>
        </div>
      )}
    </section>
  );
}
