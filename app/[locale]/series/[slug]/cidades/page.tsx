import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { getSeriesHeader } from '@/lib/data/series-page-data';
import { parseOfficialRankingConfig, personKey } from '@/lib/series/official-ranking';
import { loadOfficialRanking, loadSeriesStages } from '@/lib/series/stages';
import { buildSeriesCityRanking, type SeriesCityStats } from '@/lib/series/city-medals';
import { SeriesCityBoard } from '@/components/series/series-city-board';

interface Props {
  params: Promise<{ slug: string }>;
}

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }): Promise<Metadata> {
  const { slug } = await params;
  const series = await getSeriesHeader(slug);
  return { title: series ? `Por cidade — ${series.name}` : 'Por cidade' };
}

/**
 * Aba "Por cidade" da série: o festival inteiro, somando as etapas. Medalhas = 1º, 2º e
 * 3º na própria categoria em cada etapa (a régua da aba "Por cidade" do torneio); o pódio
 * no festival (1º, 2º e 3º de cada categoria) vem da classificação geral oficial (com a etapa que a planilha
 * ainda não trouxe calculada pelo Gambito).
 */
export default async function SeriesCitiesPage({ params }: Props) {
  const { slug } = await params;
  const series = await getSeriesHeader(slug);
  if (!series) notFound();
  const official = parseOfficialRankingConfig(series.official_ranking);
  const [stages, tables] = await Promise.all([
    loadSeriesStages(series.id),
    official ? loadOfficialRanking(official, series.id) : Promise.resolve([]),
  ]);
  const withData = stages.filter((s) => s.standings.length);
  if (!withData.length) notFound();

  const { ranking, withoutCity } = buildSeriesCityRanking(
    withData.map((s) => ({ label: s.label, slug: s.tournament.slug, state: s.tournament.state, standings: s.standings, places: s.places })),
    tables,
    series.state,
  );
  const provisional = tables.find((t) => t.computed)?.computed;
  const cityLabel = (c: SeriesCityStats) => (c.city.uf === series.state ? c.city.name : `${c.city.name}/${c.city.uf}`);
  // Pelo nome, sem ordem das palavras: algumas etapas cadastraram o mesmo atleta duas vezes.
  const athletes = new Set(withData.flatMap((s) => s.standings.map((r) => personKey(r.full_name)))).size;
  const gamesPlayed = withData.reduce((a, s) => a + s.gamesPlayed, 0);
  const medalsGiven = ranking.reduce((a, c) => a + c.gold + c.silver + c.bronze, 0);
  const festivalPodiums = ranking.reduce((a, c) => a + c.festivalPodium.length, 0);

  return (
    <div className="space-y-4 sm:space-y-6">
      <section className="rounded-2xl border border-gray-200 bg-white p-4 shadow-sm sm:p-5 dark:border-gray-800 dark:bg-gray-900">
        <h2 className="mb-3 text-base font-bold text-gray-900 sm:text-lg dark:text-gray-100">O festival em números</h2>
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 sm:gap-3">
          {[
            ['Etapas', String(withData.length)],
            ['Atletas', String(athletes)],
            ['Partidas jogadas', String(gamesPlayed)],
            ['Cidades', String(ranking.length)],
            ...(festivalPodiums ? [['Troféus no festival', String(festivalPodiums)]] : []),
            ['Troféus nas etapas', String(medalsGiven)],
          ].map(([label, value]) => (
            <div key={label} className="rounded-xl bg-gray-50 px-3 py-2.5 sm:px-4 sm:py-3 dark:bg-gray-800/60">
              <p className="text-[11px] uppercase tracking-wide text-gray-500 sm:text-xs dark:text-gray-400">{label}</p>
              <p className="text-lg font-bold tabular-nums text-gray-900 sm:text-xl dark:text-gray-100">{value}</p>
            </div>
          ))}
        </div>
      </section>

      <section id="ranking" className="scroll-mt-24">
        <h2 className="text-lg font-bold text-gray-900 dark:text-gray-100">Troféus concedidos por cidade</h2>
        <p className="mt-1 text-xs text-gray-500 dark:text-gray-400">
          Troféus no festival: 1º, 2º e 3º da classificação geral de cada categoria. Troféus nas etapas: 1º, 2º e 3º de cada categoria, somando as {withData.length} etapas.
          Ordem: troféus no festival (ouro, prata, bronze), depois troféus nas etapas. Toque em “Ver jogadores” para abrir a lista da cidade.
        </p>

        <SeriesCityBoard
          rows={ranking.map((c) => ({
            key: c.city.key, label: cityLabel(c), athletes: c.athletes, festival: c.festival,
            stagesTotal: { gold: c.gold, silver: c.silver, bronze: c.bronze }, byStage: c.byStage, players: c.players,
          }))}
          stageLabels={withData.map((s) => s.label)}
          provisional={!!provisional}
        />
        <p className="mt-2 text-xs text-gray-400">
          Troféus nas etapas: 1º, 2º e 3º lugar de cada categoria (idade e gênero) em cada etapa, pela cidade do cadastro do atleta naquela etapa.
          Colunas das etapas: ouro·prata·bronze. {withoutCity > 0 && `${withoutCity} participações sem cidade reconhecida ficam de fora. `}
          Troféus no festival: classificação geral{official ? ` da ${official.source}` : ''}, pelo município da planilha
          {provisional ? ` (resultado final não oficial, aguardando confirmação da ${official?.source ?? 'organização'})` : ''}.
        </p>
      </section>

    </div>
  );
}
