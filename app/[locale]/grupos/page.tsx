import type { Metadata } from 'next';
import { Link } from '@/i18n/navigation';
import { createClient } from '@/lib/supabase/server';
import { getSessionUser } from '@/lib/data/session';
import { PlayerAreaTabs } from '@/components/player-hub/player-area-tabs';
import { CreateGroupForm } from '@/components/groups/group-actions';
import { SchoolsManager, TeacherTermsNotice, type TeacherSchool } from '@/components/groups/teacher-actions';
import { GROUP_KIND_LABEL, type GroupKind } from '@/lib/groups/overview';

export const metadata: Metadata = {
  title: 'Área do professor',
  description: 'Organize escolas, turmas e alunos particulares e acompanhe todos num só painel: ranking interno, atividade e partidas para revisar.',
};

type GroupRow = { id: string; name: string; kind: GroupKind; school_id: string | null; created_at: string; player_group_members: { count: number }[] };

/**
 * Área do professor (docs/plano-perfil-professor.md): escolas, grupos (escola, turma ou
 * particulares) e alunos. O aluno é uma ficha da conta ou um enxadrista do cadastro; pode
 * estar em vários grupos e com outros professores.
 */
export default async function GruposPage() {
  const user = await getSessionUser();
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

  const supabase = await createClient();
  const [{ data }, { data: schoolRows }, { data: limit }, { count: studentCount }, { data: profile }] = await Promise.all([
    supabase.from('player_groups').select('id, name, kind, school_id, created_at, player_group_members(count)').order('created_at'),
    supabase.from('teacher_schools').select('id, name, city, state, archived_at').order('name'),
    supabase.rpc('my_teacher_students_limit'),
    supabase.from('account_players').select('id', { count: 'exact', head: true }).eq('user_id', user.id).eq('relation', 'student'),
    supabase.from('user_profiles').select('is_teacher, teacher_terms_accepted_at').eq('id', user.id).maybeSingle(),
  ]);
  const groups = (data ?? []) as unknown as GroupRow[];
  const schools = (schoolRows ?? []) as TeacherSchool[];
  const activeSchools = schools.filter((s) => !s.archived_at);
  const schoolName = new Map(schools.map((s) => [s.id, s.name]));
  const sections = [
    ...activeSchools.map((s) => ({ key: s.id, title: s.name, items: groups.filter((g) => g.school_id === s.id) })),
    { key: 'none', title: activeSchools.length ? 'Sem escola' : '', items: groups.filter((g) => !g.school_id || !activeSchools.some((s) => s.id === g.school_id)) },
  ].filter((s) => s.items.length);

  return (
    <div className="container-app max-w-3xl py-8 space-y-8">
      <PlayerAreaTabs />
      <header>
        <h1 className="text-2xl font-bold text-gray-900 dark:text-gray-100">Área do professor</h1>
        <p className="mt-2 text-gray-600 dark:text-gray-400">
          Organize seus alunos por escola, turma ou particulares e acompanhe todos de uma vez. O mesmo aluno pode estar em
          vários grupos.
          {' '}{studentCount ? <>Você tem <strong>{studentCount}</strong> aluno(s) cadastrado(s).</> : null}
          {typeof limit === 'number' && (
            <> O plano gratuito permite acompanhar até <strong>{limit}</strong> aluno(s) somando os grupos.{' '}
              <Link href="/planos" className="font-medium text-brand-600 underline dark:text-brand-400">Conhecer o plano Professor</Link>
            </>
          )}
        </p>
      </header>

      {profile?.is_teacher && !profile.teacher_terms_accepted_at && <TeacherTermsNotice />}

      {groups.length > 0 && (
        <Link href="/grupos/alunos" className="flex items-center justify-between gap-3 rounded-xl border border-gray-200 p-5 hover:bg-gray-50 dark:border-gray-800 dark:hover:bg-gray-900">
          <span>
            <span className="block text-lg font-semibold text-gray-900 dark:text-gray-100">Meus alunos</span>
            <span className="block text-sm text-gray-500 dark:text-gray-400">Todos os alunos, com os grupos de cada um: editar, incluir e tirar de grupo.</span>
          </span>
          <span aria-hidden="true" className="text-brand-600 dark:text-brand-400">→</span>
        </Link>
      )}

      <section className="rounded-xl border border-gray-200 dark:border-gray-800 p-5">
        <h2 className="mb-3 text-lg font-semibold text-gray-900 dark:text-gray-100">Escolas</h2>
        <SchoolsManager schools={schools} />
      </section>

      <section className="rounded-xl border border-gray-200 dark:border-gray-800 p-5">
        <h2 className="mb-3 text-lg font-semibold text-gray-900 dark:text-gray-100">Novo grupo</h2>
        <CreateGroupForm schools={activeSchools.map((s) => ({ id: s.id, name: s.name }))} />
      </section>

      <section className="space-y-4">
        <h2 className="text-lg font-semibold text-gray-900 dark:text-gray-100">Meus grupos</h2>
        {groups.length === 0 ? (
          <p className="text-sm text-gray-500 dark:text-gray-400">Você ainda não criou nenhum grupo.</p>
        ) : sections.map((section) => (
          <div key={section.key}>
            {section.title && <h3 className="mb-2 text-sm font-semibold text-gray-700 dark:text-gray-300">{section.title}</h3>}
            <ul className="space-y-2">
              {section.items.map((g) => (
                <li key={g.id}>
                  <Link href={`/grupos/${g.id}`} className="flex items-center justify-between gap-2 rounded-xl border border-gray-200 dark:border-gray-800 p-4 hover:bg-gray-50 dark:hover:bg-gray-900">
                    <span className="font-medium text-gray-900 dark:text-gray-100">{g.name}</span>
                    <span className="text-sm text-gray-500 dark:text-gray-400">
                      {GROUP_KIND_LABEL[g.kind]}{g.school_id && !activeSchools.some((s) => s.id === g.school_id) && schoolName.get(g.school_id) ? ` · ${schoolName.get(g.school_id)}` : ''}
                      {' '}· {g.player_group_members?.[0]?.count ?? 0} aluno(s)
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          </div>
        ))}
      </section>
    </div>
  );
}
