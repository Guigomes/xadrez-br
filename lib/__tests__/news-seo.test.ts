import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest, type NextResponse } from 'next/server';
import { metadata as listMetadata } from '@/app/[locale]/noticias/page';
import { generateMetadata } from '@/app/[locale]/noticias/[slug]/layout';
import sitemap from '@/app/sitemap';
import { siteUrl } from '@/lib/seo';
import { middleware } from '@/middleware';

const mocks = vi.hoisted(() => ({ getArticle: vi.fn(), getSitemapNews: vi.fn() }));
vi.mock('@/lib/data/news-article', () => ({ getPublicNewsArticle: mocks.getArticle }));
vi.mock('@/components/news/news-list', () => ({ NewsList: () => null }));
vi.mock('@/lib/supabase/server', () => ({ createClient: vi.fn() }));
// O módulo ESM do next-intl usa imports de Next resolvidos pelo bundler do app.
vi.mock('next-intl/middleware', async () => {
  const { NextResponse } = await import('next/server');
  return {
    default: (options: { alternateLinks?: boolean; localeCookie?: false }) => () => {
      const response = NextResponse.next();
      if (options.alternateLinks !== false) response.headers.set('link', '<https://example.com/en>; rel="alternate"; hreflang="en"');
      if (options.localeCookie !== false) response.cookies.set('NEXT_LOCALE', 'pt-BR');
      return response;
    },
  };
});
vi.mock('@/lib/supabase/middleware', () => ({
  updateSession: async (_request: NextRequest, response: NextResponse) => ({ response, user: null }),
}));
vi.mock('@/lib/routing/news-status', () => ({ hasPublishedNewsSlug: async () => true }));
vi.mock('@supabase/supabase-js', () => ({
  createClient: () => ({
    from: () => ({
      select: () => ({
        eq: () => ({
          neq: () => ({ order: () => ({ limit: () => ({ data: [] }) }) }),
          order: () => ({ limit: mocks.getSitemapNews }),
        }),
      }),
    }),
  }),
}));

const article = { slug: 'final-no-desempate', title: 'Final no desempate', cover_path: null };

describe('canonical de Notícias', () => {
  beforeEach(() => {
    vi.resetAllMocks();
    mocks.getArticle.mockResolvedValue(article);
    mocks.getSitemapNews.mockReturnValue({ data: [{ ...article, published_at: '2026-12-12T00:00:00Z' }] });
  });

  it('aponta lista e matéria para a versão em português, inclusive em outra interface', async () => {
    expect(listMetadata.alternates).toEqual({ canonical: '/noticias' });
    const params = Promise.resolve({ slug: article.slug, locale: 'es' });
    await expect(generateMetadata({ params, children: null })).resolves.toMatchObject({
      alternates: { canonical: '/noticias/final-no-desempate' },
      openGraph: { url: '/noticias/final-no-desempate', locale: 'pt_BR' },
    });
  });

  it('não declara canonical para notícia não publicada', async () => {
    mocks.getArticle.mockResolvedValue(null);
    await expect(generateMetadata({ params: Promise.resolve({ slug: 'rascunho' }), children: null })).resolves.toEqual({});
  });

  it('lista só as URLs canônicas de Notícias sem hreflang e preserva as alternativas das outras seções', async () => {
    const routes = await sitemap();
    const news = routes.filter(({ url }) => url.startsWith(`${siteUrl()}/noticias`));
    expect(news.map(({ url }) => url)).toEqual([
      `${siteUrl()}/noticias`,
      `${siteUrl()}/noticias/${article.slug}`,
    ]);
    expect(news.every(({ alternates }) => !alternates)).toBe(true);
    expect(routes.find(({ url }) => url === `${siteUrl()}/torneios`)?.alternates?.languages).toMatchObject({
      en: `${siteUrl()}/en/torneios`,
      es: `${siteUrl()}/es/torneios`,
    });
  });

  it.each(['/noticias', '/noticias/final-no-desempate', '/en/noticias', '/es/noticias/final-no-desempate'])(
    'mantém %s acessível sem anunciar traduções ou trocar a preferência salva',
    async (path) => {
      const response = await middleware(new NextRequest(`https://www.gambitotorneios.com.br${path}`, {
        headers: { 'accept-language': 'en', 'x-vercel-ip-country': 'US', cookie: 'NEXT_LOCALE=en' },
      }));
      expect(response.status).toBe(200);
      expect(response.headers.get('location')).toBeNull();
      expect(response.headers.get('link')).toBeNull();
      expect(response.cookies.has('NEXT_LOCALE')).toBe(false);
    },
  );

  it('preserva o cabeçalho de traduções no restante do site', async () => {
    const response = await middleware(new NextRequest('https://www.gambitotorneios.com.br/en/torneios'));
    expect(response.headers.get('link')).toContain('hreflang="en"');
  });
});
