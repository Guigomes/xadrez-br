import { getPublicNewsArticle } from '@/lib/data/news-article';
import { publicNewsPath } from '@/lib/seo';
import { newsCoverUrl } from '@/lib/utils/news';
import type { Metadata } from 'next';

interface Props {
  children: React.ReactNode;
  params: Promise<{ slug: string }>;
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { slug } = await params;
  const data = await getPublicNewsArticle(slug);
  if (!data) return {};

  const canonical = publicNewsPath(data.slug);
  const cover = newsCoverUrl(data.cover_path);
  return {
    title: data.title,
    description: data.summary ?? undefined,
    alternates: { canonical },
    openGraph: {
      url: canonical,
      locale: 'pt_BR',
      title: data.title,
      description: data.summary ?? undefined,
      type: 'article',
      ...(cover ? { images: [{ url: cover, alt: data.cover_alt ?? data.title }] } : {}),
    },
  };
}

export default function NewsDetailLayout({ children }: Props) {
  return children;
}
