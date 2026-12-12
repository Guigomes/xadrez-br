import fs from 'node:fs';
import path from 'node:path';

/**
 * Guia: artigos em Markdown versionados em `content/guia/<slug>.md`.
 *
 * Frontmatter (entre linhas `---`, uma chave por linha):
 *   title: Título do artigo
 *   description: Resumo de até ~155 caracteres (meta description)
 *   updated: 2026-12-11
 *   draft: true            (rascunho: só admin vê; fora da lista, do sitemap e do Google)
 *   order: 1               (opcional; menor aparece primeiro)
 *
 * Os arquivos vão junto da função na Vercel por `outputFileTracingIncludes` (next.config.js).
 */

export interface GuiaArticle {
  slug: string;
  title: string;
  description: string;
  updated: string | null;
  draft: boolean;
  order: number | null;
  body: string;
}

const SLUG_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

/** Separa o frontmatter do corpo. Parser mínimo: `chave: valor` por linha, aspas opcionais. */
export function parseFrontmatter(raw: string): { data: Record<string, string>; body: string } {
  const text = raw.replace(/^﻿/, '').replace(/\r\n/g, '\n');
  const match = /^---\n([\s\S]*?)\n---\n?/.exec(text);
  if (!match) return { data: {}, body: text };
  const data: Record<string, string> = {};
  for (const line of match[1].split('\n')) {
    const m = /^([A-Za-z_][\w-]*)\s*:\s*(.*)$/.exec(line.trim());
    if (!m) continue;
    let value = m[2].trim();
    if (value.length >= 2 && ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'")))) {
      value = value.slice(1, -1);
    }
    data[m[1]] = value;
  }
  return { data, body: text.slice(match[0].length) };
}

/** Monta o artigo a partir do arquivo. Comentários HTML (notas de revisão) saem do corpo. */
export function parseArticle(slug: string, raw: string): GuiaArticle {
  const { data, body } = parseFrontmatter(raw);
  const order = data.order != null && data.order !== '' ? Number(data.order) : NaN;
  return {
    slug,
    title: data.title || slug,
    description: data.description || '',
    updated: /^\d{4}-\d{2}-\d{2}$/.test(data.updated ?? '') ? data.updated : null,
    draft: data.draft !== 'false',
    order: Number.isFinite(order) ? order : null,
    body: body.replace(/<!--[\s\S]*?-->/g, '').trim(),
  };
}

/** Ordem da lista: `order` (quem não tem vai para o fim) e depois título. */
export function sortArticles(articles: GuiaArticle[]): GuiaArticle[] {
  return [...articles].sort((a, b) => {
    const oa = a.order ?? Number.POSITIVE_INFINITY;
    const ob = b.order ?? Number.POSITIVE_INFINITY;
    if (oa !== ob) return oa - ob;
    return a.title.localeCompare(b.title, 'pt-BR');
  });
}

function guiaDir(): string {
  return path.join(process.cwd(), 'content', 'guia');
}

let cache: GuiaArticle[] | null = null;

/** Todos os artigos, rascunhos incluídos. Em produção lê o disco uma vez por instância. */
export function getAllArticles(): GuiaArticle[] {
  if (cache && process.env.NODE_ENV === 'production') return cache;
  let files: string[] = [];
  try {
    files = fs.readdirSync(guiaDir()).filter((f) => f.endsWith('.md'));
  } catch {
    files = [];
  }
  const articles = files
    .map((file) => file.slice(0, -3))
    .filter((slug) => SLUG_RE.test(slug))
    .map((slug) => parseArticle(slug, fs.readFileSync(path.join(guiaDir(), `${slug}.md`), 'utf8')));
  cache = sortArticles(articles);
  return cache;
}

/** Artigos que o visitante pode ver: publicados; admin vê também os rascunhos. */
export function listArticles({ includeDrafts = false }: { includeDrafts?: boolean } = {}): GuiaArticle[] {
  return getAllArticles().filter((a) => includeDrafts || !a.draft);
}

export function getArticle(slug: string): GuiaArticle | null {
  if (!SLUG_RE.test(slug)) return null;
  return getAllArticles().find((a) => a.slug === slug) ?? null;
}

export function hasPublishedArticles(): boolean {
  return getAllArticles().some((a) => !a.draft);
}
