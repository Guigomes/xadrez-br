import type { Metadata } from 'next';
import { Link } from '@/i18n/navigation';
import { createClient } from '@/lib/supabase/server';
import { getSessionProfile, getSessionUser } from '@/lib/data/session';
import { PlayerAreaTabs } from '@/components/player-hub/player-area-tabs';
import { GroupDialogButton } from '@/components/groups/group-actions';
import { TeacherTermsNotice, TeacherToggle } from '@/components/groups/teacher-actions';
import { GROUP_KIND_LABEL, type GroupKind } from '@/lib/groups/overview';
import { buildGroupTree, type GroupNode } from '@/lib/groups/hierarchy';
import { BILLING_UI_VISIBLE } from '@/lib/billing/visibility';

export const metadata: Metadata = {
  title: 'Área do professor',
  description: 'Organize escolas, turmas e alunos particulares e acompanhe todos num só painel: ranking interno, atividade e partidas para revisar.',
};

type GroupRow = GroupNode & { created_at: string; player_group_members: { count: number }[] };

/**
 * Área do professor (docs/plano-perfil-professor.md). Tudo é grupo: Escola (reúne turmas),
 * Turma (solta ou dentro de uma escola) e Particulares. O aluno é uma ficha da conta ou um
 * enxadrista do cadastro; pode estar em vários grupos e com outros professores.
 */
export default async function GruposPage() {
  const [user, sessionProfile] = await Promise.all([getSessionUser(), getSessionProfile()]);
  if (!user) {
    return (
      <div className="container-app max-w-3xl py-8 space-y-4">
        <h1 className="text-2xl font-bold text-gray-900 dark:text-gray-100">Área do professor</h1>
        <p className="text-gray-600 dark:text-gray-400">
          Para professores, escolas e clubes: junte seus alunos num painel com ranking interno, atividade recente,
          partidas com lances para revisar e anotações privadas.
        </p>
        <Link href="/entrar?next=/grupos" className="inline-block text-sm font-medium text-brand-600 dark:text-brand-400 underline">Entrar para criar um grupo</Link>
      </div>
    );
  }

  if (!sessionProfile?.is_teacher) {
    return (
      <div className="container-app max-w-3xl space-y-4 py-8">
        <PlayerAreaTabs />
        <h1 className="text-2xl font-bold text-gray-900 dark:text-gray-100">Área do professor</h1>
        <TeacherToggle isTeacher={false} />
      </div>
    );
  }

  const supabase = await createClient();
  const [{ data }, { data: limit }, { count: studentCount }, { data: profile }] = await Promise.all([
    supabase.from('player_groups').select('id, name, kind, parent_id, city, state, created_at, player_group_members(count)').order('created_at'),
    supabase.rpc('my_teacher_students_limit'),
    supabase.from('account_players').select('id', { count: 'exact', head: true }).eq('user_id', user.id).eq('relation', 'student'),
    supabase.from('user_profiles').select('teacher_terms_accepted_at').eq('id', user.id).maybeSingle(),
  ]);
  const groups = ((data ?? []) as unknown as GroupRow[]).map((g) => ({ ...g, members: g.player_group_members?.[0]?.count ?? 0 }));
  const tree = buildGroupTree(groups);
  const schools = tree.schools.map((s) => ({ id: s.school.id, name: s.school.name }));
  const studentsLabel = (n: number) => `${n} aluno${n === 1 ? '' : 's'}`;

  return (
    <div className="container-app max-w-3xl py-8 space-y-8">
      <PlayerAreaTabs />
      <header className="space-y-3">
        <h1 className="text-2xl font-bold text-gray-900 dark:text-gray-100">Área do professor</h1>
        <p className="text-gray-600 dark:text-gray-400">
          Organize seus alunos em turmas, dentro de escolas ou soltas, e em particulares. O mesmo aluno pode estar em
          vários grupos.
          {' '}{studentCount ? <>Você tem <strong>{studentCount}</strong> aluno(s) cadastrado(s).</> : null}
          {BILLING_UI_VISIBLE && typeof limit === 'number' && (
            <> O plano gratuito permite acompanhar até <strong>{limit}</strong> aluno(s) somando os grupos.{' '}
              <Link href="/planos" className="font-medium text-brand-600 underline dark:text-brand-400">Conhecer o plano Professor</Link>
            </>
          )}
        </p>
        <div className="flex flex-wrap gap-2">
          <GroupDialogButton label="Novo grupo" schools={schools} />
          <Link href="/grupos/alunos" className="inline-flex min-h-11 items-center gap-2 rounded-lg border border-gray-300 bg-white px-3 text-sm font-medium text-gray-700 hover:bg-gray-50 dark:border-gray-700 dark:bg-gray-900 dark:text-gray-300 dark:hover:bg-gray-800">
            Meus alunos
          </Link>
        </div>
      </header>

      {profile && !profile.teacher_terms_accepted_at && <TeacherTermsNotice />}

      {groups.length === 0 ? (
        <div className="card p-5 text-sm text-gray-600 dark:text-gray-400">
          <p className="font-medium text-gray-900 dark:text-gray-100">Você ainda não tem grupos.</p>
          <p className="mt-1">Dá aula numa escola? Crie a <strong>escola</strong> e, dentro dela, as <strong>turmas</strong>. Alunos de aula particular ficam num grupo <strong>Particulares</strong>.</p>
        </div>
      ) : (
        <div className="space-y-6">
          {tree.schools.map(({ school, classes }) => (
            <section key={school.id} className="card p-4 sm:p-5">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <Link href={`/grupos/${school.id}`} className="group">
                  <span className="text-xs font-medium uppercase tracking-wide text-gray-500 dark:text-gray-400">Escola</span>
                  <h2 className="text-lg font-semibold text-gray-900 group-hover:underline dark:text-gray-100">{school.name}</h2>
                  {(school.city || school.state) && <p className="text-sm text-gray-500 dark:text-gray-400">{[school.city, school.state].filter(Boolean).join('/')}</p>}
                </Link>
                <GroupDialogButton label="Nova turma" variant="secondary" schools={schools} lockKind
                  group={{ name: '', kind: 'club', parent_id: school.id, city: null, state: null }} />
              </div>
              {classes.length === 0 ? (
                <p className="mt-3 text-sm text-gray-500 dark:text-gray-400">Nenhuma turma ainda.</p>
              ) : (
                <ul className="mt-3 divide-y divide-gray-100 rounded-lg border border-gray-200 dark:divide-gray-800 dark:border-gray-800">
                  {classes.map((g) => (
                    <li key={g.id}>
                      <Link href={`/grupos/${g.id}`} className="flex min-h-11 items-center justify-between gap-2 px-3 py-2 hover:bg-gray-50 dark:hover:bg-gray-900">
                        <span className="font-medium text-gray-900 dark:text-gray-100">{g.name}</span>
                        <span className="text-sm text-gray-500 dark:text-gray-400">{studentsLabel(g.members)}</span>
                      </Link>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          ))}

          {tree.loose.length > 0 && (
            <section>
              {tree.schools.length > 0 && <h2 className="mb-2 text-sm font-semibold text-gray-700 dark:text-gray-300">Turmas sem escola e particulares</h2>}
              <ul className="space-y-2">
                {tree.loose.map((g) => (
                  <li key={g.id}>
                    <Link href={`/grupos/${g.id}`} className="card flex min-h-11 items-center justify-between gap-2 p-4 hover:bg-gray-50 dark:hover:bg-gray-900">
                      <span className="font-medium text-gray-900 dark:text-gray-100">{g.name}</span>
                      <span className="text-sm text-gray-500 dark:text-gray-400">{GROUP_KIND_LABEL[g.kind as GroupKind]} · {studentsLabel(g.members)}</span>
                    </Link>
                  </li>
                ))}
              </ul>
            </section>
          )}
        </div>
      )}
    </div>
  );
}
