import { describe, it, expect } from 'vitest';
import { computeTeamStandings, matchScore, type TeamMatchInput } from '../standings';

const teams = [
  { id: 'A', name: 'Dupla A', members: ['a1', 'a2'] },
  { id: 'B', name: 'Dupla B', members: ['b1', 'b2'] },
  { id: 'C', name: 'Dupla C', members: ['c1', 'c2'] },
];

function game(white: string, black: string | null, result: string, isBye = false, whitePoints: number | null = null) {
  return { whiteTpId: white, blackTpId: black, result, whitePoints, blackPoints: null, isBye };
}

describe('matchScore', () => {
  it('vitória por 1,5 x 0,5', () => {
    const m: TeamMatchInput = { id: 'm', roundNumber: 1, teamA: 'A', teamB: 'B', games: [game('a1', 'b1', '1-0'), game('b2', 'a2', '1/2-1/2')] };
    expect(matchScore(m, new Set(['a1', 'a2']))).toMatchObject({ a: 1.5, b: 0.5, matchA: 2, matchB: 0, complete: true });
  });
  it('1 x 1 é empate', () => {
    const m: TeamMatchInput = { id: 'm', roundNumber: 1, teamA: 'A', teamB: 'B', games: [game('a1', 'b1', '1-0'), game('b2', 'a2', '1-0')] };
    expect(matchScore(m, new Set(['a1', 'a2']))).toMatchObject({ a: 1, b: 1, matchA: 1, matchB: 1 });
  });
  it('partida pendente deixa o confronto incompleto', () => {
    const m: TeamMatchInput = { id: 'm', roundNumber: 1, teamA: 'A', teamB: 'B', games: [game('a1', 'b1', '1-0'), game('b2', 'a2', '*')] };
    expect(matchScore(m, new Set(['a1', 'a2']))).toMatchObject({ complete: false, matchA: null });
  });
  it('folga vale vitória 2 x 0 com 2 pontos de partida', () => {
    const m: TeamMatchInput = { id: 'm', roundNumber: 1, teamA: 'C', teamB: null, games: [game('c1', null, 'bye', true, 1), game('c2', null, 'bye', true, 1)] };
    expect(matchScore(m, new Set(['c1', 'c2']))).toMatchObject({ a: 2, matchA: 2, complete: true });
  });
  it('WO conta para quem compareceu', () => {
    const m: TeamMatchInput = { id: 'm', roundNumber: 1, teamA: 'A', teamB: 'B', games: [game('a1', 'b1', 'forfeit_white'), game('b2', 'a2', '0-1')] };
    expect(matchScore(m, new Set(['a1', 'a2']))).toMatchObject({ a: 1, b: 1, matchA: 1 });
  });
});

describe('computeTeamStandings', () => {
  // R1: A 1,5x0,5 B, C folga. R2: B 2x0 C, A folga. R3: C 1x1 A, B folga.
  const matches: TeamMatchInput[] = [
    { id: '1', roundNumber: 1, teamA: 'A', teamB: 'B', games: [game('a1', 'b1', '1-0'), game('b2', 'a2', '1/2-1/2')] },
    { id: '2', roundNumber: 1, teamA: 'C', teamB: null, games: [game('c1', null, 'bye', true, 1), game('c2', null, 'bye', true, 1)] },
    { id: '3', roundNumber: 2, teamA: 'B', teamB: 'C', games: [game('b1', 'c2', '1-0'), game('c1', 'b2', '0-1')] },
    { id: '4', roundNumber: 2, teamA: 'A', teamB: null, games: [game('a1', null, 'bye', true, 1), game('a2', null, 'bye', true, 1)] },
    { id: '5', roundNumber: 3, teamA: 'C', teamB: 'A', games: [game('c1', 'a1', '1-0'), game('a2', 'c2', '1-0')] },
    { id: '6', roundNumber: 3, teamA: 'B', teamB: null, games: [game('b1', null, 'bye', true, 1), game('b2', null, 'bye', true, 1)] },
  ];

  it('pontos de confronto como critério principal', () => {
    const s = computeTeamStandings(teams, matches, 'match');
    expect(s.map((r) => [r.teamId, r.matchPoints, r.boardPoints])).toEqual([
      ['A', 5, 4.5], ['B', 4, 4.5], ['C', 3, 3],
    ]);
    expect(s.map((r) => r.rank)).toEqual([1, 2, 3]);
  });

  it('pontos de partida como critério principal: empate desfeito pelo outro critério', () => {
    const s = computeTeamStandings(teams, matches, 'board');
    expect(s.map((r) => r.teamId)).toEqual(['A', 'B', 'C']);
    expect(s[0].boardPoints).toBe(s[1].boardPoints);
  });

  it('empate em tudo mantém as duas duplas na mesma posição', () => {
    const two = [
      { id: 'X', name: 'Xis', members: ['x1', 'x2'] },
      { id: 'Y', name: 'Ypsilon', members: ['y1', 'y2'] },
    ];
    // 1 x 1: mesmos pontos, confronto direto empatado e mesmo Sonneborn-Berger.
    const s = computeTeamStandings(two, [
      { id: '1', roundNumber: 1, teamA: 'X', teamB: 'Y', games: [game('x1', 'y1', '0-1'), game('y2', 'x2', '0-1')] },
    ], 'match');
    expect(s.map((r) => [r.teamId, r.rank])).toEqual([['X', 1], ['Y', 1]]);
  });

  it('sem partidas, todos empatados em 1º', () => {
    const s = computeTeamStandings(teams, [], 'match');
    expect(s.every((r) => r.rank === 1 && r.matchPoints === 0)).toBe(true);
  });
});
