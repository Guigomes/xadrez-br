import { notFound } from 'next/navigation';
import { getTournamentPageData } from '@/lib/data/tournament-page-data';
import { FavoritesView } from '@/components/tournament/favorites-view';

interface Props {
  params: Promise<{ slug: string }>;
}

/** Favoritos da pessoa neste torneio (seguidos na ficha do enxadrista). A tela é client: os favoritos vêm da conta ou do navegador. */
export default async function FavoritesPage({ params }: Props) {
  const { slug } = await params;
  const data = await getTournamentPageData(slug);
  if (!data) notFound();

  return <FavoritesView slug={slug} tournamentId={data.tournament.id} finished={data.effectiveStatus === 'finished'}
    boardNumbering={data.tournament.board_numbering} />;
}
