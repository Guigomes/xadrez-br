import { describe, expect, it } from 'vitest';
import type { AccountPlayer } from '@/lib/account-players';
import { buildStudentList, filterStudents } from '../student-list';

const ficha = (id: string, full_name: string, extra: Partial<AccountPlayer> = {}): AccountPlayer => ({
  id, relation: 'student', full_name, birth_year: null, sex: null, city: null, state: null, club_or_school: null,
  federation: 'BRA', cbx_id: null, fide_id: null, player_id: null, ...extra,
});
const groups = [{ id: 'g-turma', name: 'Turma A' }, { id: 'g-part', name: 'Particulares' }];

describe('buildStudentList', () => {
  it('lists each student once, with every group, merging ficha and cadastro by player_id', () => {
    const list = buildStudentList({
      fichas: [ficha('ap-ana', 'Ána Souza', { player_id: 'p-ana', cbx_id: '123' }), ficha('ap-bia', 'Bia Lima')],
      members: [
        { id: 'm1', group_id: 'g-turma', account_player_id: 'ap-ana', player_id: null },
        // Mesma pessoa incluída pelo cadastro do site noutro grupo.
        { id: 'm2', group_id: 'g-part', account_player_id: null, player_id: 'p-ana' },
        { id: 'm3', group_id: 'g-part', account_player_id: null, player_id: 'p-caio' },
      ],
      players: [
        { id: 'p-ana', full_name: 'ANA SOUZA', birth_year: 2015, state: 'MS', cbx_id: '123' },
        { id: 'p-caio', full_name: 'Caio Melo', birth_year: 2014, state: 'MS', cbx_id: null },
      ],
      groups,
    });
    expect(list.map((s) => [s.name, s.groups.map((g) => g.groupName)])).toEqual([
      ['Ána Souza', ['Particulares', 'Turma A']],
      ['Bia Lima', []],
      ['Caio Melo', ['Particulares']],
    ]);
    expect(list[0].ficha?.id).toBe('ap-ana');
    expect(list[2].ficha).toBeNull();
    expect(list[2].playerId).toBe('p-caio');
  });

  it('shows a family ficha only when it is in a group, and ignores members of unknown fichas', () => {
    const list = buildStudentList({
      fichas: [ficha('ap-filho', 'Filho', { relation: 'other' }), ficha('ap-casa', 'Outro da casa', { relation: 'other' })],
      members: [
        { id: 'm1', group_id: 'g-turma', account_player_id: 'ap-filho', player_id: null },
        { id: 'm2', group_id: 'g-turma', account_player_id: 'ap-sumiu', player_id: null },
      ],
      players: [], groups,
    });
    expect(list.map((s) => s.name)).toEqual(['Filho']);
  });
});

describe('filterStudents', () => {
  const list = buildStudentList({
    fichas: [ficha('a', 'João Ávila', { cbx_id: '555' }), ficha('b', 'Maria Rosa')],
    members: [{ id: 'm', group_id: 'g-turma', account_player_id: 'a', player_id: null }],
    players: [], groups,
  });
  it('matches name without accents, CBX and group name, and filters by group or no group', () => {
    expect(filterStudents(list, 'joao avila', '').map((s) => s.name)).toEqual(['João Ávila']);
    expect(filterStudents(list, '555', '').map((s) => s.name)).toEqual(['João Ávila']);
    expect(filterStudents(list, 'turma', '').map((s) => s.name)).toEqual(['João Ávila']);
    expect(filterStudents(list, '', 'g-turma').map((s) => s.name)).toEqual(['João Ávila']);
    expect(filterStudents(list, '', 'none').map((s) => s.name)).toEqual(['Maria Rosa']);
    expect(filterStudents(list, '', '').length).toBe(2);
  });
});
