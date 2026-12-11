import { describe, expect, it } from 'vitest';
import { buildGroupTree, groupErrorMessage, memberGroupOptions, type GroupNode } from '@/lib/groups/hierarchy';

const g = (id: string, name: string, kind: GroupNode['kind'], parent_id: string | null = null): GroupNode => ({ id, name, kind, parent_id });

describe('hierarquia de grupos do professor', () => {
  const groups = [
    g('p', 'Particulares', 'coach'),
    g('e1', 'Escola Sol', 'school'),
    g('t2', 'Turma B', 'club', 'e1'),
    g('t1', 'Turma A', 'club', 'e1'),
    g('ts', 'Turma de sábado', 'club'),
    g('e2', 'Colégio Lua', 'school'),
  ];

  it('agrupa turmas dentro da escola e deixa o resto solto', () => {
    const tree = buildGroupTree(groups);
    expect(tree.schools.map((s) => [s.school.name, s.classes.map((c) => c.name)])).toEqual([
      ['Colégio Lua', []],
      ['Escola Sol', ['Turma A', 'Turma B']],
    ]);
    expect(tree.loose.map((x) => x.name)).toEqual(['Particulares', 'Turma de sábado']);
  });

  it('turma com escola que não existe mais aparece solta', () => {
    const tree = buildGroupTree([g('t', 'Turma órfã', 'club', 'sumiu')]);
    expect(tree.loose.map((x) => x.name)).toEqual(['Turma órfã']);
  });

  it('opções de grupo para aluno não incluem escola e mostram a escola da turma', () => {
    expect(memberGroupOptions(groups).map((o) => o.label)).toEqual([
      'Escola Sol › Turma A', 'Escola Sol › Turma B', 'Particulares', 'Turma de sábado',
    ]);
  });

  it('traduz os erros do banco', () => {
    expect(groupErrorMessage('SCHOOL_HAS_NO_MEMBERS: x')).toMatch(/turma da escola/);
    expect(groupErrorMessage('GROUP_PARENT_INVALID: x')).toMatch(/Só uma turma/);
    expect(groupErrorMessage('outro')).toBeNull();
  });
});
