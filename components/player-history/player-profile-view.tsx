'use client';

import { useMemo, useState } from 'react';
import Image from 'next/image';
import { Link } from '@/i18n/navigation';
import { usePlayer, usePlayerProfilePhoto, usePlayerTournaments, useRefreshCbxRatings } from '@/lib/hooks/use-player';
import { playerProfilePhotoUrl } from '@/lib/player-photos/config';
import { tournamentPlayerHref } from '@/lib/tournament/player-link';
import { usePlayerFollow, useUser } from '@/lib/hooks/use-auth';
import { usePlayerHistory } from '@/lib/hooks/use-player-history';
import { usePlayerHistoryAccess } from '@/lib/hooks/use-player-history-access';
import { isHistorySubscriptionRequired } from '@/lib/billing/player-history';
import { formatPlanPrice } from '@/lib/billing/organizer';
import { PlayerHistorySummary, PlayerHistoryView } from '@/components/player-history/player-history-view';
import { PlayerInsights } from '@/components/player-history/player-insights';
import { ExpandableRows } from '@/components/player-history/expandable-rows';
import { toGames, tournamentHref } from '@/lib/player-history/types';
import { PageSpinner } from '@/components/ui/spinner';
import { Badge } from '@/components/ui/badge';
import { FederationBadge } from '@/components/player/origin-badge';
import { Button } from '@/components/ui/button';
import { IconButton } from '@/components/ui/action-icon';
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
  const recentTournaments = useMemo(() => {
    const rows = new Map<string, {
      key: string; date: string; name: string; href: string; location?: string;
      status?: NonNullable<NonNullable<typeof tournaments>[number]['tournament']>['status']; rank?: number | null; score?: number;
    }>();
    for (const tp of tournaments ?? []) {
      const t = tp.tournament;
      if (!t) continue;
      const key = `live:${t.id ?? t.slug}`;
      rows.set(key, { key, date: t.start_date, name: t.name, href: tournamentPlayerHref(t.slug, tp),
        location: [t.city, t.state].filter(Boolean).join(', '), status: t.status, rank: tp.current_rank, score: Number(tp.current_score ?? 0) });
    }
    // O arquivo só aparece para quem já pode consultar o histórico completo.
    if (showHistory) {
      for (const game of games) {
        const key = `${game.source}:${game.tournamentId}`;
        if (!rows.has(key)) rows.set(key, { key, date: game.date, name: game.tournamentName, href: tournamentHref(game) });
      }
    }
    return [...rows.values()].sort((a, b) => b.date.localeCompare(a.date) || a.name.localeCompare(b.name, 'pt-BR'));
  }, [tournaments, showHistory, games]);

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
        <div className="relative border-t border-gray-100 dark:border-gray-800">
          <div className="grid grid-cols-3 gap-3 py-4">
            <RatingCell label="Rating Std" value={player.rating_std} />
            <RatingCell label="Rating Rápido" value={player.rating_rpd} />
            <RatingCell label="Rating Blitz" value={player.rating_blz} />
          </div>
          {user && player.cbx_id && (
            <CbxRefresh playerId={id} checkedAt={player.cbx_rating_checked_at} />
          )}
        </div>

        {/* IDs */}
        {(player.fide_id || player.cbx_id || player.federation) && (
          <div className="flex flex-wrap items-center gap-2 pt-3 border-t border-gray-100 dark:border-gray-800">
            {player.fide_id && <IdLink href={fideProfileUrl(player.fide_id)} label={`FIDE ${player.fide_id}`} />}
            {player.cbx_id && <IdLink href={cbxProfileUrl(player.cbx_id)} label={`CBX ${player.cbx_id}`} />}
            <FederationBadge federation={player.federation} />
          </div>
        )}
      </div>

      {/* Primeiro os números do histórico; as listas vêm depois. */}
      {showHistory && !loadingHistory && games.length > 0 && (
        <div className="mb-8"><PlayerHistorySummary key={id} games={games} /></div>
      )}

      <section id="torneios" aria-labelledby="recent-tournaments-title" className="mb-8 scroll-mt-20 outline-none">
        <h2 id="recent-tournaments-title" className="mb-3 text-xl font-bold text-gray-900 dark:text-gray-100">Últimos torneios</h2>
        {!recentTournaments.length ? (
          loadingTournaments || (showHistory && loadingHistory) ? <PageSpinner /> : <EmptyState icon="♟" title="Nenhum torneio registrado" />
        ) : (
          <ExpandableRows key={id} rows={recentTournaments} moreLabel="Ver mais torneios">
            {(visible) => (
              <ul className="card divide-y divide-gray-100 dark:divide-gray-800/60">
                {visible.map((t) => (
                  <li key={t.key}>
                    <Link href={t.href} className="flex min-h-11 items-center gap-3 px-4 py-3 transition-colors hover:bg-gray-50 dark:hover:bg-gray-800/30">
                      <div className="min-w-0 flex-1">
                        <p className="break-words font-medium text-gray-900 dark:text-gray-100">{t.name}</p>
                        <p className="mt-0.5 text-xs text-gray-500 dark:text-gray-400">
                          {[t.date ? formatDate(t.date) : null, t.location].filter(Boolean).join(' · ')}
                        </p>
                      </div>
                      {(t.status || !!t.rank) && (
                        <div className="flex shrink-0 flex-col items-end gap-1">
                          {t.status && <Badge className={getTournamentStatusColor(t.status)}>{getTournamentStatusLabel(t.status)}</Badge>}
                          {!!t.rank && <span className="text-xs text-gray-500 dark:text-gray-400">{t.rank}º · {formatScore(t.score ?? 0)} pts</span>}
                        </div>
                      )}
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </ExpandableRows>
        )}
      </section>

      {/* Never render even cached history while this account lacks access. */}
      {showHistory && (
        <div className="mb-8">
          {loadingHistory ? (
            <PageSpinner />
          ) : games.length > 0 ? (
            <>
              <PlayerHistoryView key={id} games={games} />
              <div className="mt-8"><PlayerInsights key={id} games={games} /></div>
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

    </div>
  );
}

/** Botão no canto dos ratings: busca os ratings direto no perfil da CBX. */
function CbxRefresh({ playerId, checkedAt }: { playerId: string; checkedAt: string | null | undefined }) {
  const refresh = useRefreshCbxRatings(playerId);
  const result = refresh.data;
  let message = '';
  if (refresh.isError) message = refresh.error.message;
  else if (result?.fromCache) message = `Atualizado há pouco na CBX. Tente de novo em ${result.retryInMinutes ?? 60} min.`;
  else if (result) message = 'Ratings atualizados com os da CBX.';
  else if (checkedAt) message = `Conferido na CBX em ${formatDate(checkedAt)}.`;
  return (
    <div className="absolute right-0 top-1 flex max-w-[70%] flex-col items-end text-right">
      <IconButton
        icon="refresh" size="sm" label="Atualizar ratings na CBX"
        loading={refresh.isPending} onClick={() => refresh.mutate()}
      />
      {message && (
        <p role="status" aria-live="polite"
          className={`mt-0.5 break-words text-[11px] ${refresh.isError ? 'text-red-600 dark:text-red-400' : 'text-gray-500 dark:text-gray-400'}`}>
          {message}
        </p>
      )}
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
