/**
 * Grava os resumos de torneio como notícias em RASCUNHO (slug "resumo-<slug do torneio>").
 * Nunca publica e nunca mexe em notícia já publicada: a publicação é feita em /admin/dev/noticias.
 *
 * Entrada: o Markdown de docs/conteudo (blocos que começam com "<!-- resumo -->", cabeçalho
 * "chave: valor" até a primeira linha em branco e corpo em Markdown) ou um JSON com
 * [{ torneio, escopo, uf, titulo, resumo, corpo }].
 *
 * Uso:
 *   node --env-file=.env.local scripts/content/upsert-tournament-summaries.mjs <arquivo> [--dry-run] [--json <saida.json>]
 */
import { createRequire } from 'module';
import { readFileSync, writeFileSync } from 'fs';

const pg = createRequire(process.cwd() + '/package.json')('pg');

const AUTHOR_ID = '5a5d0c92-5107-457f-9bcf-c61d7929a152';
const UFS = new Set('AC AL AP AM BA CE DF ES GO MA MT MS MG PA PB PR PE PI RJ RN RS RO RR SC SP SE TO'.split(' '));

const args = process.argv.slice(2);
const file = args.find((a) => !a.startsWith('--'));
const dryRun = args.includes('--dry-run');
const jsonOut = args.includes('--json') ? args[args.indexOf('--json') + 1] : null;
if (!file) throw new Error('informe o arquivo com os resumos');

function parseMarkdown(text) {
  return text
    .replace(/\r\n/g, '\n')
    .split(/^<!-- resumo -->$/m)
    .slice(1)
    .map((block) => {
      const lines = block.replace(/\r\n/g, '\n').replace(/^\n+/, '').split('\n');
      const header = {};
      let i = 0;
      for (; i < lines.length && lines[i].trim() !== ''; i++) {
        const m = lines[i].match(/^(\w+):\s*(.*)$/);
        if (!m) throw new Error(`cabeçalho inválido: "${lines[i]}"`);
        header[m[1]] = m[2].trim();
      }
      return { ...header, corpo: lines.slice(i).join('\n').trim() };
    });
}

const raw = readFileSync(file, 'utf8');
const items = file.endsWith('.json') ? JSON.parse(raw) : parseMarkdown(raw);

const words = (s) => s.split(/\s+/).filter(Boolean).length;
const rows = items.map((it) => {
  for (const k of ['torneio', 'escopo', 'titulo', 'resumo', 'corpo']) {
    if (!it[k]) throw new Error(`${it.torneio ?? '?'}: falta "${k}"`);
  }
  if (!['state', 'national', 'international'].includes(it.escopo)) throw new Error(`${it.torneio}: escopo inválido`);
  if (it.escopo === 'state' && !UFS.has(it.uf)) throw new Error(`${it.torneio}: UF inválida`);
  return {
    tournament_slug: it.torneio,
    slug: `resumo-${it.torneio}`,
    title: it.titulo,
    summary: it.resumo,
    body_md: it.corpo,
    scope: it.escopo,
    state: it.escopo === 'state' ? it.uf : null,
    words: words(it.corpo),
  };
});

if (jsonOut) {
  writeFileSync(jsonOut, JSON.stringify(rows.map(({ words: _w, ...r }) => r), null, 1));
  console.log(`JSON em ${jsonOut}`);
}

const c = new pg.Client({ connectionString: process.env.SUPABASE_DB_URL });
await c.connect();
try {
  // Confere que cada resumo aponta para um torneio público existente.
  const { rows: found } = await c.query('select slug from tournaments where slug = any($1) and is_public', [
    rows.map((r) => r.tournament_slug),
  ]);
  const ok = new Set(found.map((r) => r.slug));
  const missing = rows.filter((r) => !ok.has(r.tournament_slug));
  if (missing.length) throw new Error(`torneio não encontrado: ${missing.map((r) => r.tournament_slug).join(', ')}`);

  if (dryRun) {
    for (const r of rows) console.log(`${r.words} palavras | ${r.slug} | ${r.title}`);
    console.log('dry-run: nada gravado');
  } else {
    await c.query('begin');
    let written = 0;
    const skipped = [];
    for (const r of rows) {
      const res = await c.query(
        `insert into news (slug, title, summary, body_md, scope, state, status, author_id)
         values ($1, $2, $3, $4, $5, $6, 'draft', $7)
         on conflict (slug) do update
           set title = excluded.title, summary = excluded.summary, body_md = excluded.body_md,
               scope = excluded.scope, state = excluded.state, updated_at = now()
         where news.status = 'draft'
         returning id`,
        [r.slug, r.title, r.summary, r.body_md, r.scope, r.state, AUTHOR_ID],
      );
      if (res.rowCount) written++;
      else skipped.push(r.slug);
      console.log(`${res.rowCount ? 'gravado' : 'PUBLICADO, mantido'} | ${r.words} palavras | ${r.slug}`);
    }
    await c.query('commit');
    console.log(`${written} rascunhos gravados; ${skipped.length} já publicados e mantidos.`);
  }
} catch (e) {
  await c.query('rollback').catch(() => {});
  throw e;
} finally {
  await c.end();
}
