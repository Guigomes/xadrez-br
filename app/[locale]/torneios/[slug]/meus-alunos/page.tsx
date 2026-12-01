import { notFound } from 'next/navigation';
import { getTournamentPageData } from '@/lib/data/tournament-page-data';
import { MyStudentsView } from '@/components/tournament/my-students-view';
import type { Metadata } from 'next';

interface Props {
  params: Promise<{ slug: string }>;
}

export const metadata: Metadata = { title: 'Meus alunos', robots: { index: false, follow: false } };

/** Alunos do professor logado neste torneio. Os dados são da conta: tudo no cliente. */
export default async function MyStudentsPage({ params }: Props) {
  const { slug } = await params;
  const data = await getTournamentPageData(slug);
  if (!data) notFound();
  return <MyStudentsView slug={slug} tournamentId={data.tournament.id} live={data.effectiveStatus === 'ongoing'} />;
}
