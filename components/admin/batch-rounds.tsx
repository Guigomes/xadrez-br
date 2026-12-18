'use client';

import { useMemo, useState } from 'react';
import { useQueries, useQuery, useQueryClient } from '@tanstack/react-query';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Modal } from '@/components/ui/modal';
import { Spinner } from '@/components/ui/spinner';
import { Link, useRouter } from '@/i18n/navigation';
import { createClient } from '@/lib/supabase/client';
import { afterRoundFinishHref } from '@/lib/utils/round-navigation';
import {
  groupRoundsQueryOptions, generateNextRoundForGroup, publishRoundById, finishRoundById, fetchRequestedByeIds,
  invalidateRoundQueries,
} from '@/lib/hooks/use-native-rounds';
import { roundPairingsOptions, useTournamentPlayers } from '@/lib/hooks/use-tournament';
import {
  planBatchGenerate, planBatchPublish, planBatchFinish, withPendingResults, batchPlanSummary,
  type BatchGroupInput, type BatchNote, type BatchPlan,
} from '@/lib/pairing/batch-rounds';
import { draftNeedsRecalculation } from '@/lib/utils/draft-pairing-state';
import { ROUND_STATUS_COLORS, ROUND_STATUS_LABELS } from '@/lib/utils/chess';
import { groupRounds, groupSystem } from '@/lib/pairing/group-system';
import type { PairingGroup, Tournament } from '@/types/database';

type Kind = 'generate' | 'publish' | 'finish';
type Outcome = { name: string; error: string | null };
type Players = ReturnType<typeof useTournamentPlayers>['data'];

const COPY: Record<Kind, { button: string; title: string; icon: string; verb: 'gerar' | 'publicar' | 'encerrar'; running: string; done: string }> = {
  generate: { button: 'Gerar rodada de todos', title: 'Gerar rodada de todos os grupos', icon: '♟', verb: 'gerar', running: 'Gerando', done: 'gerada' },
  publish: { button: 'Publicar rodada de todos', title: 'Publicar rodada de todos os grupos', icon: '📣', verb: 'publicar', running: 'Publicando', done: 'publicada' },
  finish: { button: 'Encerrar rodada de todos', title: 'Encerrar rodada de todos os grupos', icon: '🏁', verb: 'encerrar', running: 'Encerrando', done: 'encerrada' },
};
// Com vários grupos o andamento ocupa a tela: começa recolhido (só o seletor compacto) e
// quem abrir "Mostrar todos os grupos" fica com ele aberto. Preferência do navegador,
// vale para todos os torneios.
const PROGRESS_COLLAPSED_KEY = 'gambito:rodadas:andamento-recolhido';
function readCollapsed(): boolean {
  try { return typeof window === 'undefined' || window.localStorage.getItem(PROGRESS_COLLAPSED_KEY) !== '0'; } catch { return true; }
}
function saveCollapsed(value: boolean) {
  try { window.localStorage.setItem(PROGRESS_COLLAPSED_KEY, value ? '1' : '0'); } catch { /* modo privado: só a sessão */ }
}
const warningCard = 'rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-950 dark:border-amber-900 dark:bg-amber-950/40 dark:text-amber-100';

/** Resume a situação por grupo e mostra só a próxima ação possível em lote. */
export function BatchRounds({ tournament, groups, selectedGroupId, onSelectGroup, allowBatch, allowFinish = false }: {
  tournament: Tournament; groups: PairingGroup[];
  selectedGroupId: string; onSelectGroup: (id: string) => void; allowBatch: boolean;
  /** Pode encerrar rodada (organizador ou árbitro com can_finish_rounds). */
  allowFinish?: boolean;
}) {
  const [kind, setKind] = useState<Kind | null>(null);
  const [collapsed, setCollapsed] = useState(readCollapsed);
  const toggleCollapsed = () => setCollapsed((v) => { saveCollapsed(!v); return !v; });
  const { rounds, roundsReady, errors } = useQueries({
    queries: groups.map((g) => groupRoundsQueryOptions(g.id)),
    combine: (results) => ({
      rounds: results.map((result) => result.data),
      roundsReady: results.every((result) => result.isSuccess),
      errors: results.map((result) => result.isError),
    }),
  });
  const { data: players, isSuccess: playersReady } = useTournamentPlayers(tournament.id);

  const plans = useMemo(() => {
    const counts = new Map<string, number>();
    for (const player of players ?? []) {
      const groupId = player.pairing_group_id;
      if (groupId) counts.set(groupId, (counts.get(groupId) ?? 0) + 1);
    }
    const inputs: BatchGroupInput[] = groups.map((g, i) => {
      const count = counts.get(g.id) ?? 0;
      const rr = groupSystem(g, tournament) === 'round_robin';
      return {
        id: g.id, name: g.name, playerCount: count,
        totalRounds: groupRounds(g, tournament, rr ? count : undefined),
        rounds: rounds[i] ?? [],
      };
    });
    return {
      inputs,
      generate: planBatchGenerate(inputs, tournament.status),
      publish: planBatchPublish(inputs, tournament.status),
      finish: planBatchFinish(inputs, tournament.status),
    };
  }, [groups, players, tournament, rounds]);

  const ready = roundsReady && playersReady;
  const action = !ready || !allowBatch ? null : plans.publish.ok ? 'publish' : plans.generate.ok ? 'generate' : null;
  // Encerrar aparece com qualquer grupo em andamento; resultados faltando são conferidos no modal.
  const canFinishAll = ready && allowFinish && plans.finish.ok;
  return (
    <>
      {(action || canFinishAll) && (
        <div className="card account-area-card mb-4 p-4">
          <h2 className="font-semibold text-gray-900 dark:text-gray-100">Todos os grupos</h2>
          <p className="mt-0.5 text-sm text-gray-600 dark:text-gray-400">
            {action === 'generate'
              ? 'Gere os rascunhos da rodada e revise as mesas antes de publicar.'
              : action === 'publish'
                ? 'Publique os rascunhos da rodada para liberar a consulta às mesas.'
                : 'Encerre a rodada em andamento de todos os grupos. Antes, confiro se falta algum resultado.'}
          </p>
          <div className="mt-3 flex flex-wrap gap-2">
            {action && (
              <Button type="button" className="min-h-11" onClick={() => setKind(action)}>
                <span aria-hidden="true">{COPY[action].icon}</span> {COPY[action].button}
              </Button>
            )}
            {canFinishAll && (
              <Button type="button" variant={action ? 'secondary' : 'primary'} className="min-h-11" onClick={() => setKind('finish')}>
                <span aria-hidden="true">{COPY.finish.icon}</span> {COPY.finish.button}
              </Button>
            )}
          </div>
        </div>
      )}
      <section aria-label="Andamento por grupo" className="card account-area-card mb-4 space-y-3 p-4">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div className="min-w-0">
            <h2 className="font-semibold text-gray-900 dark:text-gray-100">Andamento por grupo</h2>
            {!collapsed && <p className="text-sm text-gray-600 dark:text-gray-400">Selecione um grupo para ver as rodadas dele.</p>}
          </div>
          <button type="button" aria-expanded={!collapsed} aria-controls="andamento-por-grupo" onClick={toggleCollapsed}
            className="inline-flex min-h-11 shrink-0 items-center gap-1 rounded-lg px-3 text-sm font-medium text-brand-700 hover:bg-brand-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 dark:text-brand-300 dark:hover:bg-brand-950/40">
            {collapsed ? 'Mostrar todos os grupos' : 'Ocultar'}
            <span aria-hidden="true" className={`transition-transform motion-reduce:transition-none ${collapsed ? '' : 'rotate-180'}`}>▾</span>
          </button>
        </div>
        {collapsed ? (
          <label className="flex flex-wrap items-center gap-2 text-sm text-gray-700 dark:text-gray-300">
            <span>Grupo</span>
            <select value={selectedGroupId} onChange={(e) => onSelectGroup(e.target.value)}
              className="min-h-11 min-w-0 flex-1 rounded-lg border border-gray-300 bg-white px-3 text-sm dark:border-gray-700 dark:bg-gray-900 sm:flex-none">
              {groups.map((group, i) => {
                const last = rounds[i]?.at(-1);
                return (
                  <option key={group.id} value={group.id}>
                    {group.name}{last ? ` · Rodada ${last.round_number} (${ROUND_STATUS_LABELS[last.status].toLowerCase()})` : ''}
                  </option>
                );
              })}
            </select>
          </label>
        ) : (
        <ul id="andamento-por-grupo" className="grid gap-2 sm:grid-cols-2">
          {groups.map((group, i) => {
            const selected = group.id === selectedGroupId;
            const groupHistory = rounds[i];
            const last = groupHistory?.at(-1);
            const finished = groupHistory?.filter((round) => round.status === 'finished').length ?? 0;
            const total = plans.inputs[i].totalRounds;
            return (
              <li key={group.id}>
                <button type="button" aria-pressed={selected} onClick={() => onSelectGroup(group.id)}
                  className={`min-h-11 w-full rounded-lg border px-3 py-2 text-left text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 ${selected
                    ? 'border-brand-600 bg-brand-50 dark:border-brand-500 dark:bg-brand-950/40'
                    : 'border-gray-200 hover:border-brand-400 dark:border-gray-700 dark:hover:border-brand-600'}`}>
                  <span className="block break-words font-semibold text-gray-900 dark:text-gray-100">{group.name}</span>
                  <span className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-gray-600 dark:text-gray-400">
                    {last ? (
                      <>
                        <span>Rodada {last.round_number}</span>
                        <Badge className={ROUND_STATUS_COLORS[last.status]}>{ROUND_STATUS_LABELS[last.status]}</Badge>
                        <span>{finished} de {total} encerradas</span>
                      </>
                    ) : (
                      <span>{errors[i] ? 'Situação indisponível' : groupHistory ? 'Sem rodada gerada' : 'Carregando rodadas…'}</span>
                    )}
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
        )}
      </section>
      {kind && <BatchModal key={kind} kind={kind} tournament={tournament} groups={groups}
        players={players} basePlan={plans[kind]} ready={ready} onClose={() => setKind(null)} />}
    </>
  );
}

function BatchModal({ kind, tournament, groups, players, basePlan, ready, onClose }: {
  kind: Kind; tournament: Tournament; groups: PairingGroup[]; players: Players;
  basePlan: BatchPlan; ready: boolean; onClose: () => void;
}) {
  const qc = useQueryClient();
  const router = useRouter();
  const copy = COPY[kind];
  const [phase, setPhase] = useState<'review' | 'running' | 'done'>('review');
  const [progress, setProgress] = useState({ done: 0, total: 0 });
  const [outcomes, setOutcomes] = useState<Outcome[]>([]);
  const [executedRound, setExecutedRound] = useState<number | null>(null);

  // Publicar: confere se algum rascunho ficou desatualizado (participantes ou ausências mudaram).
  const draftKey = basePlan.targets.map((t) => t.roundId).join(',');
  const stale = useQuery({
    queryKey: ['batch-publish-stale', tournament.id, draftKey],
    enabled: phase === 'review' && kind === 'publish' && ready && basePlan.ok,
    staleTime: 0,
    queryFn: async () => {
      const byes = await fetchRequestedByeIds(tournament.id, basePlan.roundNumber ?? 0);
      const names: string[] = [];
      for (const target of basePlan.targets) {
        const group = groups.find((g) => g.id === target.groupId)!;
        const pairings = await qc.fetchQuery({ ...roundPairingsOptions(target.roundId!), staleTime: 0 });
        const needs = draftNeedsRecalculation({
          pairings,
          players: (players ?? []).filter((p) => p.pairing_group_id === group.id),
          requestedByeIds: byes,
          roundNumber: target.roundNumber,
          requestedByeScore: tournament.requested_bye_score,
          roundRobin: groupSystem(group, tournament) === 'round_robin',
        });
        if (needs) names.push(group.name);
      }
      return names;
    },
  });

  // Encerrar: conta as mesas sem resultado em cada grupo (bye não conta).
  const finishTargetsKey = basePlan.targets.map((t) => t.roundId).join(',');
  const pendingResults = useQuery({
    queryKey: ['batch-finish-pending', tournament.id, finishTargetsKey],
    enabled: phase === 'review' && kind === 'finish' && ready && basePlan.ok,
    staleTime: 0,
    queryFn: async () => {
      const missing = new Map<string, number>();
      for (const target of basePlan.targets) {
        const pairings = await qc.fetchQuery({ ...roundPairingsOptions(target.roundId!), staleTime: 0 });
        missing.set(target.groupId, pairings.filter((p) => !p.is_bye && p.result === '*').length);
      }
      return missing;
    },
  });
  const finishCheck = useMemo(() => kind === 'finish' && pendingResults.data
    ? withPendingResults(basePlan, pendingResults.data) : null, [kind, basePlan, pendingResults.data]);
  const pendingNotes: BatchNote[] = finishCheck?.pending ?? [];

  const plan: BatchPlan = useMemo(() => {
    if (finishCheck) return finishCheck.plan;
    const names = stale.data ?? [];
    if (!names.length) return basePlan;
    return {
      ...basePlan, ok: false,
      blockers: [...basePlan.blockers, ...names.map((name) => ({
        name, text: 'o rascunho está desatualizado (participantes ou ausências mudaram). Abra o grupo e atualize o emparceiramento.',
      }))],
    };
  }, [basePlan, stale.data, finishCheck]);
  const checking = (kind === 'publish' && basePlan.ok && stale.isFetching)
    || (kind === 'finish' && basePlan.ok && (pendingResults.isFetching || !pendingResults.data));

  async function run() {
    setExecutedRound(plan.roundNumber);
    setPhase('running');
    setProgress({ done: 0, total: plan.targets.length });
    const results: Outcome[] = [];
    for (const target of plan.targets) {
      try {
        if (kind === 'generate') await generateNextRoundForGroup(tournament.slug, target.groupId);
        else if (kind === 'finish') await finishRoundById(target.roundId!);
        else await publishRoundById(target.roundId!);
        results.push({ name: target.name, error: null });
      } catch (e: any) {
        results.push({ name: target.name, error: e?.message ?? 'Erro' });
      }
      setProgress({ done: results.length, total: plan.targets.length });
    }
    for (const target of plan.targets) invalidateRoundQueries(qc, tournament.id, target.groupId);
    // Publicou todos os grupos sem falha: o próximo passo é lançar resultado. Com falha, a
    // janela fica aberta mostrando o que deu errado.
    if (kind === 'publish' && results.every((r) => !r.error)) {
      router.push(`/admin/torneios/${tournament.slug}/rodadas/resultados`);
      return;
    }
    // Encerrou a última rodada de todos: o torneio terminou. A classificação final abre com o
    // aviso de torneio encerrado (e o caminho para o TRF no Relatório).
    if (kind === 'finish' && results.every((r) => !r.error) && plan.targets.length) {
      const { data } = await createClient().from('tournaments').select('status').eq('id', tournament.id).maybeSingle();
      if (data?.status === 'finished') {
        router.push(afterRoundFinishHref(tournament.slug, '', plan.targets[0].roundId!));
        return;
      }
    }
    setOutcomes(results);
    setPhase('done');
  }

  const failed = outcomes.filter((o) => o.error);
  return (
    <Modal title={copy.title} brandHeader={{ label: 'Rodadas', icon: copy.icon }}
      onClose={onClose} dismissible={phase !== 'running'}>
      {phase === 'review' && (
        <div className="space-y-4 text-sm">
          {!ready || checking ? (
            <div className="area-notice flex items-center gap-3">
              <Spinner className="size-4 shrink-0 motion-reduce:animate-none" />
              <p>Conferindo os grupos…</p>
            </div>
          ) : (
            <>
              {plan.ok && (
                <div className="area-notice space-y-1">
                  <p className="font-semibold text-brand-800 dark:text-brand-200">{batchPlanSummary(plan, copy.verb)}</p>
                  <p>{kind === 'generate'
                    ? 'As ausências marcadas entram no cálculo. Revise os rascunhos antes de publicar.'
                    : kind === 'finish'
                      ? 'Todas as mesas desses grupos têm resultado. Depois de encerrar, a classificação fica fechada e dá para gerar a próxima rodada.'
                      : 'Depois de publicar, os enxadristas poderão consultar as mesas.'}</p>
                </div>
              )}
              {!!pendingNotes.length && (
                <div className={warningCard} role="alert">
                  <p className="font-medium">Faltam resultados{plan.targets.length ? ' nestes grupos, que ficam de fora' : ''}:</p>
                  <ul className="mt-1 list-disc space-y-0.5 pl-5">
                    {pendingNotes.map((n) => <li key={n.name} className="break-words"><strong>{n.name}</strong>: {n.text}</li>)}
                  </ul>
                  <p className="mt-1">
                    <Link href={`/admin/torneios/${tournament.slug}/rodadas/resultados`} className="font-semibold underline">Lançar resultados</Link>
                    {plan.targets.length ? ' e depois encerre esses grupos.' : ' e depois volte aqui para encerrar.'}
                  </p>
                </div>
              )}
              {!!plan.blockers.length && (
                <div className={warningCard} role="alert">
                  <p className="font-medium">Ainda não dá para {copy.verb} a rodada de todos.</p>
                  <ul className="mt-1 list-disc space-y-0.5 pl-5">
                    {plan.blockers.map((b, i) => <li key={i} className="break-words">{b.name ? <><strong>{b.name}</strong>: </> : null}{b.text}</li>)}
                  </ul>
                </div>
              )}
              {plan.empty && !plan.blockers.length && <p className="area-notice">{plan.empty}</p>}
              {!!plan.skipped.length && (
                <div className="card px-4 py-3 text-gray-700 dark:text-gray-300">
                  <p className="font-medium">Não entram agora:</p>
                  <ul className="mt-0.5 list-disc space-y-0.5 pl-5">
                    {plan.skipped.map((n, i) => <li key={i} className="break-words"><strong>{n.name}</strong>: {n.text}</li>)}
                  </ul>
                </div>
              )}
              <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
                <Button type="button" variant="secondary" className="min-h-11" onClick={onClose}>{plan.ok ? 'Cancelar' : 'Fechar'}</Button>
                {plan.ok && <Button type="button" className="min-h-11" onClick={run}>{kind === 'finish'
                  ? pendingNotes.length ? `Encerrar só ${plan.targets.length === 1 ? 'o grupo completo' : `os ${plan.targets.length} grupos completos`}` : `Encerrar rodada${plan.roundNumber ? ` ${plan.roundNumber}` : ''} de todos`
                  : `${kind === 'generate' ? 'Gerar' : 'Publicar'} rodada ${plan.roundNumber}`}</Button>}
              </div>
            </>
          )}
        </div>
      )}
      {phase === 'running' && (
        <div className="area-notice space-y-2">
          <p className="font-semibold text-brand-800 dark:text-brand-200" role="status">
            {copy.running} {progress.done} de {progress.total} grupos…
          </p>
          <progress value={progress.done} max={progress.total || 1} aria-label="Grupos processados"
            className="block h-2 w-full accent-brand-600 dark:accent-brand-400" />
          <p>Não feche esta janela.</p>
        </div>
      )}
      {phase === 'done' && (
        <div className="space-y-3 text-sm">
          <p className="area-notice font-medium" role="status">
            {executedRound ? `Rodada ${executedRound}` : 'Rodada'} {copy.done} em {outcomes.length - failed.length} de {outcomes.length} grupos.
            {kind === 'generate' && !failed.length && ' Revise os rascunhos e publique.'}
            {kind === 'finish' && !failed.length && ' A próxima rodada já pode ser gerada.'}
          </p>
          {!!failed.length && (
            <div className={warningCard} role="alert">
              <p className="font-medium">Não deu certo em:</p>
              <ul className="mt-1 list-disc space-y-0.5 pl-5">
                {failed.map((o) => <li key={o.name} className="break-words"><strong>{o.name}</strong>: {o.error}</li>)}
              </ul>
              <p className="mt-1">Os demais grupos já foram {copy.done === 'gerada' ? 'gerados' : copy.done === 'encerrada' ? 'encerrados' : 'publicados'}. Resolva os que falharam pelo botão do próprio grupo.</p>
            </div>
          )}
          <div className="flex justify-end"><Button type="button" className="min-h-11 w-full sm:w-auto" onClick={onClose}>Fechar</Button></div>
        </div>
      )}
    </Modal>
  );
}
