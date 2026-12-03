import { useLocale } from 'next-intl';
import { Link } from '@/i18n/navigation';
import { localizedTitle } from '@/lib/utils/player-title';
import type {
  MedalKind,
  ParticipationEntry,
  SchoolTournamentStatistics,
  StateAthleteStatistic,
  StateStatistic,
} from '@/lib/statistics/school-tournament';

const scoreFormatter = new Intl.NumberFormat('pt-BR', { maximumFractionDigits: 2 });
const identityLabel = (label: string) => label;

function formatPoints(value: number | null) {
  if (value == null) return '–';
  return scoreFormatter.format(value);
}

function medalSymbol(medal: MedalKind) {
  if (medal === 'gold') return '🥇';
  if (medal === 'silver') return '🥈';
  return '🥉';
}

function formatPerformanceGroup(label: string) {
  return label
    .replace(/\bAbs\b/gi, 'Absoluto')
    .replace(/\bFem\b/gi, 'Feminino');
}

function formatPlayerCount(value: number) {
  return `${value} ${value === 1 ? 'enxadrista' : 'enxadristas'}`;
}

function ParticipationChart({
  title,
  description,
  entries,
  limit = 12,
  labelFormatter = identityLabel,
}: {
  title: string;
  description: string;
  entries: ParticipationEntry[];
  limit?: number;
  labelFormatter?: (label: string) => string;
}) {
  const visible = entries.slice(0, limit);
  const maximum = visible[0]?.participants ?? 1;

  return (
    <article className="card p-5">
      <h2 className="font-bold text-gray-900 dark:text-gray-100">{title}</h2>
      <p className="mt-1 text-sm text-gray-500 dark:text-gray-400">{description}</p>
      <div className="mt-5 space-y-3.5">
        {visible.map((entry, index) => {
          const label = labelFormatter(entry.label);
          return (
            <div key={entry.key}>
              <div className="mb-1 flex items-center justify-between gap-3 text-sm">
                <span className="min-w-0 truncate text-gray-700 dark:text-gray-300" title={label}>
                  {index + 1}. {label}
                </span>
                <span className="shrink-0 font-semibold tabular-nums text-gray-900 dark:text-gray-100">
                  {entry.participants}
                </span>
              </div>
              <div className="h-2 overflow-hidden rounded-full bg-gray-100 dark:bg-gray-800">
                <div
                  className="h-full rounded-full bg-brand-500"
                  style={{ width: `${Math.max(3, (entry.participants / maximum) * 100)}%` }}
                />
              </div>
            </div>
          );
        })}
      </div>
    </article>
  );
}

function AthleteLink({ athlete, slug }: { athlete: StateAthleteStatistic; slug: string }) {
  const locale = useLocale();
  const href = `/torneios/${slug}/jogadores/${athlete.participantId}${athlete.groupId ? `?group=${athlete.groupId}` : ''}`;
  return (
    <Link
      href={href}
      className="font-semibold text-gray-900 transition-colors hover:text-brand-600 dark:text-gray-100 dark:hover:text-brand-400"
    >
      {athlete.playerTitle && (
        <span className="mr-1 text-xs text-gray-400 dark:text-gray-500">{localizedTitle(athlete.playerTitle, locale)}</span>
      )}
      {athlete.playerName}
    </Link>
  );
}

function StateAthletes({ state, slug }: { state: StateStatistic; slug: string }) {
  return (
    <section>
      <h4 className="font-bold text-gray-900 dark:text-gray-100">Desempenho individual</h4>
      <p className="mt-1 text-xs text-gray-500 dark:text-gray-400">
        A colocação é sempre relativa à categoria do atleta.
      </p>

      <div className="mt-3 overflow-hidden rounded-xl border border-gray-200 bg-white dark:border-gray-700 dark:bg-gray-900">
        <div className="hidden grid-cols-[minmax(12rem,1.5fr)_minmax(6rem,0.8fr)_4rem_5rem_4rem] gap-3 bg-gray-50 px-4 py-2.5 text-xs font-semibold uppercase tracking-wide text-gray-500 sm:grid dark:bg-gray-900/60 dark:text-gray-400">
          <span>Atleta</span>
          <span>Categoria</span>
          <span className="text-center">Pontos</span>
          <span className="text-center">Posição</span>
          <span className="text-right">Rating</span>
        </div>
        <div className="divide-y divide-gray-100 dark:divide-gray-800">
          {state.athletes.map((athlete) => (
            <div
              key={athlete.participantId}
              className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3 px-4 py-3 text-sm sm:grid-cols-[minmax(12rem,1.5fr)_minmax(6rem,0.8fr)_4rem_5rem_4rem]"
            >
              <div className="min-w-0">
                <AthleteLink athlete={athlete} slug={slug} />
                <p className="mt-0.5 truncate text-xs text-gray-500 sm:hidden dark:text-gray-400">
                  {formatPerformanceGroup(athlete.groupName)}{athlete.rating ? ` · Rating ${athlete.rating}` : ''}
                </p>
              </div>
              <span className="hidden min-w-0 truncate text-gray-600 sm:block dark:text-gray-300" title={formatPerformanceGroup(athlete.groupName)}>
                {formatPerformanceGroup(athlete.groupName)}
              </span>
              <span className="hidden text-center font-semibold tabular-nums text-gray-900 sm:block dark:text-gray-100">
                {formatPoints(athlete.points)}
              </span>
              <span className="text-right text-gray-600 sm:text-center dark:text-gray-300">
                <span className="whitespace-nowrap">
                  {athlete.medal && <span className="mr-1" aria-hidden="true">{medalSymbol(athlete.medal)}</span>}
                  {athlete.rank ? `${athlete.rank}º` : '–'}
                </span>
                <span className="mt-0.5 block text-xs font-medium text-gray-500 sm:hidden dark:text-gray-400">
                  {formatPoints(athlete.points)} pts
                </span>
              </span>
              <span className="hidden text-right tabular-nums text-gray-500 sm:block dark:text-gray-400">
                {athlete.rating ?? '–'}
              </span>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}

function StateDetail({ state, slug }: { state: StateStatistic; slug: string }) {
  const maximumCategory = Math.max(1, ...state.categoryBreakdown.map((category) => category.participants));

  return (
    <details className="card group/state overflow-hidden">
      <summary className="grid cursor-pointer list-none grid-cols-[2.25rem_3rem_minmax(0,1fr)_auto] items-center gap-3 p-4 sm:grid-cols-[2.5rem_4rem_1fr_auto] sm:p-5 [&::-webkit-details-marker]:hidden">
        <span className="flex h-9 w-9 items-center justify-center rounded-full bg-gray-100 text-sm font-bold tabular-nums text-gray-500 dark:bg-gray-800 dark:text-gray-400">
          {state.position}º
        </span>
        <span className="text-lg font-extrabold text-gray-900 dark:text-gray-100 sm:text-xl">{state.label}</span>
        <span className="min-w-0 sm:col-start-3">
          <span className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-gray-500 dark:text-gray-400 sm:text-sm">
            <span>{state.participants} atletas</span>
            <span>·</span>
            <span>{state.categories} categorias</span>
            <span>·</span>
            <span className="font-semibold text-gray-700 dark:text-gray-300">{state.total} medalhas</span>
          </span>
          <span className="mt-1 flex gap-2 text-xs font-medium">
            <span>🥇 {state.gold}</span>
            <span>🥈 {state.silver}</span>
            <span>🥉 {state.bronze}</span>
          </span>
        </span>
        <span className="flex h-8 w-8 items-center justify-center rounded-full border border-gray-200 bg-white text-gray-500 dark:border-gray-700 dark:bg-gray-900 dark:text-gray-400">
          <svg
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
            className="h-4 w-4 transition-transform group-open/state:rotate-180"
            aria-hidden="true"
          >
            <path d="m6 9 6 6 6-6" />
          </svg>
        </span>
      </summary>

      <div className="border-t border-gray-100 bg-gray-50/60 p-4 sm:p-5 dark:border-gray-800 dark:bg-gray-900/30">
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          {[
            { label: 'Atletas', value: state.participants },
            { label: 'Categorias', value: state.categories },
            { label: 'Média de pontos', value: formatPoints(state.averagePoints) },
            { label: 'Medalhas', value: state.total },
          ].map((item) => (
            <div key={item.label} className="rounded-xl border border-gray-200 bg-white p-3 dark:border-gray-700 dark:bg-gray-900">
              <p className="text-lg font-bold tabular-nums text-gray-900 dark:text-gray-100">{item.value}</p>
              <p className="mt-0.5 text-xs text-gray-500 dark:text-gray-400">{item.label}</p>
            </div>
          ))}
        </div>

        <div className="mt-6">
          <StateAthletes state={state} slug={slug} />
        </div>

        <details className="group/category mt-6 overflow-hidden rounded-xl border border-gray-200 bg-white dark:border-gray-700 dark:bg-gray-900">
          <summary className="flex cursor-pointer list-none items-center justify-between gap-4 p-4 [&::-webkit-details-marker]:hidden">
            <span>
              <span className="block font-bold text-gray-900 dark:text-gray-100">Presença por categoria</span>
              <span className="mt-0.5 block text-xs text-gray-500 dark:text-gray-400">
                Número de enxadristas e média de pontos em cada categoria.
              </span>
            </span>
            <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-gray-200 text-gray-500 dark:border-gray-700 dark:text-gray-400">
              <svg
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
                className="h-4 w-4 transition-transform group-open/category:rotate-180"
                aria-hidden="true"
              >
                <path d="m6 9 6 6 6-6" />
              </svg>
            </span>
          </summary>
          <div className="space-y-3 border-t border-gray-100 p-4 dark:border-gray-800">
              {state.categoryBreakdown.map((category) => (
                <div key={category.key}>
                  <div className="mb-1 flex flex-col gap-0.5 text-xs sm:flex-row sm:items-center sm:justify-between sm:gap-3">
                    <span className="truncate font-medium text-gray-700 dark:text-gray-300" title={formatPerformanceGroup(category.label)}>
                      {formatPerformanceGroup(category.label)}
                    </span>
                    <span className="text-gray-500 sm:shrink-0 dark:text-gray-400">
                      {formatPlayerCount(category.participants)} · média de pontos: {formatPoints(category.averagePoints)}
                    </span>
                  </div>
                  <div className="h-1.5 overflow-hidden rounded-full bg-gray-200 dark:bg-gray-800">
                    <div
                      className="h-full rounded-full bg-brand-500"
                      style={{ width: `${Math.max(5, (category.participants / maximumCategory) * 100)}%` }}
                    />
                  </div>
                </div>
              ))}
          </div>
        </details>
      </div>
    </details>
  );
}

export function SchoolTournamentStatisticsView({
  statistics,
  slug,
}: {
  statistics: SchoolTournamentStatistics;
  slug: string;
}) {
  const { summary } = statistics;
  const cards = [
    { label: 'Participantes', value: summary.participants },
    { label: 'Categorias', value: summary.categories },
    { label: 'Estados representados', value: summary.states },
  ];

  return (
    <div className="mx-auto max-w-6xl space-y-8">
      <header>
        <h1 className="text-2xl font-bold text-gray-900 dark:text-gray-100">Estatísticas por estado</h1>
        <p className="mt-1 text-sm text-gray-500 dark:text-gray-400">
          Participação e desempenho dos estados no Brasileiro Escolar 2026.
        </p>
      </header>

      <section className="grid grid-cols-3 gap-3" aria-label="Resumo do torneio">
        {cards.map((card) => (
          <div key={card.label} className="card p-4 sm:p-5">
            <p className="text-2xl font-bold text-gray-900 dark:text-gray-100 sm:text-3xl">{card.value}</p>
            <p className="mt-1 text-xs text-gray-500 dark:text-gray-400 sm:text-sm">{card.label}</p>
          </div>
        ))}
      </section>

      <section>
        <div className="mb-4">
          <h2 className="text-xl font-bold text-gray-900 dark:text-gray-100">Detalhamento por estado</h2>
          <p className="mt-1 text-sm text-gray-500 dark:text-gray-400">
            Abra um estado para ver suas categorias, médias e o desempenho individual dos atletas.
          </p>
        </div>
        <div className="space-y-3">
          {statistics.states.map((state) => <StateDetail key={state.key} state={state} slug={slug} />)}
        </div>
      </section>

      <section>
        <ParticipationChart
          title="Participação por categoria"
          description="Categorias com maior número de atletas no torneio."
          entries={statistics.categoryParticipation}
          limit={statistics.categoryParticipation.length}
          labelFormatter={formatPerformanceGroup}
        />
      </section>

      <section>
        <ParticipationChart
          title="Presença por estado"
          description="Quantidade de atletas de cada estado no torneio."
          entries={statistics.stateParticipation}
          limit={statistics.stateParticipation.length}
        />
      </section>
    </div>
  );
}
