import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { Link } from '@/i18n/navigation';
import { Badge } from '@/components/ui/badge';
import { Markdown } from '@/components/news/markdown';
import { getSessionProfile } from '@/lib/data/session';
import { getArticle, listArticles, type GuiaArticle } from '@/lib/guia';
import { formatDate } from '@/lib/utils/date';
import { jsonLdString, siteUrl } from '@/lib/seo';
import { GuideVideoCard } from '@/components/promo/guide-video-card';
import { isPromoBannerEnabled } from '@/lib/data/promo';
import { GUIDE_VIDEO_SLUGS } from '@/lib/promo/banner';

interface Props {
  params: Promise<{ slug: string }>;
}

// Slug que não existe responde 404 de verdade: o loading.tsx do layout já enviou a página
// com status 200 quando o notFound() roda dentro da página (soft 404 para o Google).
export const dynamicParams = false;

export function generateStaticParams() {
  return listArticles({ includeDrafts: true }).map((a) => ({ slug: a.slug }));
}

/** Artigo visível para quem está vendo: publicado para todos, rascunho só para admin. */
async function visibleArticle(slug: string): Promise<GuiaArticle | null> {
  const article = getArticle(slug);
  if (!article) return null;
  if (!article.draft) return article;
  return (await getSessionProfile())?.role === 'admin' ? article : null;
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { slug } = await params;
  const article = await visibleArticle(slug);
  if (!article) return {};
  return {
    title: article.title,
    description: article.description || undefined,
    alternates: { canonical: `/guia/${article.slug}` },
    ...(article.draft ? { robots: { index: false, follow: false } } : {}),
    openGraph: { type: 'article', title: article.title, description: article.description || undefined },
  };
}

export default async function GuiaArticlePage({ params }: Props) {
  const { slug } = await params;
  const article = await visibleArticle(slug);
  if (!article) notFound();

  const showVideo = GUIDE_VIDEO_SLUGS.includes(article.slug) && (await isPromoBannerEnabled());

  const jsonLd = {
    '@context': 'https://schema.org',
    '@type': 'Article',
    headline: article.title,
    description: article.description || undefined,
    dateModified: article.updated ?? undefined,
    inLanguage: 'pt-BR',
    author: { '@type': 'Organization', name: 'Gambito Torneios', url: siteUrl() },
    mainEntityOfPage: `${siteUrl()}/guia/${article.slug}`,
    publisher: { '@type': 'Organization', name: 'Gambito Torneios', url: siteUrl() },
  };

  return (
    <div className="container-app py-8">
      {!article.draft && (
        <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: jsonLdString(jsonLd) }} />
      )}
      <Link href="/guia" className="text-sm text-brand-600 dark:text-brand-400 hover:underline">
        ← Todos os artigos do guia
      </Link>

      <article className="mx-auto mt-4 max-w-2xl">
        <div className="mb-3 flex flex-wrap items-center gap-2">
          <Badge className="bg-brand-50 text-brand-700 dark:bg-brand-950/50 dark:text-brand-300">Guia</Badge>
          {article.draft && (
            <Badge className="bg-amber-100 text-amber-800 dark:bg-amber-900/40 dark:text-amber-300">Rascunho</Badge>
          )}
          <span className="text-xs text-gray-400 dark:text-gray-500">Por Gambito Torneios</span>
          {article.updated && (
            <span className="text-xs text-gray-400 dark:text-gray-500">
              · Atualizado em {formatDate(article.updated)}
            </span>
          )}
        </div>

        <h1 className="text-2xl font-bold leading-tight text-gray-900 dark:text-gray-100">{article.title}</h1>
        {article.description && <p className="mt-2 text-gray-500 dark:text-gray-400">{article.description}</p>}

        <div className="mt-6">
          <Markdown>{article.body}</Markdown>
        </div>
        {showVideo && <GuideVideoCard />}
      </article>
    </div>
  );
}
