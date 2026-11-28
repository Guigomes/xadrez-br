import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { Link } from '@/i18n/navigation';
import { getSeriesHeader } from '@/lib/data/series-page-data';
import { parseOfficialRankingConfig } from '@/lib/series/official-ranking';
import { loadOfficialRanking, loadSeriesStages } from '@/lib/series/stages';
import { buildSeriesCityRanking, type SeriesCityStats } from '@/lib/series/city-medals';

interface Props {
  params: Promise<{ slug: string }>;
  searchParams: Promise<{ cidade?: string }>;
}

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }): Promise<Metadata> {
  const { slug } = await params;
  const series = await getSeriesHeader(slug);
  return { title: series ? `Por cidade — ${series.name}` : 'Por cidade' };
}

const placeIcon = { 1: '🥇', 2: '🥈', 3: '🥉' } as const;

/**
 * Aba "Por cidade" da série: o festival inteiro, somando as etapas. Medalhas = 1º, 2º e
 * 3º na própria categoria em cada etapa (a régua da aba "Por cidade" do torneio); o pódio
 * no festival (1º, 2º e 3º de cada categoria) vem da classificação geral oficial (com a etapa que a planilha
 * ainda não trouxe calculada pelo Gambito).
 */
export default async function SeriesCitiesPage({ params, searchParams }: Props) {
  const { slug } = await params;
  const sp = await searchParams;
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
  const tab = `/series/${slug}/cidades`;
  const sel = ranking.find((c) => c.city.key === sp.cidade?.toLowerCase()) ?? ranking[0];
  const cityLabel = (c: SeriesCityStats) => (c.city.uf === series.state ? c.city.name : `${c.city.name}/${c.city.uf}`);
  const entries = withData.reduce((a, s) => a + s.standings.length, 0);
  const medalsGiven = ranking.reduce((a, c) => a + c.gold + c.silver + c.bronze, 0);
  const festivalPodiums = ranking.reduce((a, c) => a + c.festivalPodium.length, 0);
  const medalText = (m: { gold: number; silver: number; bronze: number }) => `🥇${m.gold} 🥈${m.silver} 🥉${m.bronze}`;
  const stageShort = (label: string) => label.split(/\s+[–-]\s+/)[0];

  return (
    <div className="space-y-4 sm:space-y-6">
      <section className="rounded-2xl border border-gray-200 bg-white p-4 shadow-sm sm:p-5 dark:border-gray-800 dark:bg-gray-900">
        <h2 className="mb-3 text-base font-bold text-gray-900 sm:text-lg dark:text-gray-100">O festival em números</h2>
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-5 sm:gap-3">
          {[
            ['Etapas', String(withData.length)],
            ['Participações', String(entries)],
            ['Cidades', String(ranking.length)],
            ...(festivalPodiums ? [['Pódios no festival', String(festivalPodiums)]] : []),
            ['Pódios nas etapas', String(medalsGiven)],
          ].map(([label, value]) => (
            <div key={label} className="rounded-xl bg-gray-50 px-3 py-2.5 sm:px-4 sm:py-3 dark:bg-gray-800/60">
              <p className="text-[11px] uppercase tracking-wide text-gray-500 sm:text-xs dark:text-gray-400">{label}</p>
              <p className="text-lg font-bold tabular-nums text-gray-900 sm:text-xl dark:text-gray-100">{value}</p>
            </div>
          ))}
        </div>
      </section>

      <section id="ranking" className="scroll-mt-24">
        <h2 className="text-lg font-bold text-gray-900 dark:text-gray-100">Pódios por cidade</h2>
        <p className="mt-1 text-xs text-gray-500 dark:text-gray-400">
          Pódio no festival: 1º, 2º e 3º da classificação geral de cada categoria. Pódios nas etapas: soma das {withData.length} etapas.
          Ordem: pódio no festival (ouro, prata, bronze), depois pódios nas etapas. Toque numa cidade para ver os atletas.
        </p>

        <div className="mt-3 space-y-2 md:hidden">
          {ranking.map((c, i) => (
            <Link key={c.city.key} href={`${tab}?cidade=${c.city.key}#selecao`} scroll={false}
              className={'block rounded-xl border bg-white p-3.5 dark:bg-gray-900 ' + (c.city.key === sel?.city.key ? 'border-brand-400 dark:border-brand-700' : 'border-gray-200 dark:border-gray-800')}>
              <div className="flex items-center justify-between gap-3">
                <span className="flex min-w-0 items-center gap-2.5">
                  <span className="w-6 shrink-0 text-center text-sm font-bold tabular-nums text-gray-400">{i + 1}º</span>
                  <span className="truncate font-semibold text-gray-900 dark:text-gray-100">{cityLabel(c)}</span>
                </span>
                <span className="shrink-0 text-xs text-gray-500 dark:text-gray-400">{c.athletes} {c.athletes === 1 ? 'atleta' : 'atletas'}</span>
              </div>
              <dl className="mt-2.5 grid grid-cols-2 gap-1 text-center">
                {([['Pódio no festival', c.festival], ['Pódios nas etapas', c]] as const).map(([label, m]) => (
                  <div key={label} className="rounded-lg bg-gray-50 px-1 py-2 dark:bg-gray-800/60">
                    <dt className="text-[9px] uppercase tracking-wide text-gray-400">{label}</dt>
                    <dd className="mt-0.5 text-sm font-bold tabular-nums text-gray-800 dark:text-gray-100">{m.gold + m.silver + m.bronze ? medalText(m) : '–'}</dd>
                  </div>
                ))}
              </dl>
            </Link>
          ))}
        </div>

        <div className="mt-3 hidden overflow-x-auto rounded-xl border border-gray-200 md:block dark:border-gray-800">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-gray-200 bg-gray-50 text-left text-xs text-gray-500 dark:border-gray-800 dark:bg-gray-900 dark:text-gray-400">
                <th className="px-3 py-2 font-semibold">#</th>
                <th className="px-3 py-2 font-semibold">Cidade</th>
                <th className="px-3 py-2 text-center font-semibold">Atletas</th>
                <th className="border-l border-gray-200 px-3 py-2 text-center font-semibold dark:border-gray-800" title="1º, 2º e 3º da classificação geral de cada categoria">Pódio no festival</th>
                <th className="border-l border-gray-200 px-3 py-2 text-center font-semibold dark:border-gray-800" title="Soma das etapas">Pódios nas etapas</th>
                <th className="px-2 py-2 text-center font-semibold">Total</th>
                {withData.map((s) => (
                  <th key={s.tournament.id} className="px-2 py-2 text-center font-semibold" title={s.label}>{stageShort(s.label)}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {ranking.map((c, i) => (
                <tr key={c.city.key} className={'border-b border-gray-100 dark:border-gray-800/60' + (c.city.key === sel?.city.key ? ' bg-brand-50/60 dark:bg-brand-950/20' : '')}>
                  <td className="px-3 py-2 tabular-nums text-gray-500">{i + 1}</td>
                  <td className="px-3 py-2">
                    <Link href={`${tab}?cidade=${c.city.key}#selecao`} scroll={false} className="font-medium text-gray-800 hover:text-brand-600 hover:underline dark:text-gray-200 dark:hover:text-brand-400">
                      {cityLabel(c)}
                    </Link>
                  </td>
                  <td className="px-3 py-2 text-center tabular-nums">{c.athletes}</td>
                  <td className="whitespace-nowrap border-l border-gray-100 px-3 py-2 text-center font-semibold tabular-nums dark:border-gray-800">{c.festivalPodium.length ? medalText(c.festival) : '–'}</td>
                  <td className="whitespace-nowrap border-l border-gray-100 px-3 py-2 text-center tabular-nums dark:border-gray-800">{c.gold + c.silver + c.bronze ? medalText(c) : '–'}</td>
                  <td className="px-2 py-2 text-center tabular-nums">{c.gold + c.silver + c.bronze || '–'}</td>
                  {c.byStage.map((m, k) => (
                    <td key={k} className="px-2 py-2 text-center text-xs tabular-nums text-gray-500 dark:text-gray-400">
                      {m.gold + m.silver + m.bronze ? `${m.gold}·${m.silver}·${m.bronze}` : '–'}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="mt-2 text-xs text-gray-400">
          Medalhas: 1º, 2º e 3º lugar de cada categoria (idade e gênero) em cada etapa, pela cidade do cadastro do atleta naquela etapa.
          Colunas das etapas: ouro·prata·bronze. {withoutCity > 0 && `${withoutCity} participações sem cidade reconhecida ficam de fora. `}
          Pódio no festival: classificação geral{official ? ` da ${official.source}` : ''}, pelo município da planilha
          {provisional ? ` (resultado final não oficial, aguardando confirmação da ${official?.source ?? 'organização'})` : ''}.
        </p>
      </section>

      {sel && (
        <section id="selecao" className="scroll-mt-24 overflow-hidden rounded-2xl border-2 border-brand-300 bg-white shadow-sm dark:border-brand-800 dark:bg-gray-900">
          <div className="border-b border-gray-200 px-4 py-4 sm:px-5 dark:border-gray-800">
            <h2 className="text-lg font-bold text-gray-900 dark:text-gray-100">{cityLabel(sel)}</h2>
            <p className="text-sm text-gray-600 dark:text-gray-300">
              {ranking.indexOf(sel) + 1}º entre {ranking.length} cidades · {sel.athletes} {sel.athletes === 1 ? 'atleta' : 'atletas'} em {sel.entries} {sel.entries === 1 ? 'participação' : 'participações'}
            </p>
          </div>
          <div className="grid grid-cols-2 gap-px bg-gray-100 dark:bg-gray-800">
            {([
              ['Pódio no festival', sel.festivalPodium.length ? medalText(sel.festival) : '–'],
              ['Pódios nas etapas', sel.gold + sel.silver + sel.bronze ? medalText(sel) : '–'],
            ] as [string, string][]).map(([label, value]) => (
              <div key={label} className="bg-white px-3 py-3 sm:px-4 dark:bg-gray-900">
                <p className="text-[10px] uppercase tracking-wide text-gray-500 sm:text-xs dark:text-gray-400">{label}</p>
                <p className="text-lg font-bold tabular-nums text-gray-900 sm:text-xl dark:text-gray-100">{value}</p>
              </div>
            ))}
          </div>
          {sel.festivalPodium.length > 0 && (
            <div className="border-t border-gray-200 dark:border-gray-800">
              <h3 className="px-4 pt-3 text-sm font-semibold text-gray-900 sm:px-5 dark:text-gray-100">Pódio no festival{provisional ? ' (não oficial)' : ''}</h3>
              <ul className="divide-y divide-gray-100 dark:divide-gray-800">
                {sel.festivalPodium.map((m) => (
                  <li key={`${m.section}:${m.name}`} className="flex items-center justify-between gap-3 px-4 py-2.5 text-sm sm:px-5">
                    <span className="min-w-0">
                      <span className="block truncate font-medium text-gray-900 dark:text-gray-100">{placeIcon[m.place]} {m.name}</span>
                      <span className="block text-xs text-gray-500 dark:text-gray-400">{m.section} · classificação geral</span>
                    </span>
                    <span className="shrink-0 text-sm font-semibold tabular-nums text-gray-700 dark:text-gray-200">{m.place}º</span>
                  </li>
                ))}
              </ul>
            </div>
          )}
          {sel.medalists.length > 0 && <h3 className="border-t border-gray-200 px-4 pt-3 text-sm font-semibold text-gray-900 sm:px-5 dark:border-gray-800 dark:text-gray-100">Pódios nas etapas</h3>}
          {sel.medalists.length > 0 ? (
            <ul className="divide-y divide-gray-100 dark:divide-gray-800">
              {sel.medalists.map((m) => (
                <li key={`${m.stageSlug}:${m.tpId}`}>
                  <Link href={`/torneios/${m.stageSlug}/jogadores/${m.tpId}`} className="flex items-center justify-between gap-3 px-4 py-2.5 text-sm hover:bg-gray-50 sm:px-5 dark:hover:bg-gray-800/60">
                    <span className="min-w-0">
                      <span className="block truncate font-medium text-gray-900 dark:text-gray-100">{placeIcon[m.place]} {m.name}</span>
                      <span className="block text-xs text-gray-500 dark:text-gray-400">{m.section} · {m.stage}</span>
                    </span>
                    <span className="shrink-0 text-sm font-semibold tabular-nums text-gray-700 dark:text-gray-200">{m.place}º</span>
                  </Link>
                </li>
              ))}
            </ul>
          ) : (
            <p className="border-t border-gray-200 px-4 py-3 text-sm text-gray-500 sm:px-5 dark:border-gray-800">Nenhum pódio nas etapas.</p>
          )}
        </section>
      )}
    </div>
  );
}
