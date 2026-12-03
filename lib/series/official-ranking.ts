/**
 * Classificação geral OFICIAL de uma série, lida da planilha Google que o organizador
 * publica (tournament_series.official_ranking, migration 20261125210000).
 *
 * Só busca planilha publicada do Google (docs.google.com/spreadsheets/d/e/<id>/pub):
 * a coluna é gravável pelo gestor da série, e sem essa trava o servidor buscaria
 * qualquer URL que alguém salvasse ali.
 */

export interface OfficialRankingTab {
  label: string;
  gid: string;
}

export interface OfficialRankingConfig {
  source: string;
  pageUrl: string | null;
  sheetUrl: string;
  tabs: OfficialRankingTab[];
}

export interface OfficialRankingTable {
  label: string;
  headers: string[];
  rows: string[][];
  error?: string;
}

const SHEET_URL = /^https:\/\/docs\.google\.com\/spreadsheets\/d\/e\/[A-Za-z0-9_-]+\/pub$/;

/** Valida o JSON da coluna; qualquer coisa fora do formato vira null (série calculada). */
export function parseOfficialRankingConfig(raw: unknown): OfficialRankingConfig | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  const sheetUrl = typeof r.sheet_url === 'string' ? r.sheet_url.trim() : '';
  if (!SHEET_URL.test(sheetUrl)) return null;
  const tabs = Array.isArray(r.tabs)
    ? r.tabs
        .map((t) => t as Record<string, unknown>)
        .filter((t) => typeof t.label === 'string' && typeof t.gid === 'string' && /^\d{1,12}$/.test(t.gid))
        .map((t) => ({ label: (t.label as string).trim(), gid: t.gid as string }))
    : [];
  if (!tabs.length) return null;
  const pageUrl = typeof r.page_url === 'string' && /^https:\/\//.test(r.page_url) ? r.page_url : null;
  return { source: typeof r.source === 'string' && r.source.trim() ? r.source.trim() : 'organizador', pageUrl, sheetUrl, tabs };
}

/** CSV com aspas (RFC 4180): vírgula e quebra de linha dentro de aspas, "" como aspa. */
export function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (quoted) {
      if (ch === '"' && text[i + 1] === '"') { cell += '"'; i++; }
      else if (ch === '"') quoted = false;
      else cell += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === ',') { row.push(cell); cell = ''; }
    else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && text[i + 1] === '\n') i++;
      row.push(cell); rows.push(row); row = []; cell = '';
    } else cell += ch;
  }
  if (cell !== '' || row.length) { row.push(cell); rows.push(row); }
  return rows;
}

/**
 * Cabeçalho + linhas com atleta preenchido (a planilha da FESMAX tem ~120 linhas por aba,
 * a maioria em branco). Colunas vazias no fim são cortadas.
 */
export function tableFromCsv(label: string, text: string): OfficialRankingTable {
  const all = parseCsv(text).map((r) => r.map((c) => c.trim()));
  const headerIdx = all.findIndex((r) => r.some((c) => /^atleta$|^nome$|^jogador$|^enxadrista$/i.test(c)));
  if (headerIdx < 0) return { label, headers: [], rows: [], error: 'Formato da planilha não reconhecido.' };
  let headers = all[headerIdx];
  while (headers.length && !headers[headers.length - 1]) headers = headers.slice(0, -1);
  const nameIdx = headers.findIndex((c) => /^atleta$|^nome$|^jogador$|^enxadrista$/i.test(c));
  const rows = all
    .slice(headerIdx + 1)
    .filter((r) => (r[nameIdx] ?? '').trim())
    .map((r) => headers.map((_, i) => r[i] ?? ''));
  return { label, headers, rows };
}

/** Baixa todas as abas (CSV publicado). Cache de 10 min: a FESMAX atualiza após cada etapa. */
export async function fetchOfficialRanking(config: OfficialRankingConfig): Promise<OfficialRankingTable[]> {
  return Promise.all(
    config.tabs.map(async (tab) => {
      const url = `${config.sheetUrl}?gid=${tab.gid}&single=true&output=csv`;
      try {
        const res = await fetch(url, { next: { revalidate: 600 }, signal: AbortSignal.timeout(10_000) });
        if (!res.ok) return { label: tab.label, headers: [], rows: [], error: `A planilha oficial respondeu ${res.status}.` };
        return tableFromCsv(tab.label, await res.text());
      } catch {
        return { label: tab.label, headers: [], rows: [], error: 'Não foi possível ler a planilha oficial agora.' };
      }
    }),
  );
}

// ─── Etapa que a planilha ainda não trouxe, calculada pelo Gambito ────────────────

/** Pontos por colocação na categoria (regulamento do Festival, item 9): 1º a 10º. */
export const STAGE_POINTS = [20, 16, 14, 12, 10, 8, 6, 4, 2, 1];

export const stagePoints = (place: number | null | undefined) =>
  place && place >= 1 && place <= STAGE_POINTS.length ? STAGE_POINTS[place - 1] : 0;

export interface RankingColumns {
  pos: number;
  name: number;
  school: number;
  city: number;
  total: number;
  discard: number;
  /** Colunas de etapa (tudo que não é posição, atleta, escola, município, descarte ou total). */
  stages: number[];
}

export function rankingColumns(headers: string[]): RankingColumns {
  const find = (re: RegExp) => headers.findIndex((c) => re.test(c));
  const pos = find(/^pos/i);
  const name = find(/^atleta$|^nome$|^jogador$|^enxadrista$/i);
  const school = find(/escola|projeto|clube/i);
  const city = find(/munic|cidade/i);
  const total = find(/^total/i);
  const discard = find(/^descarte/i);
  const known = new Set([pos, name, school, city, total, discard]);
  const stages = headers.map((_, i) => i).filter((i) => !known.has(i));
  return { pos, name, school, city, total, discard, stages };
}

/**
 * Chave da categoria para casar a aba da planilha ("Sub-07 Masc") com a classificação
 * do torneio ("U07 Masc", "U15 Fem"): idade + gênero. null = não dá para saber.
 */
export function sectionKey(label: string): string | null {
  const age = label.match(/(\d{1,2})/)?.[1];
  const gender = /fem/i.test(label) ? 'f' : /masc/i.test(label) ? 'm' : null;
  return age && gender ? `${Number(age)}${gender}` : null;
}

const NAME_STOPWORDS = new Set(['de', 'da', 'do', 'das', 'dos', 'e']);
const nameTokens = (s: string) =>
  s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z ]+/g, ' ')
    .split(' ').filter((w) => w.length > 2 && !NAME_STOPWORDS.has(w));

/**
 * Mesma pessoa com o nome em outra ordem ("Queiroz Ana Carolline" = "Ana Carolline Queiroz"):
 * as etapas às vezes cadastram o mesmo atleta duas vezes, com ordens diferentes.
 */
export const personKey = (name: string) => [...new Set(nameTokens(name))].sort().join(' ') || name.trim().toLowerCase();

/**
 * Quantas palavras do nome batem, se for o bastante para ser a mesma pessoa; senão 0.
 * A planilha corta e abrevia nomes ("Guilherme H Oliveira Roeder", "...de Az Carvalho"),
 * então exige 3 palavras em comum (ou todas, quando um dos nomes tem só 2).
 */
export function nameMatchScore(a: string, b: string): number {
  const ta = nameTokens(a);
  const tb = new Set(nameTokens(b));
  const shared = new Set(ta.filter((w) => tb.has(w))).size;
  const need = Math.min(3, new Set(ta).size, tb.size);
  return shared >= 2 && shared >= need ? shared : 0;
}

export interface StagePlace {
  name: string;
  /** Colocação na própria categoria. */
  place: number;
  city?: string | null;
}

export interface ComputedStage {
  header: string;
  /** Nome da etapa (ex.: "Grande Final – Campo Grande"). */
  stageLabel: string;
  /** Atletas da etapa que não estavam na planilha e entraram como linha nova. */
  added: number;
}

export type RankedTable = OfficialRankingTable & { computed?: ComputedStage };

const num = (s: string | undefined) => {
  const n = Number((s ?? '').replace(',', '.'));
  return Number.isFinite(n) ? n : 0;
};
const fmt = (n: number) => (Number.isInteger(n) ? String(n) : String(n).replace('.', ','));

/**
 * Preenche a coluna `header` (ex.: "Final") com a pontuação calculada pela colocação de
 * cada atleta na categoria, quando a planilha ainda não trouxe nenhum valor nela.
 *
 * Refaz descarte e total pelo regulamento (itens 9, 11 e 12): soma das etapas menos a
 * de menor pontuação (etapa não disputada conta 0), e empate no total decidido pelo
 * melhor resultado na última etapa — esta. Quem segue empatado divide a posição.
 * Atleta que pontuou na etapa e não estava na planilha entra numa linha nova.
 * Planilha que já tem algum valor na coluna volta como veio.
 */
export function fillComputedStage(table: OfficialRankingTable, header: string, stageLabel: string, places: StagePlace[]): RankedTable {
  const cols = rankingColumns(table.headers);
  const col = table.headers.findIndex((h) => h.trim().toLowerCase() === header.trim().toLowerCase());
  if (table.error || col < 0 || cols.name < 0 || !cols.stages.includes(col)) return table;
  if (table.rows.some((r) => (r[col] ?? '').trim()) || !places.length) return table;

  // Casa cada atleta da etapa com a linha da planilha de mais palavras em comum; a
  // planilha às vezes repete o mesmo atleta, então só uma linha recebe a etapa.
  const pairs: { p: number; r: number; score: number }[] = [];
  places.forEach((pl, p) => table.rows.forEach((row, r) => {
    const score = nameMatchScore(pl.name, row[cols.name] ?? '');
    if (score) pairs.push({ p, r, score });
  }));
  pairs.sort((a, b) => b.score - a.score || a.r - b.r);
  const rowOfPlace = new Map<number, number>();
  const usedRows = new Set<number>();
  for (const { p, r } of pairs) {
    if (rowOfPlace.has(p) || usedRows.has(r)) continue;
    rowOfPlace.set(p, r);
    usedRows.add(r);
  }

  const rows = table.rows.map((r) => [...r]);
  const placeOfRow = new Map<number, number>();
  let added = 0;
  places.forEach((pl, p) => {
    const r = rowOfPlace.get(p);
    if (r != null) { placeOfRow.set(r, pl.place); return; }
    if (!stagePoints(pl.place)) return;
    const row = table.headers.map(() => '');
    row[cols.name] = pl.name;
    if (cols.city >= 0) row[cols.city] = pl.city ?? '';
    for (const s of cols.stages) row[s] = '0';
    placeOfRow.set(rows.length, pl.place);
    rows.push(row);
    added++;
  });

  const scored = rows.map((row, i) => {
    const place = placeOfRow.get(i) ?? null;
    row[col] = String(stagePoints(place));
    const values = cols.stages.map((s) => num(row[s]));
    const discard = values.length > 1 ? Math.min(...values) : 0;
    const total = values.reduce((a, b) => a + b, 0) - discard;
    if (cols.discard >= 0) row[cols.discard] = fmt(discard);
    if (cols.total >= 0) row[cols.total] = fmt(total);
    return { row, i, total, place: place ?? Infinity };
  });
  scored.sort((a, b) => b.total - a.total || a.place - b.place || a.i - b.i);
  scored.forEach((s, k) => {
    const prev = scored[k - 1];
    const shared = prev && prev.total === s.total && prev.place === s.place;
    if (cols.pos >= 0) s.row[cols.pos] = shared ? prev.row[cols.pos] : String(k + 1);
  });

  return { ...table, rows: scored.map((s) => s.row), computed: { header: table.headers[col], stageLabel, added } };
}
