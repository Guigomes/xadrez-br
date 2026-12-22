import { describe, it, expect } from 'vitest';
import { runDutchPairing } from '@/lib/pairing/engine';
import { parseEngineOutput } from '@/lib/pairing/trf/parse-output';
import { serializeForPairing } from '@/lib/pairing/trf/serialize';
import { assembleTeamRound, type TeamSeed } from '../round';
import { buildTeamSwissState, TeamSwissStateError, type SwissTeam } from '../swiss';
import { computeTeamStandings, type TeamMatchInput } from '../standings';

function makeTeams(n: number): SwissTeam[] {
  return Array.from({ length: n }, (_, i) => ({
    id: `T${i + 1}`, name: `Dupla ${i + 1}`, initialRanking: (i + 1) * 3, // ranking com buracos
    members: [`T${i + 1}a`, `T${i + 1}b`] as [string, string],
  }));
}

/** Resultado determinístico: a dupla de menor ranking ganha a 1ª partida; a 2ª alterna. */
function resultFor(round: number, board: number): '1-0' | '0-1' | '1/2-1/2' {
  const k = (round * 7 + board * 3) % 5;
  return k === 0 ? '1/2-1/2' : k % 2 ? '1-0' : '0-1';
}

async function simulate(nTeams: number, rounds: number) {
  const teams = makeTeams(nTeams);
  const seeds: TeamSeed[] = teams.map((t) => ({ id: t.id, startno: t.initialRanking, members: t.members }));
  const matches: TeamMatchInput[] = [];
  const allGames: Array<{ roundNumber: number; whiteTpId: string | null; blackTpId: string | null; isBye: boolean }> = [];
  const roundsOut = [];
  for (let r = 1; r <= rounds; r++) {
    const { state, teamByStartno } = buildTeamSwissState({
      tournamentName: 'Teste', roundsTotal: rounds, initialColor: 'white1', targetRound: r, teams, matches,
    });
    const res = await runDutchPairing(serializeForPairing(state));
    if (!res.ok) throw new Error(`${nTeams}/${rounds} r${r} ${res.code}\n${serializeForPairing(state)}`);
    const byId = new Map(seeds.map((s) => [s.id, s]));
    const pairs = parseEngineOutput(res.output).map((p) => ({
      white: byId.get(teamByStartno.get(p.white)!.id)!,
      black: p.black == null ? null : byId.get(teamByStartno.get(p.black)!.id)!,
    }));
    const round = assembleTeamRound(pairs);
    roundsOut.push({ r, round, pairs });
    for (const m of round.matches) {
      const games = round.pairings.filter((p) => m.games.some((g) => g.white_tp === p.white_tp));
      matches.push({
        id: `${r}-${m.match_number}`, roundNumber: r, teamA: m.team_a, teamB: m.team_b,
        games: games.map((p) => p.bye_kind
          ? { whiteTpId: p.white_tp, blackTpId: null, result: 'bye', whitePoints: 1, blackPoints: null, isBye: true }
          : { whiteTpId: p.white_tp, blackTpId: p.black_tp, result: resultFor(r, p.board!), whitePoints: null, blackPoints: null, isBye: false }),
      });
      for (const p of games) allGames.push({ roundNumber: r, whiteTpId: p.white_tp, blackTpId: p.black_tp, isBye: !!p.bye_kind });
    }
  }
  return { teams, matches, roundsOut, allGames };
}

describe('suíço de duplas', () => {
  it('nunca repete confronto nem folga, e as mesas seguem o confronto', async () => {
    for (const [n, rounds] of [[6, 3], [7, 3], [10, 5], [13, 6]] as const) {
      const { roundsOut, matches } = await simulate(n, rounds);
      const seen = new Set<string>();
      const byeTeams = new Set<string>();
      for (const m of matches) {
        if (!m.teamB) {
          expect(byeTeams.has(m.teamA)).toBe(false);
          byeTeams.add(m.teamA);
          continue;
        }
        const key = [m.teamA, m.teamB].sort().join('-');
        expect(seen.has(key), `repetiu ${key}`).toBe(false);
        seen.add(key);
      }
      for (const { round } of roundsOut) {
        const played = round.pairings.filter((p) => p.board != null);
        // Sempre direto: membro 1 contra membro 1, membro 2 contra membro 2.
        for (const p of played) expect(p.white_tp.slice(-1)).toBe(p.black_tp!.slice(-1));
        expect(played.map((p) => p.board)).toEqual(played.map((_, i) => i + 1));
        for (const m of round.matches.filter((x) => x.team_b)) {
          expect(m.crossed).toBe(false);
          // A dupla de brancas para o motor (team_a) tem o branco da mesa menor, com o membro 1.
          expect(m.games[0].white_tp).toBe(`${m.team_a}a`);
        }
      }
    }
  });

  it('quem lidera em pontos de confronto se enfrenta na rodada seguinte', async () => {
    const { teams, matches, roundsOut } = await simulate(8, 3);
    const afterR2 = computeTeamStandings(
      teams.map((t) => ({ id: t.id, name: t.name, members: t.members })),
      matches.filter((m) => m.roundNumber <= 2), 'match');
    const top = afterR2.filter((s) => s.matchPoints === afterR2[0].matchPoints).map((s) => s.teamId);
    const r3 = roundsOut[2].round.matches;
    if (top.length >= 2) {
      const m = r3.find((x) => x.team_a === top[0] || x.team_b === top[0])!;
      expect(top).toContain(m.team_a === top[0] ? m.team_b : m.team_a);
    }
  });

  it('cores de cada jogador ficam equilibradas (diferença de no máximo 2)', async () => {
    const { allGames } = await simulate(10, 5);
    const seq = new Map<string, string>();
    for (const g of [...allGames].sort((a, b) => a.roundNumber - b.roundNumber)) {
      if (g.isBye) continue;
      seq.set(g.whiteTpId!, (seq.get(g.whiteTpId!) ?? '') + 'w');
      seq.set(g.blackTpId!, (seq.get(g.blackTpId!) ?? '') + 'b');
    }
    for (const [tp, s] of seq) {
      const whites = [...s].filter((c) => c === 'w').length;
      expect(Math.abs(whites - (s.length - whites)), `${tp}: ${s}`).toBeLessThanOrEqual(2);
    }
  });

  it('folga entra como bye de 2 pontos de confronto', () => {
    const teams = makeTeams(3);
    const { state } = buildTeamSwissState({
      tournamentName: 'T', roundsTotal: 3, initialColor: 'white1', targetRound: 2, teams,
      matches: [
        { id: '1', roundNumber: 1, teamA: 'T1', teamB: 'T2', games: [
          { whiteTpId: 'T1a', blackTpId: 'T2a', result: '1-0', whitePoints: 1, blackPoints: 0, isBye: false },
          { whiteTpId: 'T2b', blackTpId: 'T1b', result: '1/2-1/2', whitePoints: 0.5, blackPoints: 0.5, isBye: false },
        ] },
        { id: '2', roundNumber: 1, teamA: 'T3', teamB: null, games: [] },
      ],
    });
    const trf = serializeForPairing(state);
    expect(trf).toContain('BBW  2.0');
    expect(trf).toContain('BBU  2.0');
    expect(state.games.find((g) => g.whiteTpId === 'T1')).toMatchObject({ result: '1-0', whitePoints: 2, blackPoints: 0 });
    expect(state.games.find((g) => g.whiteTpId === 'T3')).toMatchObject({ isBye: true, whitePoints: 2 });
    expect(state.players.map((p) => p.startno)).toEqual([1, 2, 3]);
  });

  it('confronto sem resultado bloqueia a próxima rodada', () => {
    expect(() => buildTeamSwissState({
      tournamentName: 'T', roundsTotal: 3, initialColor: 'white1', targetRound: 2, teams: makeTeams(2),
      matches: [{ id: '1', roundNumber: 1, teamA: 'T1', teamB: 'T2', games: [
        { whiteTpId: 'T1a', blackTpId: 'T2a', result: '*', whitePoints: null, blackPoints: null, isBye: false },
        { whiteTpId: 'T2b', blackTpId: 'T1b', result: '1-0', whitePoints: 1, blackPoints: 0, isBye: false },
      ] }],
    })).toThrow(TeamSwissStateError);
  });
});

describe('suíço de duplas: rodadas demais', () => {
  it('6 duplas em 4 rodadas pode ficar sem emparceiramento (o aviso de rodadas cobre)', async () => {
    await expect(simulate(6, 4)).rejects.toThrow(/NO_VALID_PAIRING/);
  });
});
