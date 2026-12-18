import { Link } from '@/i18n/navigation';
import { notFound } from 'next/navigation';
import { getTournamentPageData } from '@/lib/data/tournament-page-data';
import { getSessionProfile } from '@/lib/data/session';
import { createClient } from '@/lib/supabase/server';
import { SCHOOL_TOURNAMENT_SLUG } from '@/lib/statistics/school-tournament';
import { TournamentTabs } from '@/components/tournament/tournament-tabs';
import { TournamentLogo } from '@/components/tournament/tournament-logo';
import { SaveLastTournament } from '@/components/tournament/save-last-tournament';
import { Badge } from '@/components/ui/badge';
import { ShareButton } from '@/components/ui/share-button';
import { NotifyButton } from '@/components/tournament/notify-button';
import { getTournamentStatusColor, getTournamentStatusLabel } from '@/lib/utils/chess';
import { siteUrl, describeDates, isIndexableTournament, jsonLdString } from '@/lib/seo';
import { getTournamentStartLabel } from '@/lib/utils/date';
import { RelativeTime } from '@/components/ui/relative-time';
import { DevHomologatedBadge } from '@/components/tournament/dev-homologated-badge';
import { isInternationalTournament } from '@/lib/utils/federation';
import { isPromoBannerEnabled } from '@/lib/data/promo';
import { PromoBanner } from '@/components/promo/promo-banner';
import type { Metadata } from 'next';
import { tournamentPlace } from '@/lib/tournament/display';
import { isPublicViewOn } from '@/lib/tournament/public-view';

interface Props {
  children: React.ReactNode;
  params: Promise<{ slug: string; locale: string }>;
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { slug, locale } = await params;
  const data = await getTournamentPageData(slug);
  if (!data) return {};
  const { tournament } = data;
  const when = tournament.start_date_pending ? null : describeDates(tournament.start_date, tournament.end_date);
  const place = tournamentPlace(tournament, '/');
  // Descrição única por torneio — é o que a busca mostra embaixo do título.
  // Não usa o texto livre do organizador (pode ser só uma lista de links).
  const description = `Torneio de xadrez${place ? ` em ${place}` : ''}${when ? `, ${when}` : ''}. ` +
    `Participantes, pareamentos por rodada e classificação${tournament.status === 'ongoing' ? ' ao vivo' : ''}.`;
  // Canonical de cada idioma aponta pra ele mesmo (pt-BR sem prefixo) — um
  // /es canônico pro pt-BR contradiria o hreflang do sitemap.
  const canonical = `${locale === 'pt-BR' ? '' : `/${locale}`}/torneios/${slug}`;
  return {
    title: `${tournament.name} — torneio de xadrez${place ? ` em ${place}` : ''}`,
    description,
    alternates: { canonical },
    openGraph: { type: 'website', title: tournament.name, description, url: canonical },
    // Rascunho/privado abre por link, mas não deve ser indexado.
    robots: isIndexableTournament(tournament) ? undefined : { index: false, follow: false },
  };
}

export default async function TournamentLayout({ children, params }: Props) {
  const { slug } = await params;

  // get_tournament_page_data (migration 071) resolve tudo isto num round-trip
  // só: status corrigido por data (get_tournament_by_slug, 040), rodada atual
  // e status efetivo (considerando pendências de resultado), e último sync de
  // import — tudo antes calculado aqui em Node com até 4 queries sequenciais.
  // Ver lib/data/tournament-page-data.ts.
  const [data, promoEnabled, publicView] = await Promise.all([getTournamentPageData(slug), isPromoBannerEnabled(), isPublicViewOn(slug)]);

  if (!data) notFound();

  const { tournament, currentRoundNumber, effectiveStatus, lastImportAt, lastImportStatus } = data;
  // Grupos podem ter mais ou menos rodadas que o torneio (migration 20261210120000):
  // a aba mostra o maior número. Só nativo tem número próprio por grupo.
  const groupRounds = tournament.mode === 'native'
    ? (await (await createClient()).from('pairing_groups').select('rounds_count, pairing_system').eq('tournament_id', tournament.id)).data ?? []
    : [];
  const tabRoundsCount = groupRounds.length
    ? Math.max(...groupRounds.map((g) => g.rounds_count ?? tournament.rounds_count))
    : tournament.rounds_count;
  // Selo do sistema: "Suíço" só quando todos os grupos são suíços; misto quando algum grupo
  // é todos contra todos e outro suíço.
  const groupSystems = new Set(groupRounds.map((g) => g.pairing_system ?? tournament.tournament_type));
  const systemBadge = groupSystems.size > 1 && groupSystems.has('swiss') && groupSystems.has('round_robin')
    ? 'Suíço e todos contra todos'
    : (groupSystems.size ? groupSystems.has('swiss') && groupSystems.size === 1 : tournament.tournament_type === 'swiss') ? 'Suíço' : null;
  // Transmissão ao vivo só enquanto o torneio acontece: encerrado/cancelado, a aba some.
  const showLiveBroadcast = !!(tournament.live_broadcast_url || (tournament.mode === 'native' && tournament.live_scoresheets))
    && effectiveStatus !== 'finished' && effectiveStatus !== 'cancelled';
  const showStatistics = slug === SCHOOL_TOURNAMENT_SLUG;
  const lastImport = lastImportAt ? { last_run_at: lastImportAt, last_status: lastImportStatus } : null;
  // Erro de sincronização é problema interno: o público não vê aviso nenhum (nem "sincronizado",
  // que seria mentira), só o desenvolvedor (perfil admin) — e com o motivo. O worker também
  // manda um push para o dev quando quebra (api/internal/import-status). Perfil e motivo só são
  // buscados quando há erro, pra não custar consulta a mais em toda página.
  const syncError = lastImport?.last_status === 'error';
  const isDev = syncError && (await getSessionProfile())?.role === 'admin';
  const syncErrorMessage = isDev
    ? (await (await createClient())
        .from('tournament_imports')
        .select('last_message')
        .eq('tournament_id', tournament.id)
        .eq('last_status', 'error')
        .limit(1)
        .maybeSingle()).data?.last_message ?? null
    : null;
  const startLabel = currentRoundNumber == null && !['cancelled', 'finished'].includes(effectiveStatus)
    && !tournament.start_date_pending
    ? getTournamentStartLabel(tournament.start_date)
    : null;

  // Dados estruturados de evento: é o que permite ao Google mostrar o torneio
  // com data e local direto na busca. Só pra torneio indexável.
  const eventPlace = tournamentPlace(tournament, '/');
  // Sem data definida não há evento datado para o Google.
  const eventJsonLd = isIndexableTournament(tournament) && !tournament.start_date_pending ? {
    '@context': 'https://schema.org',
    '@type': 'SportsEvent',
    name: tournament.name,
    sport: 'Chess',
    url: `${siteUrl()}/torneios/${slug}`,
    startDate: tournament.start_date,
    endDate: tournament.end_date ?? tournament.start_date,
    eventStatus: tournament.status === 'cancelled'
      ? 'https://schema.org/EventCancelled'
      : 'https://schema.org/EventScheduled',
    eventAttendanceMode: 'https://schema.org/OfflineEventAttendanceMode',
    location: {
      '@type': 'Place',
      name: tournament.venue || eventPlace || tournament.name,
      address: {
        '@type': 'PostalAddress',
        ...(tournament.city ? { addressLocality: tournament.city } : {}),
        ...(tournament.state ? { addressRegion: tournament.state } : {}),
        addressCountry: 'BR',
      },
    },
    ...(tournament.organizer_name && tournament.organizer_name !== 'A confirmar'
      ? { organizer: { '@type': 'Organization', name: tournament.organizer_name } }
      : {}),
    description: `Torneio de xadrez${eventPlace ? ` em ${eventPlace}` : ''}, ${describeDates(tournament.start_date, tournament.end_date)}.`,
    // Google pede imagem pra evento: banner do torneio, ou o ícone do site de reserva.
    image: [tournament.banner_url || `${siteUrl()}/icons/icon-512x512.png`],
    // Ingresso/inscrição só pra torneio nativo — no importado a taxa é do site de
    // origem e is_free não reflete a realidade.
    ...(tournament.mode === 'native' && (tournament.is_free || tournament.registration_fee_cents != null)
      ? {
          offers: {
            '@type': 'Offer',
            url: `${siteUrl()}/torneios/${slug}`,
            price: tournament.is_free ? 0 : (tournament.registration_fee_cents ?? 0) / 100,
            priceCurrency: 'BRL',
            availability: effectiveStatus === 'registration'
              ? 'https://schema.org/InStock'
              : 'https://schema.org/SoldOut',
          },
        }
      : {}),
  } : null;

  return (
    <div>
      {eventJsonLd && (
        <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: jsonLdString(eventJsonLd) }} />
      )}
      <SaveLastTournament slug={slug} />
      {/* Organizador ou árbitro que pediu "Ver como o público" no painel: lembra que está
          na visão pública e oferece a volta (a rota apaga o cookie e abre o painel). */}
      {publicView && (
        <div role="status" className="border-b border-amber-200 bg-amber-50 text-amber-900 dark:border-amber-900 dark:bg-amber-950/40 dark:text-amber-200">
          <div className="container-app flex flex-wrap items-center justify-between gap-2 py-2 text-sm">
            <span>Você está vendo a página como o público vê.</span>
            <a href={`/api/tournaments/${encodeURIComponent(slug)}/visao-publica?voltar=1`}
              className="inline-flex min-h-9 items-center rounded-lg border border-amber-300 bg-white px-3 font-semibold hover:bg-amber-100 dark:border-amber-800 dark:bg-amber-950 dark:hover:bg-amber-900">
              Voltar ao painel
            </a>
          </div>
        </div>
      )}
      {/* Header */}
      <div className="border-b border-gray-200 dark:border-gray-800 bg-white dark:bg-gray-950">
        <div className="container-app py-5">
          <div className="min-w-0 mb-1">
            <div className="flex items-center justify-between gap-2 mb-1">
              <div className="flex min-w-0 flex-1 items-center gap-3">
                <TournamentLogo tournamentId={tournament.id} />
                <h1 className="min-w-0 flex-1 break-words text-xl font-bold leading-tight text-gray-900 dark:text-gray-100 sm:text-2xl">
                  {tournament.name}
                </h1>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <NotifyButton tournamentId={tournament.id} tournamentSlug={slug} />
                {/* Painel da TV é público (cliente anônimo, só rodadas publicadas): qualquer visitante abre pelo link. */}
                {!['draft', 'finished', 'cancelled'].includes(effectiveStatus) && (
                  <Link
                    href={`/torneios/${slug}/painel`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex h-8 items-center justify-center gap-2 rounded-lg border border-gray-300 bg-white px-3 text-sm font-medium text-gray-700 transition-colors hover:bg-gray-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 dark:border-gray-700 dark:bg-gray-900 dark:text-gray-300 dark:hover:bg-gray-800"
                  >
                    <svg className="h-4 w-4 shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor" aria-hidden="true">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9.75 17L9 20l-1 1h8l-1-1-.75-3M3 13h18M5 17h14a2 2 0 002-2V5a2 2 0 00-2-2H5a2 2 0 00-2 2v10a2 2 0 002 2z" />
                    </svg>
                    <span className="hidden sm:inline">Painel para TV</span>
                    <span className="sr-only sm:hidden">Painel para TV</span>
                  </Link>
                )}
                <ShareButton title={tournament.name} />
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-2 mb-2">
              <Badge className={startLabel ? 'bg-blue-100 text-blue-800 dark:bg-blue-900/30 dark:text-blue-300' : getTournamentStatusColor(effectiveStatus)}>
                {effectiveStatus === 'ongoing' && !startLabel && (
                  <span className="mr-1.5 inline-block h-1.5 w-1.5 rounded-full bg-green-500 animate-pulse" />
                )}
                {startLabel ?? getTournamentStatusLabel(effectiveStatus)}
              </Badge>
              {systemBadge && (
                <Badge className="bg-gray-100 text-gray-600 dark:bg-gray-800 dark:text-gray-400">
                  {systemBadge}
                </Badge>
              )}
              <DevHomologatedBadge homologated={(tournament as { homologated?: boolean | null }).homologated} />
            </div>
            {lastImport?.last_run_at && !syncError && (
              <p className="mt-1 text-xs text-gray-400 dark:text-gray-500 flex items-center gap-1">
                <span className="inline-block h-1.5 w-1.5 rounded-full bg-green-400" />
                Sincronizado <RelativeTime iso={lastImport.last_run_at} />
              </p>
            )}
            {isDev && (
              <p className="mt-1 text-xs text-red-500 dark:text-red-400" title="Visível só para você (dev)">
                ⚠ Sincronização com erro <RelativeTime iso={lastImport!.last_run_at} />
                {syncErrorMessage ? `: ${syncErrorMessage}` : ''}
                <span className="ml-1 text-gray-400 dark:text-gray-500">· só você vê</span>
              </p>
            )}
            {effectiveStatus === 'registration' && (
              <Link
                href={`/torneios/${slug}/inscricao`}
                className="mt-3 inline-flex items-center gap-2 rounded-lg bg-brand-600 px-4 py-2 text-sm font-semibold text-white hover:bg-brand-700 dark:bg-brand-500 dark:hover:bg-brand-600 transition-colors"
              >
                📝 Inscrever-se no torneio
              </Link>
            )}
          </div>

          <TournamentTabs
            slug={slug}
            roundsCount={tabRoundsCount}
            currentRoundNumber={currentRoundNumber}
            showStatistics={showStatistics}
            hasLiveBroadcast={showLiveBroadcast}
            showCountries={isInternationalTournament(tournament.is_international)}
            showCities={tournament.show_city_ranking === true}
          />
        </div>
      </div>

      <div className="container-app pb-20 pt-6 sm:pb-6">
        {children}
        {promoEnabled && <PromoBanner />}
      </div>
    </div>
  );
}
