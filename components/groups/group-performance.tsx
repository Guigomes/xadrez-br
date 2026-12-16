import { Link } from '@/i18n/navigation';
import { memberPct } from '@/lib/groups/overview';
import { numberLabel } from '@/lib/player-history/types';
import type { Database } from '@/types/database.generated';

type PerformanceRow = Database['public']['Functions']['get_group_performance']['Returns'][number];
type Student = Omit<PerformanceRow, 'player_id'> & { player_id: string | null };
type PodiumRow = Database['public']['Functions']['get_group_podium_counts']['Returns'][number];

const metrics = [
  ['tournaments', 'Torneios'],
  ['games', 'Partidas'],
  ['rate', 'Aproveitamento'],
  ['wins', 'Vitórias'],
  ['draws', 'Empates'],
  ['losses', 'Derrotas'],
  ['podiums', 'Pódios'],
] as const;

function StudentName({ student }: { student: Student }) {
  return student.player_id ? (
    <Link href={`/jogadores/${student.player_id}`} className="inline-flex min-h-11 items-center gap-1.5 font-semibold text-brand-700 hover:underline dark:text-brand-300">
      <span className="break-words [overflow-wrap:anywhere]">{student.full_name}</span><span aria-hidden="true">→</span>
    </Link>
  ) : (
    <span className="font-semibold text-gray-900 [overflow-wrap:anywhere] dark:text-gray-100">{student.full_name}</span>
  );
}

export function GroupPerformance({ rows, podiums }: { rows: Student[]; podiums: PodiumRow[] | null }) {
  const podiumCounts = new Map(podiums?.map((entry) => [entry.player_id, entry.podiums]));
  const students = rows.map((student) => {
    const pct = memberPct({ games: student.games, points: student.wins + student.draws / 2 });
    return {
      ...student,
      rate: pct === null ? '—' : `${numberLabel(pct)}%`,
      podiums: podiums && student.player_id ? podiumCounts.get(student.player_id) ?? 0 : '—',
    };
  });

  return (
    <>
      <ul aria-label="Desempenho por aluno" className="space-y-3 md:hidden">
        {students.map((student) => (
          <li key={student.member_id} className="rounded-xl border border-gray-200 px-3 pb-3 pt-2 dark:border-gray-800">
            <h3 className="mb-2 text-sm"><StudentName student={student} /></h3>
            <dl className="grid grid-cols-[1fr_1fr_1.3fr] gap-x-1 gap-y-3 rounded-lg bg-gray-50 px-2 py-3 text-center dark:bg-gray-900">
              {metrics.map(([key, label]) => (
                <div key={key} className={key === 'podiums'
                  ? 'col-span-3 flex items-center justify-center gap-2 border-t border-gray-200 pt-2 dark:border-gray-800'
                  : 'flex min-w-0 flex-col-reverse'}>
                  <dt className="text-xs leading-tight text-gray-600 [overflow-wrap:anywhere] dark:text-gray-400">{label}</dt>
                  <dd className={`text-base font-semibold tabular-nums ${key === 'rate' ? 'text-brand-700 dark:text-brand-300' : 'text-gray-900 dark:text-gray-100'}`}>
                    {student[key]}
                  </dd>
                </div>
              ))}
            </dl>
          </li>
        ))}
      </ul>
      <div className="hidden rounded-xl border border-gray-200 md:block dark:border-gray-800">
        <table className="w-full text-sm">
          <caption className="sr-only">Desempenho por aluno</caption>
          <thead className="bg-gray-50 text-xs text-gray-600 dark:bg-gray-900 dark:text-gray-400">
            <tr>
              <th scope="col" className="rounded-tl-xl px-3 py-2 text-left font-medium">Aluno</th>
              {metrics.map(([key, label]) => <th key={key} scope="col" className="px-2 py-2 text-right font-medium last:rounded-tr-xl last:pr-3">{label}</th>)}
            </tr>
          </thead>
          <tbody className="divide-y divide-gray-100 dark:divide-gray-800">
            {students.map((student) => (
              <tr key={student.member_id}>
                <th scope="row" className="px-3 py-1 text-left font-medium"><StudentName student={student} /></th>
                {metrics.map(([key]) => (
                  <td key={key} className={`px-2 py-2 text-right tabular-nums last:pr-3 ${key === 'rate' ? 'font-semibold text-brand-700 dark:text-brand-300' : ''}`}>
                    {student[key]}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="text-xs text-gray-500 dark:text-gray-400">
        Entram apenas partidas jogadas em torneios que começaram no período. Folgas e W.O. não contam.
        Pódios são os três primeiros lugares registrados em torneios já encerrados no mesmo recorte.
      </p>
    </>
  );
}
