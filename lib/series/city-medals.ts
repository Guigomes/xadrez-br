import { buildCityRanking, medalOrder, resolveCity, type CityRef } from '@/lib/tournament/city-ranking';
import { rankingColumns, sectionKey, type OfficialRankingTable } from '@/lib/series/official-ranking';
import type { PlayerPlace } from '@/lib/data/finished-cache';
import type { StandingRow } from '@/types/database';

/**
 * Aba "Por cidade" da série (o festival inteiro): soma, por cidade, as medalhas de cada
 * etapa (1º, 2º e 3º na própria categoria, a mesma régua da aba "Por cidade" do torneio)
 * e os pontos do circuito na classificação geral oficial (coluna Município da planilha).
 */

export interface SeriesStageInput {
  label: string;
  slug: string;
  state: string | null;
  standings: StandingRow[];
  places: PlayerPlace[];
}

export interface Medals { gold: number; silver: number; bronze: number }

export interface Medalist {
  name: string;
  section: string;
  place: 1 | 2 | 3;
  stage: string;
  stageSlug: string;
  tpId: string;
}

export interface SeriesCityStats extends Medals {
  city: CityRef;
  /** Atletas diferentes da cidade em alguma etapa. */
  athletes: number;
  /** Participações somadas (um atleta em 3 etapas conta 3). */
  entries: number;
  /** Medalhas por etapa, na ordem de `stages`. */
  byStage: Medals[];
  medalists: Medalist[];
  /** Pontos no circuito (Total da classificação geral) dos atletas da cidade. */
  circuitPoints: number;
  /** Atletas da cidade em 1º na classificação geral da categoria. */
  champions: string[];
}

/** "U07 Masc", "SUB15MASC", "Sub-15 Masc" → "Sub-07 Masc" (as etapas escrevem cada uma de um jeito). */
export function prettySection(label: string): string {
  const key = sectionKey(label);
  if (!key) return label;
  const age = key.slice(0, -1).padStart(2, '0');
  return `Sub-${age} ${key.endsWith('f') ? 'Fem' : 'Masc'}`;
}

const num = (s: string | undefined) => {
  const n = Number((s ?? '').replace(',', '.'));
  return Number.isFinite(n) ? n : 0;
};

export function buildSeriesCityRanking(
  stages: SeriesStageInput[],
  official: OfficialRankingTable[],
  seriesUf: string | null,
): { ranking: SeriesCityStats[]; withoutCity: number } {
  const stats = new Map<string, SeriesCityStats & { ids: Set<string> }>();
  const empty = (): Medals => ({ gold: 0, silver: 0, bronze: 0 });
  const get = (city: CityRef) => {
    let c = stats.get(city.key);
    if (!c) {
      c = {
        city, athletes: 0, entries: 0, gold: 0, silver: 0, bronze: 0, byStage: stages.map(empty),
        medalists: [], circuitPoints: 0, champions: [], ids: new Set(),
      };
      stats.set(city.key, c);
    }
    return c;
  };

  let withoutCity = 0;
  stages.forEach((stage, si) => {
    const home = new Map(stage.places.map((p) => [p.tp_id, p]));
    const { placeByTp, cityByTp } = buildCityRanking(stage.standings, home, stage.state ?? seriesUf);
    for (const r of stage.standings) {
      const city = cityByTp.get(r.tp_id);
      if (!city) { withoutCity++; continue; }
      const c = get(city);
      c.entries++;
      c.ids.add(r.player_id);
      const place = placeByTp.get(r.tp_id);
      if (!place || place.rank > 3) continue;
      const key = place.rank === 1 ? 'gold' : place.rank === 2 ? 'silver' : 'bronze';
      c[key]++;
      c.byStage[si][key]++;
      c.medalists.push({
        name: r.full_name, section: prettySection(place.section), place: place.rank as 1 | 2 | 3,
        stage: stage.label, stageSlug: stage.slug, tpId: r.tp_id,
      });
    }
  });

  for (const table of official) {
    const cols = rankingColumns(table.headers);
    if (cols.city < 0 || cols.name < 0) continue;
    for (const row of table.rows) {
      const city = resolveCity(row[cols.city], seriesUf, seriesUf);
      if (!city) continue;
      const c = get(city);
      c.circuitPoints += cols.total >= 0 ? num(row[cols.total]) : 0;
      if (cols.pos >= 0 && row[cols.pos]?.trim() === '1') c.champions.push(`${row[cols.name]} (${table.label})`);
    }
  }

  const ranking = [...stats.values()].map(({ ids, ...c }) => ({ ...c, athletes: ids.size }));
  ranking.sort((a, b) =>
    medalOrder(a, b) || b.circuitPoints - a.circuitPoints || b.athletes - a.athletes || a.city.name.localeCompare(b.city.name, 'pt-BR'));
  for (const c of ranking) {
    c.medalists.sort((a, b) => a.place - b.place || a.stage.localeCompare(b.stage, 'pt-BR', { numeric: true })
      || a.section.localeCompare(b.section, 'pt-BR', { numeric: true }));
  }
  return { ranking, withoutCity };
}
