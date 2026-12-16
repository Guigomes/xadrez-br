import { Link } from '@/i18n/navigation';
import { notFound } from 'next/navigation';
import { createClient, createAdminClient } from '@/lib/supabase/server';
import { getTournamentPageData } from '@/lib/data/tournament-page-data';
import { getSessionUser } from '@/lib/data/session';
import { isRegistrationPaymentEnabled } from '@/lib/data/registration-payment';
import { RegistrationForm } from '@/components/tournament/registration-form';
import { TeacherBatchRegistration } from '@/components/tournament/teacher-batch-registration';
import { ACCOUNT_PLAYER_COLUMNS, sortAccountPlayers, type AccountPlayer } from '@/lib/account-players';
import { PayRegistrationButton } from '@/components/player-hub/pay-registration-button';
import { loadAccountPlayerSituations } from '@/lib/registration/account-player-situation';
import { formatDateRange } from '@/lib/utils/date';
import { todayInBrazil } from '@/lib/utils/date';
import { registrationStatusClass, registrationStatusLabel } from '@/lib/utils/registration-status';
import { Badge } from '@/components/ui/badge';
import type { Metadata } from 'next';

interface Props {
  params: Promise<{ slug: string }>;
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { slug } = await params;
  const data = await getTournamentPageData(slug);
  if (!data) return {};
  return {
    title: `Inscrição — ${data.tournament.name}`,
    description: `Inscreva-se no torneio ${data.tournament.name}`,
  };
}

// Horário de Brasília, não UTC. A Vercel roda em UTC, então o
// toISOString() que estava aqui já valia "amanhã" entre 21:00 e 00:00 BRT —
// a tela dizia que a inscrição tinha encerrado 3h antes da hora. Mesmo
// motivo do today_brt() no banco (migration 043): as três checagens de
// janela (esta, a RLS e o selo de status) precisam concordar sobre "hoje".
const todayISO = todayInBrazil;

export default async function RegisterPage({ params }: Props) {
  const { slug } = await params;
  const supabase = await createClient();
  const admin = createAdminClient();

  // Mesma chamada que o layout do torneio já fez (get_tournament_page_data,
  // migration 071) — memoizada por request, não repete o round-trip. Ela
  // embute o get_tournament_by_slug (migration 040), que corrige inscrição
  // encerrada / torneio iniciado por data antes de decidir se o form abre.
  // O usuário vem memoizado do layout raiz.
  const [pageData, user] = await Promise.all([
    getTournamentPageData(slug),
    getSessionUser(),
  ]);

  if (!pageData) notFound();
  const { tournament } = pageData;

  // Categorias e enxadristas da conta (preenchem o formulário) são independentes entre si.
  const [{ data: categoryRows }, { data: accountPlayerRows }, { count: pendingCount }, { count: playerCount }, { data: accountProfile }, { data: myRegistrations }] = await Promise.all([
    supabase
      .from('tournament_categories')
      .select('id, name, sort_order, sex, min_age, max_age, min_rating, max_rating')
      .eq('tournament_id', tournament.id)
      .order('name'),
    user
      ? supabase.from('account_players').select(ACCOUNT_PLAYER_COLUMNS).eq('user_id', user.id)
      : Promise.resolve({ data: [] as AccountPlayer[] }),
    tournament.max_participants
      ? admin.from('tournament_registrations').select('id', { count: 'exact', head: true })
          .eq('tournament_id', tournament.id).eq('status', 'pending').eq('is_waitlisted', false)
      : Promise.resolve({ count: null }),
    tournament.max_participants
      ? admin.from('tournament_players').select('id', { count: 'exact', head: true })
          .eq('tournament_id', tournament.id).eq('status', 'active')
      : Promise.resolve({ count: null }),
    // Telefone da conta (salvo na última inscrição ou em Minha conta) preenche o contato.
    user
      ? supabase.from('user_profiles').select('phone, is_teacher').eq('id', user.id).maybeSingle()
      : Promise.resolve({ data: null }),
    // Inscrições que esta conta já fez no torneio (uma conta inscreve várias pessoas). Não há
    // SELECT de inscrição para o inscrito na RLS: lê pelo serviço, filtrado pela conta.
    user
      ? admin.from('tournament_registrations')
          .select('id, full_name, status, is_waitlisted, payment_status, account_player_id')
          .eq('tournament_id', tournament.id).eq('user_id', user.id).order('created_at')
      : Promise.resolve({ data: [] }),
  ]);

  // Mapeia pro shape camelCase que classification-match.ts espera (mesma
  // regra de derivação do SQL, usada aqui só pra pré-selecionar a
  // classificação — a escolha final continua sendo do inscrito).
  const classifications = (categoryRows ?? []).map((c) => ({
    id: c.id,
    name: c.name,
    sortOrder: c.sort_order,
    sex: c.sex as 'm' | 'w' | null,
    minAge: c.min_age,
    maxAge: c.max_age,
    minRating: c.min_rating,
    maxRating: c.max_rating,
  }));
  const tournamentStartYear = tournament.start_date
    ? new Date(tournament.start_date).getFullYear()
    : null;

  const accountPlayers = sortAccountPlayers((accountPlayerRows ?? []) as AccountPlayer[]);
  // Quem da conta já está no torneio (inscrição de qualquer conta ou participante) sai da escolha
  // do formulário. Falha na leitura não bloqueia a inscrição: a API confere de novo ao enviar.
  const situations = await loadAccountPlayerSituations(admin, tournament.id, accountPlayers).catch(() => new Map());

  const today = todayISO();
  const beforeWindow =
    tournament.registration_start_date && today < tournament.registration_start_date;
  const afterWindow =
    tournament.registration_end_date && today > tournament.registration_end_date;
  const paymentOn = await isRegistrationPaymentEnabled();
  const isOpen =
    tournament.status === 'registration' && !beforeWindow && !afterWindow;
  // status ainda pode estar 'registration' com o prazo já vencido, se o
  // organizador não clicou "Avançar" pra registration_closed — cobre os
  // dois casos com a mesma variável em vez de duplicar a checagem de data.
  const isNotYetOpen = tournament.status === 'draft' || tournament.status === 'published';
  const isClosed =
    tournament.status === 'registration_closed' ||
    (tournament.status === 'registration' && afterWindow);

  return (
    <div className="max-w-xl mx-auto">
      <div className="mb-6">
        <h1 className="text-xl font-bold text-gray-900 dark:text-gray-100">Inscrição</h1>
        {tournament.registration_start_date && (
          <p className="text-sm text-gray-500 dark:text-gray-400 mt-1">
            Período: {formatDateRange(tournament.registration_start_date, tournament.registration_end_date)}
          </p>
        )}
      </div>

      {!!myRegistrations?.length && (
        <section className="card mb-5 p-5">
          <h2 className="font-semibold text-gray-900 dark:text-gray-100">Suas inscrições neste torneio</h2>
          <ul className="mt-3 divide-y divide-gray-100 dark:divide-gray-800">
            {myRegistrations.map((r) => (
              <li key={r.id} className="flex items-center justify-between gap-3 py-2 text-sm">
                <span className="min-w-0 font-medium text-gray-900 dark:text-gray-100">{r.full_name}</span>
                <div className="flex flex-wrap items-center justify-end gap-2">
                  <Badge className={registrationStatusClass(r)}>{registrationStatusLabel(r)}</Badge>
                  {paymentOn && r.payment_status === 'pending' && <PayRegistrationButton registrationId={r.id} />}
                </div>
              </li>
            ))}
          </ul>
        </section>
      )}

      {isOpen && accountProfile?.is_teacher && (
        <TeacherBatchRegistration
          tournamentId={tournament.id}
          classifications={classifications}
          tournamentStartYear={tournamentStartYear}
          requirePaymentReceipt={tournament.require_payment_receipt}
          isFree={tournament.is_free}
          payOnline={tournament.accept_online_payment && paymentOn && !tournament.is_free}
          requireCbxId={tournament.require_cbx_id}
          accountEmail={user?.email ?? null}
          accountPhone={accountProfile?.phone ?? null}
        />
      )}

      {isOpen ? (
        <RegistrationForm
          tournamentId={tournament.id}
          tournamentSlug={slug}
          classifications={classifications}
          tournamentStartYear={tournamentStartYear}
          requirePaymentReceipt={tournament.require_payment_receipt}
          registrationFeeText={tournament.registration_fee_text}
          isFree={tournament.is_free}
          acceptOnlinePayment={tournament.accept_online_payment && paymentOn}
          registrationFeeCents={tournament.registration_fee_cents}
          requireCbxId={tournament.require_cbx_id}
          hasAbsoluteClassification={tournament.has_absolute_classification ?? true}
          signedIn={!!user}
          accountPlayers={accountPlayers}
          accountEmail={user?.email ?? null}
          accountPhone={accountProfile?.phone ?? null}
          registeredAccountPlayerIds={[...new Set([
            ...situations.keys(),
            ...(myRegistrations ?? []).filter((r) => r.status !== 'rejected' && r.account_player_id).map((r) => r.account_player_id as string),
          ])]}
          maxParticipants={tournament.max_participants}
          reservedParticipants={(pendingCount ?? 0) + (playerCount ?? 0)}
          waitlistEnabled={tournament.waitlist_enabled}
        />
      ) : (
        <div className="card p-6 text-center space-y-3">
          <span className="text-4xl">🗓️</span>
          <h2 className="text-lg font-semibold text-gray-900 dark:text-gray-100">
            {beforeWindow
              ? 'Inscrições ainda não abriram'
              : isNotYetOpen
                ? 'Inscrições não estão abertas'
                : 'Inscrições encerradas'}
          </h2>
          <p className="text-sm text-gray-600 dark:text-gray-400">
            {beforeWindow && tournament.registration_start_date
              ? `As inscrições abrem em ${new Date(tournament.registration_start_date + 'T12:00:00').toLocaleDateString('pt-BR')}.`
              : tournament.status === 'ongoing'
                ? 'O torneio já está em andamento.'
                : tournament.status === 'finished'
                  ? 'O torneio já foi encerrado.'
                  : isClosed
                    ? 'O período de inscrições para este torneio já foi encerrado.'
                    : 'Acompanhe esta página — a organização abrirá as inscrições em breve.'}
          </p>
          <Link
            href={`/torneios/${slug}`}
            className="inline-block text-sm font-medium text-brand-600 dark:text-brand-400 hover:underline"
          >
            ← Voltar ao torneio
          </Link>
        </div>
      )}
    </div>
  );
}
