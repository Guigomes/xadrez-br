'use client';

import { useMemo, useState } from 'react';
import { useQueries, useQuery, useQueryClient } from '@tanstack/react-query';
import { Button } from '@/components/ui/button';
import { Modal } from '@/components/ui/modal';
import { Spinner } from '@/components/ui/spinner';
import {
  groupRoundsQueryOptions, generateNextRoundForGroup, publishRoundById, fetchRequestedByeIds,
  invalidateRoundQueries,
} from '@/lib/hooks/use-native-rounds';
import { roundPairingsOptions, useTournamentPlayers } from '@/lib/hooks/use-tournament';
import {
  planBatchGenerate, planBatchPublish, batchPlanSummary, type BatchGroupInput, type BatchPlan,
} from '@/lib/pairing/batch-rounds';
import { draftNeedsRecalculation } from '@/lib/utils/draft-pairing-state';
import { groupRounds, groupSystem } from '@/lib/pairing/group-system';
import type { PairingGroup, Tournament } from '@/types/database';

type Kind = 'generate' | 'publish';
type Outcome = { name: string; error: string | null };

const COPY: Record<Kind, { button: string; title: string; icon: string; verb: 'gerar' | 'publicar'; running: string; done: string }> = {
  generate: { button: 'Gerar rodada de todos', title: 'Gerar rodada de todos os grupos', icon: '♟', verb: 'gerar', running: 'Gerando', done: 'gerada' },
  publish: { button: 'Publicar rodada de todos', title: 'Publicar rodada de todos os grupos', icon: '📣', verb: 'publicar', running: 'Publicando', done: 'publicada' },
};
const warningCard = 'rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-950 dark:border-amber-900 dark:bg-amber-950/40 dark:text-amber-100';

/**
 * Ações em lote para torneios com vários grupos de emparceiramento. Os botões ficam sempre
 * habilitados: quando o estado não permite, o modal explica o que está impedindo.
 */
export function BatchRounds({ tournament, groups }: { tournament: Tournament; groups: PairingGroup[] }) {
  const [kind, setKind] = useState<Kind | null>(null);
  return (
    <div className="card account-area-card p-4">
      <h2 className="font-semibold text-gray-900 dark:text-gray-100">Todos os grupos</h2>
      <p className="mt-0.5 text-sm text-gray-600 dark:text-gray-400">
        Gere ou publique a mesma rodada em todos os {groups.length} grupos de uma vez. Só funciona com as rodadas anteriores encerradas.
      </p>
      <div className="mt-3 flex flex-wrap gap-2">
        <Button type="button" variant="secondary" className="min-h-11" onClick={() => setKind('generate')}>♟ {COPY.generate.button}</Button>
        <Button type="button" className="min-h-11" onClick={() => setKind('publish')}>📣 {COPY.publish.button}</Button>
      </div>
      {kind && <BatchModal key={kind} kind={kind} tournament={tournament} groups={groups} onClose={() => setKind(null)} />}
    </div>
  );
}

function BatchModal({ kind, tournament, groups, onClose }: {
  kind: Kind; tournament: Tournament; groups: PairingGroup[]; onClose: () => void;
}) {
  const qc = useQueryClient();
  const copy = COPY[kind];
  const roundQueries = useQueries({ queries: groups.map((g) => groupRoundsQueryOptions(g.id)) });
  const { data: players } = useTournamentPlayers(tournament.id);
  const [phase, setPhase] = useState<'review' | 'running' | 'done'>('review');
  const [progress, setProgress] = useState({ done: 0, total: 0 });
  const [outcomes, setOutcomes] = useState<Outcome[]>([]);

  const loading = roundQueries.some((q) => q.isLoading) || !players;
  const inputs = useMemo<BatchGroupInput[]>(() => groups.map((g, i) => {
    const count = (players ?? []).filter((p: any) => p.pairing_group_id === g.id).length;
    const rr = groupSystem(g, tournament) === 'round_robin';
    return {
      id: g.id, name: g.name, playerCount: count,
      totalRounds: groupRounds(g, tournament, rr ? count : undefined),
      rounds: (roundQueries[i]?.data ?? []).map((r) => ({ id: r.id, round_number: r.round_number, status: r.status })),
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }), [groups, players, tournament, ...roundQueries.map((q) => q.data)]);

  const basePlan: BatchPlan = useMemo(
    () => (kind === 'generate' ? planBatchGenerate(inputs, tournament.status) : planBatchPublish(inputs, tournament.status)),
    [kind, inputs, tournament.status],
  );

  // Publicar: confere se algum rascunho ficou desatualizado (participantes ou ausências mudaram).
  const draftKey = basePlan.targets.map((t) => t.roundId).join(',');
  const stale = useQuery({
    queryKey: ['batch-publish-stale', tournament.id, draftKey],
    enabled: kind === 'publish' && !loading && basePlan.ok,
    staleTime: 0,
    queryFn: async () => {
      const byes = await fetchRequestedByeIds(tournament.id, basePlan.roundNumber ?? 0);
      const names: string[] = [];
      for (const target of basePlan.targets) {
        const group = groups.find((g) => g.id === target.groupId)!;
        const pairings = await qc.fetchQuery({ ...roundPairingsOptions(target.roundId!), staleTime: 0 });
        const needs = draftNeedsRecalculation({
          pairings,
          players: (players ?? []).filter((p: any) => p.pairing_group_id === group.id),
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

  const plan: BatchPlan = useMemo(() => {
    const names = stale.data ?? [];
    if (!names.length) return basePlan;
    return {
      ...basePlan, ok: false,
      blockers: [...basePlan.blockers, ...names.map((name) => ({
        name, text: 'o rascunho está desatualizado (participantes ou ausências mudaram). Abra o grupo e atualize o emparceiramento.',
      }))],
    };
  }, [basePlan, stale.data]);
  const checking = kind === 'publish' && basePlan.ok && stale.isFetching;

  async function run() {
    setPhase('running');
    setProgress({ done: 0, total: plan.targets.length });
    const results: Outcome[] = [];
    for (const target of plan.targets) {
      try {
        if (kind === 'generate') await generateNextRoundForGroup(tournament.slug, target.groupId);
        else await publishRoundById(target.roundId!);
        results.push({ name: target.name, error: null });
      } catch (e: any) {
        results.push({ name: target.name, error: e?.message ?? 'Erro' });
      }
      setProgress({ done: results.length, total: plan.targets.length });
    }
    for (const target of plan.targets) invalidateRoundQueries(qc, tournament.id, target.groupId);
    setOutcomes(results);
    setPhase('done');
  }

  const failed = outcomes.filter((o) => o.error);
  return (
    <Modal title={copy.title} brandHeader={{ label: 'Rodadas', icon: copy.icon }}
      onClose={onClose} dismissible={phase !== 'running'}>
      {phase === 'review' && (
        <div className="space-y-4 text-sm">
          {loading || checking ? (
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
                    : 'Depois de publicar, os enxadristas poderão consultar as mesas.'}</p>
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
                {plan.ok && <Button type="button" className="min-h-11" onClick={run}>{kind === 'generate' ? 'Gerar' : 'Publicar'} rodada {plan.roundNumber}</Button>}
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
            Rodada {plan.roundNumber} {copy.done} em {outcomes.length - failed.length} de {outcomes.length} grupos.
            {kind === 'generate' && !failed.length && ' Revise os rascunhos e publique.'}
          </p>
          {!!failed.length && (
            <div className={warningCard} role="alert">
              <p className="font-medium">Não deu certo em:</p>
              <ul className="mt-1 list-disc space-y-0.5 pl-5">
                {failed.map((o) => <li key={o.name} className="break-words"><strong>{o.name}</strong>: {o.error}</li>)}
              </ul>
              <p className="mt-1">Os demais grupos já foram {copy.done === 'gerada' ? 'gerados' : 'publicados'}. Resolva os que falharam pelo botão do próprio grupo.</p>
            </div>
          )}
          <div className="flex justify-end"><Button type="button" className="min-h-11 w-full sm:w-auto" onClick={onClose}>Fechar</Button></div>
        </div>
      )}
    </Modal>
  );
}
