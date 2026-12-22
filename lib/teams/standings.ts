// Placar de confronto e classificação de duplas (docs/plano-torneio-duplas.md).
// Calculado a partir das partidas individuais; só entram rodadas publicadas
// (quem chama filtra) e confrontos com as 2 partidas decididas.

export type TeamPrimaryScore = 'match' | 'board';

export interface TeamGame {
  whiteTpId: string | null;
  blackTpId: string | null;
  result: string;
  whitePoints: number | null;
  blackPoints: number | null;
  isBye: boolean;
}

export interface TeamMatchInput {
  id: string;
  roundNumber: number;
  teamA: string;
  teamB: string | null;
  games: TeamGame[];
}

export interface TeamInfo {
  id: string;
  name: string;
  members: string[];
}

/** Pontos de cada lado de uma partida; null = sem resultado ainda. */
export function gamePoints(g: TeamGame): { white: number; black: number } | null {
  if (g.isBye) return { white: g.whitePoints ?? 1, black: 0 };
  switch (g.result) {
    case '1-0': return { white: 1, black: 0 };
    case '0-1': return { white: 0, black: 1 };
    case '1/2-1/2': return { white: 0.5, black: 0.5 };
    case 'forfeit_white': return { white: 0, black: 1 };
    case 'forfeit_black': return { white: 1, black: 0 };
    case 'double_forfeit': return { white: 0, black: 0 };
    case 'not_paired': return { white: g.whitePoints ?? 0, black: 0 };
    default: return null; // '*'
  }
}

export interface MatchScore {
  /** Pontos de partida de A e B (B é 0 na folga). */
  a: number;
  b: number;
  /** Pontos de confronto (2/1/0); null enquanto falta resultado. */
  matchA: number | null;
  matchB: number | null;
  complete: boolean;
}

/** Placar do confronto. `membersA` identifica as partidas de A pelos jogadores. */
export function matchScore(match: TeamMatchInput, membersA: ReadonlySet<string>): MatchScore {
  let a = 0;
  let b = 0;
  let complete = match.games.length > 0;
  for (const g of match.games) {
    const pts = gamePoints(g);
    if (!pts) { complete = false; continue; }
    const whiteIsA = g.whiteTpId != null && membersA.has(g.whiteTpId);
    a += whiteIsA ? pts.white : pts.black;
    b += whiteIsA ? pts.black : pts.white;
  }
  if (!match.teamB) {
    // Folga: vitória (2 de confronto).
    return { a, b: 0, matchA: complete ? 2 : null, matchB: null, complete };
  }
  if (!complete) return { a, b, matchA: null, matchB: null, complete };
  const matchA = a > b ? 2 : a < b ? 0 : 1;
  return { a, b, matchA, matchB: 2 - matchA, complete };
}

export interface TeamStandingRow {
  teamId: string;
  name: string;
  rank: number;
  matchPoints: number;
  boardPoints: number;
  played: number;
  wins: number;
  draws: number;
  losses: number;
  /** Sonneborn-Berger de equipes: pontos de confronto do adversário × pontos de partida feitos contra ele. */
  sonnebornBerger: number;
  /** Buchholz: soma do critério principal dos adversários. */
  buchholz: number;
}

/**
 * Ordem: critério principal, o outro critério, confronto direto (só entre duas
 * duplas empatadas), Sonneborn-Berger, Buchholz e nome.
 */
export function computeTeamStandings(
  teams: readonly TeamInfo[],
  matches: readonly TeamMatchInput[],
  primary: TeamPrimaryScore,
): TeamStandingRow[] {
  const membersOf = new Map(teams.map((t) => [t.id, new Set(t.members)]));
  const rows = new Map<string, TeamStandingRow>(teams.map((t) => [t.id, {
    teamId: t.id, name: t.name, rank: 0, matchPoints: 0, boardPoints: 0,
    played: 0, wins: 0, draws: 0, losses: 0, sonnebornBerger: 0, buchholz: 0,
  }]));
  const results: Array<{ team: string; opp: string | null; board: number; match: number }> = [];

  for (const m of matches) {
    const s = matchScore(m, membersOf.get(m.teamA) ?? new Set());
    if (!s.complete || s.matchA == null) continue;
    const ra = rows.get(m.teamA);
    if (ra) {
      ra.matchPoints += s.matchA; ra.boardPoints += s.a; ra.played += 1;
      if (s.matchA === 2) ra.wins += 1; else if (s.matchA === 1) ra.draws += 1; else ra.losses += 1;
      results.push({ team: m.teamA, opp: m.teamB, board: s.a, match: s.matchA });
    }
    if (m.teamB && s.matchB != null) {
      const rb = rows.get(m.teamB);
      if (rb) {
        rb.matchPoints += s.matchB; rb.boardPoints += s.b; rb.played += 1;
        if (s.matchB === 2) rb.wins += 1; else if (s.matchB === 1) rb.draws += 1; else rb.losses += 1;
        results.push({ team: m.teamB, opp: m.teamA, board: s.b, match: s.matchB });
      }
    }
  }

  const primaryOf = (r: TeamStandingRow) => (primary === 'match' ? r.matchPoints : r.boardPoints);
  const secondaryOf = (r: TeamStandingRow) => (primary === 'match' ? r.boardPoints : r.matchPoints);

  for (const res of results) {
    if (!res.opp) continue;
    const row = rows.get(res.team)!;
    const opp = rows.get(res.opp);
    if (!opp) continue;
    row.sonnebornBerger += opp.matchPoints * res.board;
    row.buchholz += primaryOf(opp);
  }

  const headToHead = (x: string, y: string): number => {
    let px = 0; let py = 0;
    for (const r of results) {
      if (r.team === x && r.opp === y) px += primary === 'match' ? r.match : r.board;
      if (r.team === y && r.opp === x) py += primary === 'match' ? r.match : r.board;
    }
    return px - py;
  };

  const keys = (r: TeamStandingRow) => [primaryOf(r), secondaryOf(r)];
  const sameKeys = (x: TeamStandingRow, y: TeamStandingRow) =>
    primaryOf(x) === primaryOf(y) && secondaryOf(x) === secondaryOf(y);

  const list = [...rows.values()];
  list.sort((x, y) => {
    const [px, sx] = keys(x);
    const [py, sy] = keys(y);
    if (px !== py) return py - px;
    if (sx !== sy) return sy - sx;
    // Confronto direto só desempata quando exatamente duas duplas estão empatadas.
    const tied = list.filter((r) => sameKeys(r, x));
    if (tied.length === 2) {
      const h = headToHead(x.teamId, y.teamId);
      if (h !== 0) return -h;
    }
    if (x.sonnebornBerger !== y.sonnebornBerger) return y.sonnebornBerger - x.sonnebornBerger;
    if (x.buchholz !== y.buchholz) return y.buchholz - x.buchholz;
    return x.name.localeCompare(y.name, 'pt-BR');
  });

  list.forEach((r, i) => {
    const prev = list[i - 1];
    const tiedWithPrev = prev && sameKeys(prev, r)
      && prev.sonnebornBerger === r.sonnebornBerger && prev.buchholz === r.buchholz
      && headToHead(prev.teamId, r.teamId) === 0;
    r.rank = tiedWithPrev ? prev.rank : i + 1;
  });
  return list;
}
