import type { Metadata } from 'next';
import { Link } from '@/i18n/navigation';
import { createClient } from '@/lib/supabase/server';
import { getSessionProfile, getSessionUser, redirectToLogin } from '@/lib/data/session';
import { PlayerAreaTabs } from '@/components/player-hub/player-area-tabs';
import { NewStudentButton, StudentsManager } from '@/components/groups/students-manager';
import { AccountAreaHeader } from '@/components/player-hub/account-area-header';
import { ACCOUNT_PLAYER_COLUMNS, type AccountPlayer } from '@/lib/account-players';
import { memberGroupOptions, type GroupNode } from '@/lib/groups/hierarchy';
import { buildStudentList, type StudentMemberRow, type StudentPlayerInfo } from '@/lib/teacher/student-list';

export const metadata: Metadata = { title: 'Meus alunos' };

/** Todos os alunos da área do professor, com os grupos de cada um, para editar e organizar. */
export default async function MyStudentsPage() {
  const user = await getSessionUser();
  if (!user) return redirectToLogin('/grupos/alunos');

  const supabase = await createClient();
  const [{ data: fichaRows }, { data: memberRows }, { data: groupRows }, profile] = await Promise.all([
    supabase.from('account_players').select(ACCOUNT_PLAYER_COLUMNS).eq('user_id', user.id),
    // RLS (player_group_members_own): só membros dos grupos desta conta.
    supabase.from('player_group_members').select('id, group_id, account_player_id, player_id'),
    supabase.from('player_groups').select('id, name, kind, parent_id').order('name'),
    getSessionProfile(),
  ]);
  const members = (memberRows ?? []) as StudentMemberRow[];
  const fichas = (fichaRows ?? []) as AccountPlayer[];
  const playerIds = [...new Set([
    ...members.map((m) => m.player_id),
    ...fichas.map((f) => f.player_id),
  ].filter((id): id is string => !!id))];
  const { data: playerRows } = playerIds.length
    ? await supabase.from('players').select('id, full_name, birth_year, state, cbx_id').in('id', playerIds)
    : { data: [] };
  // Escola não recebe aluno direto: as opções são turmas e particulares, com "Escola › Turma".
  const groupNodes = (groupRows ?? []) as GroupNode[];
  const groups = memberGroupOptions(groupNodes).map((g) => ({ id: g.id, name: g.label }));
  const schools = groupNodes.filter(({ kind }) => kind === 'school').map(({ id, name }) => ({ id, name }));
  const students = buildStudentList({ fichas, members, players: (playerRows ?? []) as StudentPlayerInfo[], groups });

  return (
    <div className="container-app max-w-3xl space-y-5 py-6 sm:py-8">
      <PlayerAreaTabs />
      <Link href="/grupos" className="inline-flex min-h-11 items-center text-sm font-medium text-brand-600 hover:underline dark:text-brand-400">← Área do professor</Link>
      <AccountAreaHeader
        title="Meus alunos"
        description="Todos os seus alunos e os grupos de cada um. Cadastre, edite ou mude de grupo por aqui."
        pose="classificacao"
      >
        {groups.length > 0 && <NewStudentButton groups={groups} />}
      </AccountAreaHeader>
      <StudentsManager students={students} groups={groups} schools={schools} isTeacher={profile?.is_teacher === true} />
    </div>
  );
}
