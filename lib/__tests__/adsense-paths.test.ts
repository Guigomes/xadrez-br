import { describe, expect, it } from 'vitest';
import { adsAllowed } from '@/components/ads/adsense';

describe('adsense only on content pages', () => {
  it.each(['/', '/en', '/es', '/sobre', '/noticias', '/noticias/x', '/guia', '/guia/sistema-suico', '/en/guia/sistema-suico'])(
    'allows %s', (path) => expect(adsAllowed(path)).toBe(true),
  );
  it.each([
    '/torneios', '/torneios/copa-2026', '/en/torneios/copa-2026', '/agenda', '/series/festival',
    '/entrar', '/conta', '/minha-area', '/admin', '/admin/tournaments', '/torneios/copa-2026/participantes',
    '/torneios/copa-2026/painel', '/torneios/copa-2026/inscricao', '/inscricao/abc', '/en/entrar', '/grupos', '/planos',
  ])('blocks %s', (path) => expect(adsAllowed(path)).toBe(false));
});
