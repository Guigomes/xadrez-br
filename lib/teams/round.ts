// Rodada de torneio de duplas (docs/plano-torneio-duplas.md).
//
// O emparceiramento escolhe quais duplas se enfrentam (todos contra todos:
// tabela de Berger; suíço: bbpPairings com cada dupla como um jogador, ver
// lib/teams/swiss.ts). Aqui cada confronto vira 2 partidas individuais:
// rodadas ímpares são diretas (A1×B1, A2×B2) e pares são cruzadas (A1×B2,
// A2×B1), igual para todos os confrontos da rodada. Cada dupla tem uma partida
// de brancas e uma de pretas; entre os dois arranjos possíveis, fica o que
// melhor alterna as cores de cada jogador. Mesas corridas: o confronto k
// ocupa as mesas 2k−1 e 2k.
import { bergerRoundPairs } from '@/lib/pairing/berger';

export type Color = 'w' | 'b';

export interface TeamSeed {
  id: string;
  /** Ranking inicial (1..n), define o lugar na tabela de Berger. */
  startno: number;
  /** Participações na ordem de cadastro (membro 1, membro 2). */
  members: [string, string];
}

export interface TeamPairingPayload {
  board: number | null;
  white_tp: string;
  black_tp: string | null;
  bye_kind: 'pairing' | null;
  points_w: number | null;
  points_b: null;
}

export interface TeamMatchPayload {
  match_number: number;
  team_a: string;
  team_b: string | null;
  crossed: boolean;
  games: Array<{ game: number; white_tp: string }>;
}

export interface TeamRound {
  pairings: TeamPairingPayload[];
  matches: TeamMatchPayload[];
}

/** Rodada par = confronto cruzado. */
export function isCrossedRound(round: number): boolean {
  return round % 2 === 0;
}

/** Custo de dar a cor `c` a quem jogou `history` (mais antigo primeiro). */
export function colorPenalty(history: readonly Color[] | undefined, c: Color): number {
  if (!history?.length) return 0;
  const last = history[history.length - 1];
  const prev = history[history.length - 2];
  let cost = 0;
  if (last === c) cost += 1;
  if (last === c && prev === c) cost += 10; // três seguidas com a mesma cor
  const whites = history.filter((h) => h === 'w').length;
  const diff = whites - (history.length - whites) + (c === 'w' ? 1 : -1);
  if (Math.abs(diff) > 2) cost += 5;
  return cost;
}

/**
 * As 2 partidas de um confronto. `a` é a dupla que a tabela indicou de brancas:
 * em empate de custo, o membro dela no jogo 1 fica de brancas.
 */
export function matchGames(
  a: [string, string],
  b: [string, string],
  crossed: boolean,
  history: ReadonlyMap<string, readonly Color[]>,
): Array<{ white: string; black: string }> {
  // Quem enfrenta quem.
  const g1: [string, string] = [a[0], crossed ? b[1] : b[0]];
  const g2: [string, string] = [a[1], crossed ? b[0] : b[1]];

  // Arranjo 1: A de brancas no jogo 1, B de brancas no jogo 2. Arranjo 2: o inverso.
  const cost = (whites: string[], blacks: string[]) =>
    whites.reduce((s, tp) => s + colorPenalty(history.get(tp), 'w'), 0)
    + blacks.reduce((s, tp) => s + colorPenalty(history.get(tp), 'b'), 0);
  const opt1 = cost([g1[0], g2[1]], [g1[1], g2[0]]);
  const opt2 = cost([g1[1], g2[0]], [g1[0], g2[1]]);

  if (opt2 < opt1) {
    return [{ white: g1[1], black: g1[0] }, { white: g2[0], black: g2[1] }];
  }
  return [{ white: g1[0], black: g1[1] }, { white: g2[1], black: g2[0] }];
}

/**
 * Monta a rodada a partir dos confrontos já decididos, na ordem das mesas.
 * `white` é a dupla que o emparceiramento pôs de brancas: o membro dela fica
 * de brancas na mesa de número menor (2k−1). Quem não tem adversário folga.
 */
export function assembleTeamRound(
  pairs: ReadonlyArray<{ white: TeamSeed; black: TeamSeed | null }>,
  round: number,
  history: ReadonlyMap<string, readonly Color[]>,
): TeamRound {
  const crossed = isCrossedRound(round);
  const pairings: TeamPairingPayload[] = [];
  const matches: TeamMatchPayload[] = [];
  let matchNumber = 0;
  const byes: TeamSeed[] = [];

  for (const { white, black } of pairs) {
    if (!black) { byes.push(white); continue; }
    matchNumber += 1;
    const raw = matchGames(white.members, black.members, crossed, history);
    const games = white.members.includes(raw[0].white) ? raw : [raw[1], raw[0]];
    const boardBase = 2 * matchNumber - 1;
    games.forEach((g, i) => {
      pairings.push({ board: boardBase + i, white_tp: g.white, black_tp: g.black, bye_kind: null, points_w: null, points_b: null });
    });
    matches.push({
      match_number: matchNumber,
      team_a: white.id,
      team_b: black.id,
      crossed,
      games: games.map((g, i) => ({ game: i + 1, white_tp: g.white })),
    });
  }

  // Folga vale vitória: cada membro recebe o bye de 1 ponto (2 de partida, 2 de confronto).
  for (const team of byes) {
    matchNumber += 1;
    team.members.forEach((tp) => {
      pairings.push({ board: null, white_tp: tp, black_tp: null, bye_kind: 'pairing', points_w: 1, points_b: null });
    });
    matches.push({
      match_number: matchNumber,
      team_a: team.id,
      team_b: null,
      crossed: false,
      games: team.members.map((tp, i) => ({ game: i + 1, white_tp: tp })),
    });
  }

  return { pairings, matches };
}

/** Rodada `round` de um todos contra todos entre duplas. */
export function buildTeamRoundRobinRound(
  teams: readonly TeamSeed[],
  round: number,
  history: ReadonlyMap<string, readonly Color[]>,
): TeamRound {
  if (teams.length < 2) throw new Error('São necessárias pelo menos 2 duplas.');
  const ordered = [...teams].sort((x, y) => x.startno - y.startno);
  const n = ordered.length % 2 === 0 ? ordered.length : ordered.length + 1;
  const bySlot = (slot: number) => ordered[slot - 1]; // slot n com campo ímpar = fantasma
  const pairs = bergerRoundPairs(n, round).map((pair) => {
    const white = bySlot(pair.white);
    const black = bySlot(pair.black);
    return white && black ? { white, black } : { white: (white ?? black)!, black: null };
  });
  // Folgas por último (mesmas mesas da fase 1).
  pairs.sort((x, y) => Number(x.black === null) - Number(y.black === null));
  return assembleTeamRound(pairs, round, history);
}

/** Histórico de cores por participação, a partir das partidas das rodadas anteriores. */
export function colorHistory(
  games: ReadonlyArray<{ roundNumber: number; whiteTpId: string | null; blackTpId: string | null; isBye: boolean }>,
): Map<string, Color[]> {
  const out = new Map<string, Color[]>();
  const sorted = [...games].sort((a, b) => a.roundNumber - b.roundNumber);
  for (const g of sorted) {
    if (g.isBye || !g.whiteTpId || !g.blackTpId) continue;
    out.set(g.whiteTpId, [...(out.get(g.whiteTpId) ?? []), 'w']);
    out.set(g.blackTpId, [...(out.get(g.blackTpId) ?? []), 'b']);
  }
  return out;
}
