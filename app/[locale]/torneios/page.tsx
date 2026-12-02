import { Suspense } from 'react';
import type { Metadata } from 'next';
import { createClient } from '@/lib/supabase/server';
import { TournamentListView } from '@/components/tournament/tournament-list-view';
import { TournamentFilters } from '@/components/tournament/tournament-filters';
import { EmptyState } from '@/components/ui/empty-state';
import { getPreferredState, getPreferredStatus, getPreferredView } from '@/lib/data/preferred-state';
import { parsePreferredState, parsePreferredStatus } from '@/lib/utils/preferred-state';
import { resolveDateRange } from '@/lib/utils/date-range';
import { todayInBrazil } from '@/lib/utils/date';
import type { TournamentListItem } from '@/types/database';

export const metadata: Metadata = {
  title: 'Torneios',
  description: 'Encontre torneios de xadrez no Brasil: inscrições abertas, em andamento e encerrados.',
};

interface Props {
  searchParams: Promise<{ q?: string; uf?: string; status?: string; from?: string; to?: string }>;
}

/**
 * Era um client component: mandava HTML vazio, esperava hidratar e só então
 * disparava a busca — três esperas em série numa das telas de maior tráfego.
 * Agora a lista vem pronta no primeiro HTML (bom pro tempo até o conteúdo e
 * pro SEO); só os filtros continuam client, com o estado na URL.
 */
export default async function TournamentsPage({ searchParams }: Props) {
  const params = await searchParams;
  const { q } = params;
  // Sem nenhum filtro na URL, abre no último filtro usado (cookies). Com qualquer
  // parâmetro, a URL manda — link compartilhado não é alterado por preferência. O
  // cliente sempre leva estado e situação junto na URL ao mudar o filtro ou a busca.
  const explicit = params.q !== undefined || params.uf !== undefined || params.status !== undefined;
  const uf = explicit ? parsePreferredState(params.uf) : await getPreferredState();
  const status = explicit ? parsePreferredStatus(params.status) : await getPreferredStatus();
  const view = await getPreferredView();
  // Datas do torneio: sem from/to na URL, um mês antes e um mês depois de hoje.
  const range = resolveDateRange(params.from, params.to, todayInBrazil());
  const supabase = await createClient();

  const { data, error } = await supabase.rpc('search_tournaments', {
    p_query:  q || undefined,
    p_state:  uf || undefined,
    p_status: status ?? undefined,
    p_limit:  50,
    p_offset: 0,
    p_date_from: range.from ?? undefined,
    p_date_to: range.to ?? undefined,
  });

  const tournaments = (data ?? []) as TournamentListItem[];

  return (
    <div className="container-app py-8">
      <div className="mb-8">
        <h1 className="text-2xl font-bold text-gray-900 dark:text-gray-100 mb-1">Torneios</h1>
        <p className="text-gray-500 dark:text-gray-400 text-sm">
          Encontre torneios de xadrez no Brasil
        </p>
      </div>

      {/* useSearchParams exige Suspense em página renderizada no servidor. */}
      <Suspense fallback={<div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4 mb-6 h-10" />}>
        <TournamentFilters uf={uf ?? ''} status={status ?? ''} from={range.from ?? ''} to={range.to ?? ''} />
      </Suspense>

      {error ? (
        <EmptyState icon="⚠️" title="Erro ao carregar torneios" description="Tente novamente em instantes." />
      ) : tournaments.length === 0 ? (
        <EmptyState
          icon="🔍"
          title="Nenhum torneio encontrado"
          description="Tente outros filtros, ajuste o período das datas ou aguarde novos torneios serem publicados."
        />
      ) : (
        <TournamentListView tournaments={tournaments} initialView={view} />
      )}
    </div>
  );
}
