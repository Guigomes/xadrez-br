import { describe, it, expect } from 'vitest';
import { buildTeamRoundRobinRound, type TeamSeed } from '../round';

type Color = 'w' | 'b';
import { roundRobinTotalRounds } from '@/lib/pairing/berger';

function teams(n: number): TeamSeed[] {
  return Array.from({ length: n }, (_, i) => ({
    id: `T${i + 1}`, startno: i + 1, members: [`T${i + 1}a`, `T${i + 1}b`] as [string, string],
  }));
}

/** Simula o torneio inteiro. */
function playAll(n: number) {
  const ts = teams(n);
  const total = roundRobinTotalRounds(n);
  const games: Array<{ roundNumber: number; whiteTpId: string | null; blackTpId: string | null; isBye: boolean }> = [];
  const rounds = [];
  for (let r = 1; r <= total; r++) {
    const round = buildTeamRoundRobinRound(ts, r);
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

  it('sempre direto: membro 1 contra membro 1 e membro 2 contra membro 2, em todas as rodadas', () => {
    const { rounds } = playAll(6);
    for (const r of rounds) {
      for (const p of r.pairings.filter((x) => x.black_tp)) {
        expect(p.white_tp.slice(-1)).toBe(p.black_tp!.slice(-1));
      }
      expect(r.matches.every((m) => !m.crossed)).toBe(true);
    }
  });

  it('a mesa menor de cada confronto é a dos membros 1', () => {
    const r = buildTeamRoundRobinRound(teams(6), 1);
    r.matches.filter((m) => m.team_b).forEach((m) => {
      const lower = r.pairings.find((p) => p.board === 2 * m.match_number - 1)!;
      expect(lower.white_tp.endsWith('a') && lower.black_tp!.endsWith('a')).toBe(true);
    });
  });

  it('mesas corridas: confronto k nas mesas 2k-1 e 2k', () => {
    const r = buildTeamRoundRobinRound(teams(6), 1);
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
    const r = buildTeamRoundRobinRound(teams(5), 1);
    const bye = r.matches.find((m) => m.team_b === null)!;
    expect(bye).toBeTruthy();
    const byePairings = r.pairings.filter((p) => p.bye_kind === 'pairing');
    expect(byePairings).toHaveLength(2);
    expect(byePairings.every((p) => p.points_w === 1 && p.board === null && p.white_tp.startsWith(bye.team_a))).toBe(true);
    expect(r.pairings.filter((p) => p.board != null)).toHaveLength(4);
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
