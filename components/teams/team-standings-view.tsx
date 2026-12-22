'use client';

// Classificação de um torneio de duplas (pública e do organizador).
import { useMemo } from 'react';
import { useTournamentTeams, useTeamMatchesForStandings } from '@/lib/hooks/use-teams';
import { computeTeamStandings, type TeamPrimaryScore } from '@/lib/teams/standings';
import { formatScore } from '@/lib/utils/chess';
import { PageSpinner } from '@/components/ui/spinner';
import { EmptyState } from '@/components/ui/empty-state';
import { Link } from '@/i18n/navigation';

const MEDALS: Record<number, string> = { 1: '🥇', 2: '🥈', 3: '🥉' };

export function TeamStandingsView({ tournamentId, slug, primary, finished = false }: {
  tournamentId: string;
  slug?: string;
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

  const podium = finished ? [1, 2, 3].flatMap((rank) => rows.filter((r) => r.rank === rank).slice(0, 1)) : [];

  return (
    <div className="space-y-3">
      {finished && (
        <div className="card p-4 border-2 border-brand-500 bg-brand-50 dark:bg-brand-950/30 text-center">
          <p className="font-semibold text-gray-900 dark:text-gray-100">🏆 Classificação final</p>
          {slug && (
            <Link href={`/torneios/${slug}/painel?exibir=podio`} target="_blank" rel="noopener noreferrer" className="mt-3 inline-flex min-h-11 items-center justify-center rounded-lg bg-brand-600 px-4 py-2 text-sm font-semibold text-white hover:bg-brand-700 dark:bg-brand-500 dark:hover:bg-brand-600">
              Apresentar pódio na TV
            </Link>
          )}
          <p className="text-xs text-gray-600 dark:text-gray-400 mt-0.5">Todas as rodadas foram encerradas — este é o resultado definitivo.</p>
          {podium.length > 0 && (
            <div className="mt-1.5 space-y-0.5">
              {podium.map((r) => (
                <p key={r.teamId} className="break-words text-sm text-gray-700 dark:text-gray-300">
                  {MEDALS[r.rank]} {r.name} <span className="text-gray-500">({(membersById.get(r.teamId) ?? []).join(' e ')})</span>
                </p>
              ))}
            </div>
          )}
        </div>
      )}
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
                  <td className="px-3 py-2 tabular-nums text-gray-500 whitespace-nowrap">{r.rank}{finished && MEDALS[r.rank] && <span className="ml-1" aria-label={`${r.rank}º lugar`}>{MEDALS[r.rank]}</span>}</td>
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
