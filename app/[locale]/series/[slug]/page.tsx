import { Link } from '@/i18n/navigation';
import { notFound } from 'next/navigation';
import { createClient } from '@/lib/supabase/server';
import { Badge } from '@/components/ui/badge';
import { EmptyState } from '@/components/ui/empty-state';
import { LinkifiedText } from '@/components/ui/linkified-text';
import { getTournamentStatusColor, getTournamentStatusLabel } from '@/lib/utils/chess';
import { formatDate } from '@/lib/utils/date';
import type { TournamentStatus } from '@/types/database';

export default async function SeriesOverview({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const supabase = await createClient();

  const { data: series } = await supabase
    .from('tournament_series')
    .select('id, name, description, points_outside_table')
    .eq('slug', slug)
    .single();
  if (!series) notFound();

  // etapas que só existem no arquivo histórico (tabelas ainda fora de types/database.generated.ts)
  const { data: archived } = await (supabase as any)
    .from('history_tournaments')
    .select('slug, name, start_date, series_label, games_count, players_count')
    .eq('series_id', series.id);

  const [{ data: stages }, { data: rules }] = await Promise.all([
    supabase
      .from('series_tournaments')
      .select('label, sort_order, tournament:tournaments(id, slug, name, status, start_date, city, state)')
      .eq('series_id', series.id)
      .order('sort_order'),
    supabase.from('series_points_rules').select('place, points')
      .eq('series_id', series.id).order('place'),
  ]);

  type StageItem = {
    key: string; href: string; title: string; date: string | null; archive: boolean; status?: TournamentStatus;
    games: number | null; players: number | null;
  };

  // Partidas jogadas e enxadristas de cada etapa ao vivo (contagens só de cabeçalho, sem baixar linhas).
  const liveCounts = new Map<string, { games: number | null; players: number | null }>();
  await Promise.all((stages ?? []).filter((s: any) => s.tournament?.id).map(async (s: any) => {
    const [games, players] = await Promise.all([
      supabase.from('pairings').select('id, rounds!inner(status)', { count: 'exact', head: true })
        .eq('tournament_id', s.tournament.id).eq('is_bye', false).neq('result', '*').neq('rounds.status', 'draft'),
      supabase.from('tournament_players').select('id', { count: 'exact', head: true })
        .eq('tournament_id', s.tournament.id).eq('status', 'active'),
    ]);
    liveCounts.set(s.tournament.id, { games: games.count, players: players.count });
  }));
  const items: StageItem[] = [
    ...(stages ?? []).filter((s: any) => s.tournament?.slug).map((s: any, i: number) => ({
      key: `l-${s.tournament.slug}`, href: `/torneios/${s.tournament.slug}`, title: s.label || s.tournament.name,
      date: s.tournament.start_date as string | null, archive: false, status: s.tournament.status as TournamentStatus,
      games: liveCounts.get(s.tournament.id)?.games ?? null, players: liveCounts.get(s.tournament.id)?.players ?? null,
    })),
    ...(archived ?? []).map((a: any) => ({
      key: `a-${a.slug}`, href: `/historico/${a.slug}`, title: a.series_label || a.name, date: a.start_date as string | null, archive: true,
      games: (a.games_count ?? null) as number | null, players: (a.players_count ?? null) as number | null,
    })),
  ].sort((a, b) => (a.date ?? '').localeCompare(b.date ?? '') || a.title.localeCompare(b.title, 'pt-BR'));

  return (
    <div className="space-y-5">
      {series.description && (
        <div className="card p-5">
          <p className="whitespace-pre-line break-words text-sm text-gray-700 dark:text-gray-300">
            <LinkifiedText text={series.description} />
          </p>
        </div>
      )}

      <div className="card p-5">
        <h2 className="mb-3 font-semibold text-gray-900 dark:text-gray-100">Etapas</h2>
        {!items.length ? (
          <EmptyState icon="🗓" title="Nenhuma etapa divulgada ainda" />
        ) : (
          <ul className="divide-y divide-gray-100 dark:divide-gray-800">
            {items.map((s, i) => (
              // Celular: nome inteiro na 1ª linha (quebra se preciso), data e status embaixo.
              // Telas maiores: tudo numa linha, nome cortado só se não couber.
              <li key={s.key} className="flex items-start gap-2 py-3">
                <span className="text-sm leading-5 tabular-nums text-gray-400 dark:text-gray-500">{i + 1}.</span>
                <div className="min-w-0 flex-1 sm:flex sm:items-center sm:gap-2">
                  <Link
                    href={s.href}
                    className="block break-words text-sm font-medium leading-5 text-gray-900 hover:underline dark:text-gray-100 sm:min-w-0 sm:flex-1 sm:truncate"
                  >
                    {s.title}
                  </Link>
                  <div className="mt-1 flex flex-wrap items-center gap-2 sm:mt-0 sm:shrink-0">
                    {s.date && (
                      <span className="text-xs tabular-nums text-gray-500 dark:text-gray-400">
                        {formatDate(s.date, 'dd/MM/yyyy')}
                      </span>
                    )}
                    {!!s.games && (
                      <span className="text-xs tabular-nums text-gray-500 dark:text-gray-400">
                        {s.games.toLocaleString('pt-BR')} partida{s.games === 1 ? '' : 's'}
                      </span>
                    )}
                    {!!s.players && (
                      <span className="text-xs tabular-nums text-gray-500 dark:text-gray-400">
                        {s.players.toLocaleString('pt-BR')} enxadrista{s.players === 1 ? '' : 's'}
                      </span>
                    )}
                    {/* Etapa do arquivo histórico é sempre de torneio já encerrado. */}
                    <Badge className={getTournamentStatusColor(s.status ?? 'finished')}>
                      {getTournamentStatusLabel(s.status ?? 'finished')}
                    </Badge>
                  </div>
                </div>
              </li>
            ))}
          </ul>
        )}
      </div>

      {!!rules?.length && (
        <div className="card p-5">
          <h2 className="mb-1 font-semibold text-gray-900 dark:text-gray-100">Pontuação</h2>
          <p className="mb-3 text-xs text-gray-500 dark:text-gray-400">
            Pontos que cada colocação vale em cada etapa encerrada.
            {series.points_outside_table > 0 &&
              ` Colocações fora desta tabela valem ${series.points_outside_table} ponto(s).`}
          </p>
          <div className="flex flex-wrap gap-2">
            {rules.map((r) => (
              <span
                key={r.place}
                className="rounded-full bg-gray-100 px-3 py-1 text-xs text-gray-700 dark:bg-gray-800 dark:text-gray-300"
              >
                {r.place}º · <strong>{r.points}</strong> pts
              </span>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
