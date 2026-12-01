import { SeriesStandingsView } from '@/components/series/series-standings-view';
import { OfficialRankingView } from '@/components/series/official-ranking-view';
import { getSeriesHeader } from '@/lib/data/series-page-data';
import { parseOfficialRankingConfig } from '@/lib/series/official-ranking';
import { loadOfficialRanking } from '@/lib/series/stages';
import { redirect } from '@/i18n/navigation';
import { createClient } from '@/lib/supabase/server';

/**
 * Festival com classificação oficial do organizador (planilha publicada) mostra a
 * oficial; as demais, a calculada pelo motor de séries (migration 070). Etapa que a
 * planilha ainda não trouxe sai calculada pela classificação da etapa no Gambito.
 */
export default async function SeriesStandingsPage({ params }: { params: Promise<{ slug: string; locale: string }> }) {
  const { slug, locale } = await params;
  const series = await getSeriesHeader(slug);
  const official = parseOfficialRankingConfig(series?.official_ranking);
  if (series && official) {
    const tables = await loadOfficialRanking(official, series.id);
    return <OfficialRankingView source={official.source} pageUrl={official.pageUrl} tables={tables} />;
  }
  // Sem classificação própria (sem tabela de pontos) a aba não existe: volta à visão geral.
  if (series) {
    const supabase = await createClient();
    const { count } = await supabase.from('series_points_rules')
      .select('place', { count: 'exact', head: true }).eq('series_id', series.id);
    if (!count) redirect({ href: `/series/${slug}`, locale });
  }
  return <SeriesStandingsView slug={slug} />;
}
