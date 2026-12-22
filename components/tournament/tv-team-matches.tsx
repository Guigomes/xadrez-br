import { formatScore } from '@/lib/utils/chess';
import { matchScore } from '@/lib/teams/standings';
import type { RoundPairingRow } from '@/types/database';
import { TvPairingCard } from './tv-pairing-card';

export interface TvTeamMatch {
  id: string;
  matchNumber: number;
  teamA: string;
  teamB: string | null;
  pairingIds: string[];
}

const score = (value: number) => (value === 0.5 ? '½' : formatScore(value));

/**
 * Mesas da rodada agrupadas por confronto entre duplas, com o placar do confronto. O confronto é
 * um grupo e só as mesas são itens de lista: a velocidade da rolagem da TV mede a altura do
 * primeiro [role="listitem"] (lib/tournament/tv-playback.ts).
 */
export function TvTeamMatches({ matches, pairings, teams, locale }: {
  matches: TvTeamMatch[];
  pairings: RoundPairingRow[];
  teams: Map<string, { name: string; members: string[] }>;
  locale: string;
}) {
  const byId = new Map(pairings.map((p) => [p.pairing_id, p]));
  return (
    <div aria-label="Confrontos da rodada" className="space-y-3">
      {matches.map((m) => {
        const a = teams.get(m.teamA);
        const b = m.teamB ? teams.get(m.teamB) : null;
        const games = m.pairingIds.map((id) => byId.get(id)).filter(Boolean) as RoundPairingRow[];
        const s = matchScore({
          id: m.id, roundNumber: 0, teamA: m.teamA, teamB: m.teamB,
          games: games.map((p) => ({ whiteTpId: p.white_tp_id, blackTpId: p.black_tp_id, result: p.result, whitePoints: p.white_points, blackPoints: p.black_points, isBye: p.is_bye })),
        }, new Set(a?.members ?? []));
        const boards = games.map((p) => p.board_number).filter((n): n is number => n != null);
        return (
          <div key={m.id} role="group" aria-label={`Confronto ${m.matchNumber}`} className="overflow-hidden rounded-xl bg-white shadow-md">
            <header className="grid grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-center gap-3 bg-brand-100 px-4 py-2 text-brand-900">
              {b ? (
                <>
                  <p className={`break-words text-lg sm:text-xl ${s.matchA === 2 ? 'font-black' : 'font-bold'}`}>{a?.name}</p>
                  <p className="whitespace-nowrap rounded-full bg-white px-3 py-0.5 text-center text-lg font-black tabular-nums shadow-sm sm:text-xl">
                    {score(s.a)} × {score(s.b)}
                  </p>
                  <p className={`break-words text-right text-lg sm:text-xl ${s.matchB === 2 ? 'font-black' : 'font-bold'}`}>{b.name}</p>
                </>
              ) : (
                <p className="col-span-3 break-words text-lg font-bold sm:text-xl">{a?.name} folga nesta rodada · vale vitória (2 × 0)</p>
              )}
            </header>
            {b && (
              <>
                <p className="bg-brand-50 px-4 pb-1 text-xs font-semibold uppercase tracking-wide text-brand-700">
                  Confronto {m.matchNumber}{boards.length > 0 ? ` · mesas ${boards.join(' e ')}` : ''}
                </p>
                <div role="list" aria-label={`Mesas do confronto ${m.matchNumber}`} className="divide-y divide-brand-100">
                  {games.map((p) => <TvPairingCard key={p.pairing_id} pairing={p} locale={locale} />)}
                </div>
              </>
            )}
          </div>
        );
      })}
    </div>
  );
}
