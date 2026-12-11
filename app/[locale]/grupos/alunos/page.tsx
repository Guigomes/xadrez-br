import type { Metadata } from 'next';
import { Link } from '@/i18n/navigation';
import { createClient } from '@/lib/supabase/server';
import { getSessionUser, redirectToLogin } from '@/lib/data/session';
import { PlayerAreaTabs } from '@/components/player-hub/player-area-tabs';
import { StudentsManager } from '@/components/groups/students-manager';
import { ACCOUNT_PLAYER_COLUMNS, type AccountPlayer } from '@/lib/account-players';
import { memberGroupOptions, type GroupNode } from '@/lib/groups/hierarchy';
import { buildStudentList, type StudentMemberRow, type StudentPlayerInfo } from '@/lib/teacher/student-list';

export const metadata: Metadata = { title: 'Meus alunos' };

/** Todos os alunos da área do professor, com os grupos de cada um, para editar e organizar. */
export default async function MyStudentsPage() {
  const user = await getSessionUser();
  if (!user) return redirectToLogin('/grupos/alunos');

  const supabase = await createClient();
  const [{ data: fichaRows }, { data: memberRows }, { data: groupRows }] = await Promise.all([
    supabase.from('account_players').select(ACCOUNT_PLAYER_COLUMNS).eq('user_id', user.id),
    // RLS (player_group_members_own): só membros dos grupos desta conta.
    supabase.from('player_group_members').select('id, group_id, account_player_id, player_id'),
    supabase.from('player_groups').select('id, name, kind, parent_id').order('name'),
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
  const groups = memberGroupOptions((groupRows ?? []) as GroupNode[]).map((g) => ({ id: g.id, name: g.label }));
  const students = buildStudentList({ fichas, members, players: (playerRows ?? []) as StudentPlayerInfo[], groups });

  return (
    <div className="container-app max-w-3xl py-8 space-y-6">
      <PlayerAreaTabs />
      <header>
        <Link href="/grupos" className="text-sm font-medium text-brand-600 hover:underline dark:text-brand-400">← Área do professor</Link>
        <h1 className="mt-2 text-2xl font-bold text-gray-900 dark:text-gray-100">Meus alunos</h1>
        <p className="mt-2 text-gray-600 dark:text-gray-400">
          Todos os seus alunos, com os grupos de cada um. Cadastre, edite, inclua em outro grupo ou tire de um grupo.
        </p>
      </header>
      {groups.length === 0 ? (
        <p className="text-sm text-gray-500 dark:text-gray-400">
          Você ainda não criou nenhuma turma. <Link href="/grupos" className="font-medium text-brand-600 underline dark:text-brand-400">Criar um grupo</Link> e cadastrar os alunos nele.
        </p>
      ) : (
        <StudentsManager students={students} groups={groups} />
      )}
    </div>
  );
}
