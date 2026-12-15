import { redirect } from '@/i18n/navigation';

export default async function LegacyBoardsPage({ params }: { params: Promise<{ slug: string; locale: string }> }) {
  const { slug, locale } = await params;
  return redirect({ href: `/admin/torneios/${slug}/rodadas`, locale });
}
