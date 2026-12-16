import type { MetadataRoute } from 'next';
import { createClient } from '@supabase/supabase-js';
import { publicNewsPath, siteUrl } from '@/lib/seo';
import { routing } from '@/i18n/routing';
import { listArticles } from '@/lib/guia';

// Regenera a cada hora: torneio novo/importado entra no sitemap sozinho.
export const revalidate = 3600;

/** URL principal e alternativas só quando o conteúdo tem versões localizadas. */
function entry(path: string, lastModified?: string | null, priority = 0.6, { localized = true } = {}): MetadataRoute.Sitemap[number] {
  const base = siteUrl();
  const localizedUrl = (locale: string) =>
    locale === routing.defaultLocale ? `${base}${path}` : `${base}/${locale}${path === '/' ? '' : path}`;
  return {
    url: localizedUrl(routing.defaultLocale),
    lastModified: lastModified ? new Date(lastModified) : undefined,
    priority,
    ...(localized ? { alternates: { languages: Object.fromEntries(routing.locales.map((l) => [l, localizedUrl(l)])) } } : {}),
  };
}

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  // Cliente anônimo simples (sem cookies): só lê o que a RLS já libera ao público,
  // e deixa a rota cacheável em vez de dinâmica por request.
  const supabase = createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    { auth: { persistSession: false } },
  );

  const [{ data: tournaments }, { data: news }] = await Promise.all([
    supabase.from('tournaments')
      .select('slug, updated_at, status')
      .eq('is_public', true)
      .neq('status', 'draft')
      .order('start_date', { ascending: false })
      .limit(5000),
    supabase.from('news')
      .select('slug, updated_at, published_at')
      .eq('status', 'published')
      .order('published_at', { ascending: false })
      .limit(1000),
  ]);

  const guia = listArticles();

  const fixed = [
    entry('/', null, 1),
    entry('/torneios', null, 0.9),
    entry('/jogadores', null, 0.4),
    entry('/privacidade', null, 0.3),
    entry('/termos', null, 0.3),
    entry('/contato', null, 0.3),
    entry('/sobre', null, 0.4),
    // Seção de notícias só entra quando tem notícia: página vazia pesa contra no AdSense.
    ...((news ?? []).length > 0 ? [entry(publicNewsPath(), null, 0.5, { localized: false })] : []),
    // Guia: só artigos publicados (rascunho fica fora), e a lista só com pelo menos um.
    ...(guia.length > 0 ? [entry('/guia', null, 0.6)] : []),
    ...guia.map((a) => entry(`/guia/${a.slug}`, a.updated, 0.6)),
  ];

  // Só a visão geral: as subpáginas (tabelas) levam noindex em next.config.js.
  const tournamentEntries = (tournaments ?? []).map((t) => entry(`/torneios/${t.slug}`, t.updated_at, 0.8));

  const newsEntries = (news ?? []).map((n) => entry(publicNewsPath(n.slug), n.updated_at ?? n.published_at, 0.5, { localized: false }));

  return [...fixed, ...tournamentEntries, ...newsEntries];
}
