import type { TiebreakKey, TournamentType } from '@/types/database';
import { roundRobinTotalRounds } from './berger';

/**
 * Sistema, rodadas e desempate de um grupo de emparceiramento (migration
 * 20261210120000). O que o grupo não define segue o torneio.
 */

export type GroupSystem = 'swiss' | 'round_robin';

export interface GroupSettings {
  pairing_system?: GroupSystem | null;
  rounds_count?: number | null;
  tiebreak_order?: TiebreakKey[] | string[] | null;
}

export interface TournamentSettings {
  tournament_type: TournamentType | string;
  rounds_count: number;
  tiebreak_order?: TiebreakKey[] | string[] | null;
  /** Duplas: quem entra no rodízio são as equipes, não os enxadristas. */
  format?: 'individual' | 'team' | string | null;
  team_size?: number | null;
}

export const GROUP_SYSTEM_LABEL: Record<GroupSystem, string> = {
  swiss: 'Suíço',
  round_robin: 'Todos contra todos',
};

/** Desempate sugerido ao passar um grupo para todos contra todos. */
export const ROUND_ROBIN_TIEBREAKS: TiebreakKey[] = ['sonneborn_berger', 'wins'];

export function groupSystem(group: GroupSettings | null | undefined, t: TournamentSettings): GroupSystem {
  const system = group?.pairing_system ?? t.tournament_type;
  return system === 'round_robin' ? 'round_robin' : 'swiss';
}

/**
 * Rodadas previstas do grupo. Em todos contra todos, sai do número de enxadristas
 * quando ele é conhecido (n-1 par, n ímpar); a geração grava esse número no grupo.
 */
export function groupRounds(group: GroupSettings | null | undefined, t: TournamentSettings, playerCount?: number): number {
  const units = t.format === 'team' && playerCount ? Math.floor(playerCount / (t.team_size || 2)) : playerCount;
  if (groupSystem(group, t) === 'round_robin' && units && units >= 2) {
    return roundRobinTotalRounds(units);
  }
  return group?.rounds_count ?? t.rounds_count;
}

export function groupTiebreaks(group: GroupSettings | null | undefined, t: TournamentSettings): TiebreakKey[] {
  return ((group?.tiebreak_order?.length ? group.tiebreak_order : t.tiebreak_order) ?? []) as TiebreakKey[];
}

/** "6 rodadas" ou "5 a 7 rodadas" quando os grupos diferem. */
export function roundsLabel(counts: number[]): string {
  const valid = counts.filter((n) => n > 0);
  if (!valid.length) return '';
  const min = Math.min(...valid);
  const max = Math.max(...valid);
  return min === max ? `${min} rodada${min === 1 ? '' : 's'}` : `${min} a ${max} rodadas`;
}

/** "Suíço", "Todos contra todos" ou "Suíço e todos contra todos (por grupo)". */
export function systemsLabel(systems: GroupSystem[]): string {
  const unique = [...new Set(systems)];
  if (unique.length === 1) return GROUP_SYSTEM_LABEL[unique[0]];
  return 'Suíço e todos contra todos (por grupo)';
}

export interface GroupSummaryInput extends GroupSettings {
  id: string;
  name: string;
}

/**
 * Resumo para as páginas do torneio: rodadas ("6" ou "5 a 7"), maior número de
 * rodadas, sistema e os grupos com desempate próprio. Sem grupo, vale o torneio.
 * Só fala em sistema por grupo quando algum grupo escolheu o seu.
 */
export function summarizeGroups(
  groups: GroupSummaryInput[],
  t: TournamentSettings,
  playersByGroup: Map<string, number> = new Map(),
) {
  if (!groups.length) {
    return { roundsText: roundsLabel([t.rounds_count]), maxRounds: t.rounds_count, systemText: null, ownTiebreaks: [] };
  }
  const counts = groups.map((g) => groupRounds(g, t, playersByGroup.get(g.id)));
  const anyOwnSystem = groups.some((g) => g.pairing_system);
  return {
    roundsText: roundsLabel(counts),
    maxRounds: Math.max(...counts),
    systemText: anyOwnSystem ? systemsLabel(groups.map((g) => groupSystem(g, t))) : null,
    ownTiebreaks: groups
      .filter((g) => g.tiebreak_order?.length)
      .map((g) => ({ id: g.id, name: g.name, order: groupTiebreaks(g, t) })),
  };
}
