import { Link } from '@/i18n/navigation';
import { createClient } from '@/lib/supabase/server';
import { RoundFinishNotice } from '@/components/admin/round-finish-notice';
import { StandingsView } from '@/components/tournament/standings-view';

interface Props {
  params: Promise<{ slug: string }>;
  searchParams: Promise<{ encerrada?: string; group?: string }>;
}

/**
 * Classificação na visão do organizador — mesma tela do público
 * (components/tournament/standings-view.tsx), só que dentro do painel admin.
 * Existe porque, com o torneio em andamento, acompanhar a classificação é
 * parte do trabalho: sem esta aba o organizador tinha que sair pro site
 * público pra ver o resultado do que acabou de lançar.
 */
export default async function AdminStandingsPage({ params, searchParams }: Props) {
  const [{ slug }, { encerrada, group }] = await Promise.all([params, searchParams]);

  // Só o id, pra StandingsView disparar a query de classificação de cara em
  // vez de esperar o useTournament resolver primeiro (waterfall no cliente).
  const supabase = await createClient();
  const { data: tournament } = await supabase
    .from('tournaments').select('id, format').eq('slug', slug).single();

  return (
    <div>
      {encerrada && tournament && <RoundFinishNotice slug={slug} tournamentId={tournament.id} roundId={encerrada} selectedGroupId={group} />}
      <StandingsView slug={slug} showExport tournamentId={tournament?.id} format={tournament?.format} waitForInitialRefresh={!!encerrada} />
      <div className="mt-4 flex flex-wrap gap-2">
        <Link
          href={`/torneios/${slug}/classificacao/imprimir`}
          target="_blank"
          className="inline-flex items-center gap-2 rounded-lg border border-gray-200 dark:border-gray-700 px-3 h-9 text-sm font-medium text-gray-600 dark:text-gray-400 hover:bg-gray-50 dark:hover:bg-gray-800"
        >
          🖨️ Imprimir classificação
        </Link>
        <Link
          href={`/torneios/${slug}/classificacao`}
          target="_blank"
          className="inline-flex items-center gap-2 rounded-lg border border-gray-200 dark:border-gray-700 px-3 h-9 text-sm font-medium text-gray-600 dark:text-gray-400 hover:bg-gray-50 dark:hover:bg-gray-800"
        >
          🔗 Ver como o público vê
        </Link>
      </div>
    </div>
  );
}
