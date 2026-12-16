import type { Metadata } from 'next';
import { Link } from '@/i18n/navigation';
import { createClient } from '@/lib/supabase/server';
import { getSessionProfile, getSessionUser } from '@/lib/data/session';
import { PlayerAreaTabs } from '@/components/player-hub/player-area-tabs';
import { AccountAreaHeader } from '@/components/player-hub/account-area-header';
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

const groupOptions = [
  { title: 'Escola', description: 'Reúna as turmas da escola onde você dá aula.' },
  { title: 'Turma', description: 'Junte os alunos que aprendem juntos.' },
  { title: 'Particulares', description: 'Reúna quem faz aulas particulares com você.' },
];

function GroupLink({ id, name, details, standalone = false }: {
  id: string;
  name: string;
  details: string;
  standalone?: boolean;
}) {
  return (
    <Link
      href={`/grupos/${id}`}
      className={`flex min-h-11 items-center justify-between gap-3 rounded-lg transition-colors hover:bg-brand-50 focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-brand-600 active:bg-brand-100 dark:hover:bg-brand-950 dark:focus-visible:outline-brand-400 dark:active:bg-brand-900 ${standalone ? 'card p-4' : 'px-3 py-2'}`}
    >
      <span className="min-w-0 break-words">
        <span className="block font-medium text-gray-900 dark:text-gray-100">{name}</span>
        <span className="block text-sm text-gray-600 dark:text-gray-400">{details}</span>
      </span>
      <span className="inline-flex shrink-0 items-center gap-1 rounded-md bg-brand-50 px-2 py-1 text-sm font-semibold text-brand-800 dark:bg-brand-950 dark:text-brand-300">
        Abrir
        <svg aria-hidden="true" viewBox="0 0 20 20" fill="none" className="size-4">
          <path d="m8 5 5 5-5 5" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      </span>
    </Link>
  );
}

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
        <AccountAreaHeader
          title="Área do professor"
          pose="classificacao"
          description="Dá aula de xadrez? Entre pra organizar suas turmas e acompanhar as partidas dos seus alunos."
        >
          <Link href="/entrar?next=/grupos" className="inline-flex min-h-11 items-center rounded-lg bg-brand-600 px-3 text-sm font-semibold text-white hover:bg-brand-700">Entrar para criar um grupo</Link>
        </AccountAreaHeader>
      </div>
    );
  }

  if (!sessionProfile?.is_teacher) {
    return (
      <div className="container-app max-w-3xl space-y-4 py-8">
        <PlayerAreaTabs />
        <AccountAreaHeader title="Área do professor" pose="classificacao" description="Organize suas turmas e acompanhe a evolução dos seus alunos." />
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
    <div className="container-app max-w-3xl space-y-5 py-6 sm:py-8">
      <PlayerAreaTabs />
      <AccountAreaHeader
        title="Área do professor"
        pose="classificacao"
        description={
          <>
            {studentCount ? <>{groups.length ? 'Abra uma turma pra acompanhar seus alunos.' : 'Crie um grupo quando quiser reunir seus alunos.'} Você já cadastrou <strong>{studentCount}</strong> {studentCount === 1 ? 'aluno' : 'alunos'}.</> : 'Pode começar criando uma turma ou cadastrando um aluno.'}
            {BILLING_UI_VISIBLE && typeof limit === 'number' && (
              <> O plano gratuito permite acompanhar até <strong>{limit}</strong> aluno(s) somando os grupos.{' '}
                <Link href="/planos" className="font-medium text-brand-600 underline dark:text-brand-400">Conhecer o plano Professor</Link>
              </>
            )}
          </>
        }
      >
        <GroupDialogButton label="Novo grupo" schools={schools} />
        <Link href="/grupos/alunos" className="inline-flex min-h-11 items-center gap-2 rounded-lg border border-brand-200 bg-white px-3 text-sm font-medium text-brand-800 hover:bg-brand-50 dark:border-brand-800 dark:bg-gray-900 dark:text-brand-300 dark:hover:bg-gray-800">
          Meus alunos
        </Link>
      </AccountAreaHeader>

      {profile && !profile.teacher_terms_accepted_at && <TeacherTermsNotice />}

      {groups.length === 0 ? (
        <section className="card border-l-4 border-l-brand-500 p-4 shadow-sm sm:p-5 dark:border-l-brand-500" aria-labelledby="first-group">
          <h2 id="first-group" className="font-semibold text-gray-900 dark:text-gray-100">Como você quer reunir seus alunos?</h2>
          <p className="mt-1 text-sm text-gray-600 dark:text-gray-400">Use “Novo grupo” e escolha a opção que faz mais sentido pra você.</p>
          <dl className="mt-4 grid gap-2 sm:grid-cols-3">
            {groupOptions.map(({ title, description }) => (
              <div key={title} className="rounded-lg bg-gray-50 px-3 py-2 dark:bg-gray-800/70">
                <dt className="text-sm font-semibold text-brand-800 dark:text-brand-300">{title}</dt>
                <dd className="text-sm text-gray-600 dark:text-gray-400">{description}</dd>
              </div>
            ))}
          </dl>
        </section>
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
                      <GroupLink id={g.id} name={g.name} details={studentsLabel(g.members)} />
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
                    <GroupLink id={g.id} name={g.name} details={`${GROUP_KIND_LABEL[g.kind as GroupKind]} · ${studentsLabel(g.members)}`} standalone />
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
