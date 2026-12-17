import type { RoundStatus } from '@/types/database';

/** Publishing freezes the seats, including when a finished round is reopened. */
export function canEditPairings(round: { status: RoundStatus; published_at: string | null }): boolean {
  return round.status === 'draft' && round.published_at === null;
}

export function canReturnRoundToDraft(round: { status: RoundStatus }, isLatest: boolean): boolean {
  return isLatest && (round.status === 'ongoing' || round.status === 'finished');
}

export function countEnteredResults(pairings: ReadonlyArray<{ is_bye: boolean; result: string }>): number {
  return pairings.filter((pairing) => !pairing.is_bye && pairing.result !== '*').length;
}

export function pendingRoundResultsMessage(count?: number): string {
  const missing = count === 1 ? 'Falta o resultado de 1 mesa.'
    : count ? `Faltam resultados de ${count} mesas.` : 'Ainda há mesas sem resultado.';
  return `${missing} Lance os resultados no painel para encerrar a rodada.`;
}

/** Trata resultados pendentes detectados pelo servidor após a última leitura. */
export function pendingRoundResultsError(message: string): string | null {
  const match = /^PENDING_RESULTS:\s*(\d+)?/.exec(message);
  return match ? pendingRoundResultsMessage(match[1] ? Number(match[1]) : undefined) : null;
}

/**
 * Agregação de rodada por número — fonte única. Um torneio multi-grupo tem
 * UMA linha em `rounds` por (round_number × pairing_group) (migration 007),
 * então "a rodada 3" na verdade são N linhas, uma por grupo. Estas funções
 * colapsam isso num único status/resumo por número de rodada.
 *
 * Antes essa lógica vivia duplicada em app/torneios/[slug]/rodadas/page.tsx
 * e app/torneios/[slug]/classificacao/page.tsx; a ferramenta do Gambito
 * (lib/chat/tools.ts) precisava da mesma coisa, então virou helper.
 *
 * `draft` é DELIBERADAMENTE excluído do resumo (summarizeRounds) — rascunho é
 * visível pro organizador via RLS, mas não é "rodada que já aconteceu"; a
 * contagem de rascunhos volta à parte pra quem precisar dela.
 */
export type AggregatableRoundStatus = 'pending' | 'ongoing' | 'finished';

/** finished só se TODOS os grupos terminaram; ongoing se ALGUM está em jogo; senão pending. */
export function aggregateRoundStatus(statuses: AggregatableRoundStatus[]): AggregatableRoundStatus {
  if (statuses.length === 0) return 'pending';
  if (statuses.every((s) => s === 'finished')) return 'finished';
  if (statuses.some((s) => s === 'ongoing')) return 'ongoing';
  return 'pending';
}

export interface RoundSummary {
  roundNumber: number;
  status: AggregatableRoundStatus;
  /** Mais antigo published_at entre os grupos daquele número (null se nenhum publicado). */
  publishedAt: string | null;
  /** Quantas linhas (grupos) esse número de rodada tem. */
  groupCount: number;
}

interface RoundRow {
  round_number: number;
  status: RoundStatus;
  published_at?: string | null;
}

export interface RoundsSummary {
  /** Rodadas não-rascunho, ordenadas por número. */
  rounds: RoundSummary[];
  /** Linhas em status 'draft' (não entram em `rounds`). */
  draftCount: number;
}

export function summarizeRounds(rows: RoundRow[]): RoundsSummary {
  const byNumber = new Map<number, { statuses: AggregatableRoundStatus[]; publishedAt: string | null; groupCount: number }>();
  let draftCount = 0;

  for (const r of rows) {
    if (r.status === 'draft') {
      draftCount += 1;
      continue;
    }
    const n = r.round_number;
    const slot = byNumber.get(n) ?? { statuses: [], publishedAt: null, groupCount: 0 };
    slot.statuses.push(r.status);
    slot.groupCount += 1;
    const pub = r.published_at ?? null;
    if (pub && (!slot.publishedAt || pub < slot.publishedAt)) slot.publishedAt = pub;
    byNumber.set(n, slot);
  }

  const rounds = Array.from(byNumber.entries())
    .map(([roundNumber, info]) => ({
      roundNumber,
      status: aggregateRoundStatus(info.statuses),
      publishedAt: info.publishedAt,
      groupCount: info.groupCount,
    }))
    .sort((a, b) => a.roundNumber - b.roundNumber);

  return { rounds, draftCount };
}
