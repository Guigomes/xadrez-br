import { getPublicNewsArticle } from '@/lib/data/news-article';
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

  const cover = newsCoverUrl(data.cover_path);
  return {
    title: data.title,
    description: data.summary ?? undefined,
    openGraph: {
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
