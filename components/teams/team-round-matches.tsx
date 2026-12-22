'use client';

// Confrontos de uma rodada de duplas: as 2 partidas e o placar do confronto.
import { useRoundTeamMatches, useTournamentTeams } from '@/lib/hooks/use-teams';
import { matchScore } from '@/lib/teams/standings';
import { formatScore } from '@/lib/utils/chess';
import type { RoundPairingRow } from '@/types/database';

const RESULT_LABEL: Record<string, string> = {
  '1-0': '1–0', '0-1': '0–1', '1/2-1/2': '½–½', '*': '–',
  forfeit_white: '0–1 WO', forfeit_black: '1–0 WO', double_forfeit: '0–0 WO',
};

export function TeamRoundMatches({ tournamentId, roundId, pairings }: {
  tournamentId: string;
  roundId: string;
  pairings: RoundPairingRow[];
}) {
  const { data: matches } = useRoundTeamMatches(roundId);
  const { data: teams } = useTournamentTeams(tournamentId);
  if (!matches?.length || !teams) return null;

  const teamById = new Map(teams.map((t) => [t.id, t]));
  const pairingById = new Map(pairings.map((p) => [p.pairing_id, p]));

  return (
    <div className="space-y-2" aria-label="Confrontos entre duplas">
      {matches.map((m) => {
        const a = teamById.get(m.teamA);
        const b = m.teamB ? teamById.get(m.teamB) : null;
        const games = m.games.map((g) => pairingById.get(g.pairingId)).filter(Boolean) as RoundPairingRow[];
        const score = matchScore(
          {
            id: m.id, roundNumber: 0, teamA: m.teamA, teamB: m.teamB,
            games: games.map((p) => ({
              whiteTpId: p.white_tp_id, blackTpId: p.black_tp_id, result: p.result,
              whitePoints: p.white_points, blackPoints: p.black_points, isBye: p.is_bye,
            })),
          },
          new Set(a?.members.map((x) => x.tpId) ?? []),
        );
        const boards = games.map((p) => p.board_number).filter((n): n is number => n != null);

        return (
          <div key={m.id} className="rounded-lg border border-gray-200 dark:border-gray-700 p-3">
            <p className="text-xs text-gray-500 dark:text-gray-400">
              Confronto {m.matchNumber}
              {boards.length > 0 && ` · mesas ${boards.join(' e ')}`}
              {m.teamB && (m.crossed ? ' · cruzado' : ' · direto')}
            </p>
            {b ? (
              <div className="mt-1 grid grid-cols-[1fr_auto_1fr] items-center gap-2">
                <span className={`break-words text-sm text-gray-900 dark:text-gray-100 ${score.matchA === 2 ? 'font-bold' : 'font-medium'}`}>{a?.name}</span>
                <span className="whitespace-nowrap rounded bg-gray-100 dark:bg-gray-800 px-2 py-0.5 text-sm font-semibold tabular-nums">
                  {formatScore(score.a)} × {formatScore(score.b)}
                </span>
                <span className={`break-words text-right text-sm text-gray-900 dark:text-gray-100 ${score.matchB === 2 ? 'font-bold' : 'font-medium'}`}>{b.name}</span>
              </div>
            ) : (
              <p className="mt-1 text-sm text-gray-900 dark:text-gray-100">
                <span className="font-medium">{a?.name}</span> folga nesta rodada (vale vitória, 2 × 0).
              </p>
            )}
            {b && (
              <ul className="mt-2 space-y-1">
                {games.map((p) => (
                  <li key={p.pairing_id} className="grid grid-cols-[auto_1fr_auto_1fr] items-center gap-2 text-xs text-gray-600 dark:text-gray-400">
                    <span className="tabular-nums">{p.board_number}</span>
                    <span className="break-words">{p.white_name}</span>
                    <span className="whitespace-nowrap font-medium text-gray-800 dark:text-gray-200">{RESULT_LABEL[p.result] ?? p.result}</span>
                    <span className="break-words text-right">{p.black_name}</span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        );
      })}
    </div>
  );
}
