import { buildCityRanking, classificationLabel, medalOrder, resolveCity, type CityRef } from '@/lib/tournament/city-ranking';
import { nameMatchScore, personKey, rankingColumns, sectionKey, type OfficialRankingTable } from '@/lib/series/official-ranking';
import type { PlayerPlace } from '@/lib/data/finished-cache';
import type { StandingRow } from '@/types/database';

/**
 * Aba "Por cidade" da série (o festival inteiro): soma, por cidade, as medalhas de cada
 * etapa (1º, 2º e 3º na própria categoria, a mesma régua da aba "Por cidade" do torneio)
 * e o pódio do festival: 1º, 2º e 3º da classificação geral oficial de cada categoria
 * (coluna Município da planilha).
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

/** Atleta da cidade no festival (para a lista "Ver enxadristas"). */
export interface CityAthlete {
  id: string;
  name: string;
  /** Categoria na última etapa disputada. */
  section: string;
  stages: number;
  /** Última participação, para o link da página do enxadrista. */
  last: { stageSlug: string; tpId: string } | null;
  /** Colocação na categoria em cada etapa, na ordem das etapas (null = não jogou). */
  places: (number | null)[];
  /** Colocação no pódio da classificação geral (1º a 3º), se subiu. */
  festivalPlace: 1 | 2 | 3 | null;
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
  /** Pódio do festival: 1º, 2º e 3º da classificação geral de cada categoria (planilha oficial). */
  festival: Medals;
  festivalPodium: { name: string; section: string; place: 1 | 2 | 3 }[];
  players: CityAthlete[];
}

/** "U07 Masc", "SUB15MASC", "Sub-15 Masc" → "Sub-07 Masc" (as etapas escrevem cada uma de um jeito). */
export function prettySection(label: string): string {
  const key = sectionKey(label);
  if (!key) return label;
  const age = key.slice(0, -1).padStart(2, '0');
  return `Sub-${age} ${key.endsWith('f') ? 'Fem' : 'Masc'}`;
}

/**
 * Mesmo atleta com o nome escrito de outro jeito em cada etapa: palavras em outra ordem
 * ("Queiroz Ana Carolline" x "Ana Carolline ... Queiroz") ou cortado de jeitos diferentes
 * ("Miguel Marciano Cangussu de Az Carvalho" x "...de Azev" x "...De Azevedo"). Fora a
 * ordem das palavras, só junta na mesma categoria e com 3 palavras do nome em comum.
 */
export function samePerson(a: { name: string; section: string }, b: { name: string; section: string }): boolean {
  if (personKey(a.name) === personKey(b.name)) return true;
  const sa = sectionKey(a.section);
  return !!sa && sa === sectionKey(b.section) && nameMatchScore(a.name, b.name) > 0;
}

/** Atletas diferentes em todas as etapas, juntando o mesmo atleta escrito de outro jeito (samePerson). */
export function countAthletes(stages: { standings: StandingRow[] }[]): number {
  const seen = new Map<string, { name: string; section: string }[]>();
  let total = 0;
  for (const stage of stages) {
    for (const r of stage.standings) {
      const me = { name: r.full_name, section: classificationLabel(r) };
      const bucket = sectionKey(me.section) ?? '?';
      const list = seen.get(bucket) ?? [];
      if (!list.some((o) => samePerson(o, me)) && !(seen.get('?') ?? []).some((o) => samePerson(o, me))) {
        list.push(me);
        seen.set(bucket, list);
        total++;
      }
    }
  }
  return total;
}

export function buildSeriesCityRanking(
  stages: SeriesStageInput[],
  official: OfficialRankingTable[],
  seriesUf: string | null,
): { ranking: SeriesCityStats[]; withoutCity: number } {
  const stats = new Map<string, SeriesCityStats & { ids: Map<string, CityAthlete> }>();
  const empty = (): Medals => ({ gold: 0, silver: 0, bronze: 0 });
  const get = (city: CityRef) => {
    let c = stats.get(city.key);
    if (!c) {
      c = {
        city, athletes: 0, entries: 0, gold: 0, silver: 0, bronze: 0, byStage: stages.map(empty),
        medalists: [], festival: empty(), festivalPodium: [], players: [], ids: new Map(),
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
      const place = placeByTp.get(r.tp_id);
      const section = place ? prettySection(place.section) : prettySection(r.category_name ?? r.pairing_group_name ?? '');
      // Mesmo atleta em cadastros diferentes (nome escrito de outro jeito) vira um só.
      const found = [...c.ids.values()].find((a) => a.stages > 0 && samePerson(a, { name: r.full_name, section }));
      const who = found?.id ?? personKey(r.full_name);
      const athlete = found
        ?? { id: who, name: r.full_name, section: '', stages: 0, last: null, places: stages.map(() => null), festivalPlace: null };
      athlete.stages++;
      athlete.name = r.full_name;
      athlete.section = section;
      athlete.last = { stageSlug: stage.slug, tpId: r.tp_id };
      if (place) athlete.places[si] = place.rank;
      c.ids.set(who, athlete);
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
      const place = cols.pos >= 0 ? Number(row[cols.pos]?.trim()) : NaN;
      if (place !== 1 && place !== 2 && place !== 3) continue;
      const c = get(city);
      c.festival[place === 1 ? 'gold' : place === 2 ? 'silver' : 'bronze']++;
      c.festivalPodium.push({ name: row[cols.name], section: prettySection(table.label), place });
      // Liga o pódio da planilha ao atleta das etapas (a planilha corta nomes).
      let best: CityAthlete | null = null;
      let bestScore = 0;
      for (const a of c.ids.values()) {
        const score = nameMatchScore(row[cols.name], a.name);
        if (score > bestScore || (score && score === bestScore && best && a.stages > best.stages)) { best = a; bestScore = score; }
      }
      if (best) best.festivalPlace = place;
      else {
        c.ids.set(`planilha:${table.label}:${row[cols.name]}`, {
          id: `planilha:${table.label}:${row[cols.name]}`, name: row[cols.name], section: prettySection(table.label),
          stages: 0, last: null, places: stages.map(() => null), festivalPlace: place,
        });
      }
    }
  }

  const trophyScore = (a: CityAthlete) => a.places.reduce<number>((sum, p) => sum + (p === 1 ? 1e6 : p === 2 ? 1e3 : p === 3 ? 1 : 0), 0);
  const ranking = [...stats.values()].map(({ ids, ...c }) => {
    const players = [...ids.values()].sort((a, b) =>
      (a.festivalPlace ?? 9) - (b.festivalPlace ?? 9) || trophyScore(b) - trophyScore(a) || b.stages - a.stages
      || a.name.localeCompare(b.name, 'pt-BR'));
    return { ...c, players, athletes: players.filter((p) => p.stages > 0).length };
  });
  // Pódio do festival (classificação geral) primeiro; empate pelas medalhas nas etapas.
  ranking.sort((a, b) =>
    medalOrder(a.festival, b.festival) || medalOrder(a, b) || b.athletes - a.athletes || a.city.name.localeCompare(b.city.name, 'pt-BR'));
  for (const c of ranking) {
    c.festivalPodium.sort((a, b) => a.place - b.place || a.section.localeCompare(b.section, 'pt-BR', { numeric: true }));
    c.medalists.sort((a, b) => a.place - b.place || a.stage.localeCompare(b.stage, 'pt-BR', { numeric: true })
      || a.section.localeCompare(b.section, 'pt-BR', { numeric: true }));
  }
  return { ranking, withoutCity };
}
