import { describe, it, expect } from 'vitest';
import { buildTeamRoundRobinRound, colorHistory, matchGames, type Color, type TeamSeed } from '../round';
import { roundRobinTotalRounds } from '@/lib/pairing/berger';

function teams(n: number): TeamSeed[] {
  return Array.from({ length: n }, (_, i) => ({
    id: `T${i + 1}`, startno: i + 1, members: [`T${i + 1}a`, `T${i + 1}b`] as [string, string],
  }));
}

/** Simula o torneio inteiro, acumulando o histórico de cores como a geração real. */
function playAll(n: number) {
  const ts = teams(n);
  const total = roundRobinTotalRounds(n);
  const games: Array<{ roundNumber: number; whiteTpId: string | null; blackTpId: string | null; isBye: boolean }> = [];
  const rounds = [];
  for (let r = 1; r <= total; r++) {
    const round = buildTeamRoundRobinRound(ts, r, colorHistory(games));
    rounds.push(round);
    for (const p of round.pairings) {
      games.push({ roundNumber: r, whiteTpId: p.white_tp, blackTpId: p.black_tp, isBye: p.bye_kind != null });
    }
  }
  return { ts, total, rounds, games };
}

describe('buildTeamRoundRobinRound', () => {
  it('cada dupla enfrenta todas as outras uma vez', () => {
    for (const n of [4, 5, 6, 7]) {
      const { rounds } = playAll(n);
      const seen = new Set<string>();
      for (const r of rounds) {
        for (const m of r.matches) {
          if (!m.team_b) continue;
          const key = [m.team_a, m.team_b].sort().join('-');
          expect(seen.has(key)).toBe(false);
          seen.add(key);
        }
      }
      expect(seen.size).toBe((n * (n - 1)) / 2);
    }
  });

  it('rodada ímpar direta, par cruzada', () => {
    const ts = teams(4);
    const r1 = buildTeamRoundRobinRound(ts, 1, new Map());
    const r2 = buildTeamRoundRobinRound(ts, 2, new Map());
    for (const p of r1.pairings) {
      const sameOrder = (p.white_tp.endsWith('a') && p.black_tp!.endsWith('a')) || (p.white_tp.endsWith('b') && p.black_tp!.endsWith('b'));
      expect(sameOrder).toBe(true);
    }
    for (const p of r2.pairings) {
      const crossed = p.white_tp.slice(-1) !== p.black_tp!.slice(-1);
      expect(crossed).toBe(true);
    }
    expect(r1.matches.every((m) => !m.crossed)).toBe(true);
    expect(r2.matches.every((m) => m.crossed)).toBe(true);
  });

  it('mesas corridas: confronto k nas mesas 2k-1 e 2k', () => {
    const r = buildTeamRoundRobinRound(teams(6), 1, new Map());
    expect(r.pairings.map((p) => p.board)).toEqual([1, 2, 3, 4, 5, 6]);
    r.matches.forEach((m) => {
      const boards = r.pairings.filter((p) => m.games.some((g) => g.white_tp === p.white_tp)).map((p) => p.board);
      expect(boards).toEqual([2 * m.match_number - 1, 2 * m.match_number]);
    });
  });

  it('cada dupla tem uma partida de brancas e uma de pretas por confronto', () => {
    const { rounds } = playAll(6);
    for (const r of rounds) {
      for (const m of r.matches) {
        const games = r.pairings.filter((p) => m.games.some((g) => g.white_tp === p.white_tp));
        const whitesA = games.filter((p) => p.white_tp.slice(0, -1) === m.team_a).length;
        expect(whitesA).toBe(1);
      }
    }
  });

  it('número ímpar: a dupla de folga ganha bye de 1 ponto para cada membro', () => {
    const r = buildTeamRoundRobinRound(teams(5), 1, new Map());
    const bye = r.matches.find((m) => m.team_b === null)!;
    expect(bye).toBeTruthy();
    const byePairings = r.pairings.filter((p) => p.bye_kind === 'pairing');
    expect(byePairings).toHaveLength(2);
    expect(byePairings.every((p) => p.points_w === 1 && p.board === null && p.white_tp.startsWith(bye.team_a))).toBe(true);
    expect(r.pairings.filter((p) => p.board != null)).toHaveLength(4);
  });

  it('cada jogador enfrenta o membro 1 e o 2 das outras duplas em quantidades iguais (±1)', () => {
    const { games } = playAll(6);
    const vs = new Map<string, { a: number; b: number }>();
    for (const g of games) {
      if (g.isBye || !g.blackTpId) continue;
      for (const [me, opp] of [[g.whiteTpId!, g.blackTpId], [g.blackTpId, g.whiteTpId!]]) {
        const c = vs.get(me) ?? { a: 0, b: 0 };
        if (opp.endsWith('a')) c.a += 1; else c.b += 1;
        vs.set(me, c);
      }
    }
    for (const c of vs.values()) expect(Math.abs(c.a - c.b)).toBeLessThanOrEqual(1);
  });

  it('ninguém joga três vezes seguidas com a mesma cor', () => {
    for (const n of [4, 6, 8]) {
      const { games, total } = playAll(n);
      const byPlayer = new Map<string, Color[]>();
      for (let r = 1; r <= total; r++) {
        for (const g of games.filter((x) => x.roundNumber === r && !x.isBye)) {
          byPlayer.set(g.whiteTpId!, [...(byPlayer.get(g.whiteTpId!) ?? []), 'w']);
          byPlayer.set(g.blackTpId!, [...(byPlayer.get(g.blackTpId!) ?? []), 'b']);
        }
      }
      for (const seq of byPlayer.values()) {
        expect(seq.join('')).not.toMatch(/www|bbb/);
      }
    }
  });
});

describe('matchGames', () => {
  it('sem histórico, a dupla A fica de brancas no jogo 1', () => {
    const g = matchGames(['A1', 'A2'], ['B1', 'B2'], false, new Map());
    expect(g).toEqual([{ white: 'A1', black: 'B1' }, { white: 'B2', black: 'A2' }]);
  });

  it('inverte o arranjo para não repetir cor', () => {
    const history = new Map<string, Color[]>([['A1', ['w']], ['B2', ['w']], ['A2', ['b']], ['B1', ['b']]]);
    const g = matchGames(['A1', 'A2'], ['B1', 'B2'], false, history);
    expect(g).toEqual([{ white: 'B1', black: 'A1' }, { white: 'A2', black: 'B2' }]);
  });
});
