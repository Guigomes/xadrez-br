/**
 * Gerar e publicar rodadas de todos os grupos de emparceiramento de uma vez.
 * A lógica de "pode ou não" fica aqui, pura, para o modal explicar o que bloqueia.
 * Regra: só vale quando todas as rodadas anteriores de todos os grupos estão encerradas
 * e os grupos estão na mesma rodada. Grupos que já jogaram tudo ou estão vazios são pulados.
 */

export interface BatchRound { id: string; round_number: number; status: string }

export interface BatchGroupInput {
  id: string;
  name: string;
  /** Rodadas previstas do grupo (suíço: do grupo/torneio; rodízio: n-1 ou n). */
  totalRounds: number;
  playerCount: number;
  rounds: BatchRound[];
}

export interface BatchTarget { groupId: string; name: string; roundId: string | null; roundNumber: number }
export interface BatchNote { name: string | null; text: string }

export interface BatchPlan {
  ok: boolean;
  /** Rodada que será gerada ou publicada (null se nada a fazer). */
  roundNumber: number | null;
  targets: BatchTarget[];
  skipped: BatchNote[];
  blockers: BatchNote[];
  /** Mensagem quando não há bloqueio nem alvo (nada a fazer). */
  empty: string | null;
}

const isOpen = (status: string) => status === 'ongoing' || status === 'pending';

function lastOf(rounds: readonly BatchRound[]): BatchRound | undefined {
  return [...rounds].sort((a, b) => a.round_number - b.round_number).at(-1);
}

function isComplete(g: BatchGroupInput): boolean {
  const last = lastOf(g.rounds);
  return !!last && last.status === 'finished' && last.round_number >= g.totalRounds;
}

function tournamentBlock(tournamentStatus: string): string | null {
  if (tournamentStatus === 'finished' || tournamentStatus === 'cancelled') return 'O torneio já foi encerrado.';
  if (tournamentStatus !== 'ongoing') return 'Inicie o torneio antes de gerar ou publicar rodadas.';
  return null;
}

const plural = (n: number) => `${n} grupo${n === 1 ? '' : 's'}`;

function mixedRoundsBlocker(numbers: Map<number, string[]>): BatchNote | null {
  if (numbers.size <= 1) return null;
  const parts = [...numbers.entries()].sort((a, b) => a[0] - b[0])
    .map(([n, names]) => `rodada ${n}: ${names.join(', ')}`);
  return {
    name: null,
    text: `Os grupos estão em rodadas diferentes (${parts.join('; ')}). Deixe todos na mesma rodada ou use o botão de cada grupo.`,
  };
}

export function planBatchGenerate(groups: readonly BatchGroupInput[], tournamentStatus: string): BatchPlan {
  const plan: BatchPlan = { ok: false, roundNumber: null, targets: [], skipped: [], blockers: [], empty: null };
  const blocked = tournamentBlock(tournamentStatus);
  if (blocked) { plan.blockers.push({ name: null, text: blocked }); return plan; }

  const numbers = new Map<number, string[]>();
  const note = (n: number, name: string) => numbers.set(n, [...(numbers.get(n) ?? []), name]);

  for (const g of groups) {
    const last = lastOf(g.rounds);
    if (g.playerCount === 0) { plan.skipped.push({ name: g.name, text: 'sem enxadristas.' }); continue; }
    if (isComplete(g)) { plan.skipped.push({ name: g.name, text: `já jogou as ${g.totalRounds} rodadas.` }); continue; }
    if (last && isOpen(last.status)) {
      plan.blockers.push({ name: g.name, text: `a rodada ${last.round_number} ainda não foi encerrada.` });
      continue;
    }
    if (last?.status === 'draft') {
      plan.skipped.push({ name: g.name, text: `a rodada ${last.round_number} já está em rascunho.` });
      note(last.round_number, g.name);
      continue;
    }
    const next = (last?.round_number ?? 0) + 1;
    if (next > g.totalRounds) { plan.skipped.push({ name: g.name, text: `já jogou as ${g.totalRounds} rodadas.` }); continue; }
    plan.targets.push({ groupId: g.id, name: g.name, roundId: null, roundNumber: next });
    note(next, g.name);
  }

  const mixed = mixedRoundsBlocker(numbers);
  if (mixed) plan.blockers.push(mixed);
  plan.roundNumber = plan.targets[0]?.roundNumber ?? null;
  if (!plan.blockers.length && !plan.targets.length) plan.empty = 'Nenhum grupo precisa de uma rodada nova agora.';
  plan.ok = !plan.blockers.length && plan.targets.length > 0;
  return plan;
}

export function planBatchPublish(groups: readonly BatchGroupInput[], tournamentStatus: string): BatchPlan {
  const plan: BatchPlan = { ok: false, roundNumber: null, targets: [], skipped: [], blockers: [], empty: null };
  const blocked = tournamentBlock(tournamentStatus);
  if (blocked) { plan.blockers.push({ name: null, text: blocked }); return plan; }

  const drafts = new Map<number, string[]>();
  for (const g of groups) {
    const last = lastOf(g.rounds);
    if (last?.status === 'draft') drafts.set(last.round_number, [...(drafts.get(last.round_number) ?? []), g.name]);
  }
  const mixed = mixedRoundsBlocker(drafts);
  if (mixed) plan.blockers.push({ ...mixed, text: mixed.text.replace('estão em rodadas diferentes', 'têm rascunhos de rodadas diferentes') });
  const draftNumber = drafts.size === 1 ? [...drafts.keys()][0] : null;

  for (const g of groups) {
    const last = lastOf(g.rounds);
    if (g.playerCount === 0) { plan.skipped.push({ name: g.name, text: 'sem enxadristas.' }); continue; }
    if (isComplete(g)) { plan.skipped.push({ name: g.name, text: `já jogou as ${g.totalRounds} rodadas.` }); continue; }
    if (last?.status === 'draft') {
      plan.targets.push({ groupId: g.id, name: g.name, roundId: last.id, roundNumber: last.round_number });
      continue;
    }
    if (draftNumber === null) continue;
    if (last && last.round_number >= draftNumber) {
      plan.skipped.push({ name: g.name, text: `a rodada ${last.round_number} já foi publicada.` });
      continue;
    }
    if (last && isOpen(last.status)) {
      plan.blockers.push({ name: g.name, text: `a rodada ${last.round_number} ainda não foi encerrada.` });
      continue;
    }
    plan.blockers.push({ name: g.name, text: `não tem rascunho da rodada ${draftNumber}. Gere antes.` });
  }

  plan.roundNumber = draftNumber;
  if (!plan.blockers.length && !plan.targets.length) plan.empty = 'Não há rascunho de rodada para publicar. Gere as rodadas primeiro.';
  plan.ok = !plan.blockers.length && plan.targets.length > 0;
  return plan;
}

/**
 * Encerrar a rodada em andamento de todos os grupos. Grupos em rodadas diferentes podem
 * encerrar juntos (cada um a sua); quem não tem rodada em andamento fica de fora.
 * Resultados faltando não bloqueiam o plano: o modal confere as mesas e separa os grupos
 * incompletos com `withPendingResults`.
 */
export function planBatchFinish(groups: readonly BatchGroupInput[], tournamentStatus: string): BatchPlan {
  const plan: BatchPlan = { ok: false, roundNumber: null, targets: [], skipped: [], blockers: [], empty: null };
  if (tournamentStatus !== 'ongoing') {
    plan.blockers.push({ name: null, text: tournamentStatus === 'finished' ? 'O torneio já foi encerrado.' : 'O torneio não está em andamento.' });
    return plan;
  }
  for (const g of groups) {
    const last = lastOf(g.rounds);
    if (last?.status === 'ongoing') {
      plan.targets.push({ groupId: g.id, name: g.name, roundId: last.id, roundNumber: last.round_number });
      continue;
    }
    if (g.playerCount === 0) { plan.skipped.push({ name: g.name, text: 'sem enxadristas.' }); continue; }
    if (!last) { plan.skipped.push({ name: g.name, text: 'ainda não tem rodada publicada.' }); continue; }
    if (last.status === 'draft') { plan.skipped.push({ name: g.name, text: `a rodada ${last.round_number} ainda está em rascunho.` }); continue; }
    if (last.status === 'finished') { plan.skipped.push({ name: g.name, text: `a rodada ${last.round_number} já foi encerrada.` }); continue; }
    plan.skipped.push({ name: g.name, text: `a rodada ${last.round_number} não está em andamento.` });
  }
  const numbers = new Set(plan.targets.map((t) => t.roundNumber));
  plan.roundNumber = numbers.size === 1 ? [...numbers][0] : null;
  if (!plan.targets.length) plan.empty = 'Nenhum grupo tem rodada em andamento.';
  plan.ok = plan.targets.length > 0;
  return plan;
}

/**
 * Separa os grupos com mesas sem resultado (`pending`: grupo → mesas faltando). Eles saem dos
 * alvos e viram aviso; o plano continua valendo para os grupos completos.
 */
export function withPendingResults(plan: BatchPlan, pending: ReadonlyMap<string, number>): { plan: BatchPlan; pending: BatchNote[] } {
  const notes: BatchNote[] = [];
  const targets = plan.targets.filter((t) => {
    const missing = pending.get(t.groupId) ?? 0;
    if (missing > 0) notes.push({ name: t.name, text: `${missing} mesa${missing === 1 ? '' : 's'} sem resultado na rodada ${t.roundNumber}.` });
    return missing === 0;
  });
  const numbers = new Set(targets.map((t) => t.roundNumber));
  return {
    plan: { ...plan, targets, roundNumber: numbers.size === 1 ? [...numbers][0] : null, ok: plan.ok && targets.length > 0 },
    pending: notes,
  };
}

/** Texto curto do que o botão vai fazer, para o modal de confirmação. */
export function batchPlanSummary(plan: BatchPlan, verb: 'gerar' | 'publicar' | 'encerrar'): string {
  if (!plan.targets.length) return '';
  const round = plan.roundNumber === null ? 'a rodada em andamento' : `a rodada ${plan.roundNumber}`;
  return `Vou ${verb} ${round} em ${plural(plan.targets.length)}.`;
}
