'use client';

// Classificação de um torneio de duplas (pública e do organizador).
import { useMemo } from 'react';
import { useTournamentTeams, useTeamMatchesForStandings } from '@/lib/hooks/use-teams';
import { computeTeamStandings, type TeamPrimaryScore } from '@/lib/teams/standings';
import { formatScore } from '@/lib/utils/chess';
import { PageSpinner } from '@/components/ui/spinner';
import { EmptyState } from '@/components/ui/empty-state';

export function TeamStandingsView({ tournamentId, primary, finished = false }: {
  tournamentId: string;
  primary: TeamPrimaryScore;
  finished?: boolean;
}) {
  const { data: teams, isLoading: loadingTeams } = useTournamentTeams(tournamentId);
  const { data: matches, isLoading: loadingMatches } = useTeamMatchesForStandings(tournamentId, { finished });

  const rows = useMemo(
    () => (teams && matches ? computeTeamStandings(
      teams.map((t) => ({ id: t.id, name: t.name, members: t.members.map((m) => m.tpId) })),
      matches,
      primary,
    ) : []),
    [teams, matches, primary],
  );
  const membersById = useMemo(() => new Map((teams ?? []).map((t) => [t.id, t.members.map((m) => m.name)])), [teams]);

  if (loadingTeams || loadingMatches) return <PageSpinner />;
  if (!teams?.length) {
    return <EmptyState title="Nenhuma dupla ainda" description="A classificação aparece quando as duplas forem montadas." />;
  }

  const primaryLabel = primary === 'match' ? 'Pontos de confronto' : 'Pontos de partida';
  const secondaryLabel = primary === 'match' ? 'Pontos de partida' : 'Pontos de confronto';

  return (
    <div className="space-y-3">
      <div>
        <h2 className="text-lg font-bold text-gray-900 dark:text-gray-100">Classificação das duplas</h2>
        <p className="text-xs text-gray-500 dark:text-gray-400">
          Critério principal: {primaryLabel.toLowerCase()}. Desempates: {secondaryLabel.toLowerCase()},
          confronto direto, Sonneborn-Berger e Buchholz. Vitória no confronto vale 2, empate 1; folga vale vitória.
        </p>
      </div>
      <div className="card overflow-x-auto">
        <table className="w-full text-sm">
          <thead className="bg-gray-50 dark:bg-gray-900 text-xs text-gray-500 dark:text-gray-400">
            <tr>
              <th scope="col" className="px-3 py-2 text-left">#</th>
              <th scope="col" className="px-3 py-2 text-left">Dupla</th>
              <th scope="col" className="px-2 py-2 text-center" title="Confrontos jogados">J</th>
              <th scope="col" className="px-2 py-2 text-center" title="Vitórias, empates e derrotas">V-E-D</th>
              <th scope="col" className="px-2 py-2 text-center" title="Sonneborn-Berger">SB</th>
              <th scope="col" className="px-2 py-2 text-center" title={secondaryLabel}>{primary === 'match' ? 'PP' : 'PC'}</th>
              <th scope="col" className="px-3 py-2 text-right" title={primaryLabel}>{primary === 'match' ? 'PC' : 'PP'}</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-gray-100 dark:divide-gray-800">
            {rows.map((r) => {
              const main = primary === 'match' ? r.matchPoints : r.boardPoints;
              const other = primary === 'match' ? r.boardPoints : r.matchPoints;
              return (
                <tr key={r.teamId}>
                  <td className="px-3 py-2 tabular-nums text-gray-500">{r.rank}</td>
                  <td className="px-3 py-2">
                    <p className="break-words font-semibold text-gray-900 dark:text-gray-100">{r.name}</p>
                    <p className="break-words text-xs text-gray-500 dark:text-gray-400">{(membersById.get(r.teamId) ?? []).join(' · ')}</p>
                  </td>
                  <td className="px-2 py-2 text-center tabular-nums">{r.played}</td>
                  <td className="px-2 py-2 text-center tabular-nums whitespace-nowrap">{r.wins}-{r.draws}-{r.losses}</td>
                  <td className="px-2 py-2 text-center tabular-nums">{formatScore(r.sonnebornBerger)}</td>
                  <td className="px-2 py-2 text-center tabular-nums">{formatScore(other)}</td>
                  <td className="px-3 py-2 text-right font-bold tabular-nums whitespace-nowrap">{formatScore(main)}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <p className="text-xs text-gray-500 dark:text-gray-400">PC: pontos de confronto. PP: pontos de partida (soma das partidas).</p>
    </div>
  );
}
