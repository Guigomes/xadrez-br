import { cache } from 'react';
import { createClient } from '@/lib/supabase/server';
import { getSeriesStageData, type PlayerPlace } from '@/lib/data/finished-cache';
import { classificationPlaces, resolveCity } from '@/lib/tournament/city-ranking';
import {
  fetchOfficialRanking, fillComputedStage, rankingColumns, sectionKey,
  type OfficialRankingConfig, type RankedTable, type StagePlace,
} from '@/lib/series/official-ranking';
import type { StandingRow, TournamentStatus } from '@/types/database';

export interface SeriesStage {
  label: string;
  sortOrder: number;
  tournament: { id: string; slug: string; name: string; status: TournamentStatus; city: string | null; state: string | null };
  /** Vazio quando a leitura falhou ou a etapa ainda não tem classificação. */
  standings: StandingRow[];
  places: PlayerPlace[];
  /** Partidas jogadas no tabuleiro na etapa. */
  gamesPlayed: number;
}

/** Etapas da série (series_tournaments) com classificação e cidades de cada uma, memoizado por request. */
export const loadSeriesStages = cache(async (seriesId: string): Promise<SeriesStage[]> => {
  const supabase = await createClient();
  const { data } = await supabase
    .from('series_tournaments')
    .select('label, sort_order, tournament:tournaments(id, slug, name, status, city, state)')
    .eq('series_id', seriesId)
    .order('sort_order');
  const rows = ((data ?? []) as unknown as { label: string | null; sort_order: number; tournament: SeriesStage['tournament'] | null }[])
    .filter((r) => r.tournament?.id);
  return Promise.all(rows.map(async (r) => {
    const t = r.tournament!;
    const loaded = await getSeriesStageData(t.id, t.status === 'finished');
    return {
      label: r.label || t.name,
      sortOrder: r.sort_order,
      tournament: t,
      standings: loaded?.standings ?? [],
      places: loaded?.places ?? [],
      gamesPlayed: loaded?.gamesPlayed ?? 0,
    };
  }));
});

/** Etapa correspondente à coluna da planilha: "Final" → a etapa com "final" no nome; "ETP3" → a 3ª das outras. */
function stageForHeader(header: string, stages: SeriesStage[]): SeriesStage | null {
  if (/final/i.test(header)) return stages.find((s) => /final/i.test(s.label)) ?? null;
  const n = header.match(/^(?:etp|etapa)\s*(\d+)$/i)?.[1];
  return n ? stages.filter((s) => !/final/i.test(s.label))[Number(n) - 1] ?? null : null;
}

/** Colocação de cada atleta na própria categoria, agrupada pela chave da categoria (sectionKey). */
function placesBySection(stage: SeriesStage): Map<string, StagePlace[]> {
  const home = new Map(stage.places.map((p) => [p.tp_id, p]));
  const out = new Map<string, StagePlace[]>();
  const placeByTp = classificationPlaces(stage.standings);
  for (const r of stage.standings) {
    const place = placeByTp.get(r.tp_id);
    const key = place && sectionKey(place.section);
    if (!place || !key) continue;
    const h = home.get(r.tp_id);
    const city = resolveCity(h?.city, h?.state ?? r.state, stage.tournament.state)?.name ?? h?.city ?? null;
    out.set(key, [...(out.get(key) ?? []), { name: r.full_name, place: place.rank, city }]);
  }
  return out;
}

/**
 * Classificação oficial (planilha do organizador) com a etapa que a planilha ainda não
 * trouxe calculada pelo Gambito, pela classificação da etapa no site (ver fillComputedStage).
 */
export async function loadOfficialRanking(config: OfficialRankingConfig, seriesId: string): Promise<RankedTable[]> {
  const [tables, stages] = await Promise.all([fetchOfficialRanking(config), loadSeriesStages(seriesId)]);
  const sectionsByStage = new Map<SeriesStage, Map<string, StagePlace[]>>();
  return tables.map((table) => {
    let out: RankedTable = table;
    const cols = rankingColumns(table.headers);
    for (const col of cols.stages) {
      const header = table.headers[col];
      if (table.rows.some((r) => (r[col] ?? '').trim())) continue;
      const stage = stageForHeader(header, stages);
      if (!stage?.standings.length) continue;
      if (!sectionsByStage.has(stage)) sectionsByStage.set(stage, placesBySection(stage));
      const key = sectionKey(table.label);
      const places = key ? sectionsByStage.get(stage)!.get(key) ?? [] : [];
      out = fillComputedStage(out, header, stage.label, places);
    }
    return out;
  });
}
