'use client';

import { Link } from '@/i18n/navigation';
import { useLocale } from 'next-intl';
import { playerDisplayName } from '@/lib/utils/player-name';
import { localizedTitle } from '@/lib/utils/player-title';
import { FederationBadge } from '@/components/player/origin-badge';
import { Badge } from '@/components/ui/badge';
import { formatScore, winnerSide, resultLabel, resultBadgeColor } from '@/lib/utils/chess';
import { boardLabel } from '@/lib/utils/board-numbering';
import { WhitePawn, BlackPawn } from '@/components/tournament/piece-icons';
import { PlayerScoreSummary } from '@/components/tournament/player-score-summary';
import { GameViewerButton, RESULT_TEXT } from '@/components/player-history/game-viewer';
import type { RoundPairingRow } from '@/types/database';

interface PairingsListProps {
  pairings: RoundPairingRow[];
  tournamentSlug: string;
  followedTpIds?: Set<string>;
  /** mesas com lances (público; abrir os lances pede login) */
  pgnIds?: Set<string>;
  roundNumber?: number | null;
  tournamentName?: string | null;
  boardGroupName?: string | null;
  /** Torneio internacional: bandeira/federação de todos os enxadristas (no Brasil, só dos estrangeiros). */
  international?: boolean;
}

export function PairingsList({ pairings, tournamentSlug, followedTpIds, pgnIds, roundNumber, tournamentName, boardGroupName, international = false }: PairingsListProps) {
  const locale = useLocale();
  // Internacional: país de todos. No Brasil: só de quem é de fora (o resto é BRA, ruído).
  const shownFederation = (fed: string | null | undefined) =>
    fed && (international || fed.toUpperCase() !== 'BRA') ? fed : null;
  if (pairings.length === 0) {
    return (
      <p className="py-8 text-center text-sm text-gray-500 dark:text-gray-400">
        Emparceiramentos ainda não publicados.
      </p>
    );
  }

  const hasFollowed = !!followedTpIds?.size;
  const followed = hasFollowed ? pairings.filter(
    (p) => (p.white_tp_id && followedTpIds!.has(p.white_tp_id)) || (p.black_tp_id && followedTpIds!.has(p.black_tp_id))
  ) : [];
  const rest = hasFollowed ? pairings.filter(
    (p) => !(p.white_tp_id && followedTpIds!.has(p.white_tp_id)) && !(p.black_tp_id && followedTpIds!.has(p.black_tp_id))
  ) : pairings;

  function PairingRow({ pairing, highlighted }: { pairing: RoundPairingRow; highlighted?: boolean }) {
    const followedWhite = highlighted && !!pairing.white_tp_id && followedTpIds?.has(pairing.white_tp_id);
    const followedBlack = highlighted && !!pairing.black_tp_id && followedTpIds?.has(pairing.black_tp_id);
    const whiteState = winnerSide(pairing.result, 'white');
    const blackState = winnerSide(pairing.result, 'black');
    const hasResult = pairing.result !== '*';

    return (
      <div className={`py-3 px-1 rounded-lg ${highlighted ? 'bg-brand-50 dark:bg-brand-950/20 px-3 -mx-1' : ''}`}>
        {pairing.board_number && (
          <p className="text-xs text-gray-400 dark:text-gray-500 mb-1.5 font-medium">
            {boardLabel(pairing.board_number, boardGroupName)}
          </p>
        )}

        {pairing.is_bye ? (
          <div className="flex items-center gap-3">
            <div className="flex-1">
              <PlayerLink tpId={pairing.white_tp_id} name={playerDisplayName(pairing.white_name, pairing.white_fide_name, locale)} federation={shownFederation(pairing.white_federation)} title={pairing.white_title} rating={pairing.white_rating} fideRating={pairing.white_fide_rating} score={pairing.white_score} tournamentSlug={tournamentSlug} color="white" state="winner" followed={!!followedWhite} />
            </div>
            {/* 'bye' (sobra do suíço) e 'not_paired' (fora por decisão/
                ausência) usam o mesmo is_bye pra não contar como jogo, mas
                merecem selo diferente — ver import-pairings.ts. */}
            <Badge className={resultBadgeColor(pairing.result, true)}>{resultLabel(pairing.result, true)}</Badge>
          </div>
        ) : (
          <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-2">
            <PlayerLink tpId={pairing.white_tp_id} name={playerDisplayName(pairing.white_name, pairing.white_fide_name, locale)} federation={shownFederation(pairing.white_federation)} title={pairing.white_title} rating={pairing.white_rating} fideRating={pairing.white_fide_rating} score={pairing.white_score} tournamentSlug={tournamentSlug} color="white" state={whiteState} followed={!!followedWhite} />

            <div className="flex flex-col items-center gap-0.5 min-w-[3rem]">
              {hasResult ? (
                <div className="flex items-center gap-1 text-sm font-bold">
                  <span className={whiteState === 'winner' ? 'text-gray-900 dark:text-gray-100' : whiteState === 'loser' ? 'text-gray-400 dark:text-gray-600' : 'text-gray-600 dark:text-gray-400'}>
                    {pairing.white_points !== null ? formatScore(pairing.white_points) : '?'}
                  </span>
                  <span className="text-gray-400 text-xs font-normal">–</span>
                  <span className={blackState === 'winner' ? 'text-gray-900 dark:text-gray-100' : blackState === 'loser' ? 'text-gray-400 dark:text-gray-600' : 'text-gray-600 dark:text-gray-400'}>
                    {pairing.black_points !== null ? formatScore(pairing.black_points) : '?'}
                  </span>
                </div>
              ) : (
                <span className="text-xs text-gray-400 dark:text-gray-500 font-mono">×</span>
              )}
            </div>

            <PlayerLink tpId={pairing.black_tp_id} name={playerDisplayName(pairing.black_name, pairing.black_fide_name, locale)} federation={shownFederation(pairing.black_federation)} title={pairing.black_title} rating={pairing.black_rating} fideRating={pairing.black_fide_rating} score={pairing.black_score} tournamentSlug={tournamentSlug} color="black" state={blackState} alignRight followed={!!followedBlack} />
          </div>
        )}
        {!pairing.is_bye && pgnIds?.has(pairing.pairing_id) && (
          <div className="mt-1 text-center">
            <GameViewerButton
              game={{ source: 'live', gameId: pairing.pairing_id, whiteName: playerDisplayName(pairing.white_name, pairing.white_fide_name, locale), blackName: playerDisplayName(pairing.black_name, pairing.black_fide_name, locale), resultText: RESULT_TEXT[pairing.result] ?? pairing.result, round: roundNumber, tournamentName }}
            />
          </div>
        )}
      </div>
    );
  }

  return (
    <div className="divide-y divide-gray-100 dark:divide-gray-800/60">
      {followed.map((p) => <PairingRow key={p.pairing_id} pairing={p} highlighted />)}
      {hasFollowed && followed.length > 0 && rest.length > 0 && (
        <div className="py-3 bg-gray-50 dark:bg-gray-900/50">
          <div className="border-t-2 border-dashed border-gray-300 dark:border-gray-700 mx-3" />
        </div>
      )}
      {rest.map((p) => <PairingRow key={p.pairing_id} pairing={p} />)}
    </div>
  );
}

function PlayerLink({
  tpId, name, title, rating, fideRating, score, tournamentSlug, color, state, alignRight, followed, federation,
}: {
  tpId: string | null; name: string; title?: string | null; rating: number | null; fideRating?: number | null;
  score: number | null; tournamentSlug: string;
  color: 'white' | 'black';
  state: 'winner' | 'loser' | 'draw' | 'pending';
  alignRight?: boolean; followed?: boolean; federation?: string | null;
}) {
  const locale = useLocale();
  const isWinner = state === 'winner';
  const isLoser  = state === 'loser';

  const nameClass = isWinner
    ? 'font-bold text-gray-900 dark:text-gray-100'
    : isLoser
    ? 'font-medium text-gray-400 dark:text-gray-500'
    : 'font-medium text-gray-900 dark:text-gray-100';

  const content = (
    <>
      <div className={`flex items-center justify-center gap-1.5`}>
        {followed && !alignRight && <span className="text-brand-500 text-xs">★</span>}
        {/* Peão da cor com a bandeira centralizada logo abaixo */}
        <div className="flex shrink-0 flex-col items-center gap-0.5">
          {color === 'white'
            ? <WhitePawn className="h-7 w-6 shrink-0" />
            : <BlackPawn className="h-7 w-6 shrink-0" />
          }
          {federation && <FederationBadge federation={federation} className="px-1 py-0 text-[10px]" />}
        </div>
        <span className={`text-center text-sm leading-tight ${nameClass}`}>
          {title && <span className="text-gray-400 dark:text-gray-500 font-normal">{localizedTitle(title, locale)} </span>}
          {name}
        </span>
        {isWinner && <span className="shrink-0 text-lg">🏆</span>}
        {followed && alignRight && <span className="text-brand-500 text-xs">★</span>}
      </div>
      <PlayerScoreSummary rating={rating} fideRating={fideRating} score={score} className={`text-center text-xs ${isLoser ? 'text-gray-400 dark:text-gray-500' : 'text-gray-500 dark:text-gray-400'}`} />
    </>
  );

  if (!tpId) return <div>{content}</div>;
  return (
    <Link href={`/torneios/${tournamentSlug}/jogadores/${tpId}`} className="block hover:opacity-80 transition-opacity">
      {content}
    </Link>
  );
}
