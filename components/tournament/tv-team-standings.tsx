import { formatScore } from '@/lib/utils/chess';
import type { TeamPrimaryScore, TeamStandingRow } from '@/lib/teams/standings';

const score = (value: number) => (value === 0.5 ? '½' : formatScore(value));

/** Classificação das duplas na TV (mesma conta da página de classificação). */
export function TvTeamStandings({ rows, membersById, primary }: {
  rows: TeamStandingRow[];
  membersById: Map<string, string[]>;
  primary: TeamPrimaryScore;
}) {
  const primaryLabel = primary === 'match' ? 'Pontos de confronto' : 'Pontos de partida';
  const secondaryShort = primary === 'match' ? 'PP' : 'PC';
  return (
    <div data-tv-standings className="mx-auto w-full max-w-5xl px-2 py-3 sm:px-5 lg:px-8">
      <div data-tv-sticky className="sticky top-0 z-10 -mx-2 bg-brand-900 px-2 pb-3 sm:-mx-5 sm:px-5 lg:-mx-8 lg:px-8">
        <div className="flex flex-wrap items-baseline gap-3">
          <h2 className="text-3xl font-black sm:text-4xl">Classificação das duplas</h2>
          <p className="text-sm text-brand-200">Pontuação atualizada com os resultados lançados</p>
        </div>
        <p data-tv-tiebreaks className="mt-2 text-base text-brand-200">
          <span className="font-semibold text-white">{primaryLabel}.</span>{' '}
          Desempate: 1º {primary === 'match' ? 'pontos de partida' : 'pontos de confronto'} · 2º confronto direto · 3º Sonneborn-Berger · 4º Buchholz
        </p>
      </div>
      {rows.length === 0 ? (
        <p className="rounded-2xl bg-white/10 p-8 text-center text-2xl">Aguardando as duplas para a classificação</p>
      ) : (
        <table className="w-full table-fixed border-separate border-spacing-y-2 text-left">
          <caption className="sr-only">Classificação das duplas</caption>
          <thead className="text-sm text-brand-200 sm:text-base">
            <tr>
              <th scope="col" className="w-16 px-3 pb-1 sm:w-24">Pos.</th>
              <th scope="col" className="px-3 pb-1">Dupla</th>
              <th scope="col" title="Vitórias, empates e derrotas" className="hidden w-28 px-2 pb-1 text-center md:table-cell">V-E-D</th>
              <th scope="col" title={primary === 'match' ? 'Pontos de partida' : 'Pontos de confronto'} className="hidden w-20 px-2 pb-1 text-center md:table-cell lg:w-24">{secondaryShort}</th>
              <th scope="col" title={primaryLabel} className="w-20 px-3 pb-1 text-right sm:w-28">Pontos</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row.teamId} className="bg-white text-gray-900 shadow-md">
                <td className="rounded-l-2xl px-3 py-4 text-2xl font-black text-brand-700 sm:text-3xl">{row.rank}</td>
                <th scope="row" className="break-words px-3 py-4 text-xl font-bold sm:text-3xl">
                  {row.name}
                  <span className="mt-1 block break-words text-sm font-medium text-gray-500 sm:text-base">{(membersById.get(row.teamId) ?? []).join(' · ')}</span>
                </th>
                <td className="hidden whitespace-nowrap px-2 py-4 text-center text-xl font-semibold tabular-nums text-gray-600 md:table-cell lg:text-2xl">{row.wins}-{row.draws}-{row.losses}</td>
                <td className="hidden px-2 py-4 text-center text-xl font-semibold tabular-nums text-gray-600 md:table-cell lg:text-2xl">{score(primary === 'match' ? row.boardPoints : row.matchPoints)}</td>
                <td className="rounded-r-2xl px-3 py-4 text-right text-3xl font-black text-brand-800 sm:text-4xl">{score(primary === 'match' ? row.matchPoints : row.boardPoints)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  );
}
