import { RoundDetailView } from '@/components/tournament/round-detail-view';
import type { Metadata } from 'next';
import { getTournamentPageData } from '@/lib/data/tournament-page-data';
import { redirectManagerToAdmin } from '@/lib/tournament/manager-redirect';

interface Props {
  params: Promise<{ slug: string; roundNumber: string }>;
  searchParams: Promise<{ group?: string }>;
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { roundNumber } = await params;
  return { title: `Rodada ${roundNumber}` };
}

/** O conteúdo em si mora em components/tournament/round-detail-view.tsx — o
 *  mesmo que a visão do organizador de torneio importado usa. */
export default async function RoundPage({ params, searchParams }: Props) {
  const { slug, roundNumber } = await params;
  const { group: groupParam } = await searchParams;
  const data = await getTournamentPageData(slug);
  if (data) await redirectManagerToAdmin(slug, data.tournament.id, '/rodadas');
  return (
    <RoundDetailView
      slug={slug}
      roundNumber={roundNumber}
      groupParam={groupParam}
      basePath={`/torneios/${slug}/rodadas`}
    />
  );
}
