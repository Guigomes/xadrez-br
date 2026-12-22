import { notFound } from 'next/navigation';
import { getLocale } from 'next-intl/server';
import QRCode from 'qrcode';
import { createClient } from '@supabase/supabase-js';
import type { Database, StandingRow } from '@/types/database';
import { siteUrl } from '@/lib/seo';
import { TvControls } from '@/components/tournament/tv-controls';
import { TvPairingCard } from '@/components/tournament/tv-pairing-card';
import { TvDisplay } from '@/components/tournament/tv-display';
import { TvStandings } from '@/components/tournament/tv-standings';
import { TournamentLogo } from '@/components/tournament/tournament-logo';
import { TvPodium } from '@/components/tournament/tv-podium';
import { TvGroupSelect } from '@/components/tournament/tv-group-select';
import { compareGroupNames } from '@/lib/utils/chess';
import { buildPodiumOptions, buildTeamPodiumOptions } from '@/lib/tournament/podium';
import { TvTeamStandings } from '@/components/tournament/tv-team-standings';
import { TvTeamMatches, type TvTeamMatch } from '@/components/tournament/tv-team-matches';
import { loadTeamTournament, teamStandingsFrom, type TeamTournamentData } from '@/lib/teams/load';
import { tournamentPlace } from '@/lib/tournament/display';
import { nextRotationGroup, parseTvSettings } from '@/lib/tournament/tv-settings';
import { tvPlaybackTiming } from '@/lib/tournament/tv-playback';

export const dynamic = 'force-dynamic';

export default async function TournamentTvPage({ params, searchParams }: {
  params: Promise<{ slug: string }>; searchParams?: Promise<{ exibir?: string; grupo?: string; rodizio?: string }>;
}) {
  const { slug } = await params;
  const query = (await searchParams) ?? {};
  const locale = await getLocale();
  // "Private" tournaments are unlisted, not protected: published tournaments
  // open by direct link, as in migration 032. Drafts remain inaccessible here.
  const publicClient = createClient<Database>(
    process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } },
  );
  const { data: tournament, error: tournamentError } = await publicClient.from('tournaments')
    .select('id, name, city, state, is_public, status, has_absolute_classification, has_female_classification, tiebreak_order, tv_settings, format, team_primary_score')
    .eq('slug', slug).maybeSingle();
  if (tournamentError) throw new Error('Não foi possível carregar o torneio do painel.');
  if (!tournament || tournament.status === 'draft') notFound();

  // Duplas: classificação e pódio das duplas, e as mesas agrupadas por confronto.
  const isTeam = tournament.format === 'team';
  const teamPrimary = tournament.team_primary_score === 'board' ? 'board' as const : 'match' as const;
  const [roundsResult, groupsResult, standingsResult, teamData] = await Promise.all([
    publicClient.from('rounds')
      .select('id, round_number, status, published_at, pairing_group_id')
      .eq('tournament_id', tournament.id)
      .in('status', ['ongoing', 'finished'])
      .order('round_number', { ascending: false }).order('id'),
    publicClient.from('pairing_groups').select('id, name, tiebreak_order').eq('tournament_id', tournament.id).order('sort_order').order('id'),
    publicClient.rpc('get_tournament_standings', { p_tournament_id: tournament.id }),
    isTeam ? loadTeamTournament(publicClient, tournament.id) : Promise.resolve<TeamTournamentData | null>(null),
  ]);
  if (roundsResult.error) throw new Error('Não foi possível carregar as rodadas do painel.');
  if (groupsResult.error) throw new Error('Não foi possível carregar os grupos do painel.');
  if (standingsResult.error) throw new Error('Não foi possível carregar a classificação do painel.');
  const rounds = roundsResult.data ?? [];
  // Configuração do organizador (tournaments.tv_settings); sem ela, os padrões.
  const settings = parseTvSettings(tournament.tv_settings);
  // Torneio com vários grupos: a TV mostra um por vez. ?grupo= (escolha na própria TV) vence; senão
  // vale o grupo fixo da configuração; senão o primeiro grupo (na ordem Sub-7, Sub-9…) com rodada
  // em andamento, ou com rodada publicada. No rodízio ("todos os grupos"), a TV passa sozinha
  // para o próximo grupo com rodada publicada depois de uma volta completa (?rodizio=1).
  const groups = [...(groupsResult.data ?? [])].sort((a, b) => compareGroupNames(a.name, b.name));
  const groupWith = (status?: string) => groups.find((group) => rounds.some((item) =>
    item.pairing_group_id === group.id && (!status || item.status === status)))?.id;
  const isGroup = (id?: string | null) => !!id && groups.some((group) => group.id === id);
  const fixedGroup = settings.groups !== 'rotate' && isGroup(settings.groups) ? settings.groups : null;
  const selectedGroupId = isGroup(query.grupo)
    ? query.grupo!
    : fixedGroup ?? groupWith('ongoing') ?? groupWith() ?? groups[0]?.id ?? null;
  const rotating = groups.length > 1 && (query.rodizio === '1' || (settings.groups === 'rotate' && !isGroup(query.grupo)));
  const groupsWithRounds = groups.filter((group) => rounds.some((item) => item.pairing_group_id === group.id)).map((group) => group.id);
  const rotationIds = groupsWithRounds.length > 1 ? groupsWithRounds : [];
  const nextGroup = rotating ? nextRotationGroup(rotationIds, selectedGroupId) : null;
  const rotateTo = nextGroup && nextGroup !== selectedGroupId ? nextGroup : null;
  const groupRounds = groups.length > 1 ? rounds.filter((item) => item.pairing_group_id === selectedGroupId) : rounds;
  // Prefer the current round; retain the last published results between rounds.
  const round = groupRounds.find((item) => item.status === 'ongoing') ?? groupRounds[0] ?? null;
  const [{ data: pairings, error: pairingsError }, roundMatchesResult] = await Promise.all([
    round ? publicClient.rpc('get_round_pairings', { p_round_id: round.id }) : Promise.resolve({ data: [], error: null }),
    round && isTeam
      ? publicClient.from('team_matches').select('id, match_number, team_a_id, team_b_id, pairings(id, team_game)').eq('round_id', round.id).order('match_number')
      : Promise.resolve({ data: null, error: null }),
  ]);
  if (pairingsError || roundMatchesResult.error) throw new Error('Não foi possível carregar as mesas do painel.');
  const teamMatches: TvTeamMatch[] = (roundMatchesResult.data ?? []).map((m) => ({
    id: m.id,
    matchNumber: m.match_number,
    teamA: m.team_a_id,
    teamB: m.team_b_id,
    pairingIds: [...(m.pairings ?? [])].sort((x, y) => (x.team_game ?? 0) - (y.team_game ?? 0)).map((p) => p.id),
  }));
  const teamRows = teamData ? teamStandingsFrom(teamData, teamPrimary) : [];
  const teamInfo = new Map((teamData?.teams ?? []).map((t) => [t.id, { name: t.name, members: t.members.map((x) => x.tpId) }]));
  const teamMemberNames = new Map((teamData?.teams ?? []).map((t) => [t.id, t.members.map((x) => x.name)]));

  // QR no lugar do link: a TV está longe demais para ninguém digitar endereço. SVG gerado aqui
  // no servidor (sem JS nem imagem no navegador), verde-escuro da marca sobre fundo branco.
  const followUrl = `${siteUrl()}/torneios/${slug}`;
  const qrSvg = await QRCode.toString(followUrl, {
    type: 'svg', margin: 0, errorCorrectionLevel: 'M', color: { dark: '#113827', light: '#ffffff' },
  });

  // Torneio com um grupo só (o "Absoluto" de todo nativo) não precisa citar o grupo.
  const groupName = groups.length > 1 ? groups.find((group) => group.id === selectedGroupId)?.name ?? null : null;
  // O grupo pode ter desempate próprio (migration 20261210120000); senão vale o do torneio.
  const selectedGroupTiebreaks = groups.find((group) => group.id === selectedGroupId)?.tiebreak_order;
  const groupTiebreakOrder = (selectedGroupTiebreaks?.length ? selectedGroupTiebreaks : tournament.tiebreak_order ?? []) as typeof tournament.tiebreak_order;
  // Keep the RPC's published positions/order. Never mix ranks from different groups.
  const standings = ((standingsResult.data ?? []) as StandingRow[])
    .filter((row) => row.pairing_group_id === selectedGroupId);
  // O pódio é aberto a qualquer visitante, mas só com o torneio encerrado (classificação final).
  const canViewPodium = tournament.status === 'finished';
  const podiumOptions = !canViewPodium ? []
    : teamData ? buildTeamPodiumOptions(teamRows, teamData.teams, tournament)
    : buildPodiumOptions((standingsResult.data ?? []) as StandingRow[], tournament);
  const initialMode = canViewPodium && query.exibir === 'podio' ? 'podium' : settings.display;

  return (
    // A chave remonta a apresentação quando o organizador muda a configuração (chega no refresh ao vivo).
    <TvDisplay key={JSON.stringify(settings)} initialMode={initialMode} timing={tvPlaybackTiming(settings)} rotateTo={rotateTo}
      groupSelect={groups.length > 1 && selectedGroupId ? <TvGroupSelect groups={groups} selectedId={selectedGroupId} rotating={rotateTo !== null} canRotate={rotationIds.length > 1} /> : undefined} tournamentEnded={tournament.status === 'finished'}
      roundState={round ? { id: round.id, number: round.round_number, status: round.status as 'ongoing' | 'finished', publishedAt: round.published_at } : undefined}
      podium={canViewPodium
      ? <TvPodium options={podiumOptions} tournamentId={tournament.id} tournamentName={tournament.name} slug={slug} locale={locale} />
      : undefined} header={
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0 flex-1">
          <p className="flex items-center gap-2 text-xs font-bold uppercase tracking-[0.15em] text-brand-200">
            <span className="inline-flex h-6 w-6 items-center justify-center rounded-lg bg-white text-lg leading-none text-brand-700 shadow">♞</span>
            Gambito Torneios · Painel para TV
          </p>
          <div className="mt-1 flex min-w-0 items-center gap-3">
            <TournamentLogo tournamentId={tournament.id} />
            <div className="min-w-0">
              <h1 className="break-words text-xl font-black leading-tight sm:text-2xl">{tournament.name}</h1>
              {tournamentPlace(tournament) && <p className="text-sm text-brand-200">{tournamentPlace(tournament)}</p>}
            </div>
          </div>
        </div>

        <div className="flex flex-col items-end gap-1">
          <div className="flex items-center gap-2 rounded-xl bg-white p-2 text-brand-900 shadow">
            <div className="h-16 w-16 shrink-0 [&>svg]:h-full [&>svg]:w-full" dangerouslySetInnerHTML={{ __html: qrSvg }} />
            <p className="max-w-[8rem] text-xs font-bold leading-snug">
              Aponte a câmera e acompanhe pelo celular
            </p>
          </div>
          <TvControls tournamentId={tournament.id} tournamentSlug={slug} />
        </div>
      </header>
    } rounds={
      !round ? (
        <div className="grid min-h-96 place-items-center rounded-3xl bg-white/10 text-center ring-1 ring-white/15">
          <div>
            <p className="text-5xl">♟</p>
            {groupName && <p className="mt-3 text-xl font-semibold text-brand-200">{groupName}</p>}
            <p className="mt-3 text-3xl font-bold">Aguardando a próxima rodada</p>
            <p className="mt-2 text-brand-200">O painel será atualizado automaticamente.</p>
          </div>
        </div>
      ) : (
        // Rodada, grupo e títulos das colunas ficam presos no topo; só as mesas rolam por baixo.
        <div data-tv-pairing-list>
          <div data-tv-sticky className="sticky top-0 z-10 bg-brand-900">
            <div className="flex flex-wrap items-center gap-3 pb-2">
              <h2 className="rounded-full bg-white px-4 py-1 text-xl font-black text-brand-800 shadow sm:text-2xl">
                Rodada {round.round_number}
              </h2>
              {groupName && <p className="text-base font-semibold text-brand-200">{groupName}</p>}
              <p className="text-sm text-brand-200">{tournament.status === 'finished' ? 'Torneio encerrado' : round.status === 'finished' ? 'Finalizada · aguardando a próxima rodada' : 'Em andamento'}</p>
            </div>
            <div aria-hidden="true" className="hidden grid-cols-[3rem_minmax(0,1fr)_7rem_minmax(0,1fr)] items-center gap-3 rounded-t-xl border-b border-brand-100 bg-brand-50 px-4 py-2 text-xs font-bold uppercase tracking-wide text-brand-700 sm:grid">
              <span className="text-center">Mesa</span><span>Brancas</span><span className="text-center">Resultado</span><span>Pretas</span>
            </div>
          </div>
          {isTeam && teamMatches.length > 0 ? (
            <div className="pt-2">
              <TvTeamMatches matches={teamMatches} pairings={pairings ?? []} teams={teamInfo} locale={locale} />
            </div>
          ) : (
            <div role="list" aria-label="Mesas da rodada" className="divide-y divide-brand-100 overflow-hidden rounded-xl bg-white shadow-md sm:rounded-t-none">
              {(pairings ?? []).map((pairing) => (
                <TvPairingCard key={pairing.pairing_id} pairing={pairing} locale={locale} />
              ))}
            </div>
          )}
        </div>
      )
    } standings={teamData
      ? <TvTeamStandings rows={teamRows} membersById={teamMemberNames} primary={teamPrimary} />
      : <TvStandings rows={standings} locale={locale} groupName={groupName} tiebreakOrder={groupTiebreakOrder} />} />
  );
}
