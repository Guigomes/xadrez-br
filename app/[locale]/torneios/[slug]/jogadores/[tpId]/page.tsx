import { notFound } from 'next/navigation';
import { redirect } from '@/i18n/navigation';
import { createClient } from '@/lib/supabase/server';
import { getTournamentPageData } from '@/lib/data/tournament-page-data';
import { isUuid } from '@/lib/tournament/player-link';
import { TournamentPlayerView } from './tournament-player-view';

interface Props {
  params: Promise<{ locale: string; slug: string; tpId: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}

/**
 * /torneios/<torneio>/jogadores/<slug-do-jogador> (tournament_players.slug).
 * Links antigos com o UUID da participação continuam valendo e redirecionam
 * para o slug, mantendo a query (?group= do "Voltar").
 */
export default async function PlayerTournamentPage({ params, searchParams }: Props) {
  const { locale, slug, tpId: raw } = await params;
  const key = decodeURIComponent(raw);
  const data = await getTournamentPageData(slug);
  if (!data) notFound();
  const supabase = await createClient();

  if (isUuid(key)) {
    const { data: participant } = await supabase.from('tournament_players')
      .select('slug').eq('id', key).eq('tournament_id', data.tournament.id).maybeSingle();
    if (participant?.slug) {
      const query = new URLSearchParams();
      for (const [name, value] of Object.entries(await searchParams)) {
        for (const item of [value ?? []].flat()) query.append(name, item);
      }
      redirect({ href: `/torneios/${slug}/jogadores/${participant.slug}${query.size ? `?${query}` : ''}`, locale });
    }
    return <TournamentPlayerView slug={slug} tpId={key} />;
  }

  const { data: participant } = await supabase.from('tournament_players')
    .select('id').eq('tournament_id', data.tournament.id).eq('slug', key.toLowerCase()).maybeSingle();
  if (!participant) notFound();
  return <TournamentPlayerView slug={slug} tpId={participant.id} />;
}
