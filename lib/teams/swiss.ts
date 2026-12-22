// Suíço de duplas (fase 2 de docs/plano-torneio-duplas.md).
//
// O bbpPairings recebe cada dupla como um "jogador" do TRF: o confronto vira
// uma partida da dupla (vitória, empate ou derrota) e a pontuação é a de
// confronto (vitória 2, empate 1, folga 2; linhas BBW/BBD/BBU). Mesmo quando a
// classificação usa pontos de partida, o emparceiramento agrupa por pontos de
// confronto: o motor só entende vitória, empate e derrota.
//
// A "cor da dupla" para o motor é a cor do seu membro na mesa de número menor
// do confronto (assembleTeamRound sempre põe a dupla de brancas ali). Como cada
// dupla joga uma partida de brancas e uma de pretas por confronto, essa cor é
// só um rótulo: quem de cada dupla fica de brancas é escolhido pelo histórico
// de cada jogador (matchGames).
import type { TrfGame, TrfPlayer, TrfState } from '@/lib/pairing/trf/serialize';
import type { InitialColor } from '@/types/database';
import { matchScore, type TeamMatchInput } from './standings';

export const TEAM_MATCH_POINTS = { win: 2, draw: 1, pairingBye: 2 } as const;

export interface SwissTeam {
  id: string;
  name: string;
  /** Ranking inicial gravado; só a ordem importa (o motor recebe 1..n contíguo). */
  initialRanking: number;
  members: [string, string];
  status?: 'active' | 'withdrawn' | 'absent';
}

export interface TeamSwissStateInput {
  tournamentName: string;
  roundsTotal: number;
  initialColor: InitialColor;
  targetRound: number;
  teams: readonly SwissTeam[];
  /** Confrontos das rodadas anteriores, com as partidas (já encerradas). */
  matches: readonly TeamMatchInput[];
}

export class TeamSwissStateError extends Error {}

export function buildTeamSwissState(input: TeamSwissStateInput): { state: TrfState; teamByStartno: Map<number, SwissTeam> } {
  const ordered = [...input.teams].sort((a, b) => a.initialRanking - b.initialRanking || a.id.localeCompare(b.id));
  const teamByStartno = new Map<number, SwissTeam>();
  const players: TrfPlayer[] = ordered.map((team, i) => {
    teamByStartno.set(i + 1, team);
    return {
      tpId: team.id,
      startno: i + 1,
      fullName: team.name,
      sex: null,
      rating: null,
      federation: null,
      fideId: null,
      birthYear: null,
      status: team.status ?? 'active',
      joinedAtRound: 1,
    };
  });
  const membersOf = new Map(ordered.map((t) => [t.id, new Set(t.members)]));

  const games: TrfGame[] = [];
  for (const m of input.matches) {
    if (m.roundNumber >= input.targetRound) continue;
    if (!membersOf.has(m.teamA) || (m.teamB && !membersOf.has(m.teamB))) {
      throw new TeamSwissStateError(`Rodada ${m.roundNumber}: confronto com dupla que não existe mais.`);
    }
    if (!m.teamB) {
      games.push({
        roundNumber: m.roundNumber, whiteTpId: m.teamA, blackTpId: null, result: 'bye',
        isBye: true, byeKind: 'pairing', whitePoints: TEAM_MATCH_POINTS.pairingBye, blackPoints: null,
      });
      continue;
    }
    const score = matchScore(m, membersOf.get(m.teamA)!);
    if (!score.complete || score.matchA == null || score.matchB == null) {
      throw new TeamSwissStateError(`A rodada ${m.roundNumber} tem confronto sem resultado. Encerre a rodada antes de gerar a próxima.`);
    }
    const allForfeit = m.games.length > 0 && m.games.every((g) => g.result === 'forfeit_white' || g.result === 'forfeit_black');
    let result: TrfGame['result'];
    if (score.matchA > score.matchB) result = allForfeit ? 'forfeit_black' : '1-0';
    else if (score.matchA < score.matchB) result = allForfeit ? 'forfeit_white' : '0-1';
    else result = '1/2-1/2';
    games.push({
      roundNumber: m.roundNumber, whiteTpId: m.teamA, blackTpId: m.teamB, result,
      isBye: false, byeKind: null, whitePoints: score.matchA, blackPoints: score.matchB,
    });
  }

  return {
    teamByStartno,
    state: {
      tournamentName: input.tournamentName,
      roundsTotal: input.roundsTotal,
      initialColor: input.initialColor,
      requestedByeScore: 0,
      targetRound: input.targetRound,
      players,
      games,
      requestedByeTpIds: new Set(),
      pointSystem: { ...TEAM_MATCH_POINTS },
    },
  };
}
