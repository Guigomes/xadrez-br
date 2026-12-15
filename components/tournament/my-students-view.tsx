'use client';

import { useLocale } from 'next-intl';
import { Link } from '@/i18n/navigation';
import { useUser } from '@/lib/hooks/use-auth';
import { useMyStudentsInTournament, type StudentInTournament } from '@/lib/hooks/use-teacher';
import { PageSpinner } from '@/components/ui/spinner';
import { EmptyState } from '@/components/ui/empty-state';
import { resultBadgeColor, resultLabel } from '@/lib/utils/chess';
import { localizedTitle } from '@/lib/utils/player-title';
import type { GameResult } from '@/types/database';

const NO_GROUP = 'Sem grupo';

/**
 * "Meus alunos neste torneio" (perfil de professor, etapa 4): alunos dos grupos do professor
 * que jogam o torneio, separados por grupo, com colocação, pontos e a última rodada publicada.
 * Aluno em dois grupos aparece nos dois.
 */
export function MyStudentsView({ slug, tournamentId, live }: { slug: string; tournamentId: string; live: boolean }) {
  const { user, loading: loadingUser } = useUser();
  const { data, isLoading, isTeacher, error } = useMyStudentsInTournament(tournamentId, { live });

  if (loadingUser || (isTeacher && isLoading)) return <PageSpinner />;
  if (!user || !isTeacher) {
    return (
      <EmptyState
        icon="🎓"
        title="Área do professor"
        description="Ative a Área do professor para acompanhar seus alunos nos torneios."
        action={<Link href="/grupos" className="text-sm font-semibold text-brand-600 hover:underline dark:text-brand-400">Ir para a Área do professor</Link>}
      />
    );
  }
  if (error) {
    return <p className="text-sm text-red-600 dark:text-red-400">Não foi possível carregar seus alunos. Tente de novo.</p>;
  }
  if (data?.planRequired) {
    return (
      <div className="card p-5 text-center">
        <p className="font-semibold text-gray-900 dark:text-gray-100">Visão dos alunos no torneio</p>
        <p className="mt-1 text-sm text-gray-600 dark:text-gray-400">Recurso do plano Professor: mesa, adversário, pontos e colocação de cada aluno.</p>
        <Link href="/planos" className="mt-3 inline-flex min-h-11 items-center rounded-lg bg-brand-600 px-4 py-2 text-sm font-semibold text-white hover:bg-brand-700 dark:bg-brand-500 dark:hover:bg-brand-600">
          Conhecer o plano Professor
        </Link>
      </div>
    );
  }

  const students = data?.students ?? [];
  if (!students.length) {
    return (
      <EmptyState
        icon="🎓"
        title="Nenhum aluno seu neste torneio"
        description="Os alunos aparecem aqui pelo cadastro do enxadrista. Confira em Área do professor se a ficha do aluno tem ID CBX/FIDE ou já teve inscrição aprovada."
      />
    );
  }

  const byGroup = new Map<string, StudentInTournament[]>();
  for (const s of students) {
    const names = s.group_names?.length ? s.group_names : [NO_GROUP];
    for (const g of names) byGroup.set(g, [...(byGroup.get(g) ?? []), s]);
  }
  const groups = [...byGroup.entries()].sort(([a], [b]) => (a === NO_GROUP ? 1 : b === NO_GROUP ? -1 : a.localeCompare(b)));

  return (
    <div className="space-y-4">
      <p className="text-sm text-gray-500 dark:text-gray-400">
        {students.length} aluno{students.length !== 1 ? 's' : ''} seu{students.length !== 1 ? 's' : ''} neste torneio.
        {live && ' Atualiza a cada minuto.'}
      </p>
      {groups.map(([name, rows]) => (
        <section key={name} className="card">
          <h2 className="border-b border-gray-100 px-4 py-3 font-semibold text-gray-900 dark:border-gray-800 dark:text-gray-100">
            {name} <span className="text-sm font-normal text-gray-500 dark:text-gray-400">· {rows.length}</span>
          </h2>
          <ul className="divide-y divide-gray-100 dark:divide-gray-800">
            {rows.map((s) => <StudentRow key={s.tp_id} s={s} slug={slug} />)}
          </ul>
        </section>
      ))}
    </div>
  );
}

function StudentRow({ s, slug }: { s: StudentInTournament; slug: string }) {
  const locale = useLocale();
  const forWhite = s.color === 'white';
  const result = s.result as GameResult | null;
  return (
    <li className="px-4 py-3">
      <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
        <Link href={`/torneios/${slug}/jogadores/${s.tp_id}`} className="font-medium text-gray-900 hover:underline dark:text-gray-100">
          {s.title ? `${localizedTitle(s.title, locale)} ` : ''}{s.full_name}
        </Link>
        <span className="text-sm text-gray-600 dark:text-gray-300">
          {s.rank != null && <><strong>{s.rank}º</strong>{s.pairing_group_name ? ` em ${s.pairing_group_name}` : ''} · </>}
          {Number(s.points ?? 0).toLocaleString('pt-BR')} pt{Number(s.points ?? 0) === 1 ? '' : 's'}
        </span>
      </div>
      {s.round_number != null ? (
        <p className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-gray-600 dark:text-gray-400">
          <Link href={`/torneios/${slug}/rodadas/${s.round_number}${s.pairing_group_id ? `?group=${s.pairing_group_id}` : ''}`} className="hover:underline">
            Rodada {s.round_number}
          </Link>
          {s.is_bye ? (
            <span>· sem adversário (bye)</span>
          ) : (
            <>
              <span>· Mesa {s.board_number}</span>
              <span>· {forWhite ? 'Brancas' : 'Pretas'}</span>
              <span>· vs {s.opponent_name ?? '—'}{s.opponent_rating ? ` (${s.opponent_rating})` : ''}</span>
            </>
          )}
          {result && (
            <span className={`rounded-full px-2 py-0.5 text-xs font-medium ${resultBadgeColor(result, forWhite || !!s.is_bye)}`}>
              {resultLabel(result, forWhite || !!s.is_bye)}
            </span>
          )}
        </p>
      ) : (
        <p className="mt-1 text-sm text-gray-500 dark:text-gray-400">Ainda sem rodada publicada.</p>
      )}
    </li>
  );
}
