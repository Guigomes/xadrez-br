import { Link } from '@/i18n/navigation';
import { createClient } from '@/lib/supabase/server';
import { Badge } from '@/components/ui/badge';
import { getTournamentStatusColor, getTournamentStatusLabel } from '@/lib/utils/chess';
import { Gambito } from '@/components/mascot/gambito';
import { filterByState } from '@/lib/utils/preferred-state';
import { joinInfo, tournamentDates, tournamentPlace } from '@/lib/tournament/display';

/**
 * Dashboard da conta logada (toda conta pode organizar) — os próprios torneios,
 * inscrições pendentes e o atalho de criar. Nasceu como a home INTEIRA dessa
 * pessoa (substituía a landing), e virou um BLOCO embutido no topo da home:
 * `app/page.tsx` passa este componente pro `MarketingHome`, que o renderiza no
 * lugar do hero. Motivo da virada (pedido do usuário): trocar a página inteira
 * fazia o organizador perder o resto da home — torneios acontecendo agora,
 * notícias, recursos —, coisas que ele também quer ver. Agora tem os dois:
 * o próprio trabalho no topo, sem rolar, e a home completa abaixo.
 *
 * Por ser embutido, NÃO repete o que as seções seguintes já mostram (a antiga
 * chamada "Ver torneios públicos" saiu: a home logo abaixo tem "Acontecendo
 * agora" e "Inscrições abertas"). Não usar standalone.
 */

const MAX_SHOWN = 6;

function nextAction(slug: string, status: string, pending: number, hasRounds: boolean) {
  const base = `/admin/torneios/${slug}`;
  if (pending > 0) return { href: `${base}/inscricoes`, label: `Revisar ${pending} inscrição${pending > 1 ? 'ões' : ''}` };
  // Em andamento mas sem rodada publicada (ex.: torneio importado que o chess-results
  // ainda não divulgou): a aba Rodadas só mostraria "ainda não publicada" — abre a visão geral.
  if (status === 'ongoing' && hasRounds) return { href: `${base}/rodadas`, label: 'Abrir rodadas' };
  if (status === 'draft') return { href: `${base}/editar`, label: 'Continuar configuração' };
  if (status === 'registration_closed') return { href: `${base}/jogadores`, label: 'Conferir participantes' };
  return { href: base, label: 'Abrir painel' };
}

export async function OrganizerDashboard({ userId, userName, uf }: { userId: string; userName: string | null; uf: string | null }) {
  const supabase = await createClient();

  const { data: tournaments } = await supabase
    .from('tournaments')
    .select('id, slug, name, status, tournament_display_status, start_date, start_date_pending, end_date, registration_end_date, registration_closes_by_date, rounds_count, is_public, city, state, created_at')
    .eq('created_by', userId)
    // Data de realização, não de cadastro: torneio antigo importado hoje não pode
    // ir pro topo.
    .order('start_date', { ascending: false })
    .order('created_at', { ascending: false });

  const all = tournaments ?? [];
  const ids = all.map((t) => t.id);

  // Inscrições pendentes por torneio — uma query só (evita N+1), agregada no
  // cliente. Só interessa como sinal de "tem gente esperando aprovação".
  const pendingByTournament = new Map<string, number>();
  if (ids.length > 0) {
    const { data: pending } = await supabase
      .from('tournament_registrations')
      .select('tournament_id')
      .in('tournament_id', ids)
      .eq('status', 'pending');
    for (const r of pending ?? []) {
      pendingByTournament.set(r.tournament_id, (pendingByTournament.get(r.tournament_id) ?? 0) + 1);
    }
  }

  // Torneios que já têm alguma rodada publicada (qualquer status fora de rascunho).
  const withRounds = new Set<string>();
  if (ids.length > 0) {
    const { data: rds } = await supabase
      .from('rounds')
      .select('tournament_id')
      .in('tournament_id', ids)
      .neq('status', 'draft');
    for (const r of rds ?? []) withRounds.add(r.tournament_id);
  }

  // Filtro de estado da home (seletor no topo da página). Saudação, contagem
  // de pendentes e "nenhum torneio ainda" seguem a lista inteira.
  const inState = filterByState(all, uf);
  // O topo da home é para retomar trabalho. O histórico continua em Meus torneios.
  const shown = inState.filter((t) => {
    const status = t.tournament_display_status ?? t.status;
    return status !== 'finished' && status !== 'cancelled';
  }).slice(0, MAX_SHOWN);
  const totalPending = [...pendingByTournament.values()].reduce((a, b) => a + b, 0);

  const firstName = userName?.trim().split(/\s+/)[0];

  return (
    <div className="container-app py-8 sm:py-10">
      <div className="relative mb-6 overflow-hidden rounded-2xl bg-gradient-to-r from-brand-50 to-transparent p-5 pr-28 dark:from-brand-950/40 sm:pr-44">
        <Gambito
          pose={totalPending > 0 ? 'alerta' : all.length > 0 ? 'comemorando' : 'acenando'}
          alt=""
          className="absolute -bottom-5 right-1 w-28 sm:-bottom-10 sm:right-5 sm:w-44"
        />
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold text-gray-900 dark:text-gray-100">
            {firstName ? `Olá, ${firstName}` : 'Meus torneios'}
          </h1>
          <p className="mt-0.5 text-sm text-gray-500 dark:text-gray-400">
            {shown.length > 0
              ? 'Retome de onde parou ou comece um novo.'
              : all.length > 0 ? 'Comece um novo torneio quando quiser.' : 'Crie seu primeiro torneio para começar.'}
          </p>
        </div>
        <Link
          href="/admin/torneios/novo"
          className="inline-flex items-center gap-2 self-start rounded-lg bg-brand-600 px-4 py-2 text-sm font-semibold text-white hover:bg-brand-700 transition-colors"
        >
          <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 4v16m8-8H4" />
          </svg>
          Novo torneio
        </Link>
        </div>
      </div>

      {totalPending > 0 && (
        <div className="mb-5 rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-700 dark:border-amber-900 dark:bg-amber-950/20 dark:text-amber-400">
          {totalPending} inscriç{totalPending > 1 ? 'ões' : 'ão'} aguardando sua aprovação.
        </div>
      )}

      {all.length === 0 ? (
        <div className="card p-10 text-center">
          <Gambito pose="pareamento" alt="Gambito pronto para montar o primeiro torneio" className="mx-auto mb-3 w-36" />
          <p className="mb-1 font-semibold text-gray-700 dark:text-gray-300">Nenhum torneio ainda</p>
          <p className="mb-4 text-sm text-gray-500 dark:text-gray-400">
            Monte a estrutura uma vez e deixe o sistema cuidar de pareamento e classificação.
          </p>
          <Link
            href="/admin/torneios/novo"
            className="inline-flex items-center gap-2 rounded-lg bg-brand-600 px-4 py-2 text-sm font-semibold text-white hover:bg-brand-700 transition-colors"
          >
            Criar torneio
          </Link>
        </div>
      ) : (
        <>
          {inState.length === 0 && (
            <p className="text-sm text-gray-500 dark:text-gray-400">
              Nenhum torneio seu em {uf}. Escolha &quot;Todos os estados&quot; no filtro acima para ver os outros.
            </p>
          )}
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {shown.map((t) => {
              const status = t.tournament_display_status ?? t.status;
              const pending = pendingByTournament.get(t.id) ?? 0;
              const action = nextAction(t.slug, status, pending, withRounds.has(t.id));
              return (
                <Link
                  key={t.id}
                  href={action.href}
                  className="card group flex min-h-40 flex-col gap-1 p-4 transition-colors hover:border-gray-300 dark:hover:border-gray-600"
                >
                  <div className="mb-1 flex flex-wrap items-center gap-2">
                    <Badge className={getTournamentStatusColor(status)}>
                      {getTournamentStatusLabel(status)}
                    </Badge>
                    {!t.is_public && status !== 'draft' && (
                      <Badge className="bg-gray-100 text-gray-600 dark:bg-gray-800 dark:text-gray-400">Privado</Badge>
                    )}
                    {pending > 0 && (
                      <Badge className="bg-amber-100 text-amber-700 dark:bg-amber-950/50 dark:text-amber-400">
                        {pending} pendente{pending > 1 ? 's' : ''}
                      </Badge>
                    )}
                  </div>
                  <p className="font-semibold text-gray-900 dark:text-gray-100">{t.name}</p>
                  <p className="text-sm text-gray-500 dark:text-gray-400">
                    {joinInfo([tournamentPlace(t), tournamentDates(t), `${t.rounds_count} rodadas`])}
                  </p>
                  <p className="mt-auto pt-4 text-sm font-semibold text-brand-600 dark:text-brand-400">
                    {action.label} <span aria-hidden="true" className="transition-transform group-hover:translate-x-0.5 inline-block">→</span>
                  </p>
                </Link>
              );
            })}
          </div>

          {/* Só "ver todos os meus" — a antiga chamada pra /torneios saiu:
              embutido na home, as seções "Acontecendo agora"/"Inscrições
              abertas" logo abaixo já são essa porta. */}
          {inState.length > shown.length && (
            <div className="mt-5 flex justify-end text-sm">
              <Link href="/admin" className="font-medium text-brand-600 hover:underline dark:text-brand-400">
                Ver todos os meus torneios ({inState.length})
              </Link>
            </div>
          )}
        </>
      )}
    </div>
  );
}
