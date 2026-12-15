import type { Round } from '../../types/database';

type NavigableRound = Pick<Round, 'id' | 'round_number' | 'status'>;
/** A string selects an existing round; a number selects preparation for that round. */
export type RoundSelection = string | number | null;

export function resolveRoundSelection(
  rounds: readonly NavigableRound[], limit: number, requestedId: string | null, prepare: string | null,
): RoundSelection {
  if (requestedId && rounds.some((round) => round.id === requestedId)) return requestedId;
  const target = prepare && /^\d+$/.test(prepare) ? Number(prepare) : 0;
  if (target > 0 && target <= limit) {
    return rounds.find((round) => round.round_number === target)?.id ?? target;
  }
  const ordered = [...rounds].sort((a, b) => b.round_number - a.round_number);
  const current = ordered.find((round) => round.status !== 'finished');
  if (current) return current.id;
  const last = ordered[0];
  if (!last) return 1;
  return last.round_number < limit ? last.round_number + 1 : last.id;
}

export function roundPreparationHref(slug: string, groupId: string, roundNumber: number, openAbsences = false): string {
  const query = new URLSearchParams({ group: groupId, prepare: String(roundNumber) });
  if (openAbsences) query.set('ausencias', '1');
  return `/admin/torneios/${encodeURIComponent(slug)}/rodadas?${query}`;
}

export function afterRoundFinishHref(slug: string, groupId: string, roundId: string): string {
  const query = new URLSearchParams({ encerrada: roundId });
  if (groupId) query.set('group', groupId);
  return `/admin/torneios/${encodeURIComponent(slug)}/classificacao?${query}`;
}

/** Recebe só as rodadas do grupo encerrado e não oferece ações de uma etapa já superada. */
export function nextRoundAction(
  rounds: readonly NavigableRound[], closed: NavigableRound, limit: number, tournamentStatus: string,
): 'generate' | 'review' | null {
  if (closed.status !== 'finished' || tournamentStatus !== 'ongoing' || closed.round_number >= limit) return null;
  const later = rounds.filter((round) => round.round_number > closed.round_number);
  if (!later.length) return 'generate';
  return later.length === 1 && later[0].round_number === closed.round_number + 1 && later[0].status === 'draft'
    ? 'review'
    : null;
}
