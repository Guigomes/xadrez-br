import { ParticipantsView } from '@/components/tournament/participants-view';
import { getTournamentPageData } from '@/lib/data/tournament-page-data';
import { redirectManagerToAdmin } from '@/lib/tournament/manager-redirect';

interface Props {
  params: Promise<{ slug: string }>;
  searchParams: Promise<{ group?: string; page?: string; q?: string; pais?: string }>;
}

export default async function ParticipantsPage(props: Props) {
  const { slug } = await props.params;
  const data = await getTournamentPageData(slug);
  if (data) await redirectManagerToAdmin(slug, data.tournament.id, '/jogadores');
  return <ParticipantsView {...props} />;
}
