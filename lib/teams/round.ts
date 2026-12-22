// Rodada de torneio de duplas (docs/plano-torneio-duplas.md).
//
// O emparceiramento escolhe quais duplas se enfrentam (todos contra todos:
// tabela de Berger; suíço: bbpPairings com cada dupla como um jogador, ver
// lib/teams/swiss.ts). Aqui cada confronto vira 2 partidas individuais, sempre
// diretas: o membro 1 de uma dupla só enfrenta o membro 1 da outra, e o 2 o 2.
// Cada dupla tem uma partida de brancas e uma de pretas: na mesa do membro 1,
// a dupla que o emparceiramento pôs de brancas fica de brancas; na do membro 2,
// a outra. Assim as cores do membro 1 seguem as da dupla (que a tabela ou o
// motor já equilibram) e as do membro 2 são o oposto. Mesas corridas: o
// confronto k ocupa as mesas 2k−1 (membros 1) e 2k (membros 2).
import { bergerRoundPairs } from '@/lib/pairing/berger';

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

/**
 * Monta a rodada a partir dos confrontos já decididos, na ordem das mesas.
 * `white` é a dupla que o emparceiramento pôs de brancas: o membro 1 dela fica
 * de brancas na mesa 2k−1 e o membro 2 da outra dupla, na mesa 2k. Quem não tem
 * adversário folga.
 */
export function assembleTeamRound(
  pairs: ReadonlyArray<{ white: TeamSeed; black: TeamSeed | null }>,
): TeamRound {
  const pairings: TeamPairingPayload[] = [];
  const matches: TeamMatchPayload[] = [];
  let matchNumber = 0;
  const byes: TeamSeed[] = [];

  for (const { white, black } of pairs) {
    if (!black) { byes.push(white); continue; }
    matchNumber += 1;
    const games = [
      { white: white.members[0], black: black.members[0] },
      { white: black.members[1], black: white.members[1] },
    ];
    const boardBase = 2 * matchNumber - 1;
    games.forEach((g, i) => {
      pairings.push({ board: boardBase + i, white_tp: g.white, black_tp: g.black, bye_kind: null, points_w: null, points_b: null });
    });
    matches.push({
      match_number: matchNumber,
      team_a: white.id,
      team_b: black.id,
      crossed: false,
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
export function buildTeamRoundRobinRound(teams: readonly TeamSeed[], round: number): TeamRound {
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
  return assembleTeamRound(pairs);
}
