import { describe, expect, it } from 'vitest';
import { getAllArticles, listArticles, parseArticle, parseFrontmatter, sortArticles } from '@/lib/guia';

describe('guia: frontmatter', () => {
  it('separa chaves e corpo, com aspas e CRLF', () => {
    const { data, body } = parseFrontmatter('---\r\ntitle: "Sistema: suíço"\r\ndraft: false\r\n---\r\n\r\nTexto');
    expect(data).toEqual({ title: 'Sistema: suíço', draft: 'false' });
    expect(body.trim()).toBe('Texto');
  });

  it('sem frontmatter devolve o texto inteiro', () => {
    expect(parseFrontmatter('Só texto').data).toEqual({});
  });
});

describe('guia: artigo', () => {
  it('sem draft vira rascunho; comentários de revisão saem do corpo', () => {
    const a = parseArticle('x', '---\ntitle: X\nupdated: 2026-12-11\norder: 2\n---\nA <!-- conferir: taxa --> B');
    expect(a.draft).toBe(true);
    expect(a.updated).toBe('2026-12-11');
    expect(a.order).toBe(2);
    expect(a.body).toBe('A  B');
  });

  it('draft: false publica; data inválida vira null', () => {
    const a = parseArticle('y', '---\ntitle: Y\ndraft: false\nupdated: ontem\n---\nC');
    expect(a.draft).toBe(false);
    expect(a.updated).toBeNull();
  });

  it('ordena por order e depois título', () => {
    const mk = (slug: string, title: string, order: number | null) =>
      ({ slug, title, order, description: '', updated: null, draft: true, body: '' });
    const sorted = sortArticles([mk('c', 'Ciclo', null), mk('b', 'Beta', 2), mk('a', 'Alfa', null), mk('d', 'Delta', 1)]);
    expect(sorted.map((a) => a.slug)).toEqual(['d', 'b', 'a', 'c']);
  });
});

describe('guia: arquivos do repositório', () => {
  it('todos têm título e descrição curta, e a lista pública exclui rascunhos', () => {
    const all = getAllArticles();
    expect(all.length).toBeGreaterThan(0);
    for (const a of all) {
      expect(a.title).not.toBe(a.slug);
      expect(a.description.length).toBeGreaterThan(40);
      expect(a.description.length).toBeLessThanOrEqual(170);
    }
    expect(listArticles().every((a) => !a.draft)).toBe(true);
    expect(listArticles({ includeDrafts: true })).toHaveLength(all.length);
  });
});
