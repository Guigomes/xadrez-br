'use client';

import { useMemo, useState } from 'react';
import Image from 'next/image';
import { Link } from '@/i18n/navigation';
import { usePlayer, usePlayerProfilePhoto, usePlayerTournaments } from '@/lib/hooks/use-player';
import { playerProfilePhotoUrl } from '@/lib/player-photos/config';
import { tournamentPlayerHref } from '@/lib/tournament/player-link';
import { usePlayerFollow, useUser } from '@/lib/hooks/use-auth';
import { usePlayerHistory } from '@/lib/hooks/use-player-history';
import { usePlayerHistoryAccess } from '@/lib/hooks/use-player-history-access';
import { isHistorySubscriptionRequired } from '@/lib/billing/player-history';
import { formatPlanPrice } from '@/lib/billing/organizer';
import { PlayerHistoryView } from '@/components/player-history/player-history-view';
import { PlayerInsights } from '@/components/player-history/player-insights';
import { toGames } from '@/lib/player-history/types';
import { PageSpinner } from '@/components/ui/spinner';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { ShareButton } from '@/components/ui/share-button';
import { EmptyState } from '@/components/ui/empty-state';
import { getTournamentStatusColor, getTournamentStatusLabel, formatScore } from '@/lib/utils/chess';
import { formatDate } from '@/lib/utils/date';
import { cbxProfileUrl, fideProfileUrl } from '@/lib/utils/player-links';
import { BILLING_UI_VISIBLE } from '@/lib/billing/visibility';

export function PlayerProfileView({ id }: { id: string }) {
  const { data: player, isLoading } = usePlayer(id);
  const { data: tournaments, isLoading: loadingTournaments } = usePlayerTournaments(id);
  const { data: photoVersion } = usePlayerProfilePhoto(id);
  const { isFollowing, toggleFollow, user } = usePlayerFollow(id);
  const { user: sessionUser, loading: loadingSession } = useUser();
  const viewerId = sessionUser && !sessionUser.is_anonymous ? sessionUser.id : undefined;
  const access = usePlayerHistoryAccess(viewerId);
  const history = usePlayerHistory(id, !!viewerId && access.data?.allowed === true && !access.isError, viewerId);
  const { data: historyRows, isLoading: loadingHistory, error: historyError } = history;
  const games = useMemo(() => toGames(historyRows ?? [], player?.full_name ?? ''), [historyRows, player?.full_name]);
  const subscriptionRequired = access.data?.allowed === false || isHistorySubscriptionRequired(historyError);
  const showHistory = !!viewerId && access.data?.allowed === true && !access.isError && !historyError;

  if (isLoading) return <PageSpinner />;
  if (!player) return (
    <div className="container-app py-16">
      <EmptyState icon="🔍" title="Enxadrista não encontrado" />
    </div>
  );

  return (
    <div className={`container-app py-8 ${showHistory ? 'max-w-4xl' : 'max-w-2xl'}`}>
      {/* Player card */}
      <div className="card p-5 mb-6">
        <div className="flex items-start justify-between gap-3 mb-4">
          <div className="flex min-w-0 items-center gap-4">
            {photoVersion && <ProfilePhoto src={playerProfilePhotoUrl(id, photoVersion)} name={player.full_name} />}
            <div className="min-w-0">
              <h1 className="text-2xl font-bold text-gray-900 dark:text-gray-100">{player.full_name}</h1>
              <p className="text-sm text-gray-500 dark:text-gray-400 mt-1">
                {[player.city, player.state].filter(Boolean).join(', ')}
                {player.birth_year ? ` · Nascido em ${player.birth_year}` : ''}
              </p>
            </div>
          </div>
          <div className="flex shrink-0 items-center gap-2">
            <ShareButton title={player.full_name} />
            {user ? (
              <Button
                variant={isFollowing ? 'secondary' : 'primary'}
                size="sm"
                className="whitespace-nowrap"
                onClick={() => toggleFollow.mutate()}
                loading={toggleFollow.isPending}
              >
                {isFollowing ? '★ Seguindo' : '☆ Seguir'}
              </Button>
            ) : (
              <Link href="/entrar" className="inline-flex">
                <Button variant="secondary" size="sm" className="whitespace-nowrap">☆ Seguir</Button>
              </Link>
            )}
          </div>
        </div>

        {/* Ratings */}
        <div className="grid grid-cols-3 gap-3 py-4 border-t border-gray-100 dark:border-gray-800">
          <RatingCell label="Rating Std" value={player.rating_std} />
          <RatingCell label="Rating Rápido" value={player.rating_rpd} />
          <RatingCell label="Rating Blitz" value={player.rating_blz} />
        </div>

        {/* IDs */}
        {(player.fide_id || player.cbx_id) && (
          <div className="flex flex-wrap gap-2 pt-3 border-t border-gray-100 dark:border-gray-800">
            {player.fide_id && <IdLink href={fideProfileUrl(player.fide_id)} label={`FIDE ${player.fide_id}`} />}
            {player.cbx_id && <IdLink href={cbxProfileUrl(player.cbx_id)} label={`CBX ${player.cbx_id}`} />}
            {player.federation && <Badge className="bg-gray-100 text-gray-600 dark:bg-gray-800 dark:text-gray-400">{player.federation}</Badge>}
          </div>
        )}
      </div>

      {/* Never render even cached history while this account lacks access. */}
      {showHistory && (
        <div className="mb-8">
          {loadingHistory ? (
            <PageSpinner />
          ) : games.length > 0 ? (
            <>
              <PlayerInsights games={games} />
              <PlayerHistoryView games={games} />
            </>
          ) : (
            <EmptyState icon="♟" title="Nenhuma partida no histórico" />
          )}
        </div>
      )}
      {!loadingSession && !viewerId && (
        <div className="card p-5 mb-6 text-center border-brand-200 dark:border-brand-900">
          <p className="text-2xl mb-1">🔒</p>
          <p className="font-medium text-gray-900 dark:text-gray-100">Histórico completo dos enxadristas</p>
          <p className="text-sm text-gray-500 dark:text-gray-400 mt-1">
            O histórico de partidas, adversários e desempenho é exclusivo do Enxadrista+. Entre na sua conta para consultar.
          </p>
          <Link href="/entrar" className="inline-block mt-3">
            <Button size="sm">Entrar</Button>
          </Link>
        </div>
      )}
      {!!viewerId && access.isLoading && <PageSpinner />}
      {BILLING_UI_VISIBLE && !!viewerId && subscriptionRequired && !access.isError && (
        <div className="card p-5 mb-6 text-center border-brand-200 dark:border-brand-900">
          <h2 className="font-semibold text-gray-900 dark:text-gray-100">Histórico completo com o Enxadrista+</h2>
          <p className="text-sm text-gray-500 dark:text-gray-400 mt-2">
            Consulte partidas, adversários e desempenho dos enxadristas em todos os torneios com uma assinatura ativa na sua conta.
          </p>
          {access.data?.offer && <p className="font-bold mt-3">{formatPlanPrice(access.data.offer)}</p>}
          <div className="mt-3 flex flex-wrap justify-center gap-4">
            <Link href="/planos" className="font-semibold underline">Ver planos e assinar</Link>
            <button type="button" className="text-sm underline" onClick={() => {
              void Promise.all([access.refetch(), history.refetch()]);
            }}>Já paguei · atualizar</button>
          </div>
        </div>
      )}
      {!!viewerId && (access.isError || (!!historyError && !isHistorySubscriptionRequired(historyError))) && (
        <div role="alert" className="card p-5 mb-6 text-sm">
          Não foi possível carregar o histórico. Tente novamente.
          {' '}<button type="button" className="underline" onClick={() => {
            void Promise.all([access.refetch(), access.data?.allowed ? history.refetch() : Promise.resolve()]);
          }}>Tentar novamente</button>
        </div>
      )}

      {/* Lista pública por torneio continua disponível sem assinatura. */}
      {!showHistory && (<>
      <h2 className="font-bold text-gray-900 dark:text-gray-100 mb-3">Torneios disputados</h2>
      {loadingTournaments ? (
        <PageSpinner />
      ) : !tournaments?.length ? (
        <EmptyState icon="♟" title="Nenhum torneio registrado" />
      ) : (
        <div className="card divide-y divide-gray-100 dark:divide-gray-800/60">
          {tournaments.map((tp) => {
            const t = (tp as any).tournament;
            if (!t) return null;
            return (
              <Link
                key={tp.id}
                href={tournamentPlayerHref(t.slug, tp)}
                className="flex items-center gap-3 px-4 py-3 hover:bg-gray-50 dark:hover:bg-gray-800/30 transition-colors"
              >
                <div className="flex-1 min-w-0">
                  <p className="font-medium text-gray-900 dark:text-gray-100 truncate">{t.name}</p>
                  <p className="text-xs text-gray-400 mt-0.5">
                    {formatDate(t.start_date)} · {t.city}, {t.state}
                  </p>
                </div>
                <div className="flex flex-col items-end gap-1 shrink-0">
                  <Badge className={getTournamentStatusColor(t.status)}>
                    {getTournamentStatusLabel(t.status)}
                  </Badge>
                  {tp.current_rank && (
                    <span className="text-xs text-gray-500">{tp.current_rank}º · {formatScore(tp.current_score)} pts</span>
                  )}
                </div>
              </Link>
            );
          })}
        </div>
      )}
      </>)}
    </div>
  );
}

function RatingCell({ label, value }: { label: string; value: number | null | undefined }) {
  return (
    <div className="text-center">
      <p className="text-xl font-bold text-gray-900 dark:text-gray-100">{value ?? '–'}</p>
      <p className="text-xs text-gray-400 mt-0.5">{label}</p>
    </div>
  );
}

/** ID externo (FIDE/CBX) como selo que abre o perfil do enxadrista no site da federação. */
function IdLink({ href, label }: { href: string; label: string }) {
  return (
    <a href={href} target="_blank" rel="noopener noreferrer"
      className="inline-flex items-center gap-1 rounded-full bg-gray-100 px-3 py-1 text-sm text-gray-600 transition-colors hover:bg-brand-50 hover:text-brand-700 dark:bg-gray-800 dark:text-gray-400 dark:hover:bg-brand-900/30 dark:hover:text-brand-300">
      {label}
      <svg className="h-3 w-3" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2} aria-hidden="true"><path strokeLinecap="round" strokeLinejoin="round" d="M10 6H6a2 2 0 00-2 2v10a2 2 0 002 2h10a2 2 0 002-2v-4M14 4h6m0 0v6m0-6L10 14" /></svg>
    </a>
  );
}

/** Foto autorizada pela conta vinculada ao enxadrista; some se não carregar. */
function ProfilePhoto({ src, name }: { src: string; name: string }) {
  const [failed, setFailed] = useState(false);
  if (failed) return null;
  return (
    <Image src={src} alt={`Foto de ${name}`} unoptimized width={80} height={80}
      className="h-16 w-16 shrink-0 rounded-full object-cover ring-2 ring-brand-100 sm:h-20 sm:w-20 dark:ring-brand-900"
      onError={() => setFailed(true)} />
  );
}
