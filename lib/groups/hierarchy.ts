import type { GroupKind } from '@/lib/groups/overview';

/**
 * Área do professor: uma entidade só, o grupo (migration 20261211150000).
 * - Escola (`school`): tem cidade/UF e reúne turmas; não tem aluno direto.
 * - Turma (`club`): solta ou dentro de uma escola (`parent_id`).
 * - Particulares (`coach`): sempre solto.
 * Um nível só: escola contém turmas, nada mais fica dentro de outro grupo.
 */
export interface GroupNode {
  id: string;
  name: string;
  kind: GroupKind;
  parent_id: string | null;
  city?: string | null;
  state?: string | null;
  members?: number;
}

export interface SchoolBranch<G extends GroupNode> { school: G; classes: G[] }

const byName = (a: { name: string }, b: { name: string }) => a.name.localeCompare(b.name, 'pt-BR', { sensitivity: 'base' });

/** Escolas (com as turmas dentro) e grupos soltos, em ordem alfabética. */
export function buildGroupTree<G extends GroupNode>(groups: G[]): { schools: SchoolBranch<G>[]; loose: G[] } {
  const schools = groups.filter((g) => g.kind === 'school').sort(byName);
  const schoolIds = new Set(schools.map((s) => s.id));
  return {
    schools: schools.map((school) => ({ school, classes: groups.filter((g) => g.parent_id === school.id).sort(byName) })),
    loose: groups.filter((g) => g.kind !== 'school' && !(g.parent_id && schoolIds.has(g.parent_id))).sort(byName),
  };
}

/** Grupos que recebem aluno (turmas e particulares), com o nome da escola na frente. */
export function memberGroupOptions(groups: GroupNode[]): { id: string; label: string }[] {
  const schoolName = new Map(groups.filter((g) => g.kind === 'school').map((g) => [g.id, g.name]));
  return groups
    .filter((g) => g.kind !== 'school')
    .map((g) => ({ id: g.id, label: groupLabel(g, schoolName) }))
    .sort((a, b) => a.label.localeCompare(b.label, 'pt-BR', { sensitivity: 'base' }));
}

/** "Escola › Turma" para turma dentro de escola; só o nome nos demais. */
export function groupLabel(group: Pick<GroupNode, 'name' | 'parent_id'>, schoolName: Map<string, string>): string {
  const school = group.parent_id ? schoolName.get(group.parent_id) : null;
  return school ? `${school} › ${group.name}` : group.name;
}

/** Mensagem da tela para os erros de hierarquia do banco (gatilhos guard_player_group/check_group_member). */
export function groupErrorMessage(message: string | undefined): string | null {
  if (!message) return null;
  if (message.includes('SCHOOL_HAS_CLASSES')) return 'Tire as turmas desta escola antes de mudar o tipo.';
  if (message.includes('SCHOOL_HAS_NO_MEMBERS')) return 'Escola não tem aluno direto: inclua os alunos numa turma da escola.';
  if (message.includes('GROUP_PARENT_INVALID')) return 'Só uma turma pode ficar dentro de uma escola.';
  return null;
}
