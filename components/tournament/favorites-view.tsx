'use client';

import { useMemo } from 'react';
import { useLocale } from 'next-intl';
import { Link } from '@/i18n/navigation';
import { useTournamentRounds, useTournamentStandings, useRoundPairings } from '@/lib/hooks/use-tournament';
import { useFollowedInTournament, usePlayerFollow } from '@/lib/hooks/use-auth';
import { currentRoundForGroup, findFavoriteBoard } from '@/lib/tournament/favorites';
import { tournamentPlayerHref } from '@/lib/tournament/player-link';
import { playerDisplayName } from '@/lib/utils/player-name';
import { localizedTitle } from '@/lib/utils/player-title';
import { boardLabel, type BoardNumbering } from '@/lib/utils/board-numbering';
import {
  ROUND_STATUS_COLORS, ROUND_STATUS_LABELS, formatScore, formatTiebreak, winnerSide, resultLabel,
} from '@/lib/utils/chess';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { PageSpinner } from '@/components/ui/spinner';
import { EmptyState } from '@/components/ui/empty-state';
import { WhitePawn, BlackPawn } from '@/components/tournament/piece-icons';
import type { Round, StandingRow } from '@/types/database';

interface Props {
  slug: string;
  tournamentId: string;
  finished: boolean;
  boardNumbering?: BoardNumbering | null;
}

/**
 * Aba "Meus favoritos": só os enxadristas que a pessoa segue neste torneio, com posição,
 * pontos e a mesa da rodada atual do grupo de cada um. Resolve o caso de torneio com vários
 * grupos de emparceiramento, em que achar o favorito em cada lista é trabalhoso.
 */
export function FavoritesView({ slug, tournamentId, finished, boardNumbering }: Props) {
  const { data: followed, isLoading: loadingFollowed } = useFollowedInTournament(tournamentId);
  const { data: standings, isLoading: loadingStandings } = useTournamentStandings(tournamentId, { finished });
  const { data: rounds, isLoading: loadingRounds } = useTournamentRounds(tournamentId);

  const favorites = useMemo(() => {
    if (!followed?.playerIds.size || !standings) return [];
    return standings
      .filter((row) => followed.playerIds.has(row.player_id))
      .sort((a, b) =>
        (a.pairing_group_name ?? '').localeCompare(b.pairing_group_name ?? '', 'pt-BR', { numeric: true })
        || (a.rank ?? Infinity) - (b.rank ?? Infinity));
  }, [followed, standings]);

  const showGroup = useMemo(
    () => new Set((rounds ?? []).map((round) => round.pairing_group_id ?? '')).size > 1,
    [rounds],
  );

  if (loadingFollowed || loadingStandings || loadingRounds) return <PageSpinner />;

  if (!favorites.length) {
    return (
      <EmptyState
        icon="☆"
        title="Nenhum favorito neste torneio"
        description="Abra a ficha de um enxadrista e toque em ☆ Seguir. Ele aparece aqui com a classificação e a mesa da rodada atual."
      />
    );
  }

  return (
    <div className="space-y-3">
      {favorites.map((row) => (
        <FavoriteCard
          key={row.tp_id}
          row={row}
          slug={slug}
          tournamentId={tournamentId}
          round={currentRoundForGroup(rounds ?? [], row.pairing_group_id)}
          showGroup={showGroup}
          boardNumbering={boardNumbering}
        />
      ))}
    </div>
  );
}

function FavoriteCard({
  row, slug, tournamentId, round, showGroup, boardNumbering,
}: {
  row: StandingRow;
  slug: string;
  tournamentId: string;
  round: Round | null;
  showGroup: boolean;
  boardNumbering?: BoardNumbering | null;
}) {
  const locale = useLocale();
  const { isFollowing, toggleFollow, isAccountPlayer } = usePlayerFollow(row.player_id, tournamentId);
  const { data: pairings, isLoading: loadingPairings } = useRoundPairings(round?.id ?? '');
  const board = pairings ? findFavoriteBoard(pairings, row.tp_id) : null;
  const href = tournamentPlayerHref(slug, { id: row.tp_id }, row.pairing_group_id);
  const name = playerDisplayName(row.full_name, row.fide_name, locale);

  return (
    <div className="card p-4">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <Link href={href} className="font-semibold text-gray-900 hover:text-brand-600 dark:text-gray-100 dark:hover:text-brand-400">
            {row.title && <span className="font-normal text-gray-400 dark:text-gray-500">{localizedTitle(row.title, locale)} </span>}
            {name}
          </Link>
          <p className="mt-0.5 text-xs text-gray-400 dark:text-gray-500">
            {[showGroup ? row.pairing_group_name : null, row.category_name, row.rating_tempo ? `Rating ${row.rating_tempo}` : null]
              .filter(Boolean).join(' · ')}
          </p>
        </div>
        {isAccountPlayer ? (
          <span className="shrink-0 text-xs text-gray-400 dark:text-gray-500">Da sua conta</span>
        ) : isFollowing ? (
          <Button
            variant="secondary"
            size="sm"
            className="shrink-0 whitespace-nowrap"
            onClick={() => toggleFollow.mutate()}
            loading={toggleFollow.isPending}
            aria-label={`Remover ${name} dos favoritos`}
          >
            ★ Remover
          </Button>
        ) : null}
      </div>

      <div className="mt-3 grid grid-cols-3 gap-2 border-t border-gray-100 pt-3 text-center dark:border-gray-800">
        <Stat label="Posição" value={row.rank != null ? `${row.rank}º` : '–'} />
        <Stat label="Pontos" value={formatScore(row.points)} />
        <Stat label="BH · SB" value={`${formatTiebreak(row.buchholz)} · ${formatTiebreak(row.sonneborn_berger)}`} small />
      </div>

      <div className="mt-3 rounded-lg bg-gray-50 p-3 dark:bg-gray-900/50">
        {!round ? (
          <p className="text-sm text-gray-500 dark:text-gray-400">Emparceiramento ainda não publicado.</p>
        ) : (
          <>
            <div className="mb-2 flex flex-wrap items-center gap-2 text-xs text-gray-500 dark:text-gray-400">
              <span className="font-semibold text-gray-700 dark:text-gray-300">Rodada {round.round_number}</span>
              <Badge className={ROUND_STATUS_COLORS[round.status]}>
                {round.status === 'ongoing' && <span className="mr-1.5 inline-block h-1.5 w-1.5 animate-pulse rounded-full bg-amber-500" />}
                {ROUND_STATUS_LABELS[round.status]}
              </Badge>
              {board?.pairing.board_number != null && <span>{boardLabel(board.pairing.board_number, showGroup ? row.pairing_group_name : null, boardNumbering)}</span>}
            </div>
            {loadingPairings ? (
              <p className="text-sm text-gray-400">Carregando mesa…</p>
            ) : !board ? (
              <p className="text-sm text-gray-500 dark:text-gray-400">Sem mesa nesta rodada.</p>
            ) : (
              <BoardLine board={board} slug={slug} locale={locale} />
            )}
          </>
        )}
      </div>
    </div>
  );
}

function BoardLine({
  board, slug, locale,
}: {
  board: NonNullable<ReturnType<typeof findFavoriteBoard>>;
  slug: string;
  locale: string;
}) {
  const { pairing, color, opponent } = board;
  const state = winnerSide(pairing.result, color);
  const opponentName = playerDisplayName(opponent.name, opponent.fideName, locale);

  if (pairing.is_bye) {
    return (
      <p className="text-sm text-gray-700 dark:text-gray-300">
        {resultLabel(pairing.result, true)}
        {board.points != null && <span className="text-gray-400"> · {formatScore(board.points)} pt</span>}
      </p>
    );
  }

  const resultText = state === 'pending' ? 'Em jogo'
    : state === 'winner' ? 'Vitória'
    : state === 'loser' ? 'Derrota'
    : 'Empate';
  const resultColor = state === 'winner' ? 'text-green-700 dark:text-green-400'
    : state === 'loser' ? 'text-red-600 dark:text-red-400'
    : 'text-gray-600 dark:text-gray-400';

  return (
    <div className="flex items-center gap-3">
      {color === 'white' ? <WhitePawn className="h-7 w-6 shrink-0" /> : <BlackPawn className="h-7 w-6 shrink-0" />}
      <div className="min-w-0 flex-1">
        <p className="text-xs text-gray-400 dark:text-gray-500">{color === 'white' ? 'Brancas contra' : 'Pretas contra'}</p>
        {opponent.tpId ? (
          <Link href={tournamentPlayerHref(slug, { id: opponent.tpId })} className="text-sm font-medium text-gray-900 hover:text-brand-600 dark:text-gray-100 dark:hover:text-brand-400">
            {opponent.title && <span className="font-normal text-gray-400 dark:text-gray-500">{localizedTitle(opponent.title, locale)} </span>}
            {opponentName}
          </Link>
        ) : (
          <span className="text-sm font-medium text-gray-900 dark:text-gray-100">{opponentName}</span>
        )}
        <p className="text-xs text-gray-500 dark:text-gray-400">
          {[opponent.rating ? `Rating ${opponent.rating}` : null, opponent.score != null ? `${formatScore(opponent.score)} pts` : null]
            .filter(Boolean).join(' · ')}
        </p>
      </div>
      <div className={`shrink-0 text-right text-sm font-semibold ${resultColor}`}>
        {resultText}
        {board.points != null && state !== 'pending' && (
          <p className="text-xs font-normal text-gray-400">{formatScore(board.points)} pt</p>
        )}
      </div>
    </div>
  );
}

function Stat({ label, value, small }: { label: string; value: string; small?: boolean }) {
  return (
    <div>
      <p className={`${small ? 'text-sm' : 'text-lg'} font-bold tabular-nums text-gray-900 dark:text-gray-100`}>{value}</p>
      <p className="text-xs text-gray-400">{label}</p>
    </div>
  );
}
