import { Link } from '@/i18n/navigation';
import { createClient } from '@/lib/supabase/server';
import { getSessionUser, getSessionProfile } from '@/lib/data/session';
import { getEntitlements } from '@/lib/data/entitlements';
import { Badge } from '@/components/ui/badge';
import { FlashMessage } from '@/components/ui/flash-message';
import { TourLauncher } from '@/components/admin/tour-launcher';
import { TourTriggerButton } from '@/components/admin/tour-trigger-button';
import { StaffInvitesNotice } from '@/components/admin/staff-invites';
import { WhoPlaysCard } from '@/components/player-hub/who-plays-card';
import { getTournamentStatusColor, getTournamentStatusLabel } from '@/lib/utils/chess';
import type { TournamentStatus } from '@/types/database';
import { StateFilter } from '@/components/tournament/state-filter';
import { getPreferredState } from '@/lib/data/preferred-state';
import { filterByState } from '@/lib/utils/preferred-state';
import { joinInfo, tournamentDates, tournamentPlace } from '@/lib/tournament/display';
import { PlayerAreaTabs } from '@/components/player-hub/player-area-tabs';
import { hasAccountInterest, showAccountTeacherSettings } from '@/lib/account-interests';

export default async function AdminDashboard({
  searchParams,
}: {
  searchParams: Promise<{ excluido?: string }>;
}) {
  const { excluido } = await searchParams;
  const supabase = await createClient();

  // Usuário e perfil vêm memoizados do layout do admin (lib/data/session.ts) —
  // aqui não custa round-trip nenhum. Sobra só a lista de torneios.
  const [user, profile, entitlements, preferredUf] = await Promise.all([
    getSessionUser(), getSessionProfile(), getEntitlements(), getPreferredState(),
  ]);
  const isAdmin = profile?.role === 'admin';
  // As preferências filtram atalhos, não a criação dentro do painel já autenticado.
  const showOrganizer = hasAccountInterest(profile, 'organizer');
  const showPlayer = hasAccountInterest(profile, 'player');
  const showTeacherSetup = !profile?.is_teacher && showAccountTeacherSettings(profile);
  const atTournamentLimit = entitlements.atLimit('tournaments.active');
  const tournamentLimit = entitlements.limitOf('tournaments.active');

  const [{ data: tournaments }, { count: accountPlayers }] = await Promise.all([
    supabase
      .from('tournaments')
      .select('id, slug, name, status, start_date, start_date_pending, end_date, registration_end_date, registration_closes_by_date, rounds_count, is_public, city, state')
      .eq('created_by', user!.id)
      // Data de realização, não de cadastro: torneio antigo importado hoje não pode
      // ir pro topo.
      .order('start_date', { ascending: false })
      .order('created_at', { ascending: false }),
    // Conta sem nenhum enxadrista cadastrado: boas-vindas "Quem vai jogar?".
    showPlayer
      ? supabase.from('account_players').select('id', { count: 'exact', head: true }).eq('user_id', user!.id)
      : { count: null },
  ]);

  // Torneios de outros donos em que a conta é organizadora da equipe (convite aceito).
  // Os que ela arbitra ficam na Área do árbitro (/admin/arbitro).
  // (O filtro de estado é aplicado depois: ver showStateFilter.)
  // Convite pendente não entra: fica na Área do árbitro (StaffInvites).
  const { data: staffRows } = await supabase
    .from('tournament_staff')
    .select('role, tournaments(id, slug, name, status, start_date, start_date_pending, end_date, rounds_count, is_public, city, state, mode)')
    .eq('user_id', user!.id)
    .eq('role', 'organizer')
    .eq('status', 'accepted');
  const staffAll = (staffRows ?? [])
    .map((r) => ({ role: r.role, t: r.tournaments as unknown as {
      id: string; slug: string; name: string; status: TournamentStatus; start_date: string; end_date: string | null;
      rounds_count: number; is_public: boolean; city: string; state: string; mode: string;
    } | null }))
    .filter((r): r is { role: typeof r.role; t: NonNullable<typeof r.t> } => !!r.t)
    .sort((a, b) => b.t.start_date.localeCompare(a.t.start_date));
  // Filtro de estado só aparece quando há torneios em mais de um estado (o organizador
  // costuma criar tudo no próprio estado). O admin vê torneios de todo o país: sempre tem.
  // Sem o filtro na tela, a preferência guardada não filtra nada (não haveria como desfazer).
  const ownStates = new Set([...(tournaments ?? []).map((t) => t.state), ...staffAll.map((r) => r.t.state)]
    .map((st) => (st ?? '').trim().toUpperCase()).filter(Boolean));
  const showStateFilter = isAdmin || ownStates.size > 1;
  const uf = showStateFilter ? preferredUf : '';
  const staffOf = staffAll.filter((r) => !uf || (r.t.state ?? '').toUpperCase() === uf);

  // Admin gerencia qualquer torneio (o banco já libera); sem esta lista ele só chegava no
  // torneio de outro organizador digitando a URL. Os 50 mais recentes por data de realização.
  const { data: others } = isAdmin
    ? await supabase
        .from('tournaments')
        .select('id, slug, name, status, start_date, start_date_pending, end_date, registration_end_date, registration_closes_by_date, rounds_count, is_public, city, state, mode, organizer_name, created_by')
        .neq('created_by', user!.id)
        .match(uf ? { state: uf } : {})
        .order('start_date', { ascending: false })
        .limit(50)
    : { data: null };
  // Filtro de estado (mesmo cookie da tela inicial). "Nenhum torneio criado" e
  // o tour de primeira vez continuam olhando a lista inteira.
  const mine = filterByState(tournaments ?? [], uf);
  const creatorIds = [...new Set((others ?? []).map((t) => t.created_by))];
  const { data: creators } = creatorIds.length
    ? await supabase.from('user_profiles').select('id, full_name').in('id', creatorIds)
    : { data: null };
  const creatorName = new Map((creators ?? []).map((c) => [c.id, c.full_name]));

  return (
    <div>
      {excluido && (
        <FlashMessage message={`Torneio "${excluido}" excluído com sucesso.`} />
      )}
      <PlayerAreaTabs />
      {(showOrganizer || hasAccountInterest(profile, 'arbiter')) && <StaffInvitesNotice />}
      {accountPlayers === 0 && <WhoPlaysCard showTeacher={showTeacherSetup} />}
      <div className="flex flex-col gap-3 mb-6 sm:flex-row sm:items-center sm:justify-between">
        <h1 className="text-2xl font-bold text-gray-900 dark:text-gray-100">Meus torneios</h1>
        <div className="flex flex-wrap items-center gap-2">
          {atTournamentLimit ? (
            <span
              title={`Seu plano permite ${tournamentLimit} torneio(s) ativo(s) ao mesmo tempo.`}
              className="inline-flex items-center gap-2 rounded-lg bg-gray-100 dark:bg-gray-800 px-4 py-2 text-sm font-medium text-gray-500 dark:text-gray-400 cursor-not-allowed"
            >
              🔒 Limite do plano atingido
            </span>
          ) : (
            <Link
              href="/admin/torneios/novo"
              data-tour="novo-torneio"
              className="inline-flex min-h-11 items-center gap-2 rounded-lg bg-brand-600 px-4 py-2 text-sm font-semibold text-white hover:bg-brand-700 transition-colors"
            >
              <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" aria-hidden="true">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 4v16m8-8H4" />
              </svg>
              Novo torneio
            </Link>
          )}
          <Link
            href="/admin/series"
            className="inline-flex min-h-11 items-center gap-1.5 rounded-lg border border-gray-200 px-3 py-2 text-sm font-medium text-gray-600 transition-colors hover:bg-gray-50 dark:border-gray-700 dark:text-gray-400 dark:hover:bg-gray-800"
          >
            <span aria-hidden="true">🏅</span> Festivais
          </Link>
          {isAdmin && (
            <details className="group relative">
              <summary className="flex min-h-11 cursor-pointer list-none items-center gap-2 rounded-lg border border-gray-200 px-3 text-sm font-medium text-gray-600 hover:bg-gray-50 dark:border-gray-700 dark:text-gray-400 dark:hover:bg-gray-800 [&::-webkit-details-marker]:hidden">
                Ferramentas administrativas
                <svg aria-hidden="true" className="h-4 w-4 group-open:rotate-180" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                  <path strokeLinecap="round" strokeLinejoin="round" d="m6 9 6 6 6-6" />
                </svg>
              </summary>
              <div className="absolute inset-x-0 top-full z-30 mt-2 rounded-lg border border-gray-200 bg-white p-1 shadow-lg dark:border-gray-700 dark:bg-gray-900">
                <Link href="/admin/dev" className="flex min-h-11 items-center rounded-md px-3 text-sm font-medium hover:bg-gray-100 dark:hover:bg-gray-800">
                  Painel Dev
                </Link>
                <Link href="/admin/estatisticas" className="flex min-h-11 items-center rounded-md px-3 text-sm font-medium hover:bg-gray-100 dark:hover:bg-gray-800">
                  Estatísticas
                </Link>
              </div>
            </details>
          )}
          {showOrganizer && profile?.account_interests == null && (
            <TourLauncher firstTime={!tournaments?.length} />
          )}
          {showOrganizer && (
            <TourTriggerButton stepId="boas-vindas" label="❔ Dicas de como criar um torneio" />
          )}
        </div>
      </div>

      {showStateFilter && (
        <div className="mb-5">
          <StateFilter value={uf} label="Estado:" />
        </div>
      )}

      {(!tournaments?.length) ? (
        <div className="card p-10 text-center">
          <p className="text-4xl mb-3">♟</p>
          <p className="font-semibold text-gray-700 dark:text-gray-300 mb-1">Nenhum torneio criado</p>
          {!atTournamentLimit && <p className="text-sm text-gray-500 dark:text-gray-400">
            Use &quot;Novo torneio&quot;, acima, para criar o primeiro.
          </p>}
        </div>
      ) : mine.length === 0 ? (
        <p className="text-sm text-gray-500 dark:text-gray-400">
          Nenhum torneio seu em {uf}. Escolha &quot;Todos os estados&quot; para ver os outros.
        </p>
      ) : (
        <div className="space-y-3">
          {mine.map((t) => (
            <Link
              key={t.id}
              href={`/admin/torneios/${t.slug}`}
              className="card p-4 flex flex-col gap-1 hover:border-gray-300 dark:hover:border-gray-600 transition-colors"
            >
              <div className="flex flex-wrap items-center gap-2 mb-1">
                <Badge className={getTournamentStatusColor(t.status)}>{getTournamentStatusLabel(t.status)}</Badge>
                {!t.is_public && t.status !== 'draft' && (
                  <Badge className="bg-gray-100 text-gray-600 dark:bg-gray-800 dark:text-gray-400">Privado</Badge>
                )}
              </div>
              <p className="font-semibold text-gray-900 dark:text-gray-100">{t.name}</p>
              <p className="text-xs text-gray-500 dark:text-gray-400">
                {joinInfo([tournamentPlace(t), tournamentDates(t), `${t.rounds_count} rodadas`])}
              </p>
            </Link>
          ))}
        </div>
      )}

      {staffOf.length > 0 && (
        <section className="mt-10">
          <h2 className="text-lg font-bold text-gray-900 dark:text-gray-100">Torneios que você organiza com outras pessoas</h2>
          <p className="mb-3 text-sm text-gray-500 dark:text-gray-400">
            Convites de organizador que você aceitou. Os torneios que você arbitra ficam na{' '}
            <Link href="/admin/arbitro" className="font-semibold text-brand-600 hover:underline dark:text-brand-400">área do árbitro</Link>.
          </p>
          <div className="space-y-3">
            {staffOf.map(({ t }) => (
              <Link
                key={t.id}
                href={`/admin/torneios/${t.slug}`}
                className="card p-4 flex flex-col gap-1 hover:border-gray-300 dark:hover:border-gray-600 transition-colors"
              >
                <div className="flex flex-wrap items-center gap-2 mb-1">
                  <Badge className={getTournamentStatusColor(t.status)}>{getTournamentStatusLabel(t.status)}</Badge>
                </div>
                <p className="font-semibold text-gray-900 dark:text-gray-100">{t.name}</p>
                <p className="text-xs text-gray-500 dark:text-gray-400">
                  {joinInfo([tournamentPlace(t), tournamentDates(t), `${t.rounds_count} rodadas`])}
                </p>
              </Link>
            ))}
          </div>
        </section>
      )}

      {isAdmin && (others?.length ?? 0) > 0 && (
        <section className="mt-10">
          <h2 className="text-lg font-bold text-gray-900 dark:text-gray-100">Torneios de outros organizadores</h2>
          <p className="mb-3 text-sm text-gray-500 dark:text-gray-400">
            Como admin, você gerencia qualquer torneio. Os 50 mais recentes.
          </p>
          <div className="space-y-3">
            {others!.map((t) => (
              <Link
                key={t.id}
                href={`/admin/torneios/${t.slug}`}
                className="card p-4 flex flex-col gap-1 hover:border-gray-300 dark:hover:border-gray-600 transition-colors"
              >
                <div className="flex flex-wrap items-center gap-2 mb-1">
                  <Badge className={getTournamentStatusColor(t.status)}>{getTournamentStatusLabel(t.status)}</Badge>
                  {t.mode !== 'native' && (
                    <Badge className="bg-gray-100 text-gray-600 dark:bg-gray-800 dark:text-gray-400">{t.mode === 'imported' ? 'Importado' : 'App'}</Badge>
                  )}
                  {!t.is_public && t.status !== 'draft' && (
                    <Badge className="bg-gray-100 text-gray-600 dark:bg-gray-800 dark:text-gray-400">Privado</Badge>
                  )}
                </div>
                <p className="font-semibold text-gray-900 dark:text-gray-100">{t.name}</p>
                <p className="text-xs text-gray-500 dark:text-gray-400">
                  {joinInfo([tournamentPlace(t), tournamentDates(t), `${t.rounds_count} rodadas`])}
                  {' · '}organizado por {creatorName.get(t.created_by)?.trim() || t.organizer_name || 'organizador'}
                </p>
              </Link>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
