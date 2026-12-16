import { describe, expect, it } from 'vitest';
import type { AccountPlayer } from '@/lib/account-players';
import type { ParticipantNameMatch } from '@/lib/hooks/use-player';
import { studentSuggestions } from '../student-suggestions';

const gambito: ParticipantNameMatch = {
  id: 'global', full_name: 'João Souza', birth_year: 2012, state: 'MS', city: null,
  cbx_id: '12345', fide_id: null, sex: null, federation: 'BRA', rating_std: null,
};
const aluno: AccountPlayer = {
  id: 'ficha', player_id: null, full_name: 'João da Silva Souza', relation: 'student',
  birth_year: 2012, state: 'MS', city: null, club_or_school: null, cbx_id: '12345', fide_id: null,
  sex: null, federation: 'BRA',
};
const group = { students: [aluno], memberIds: [], memberAccountIds: [] };

describe('sugestões para incluir aluno', () => {
  it('busca a ficha da conta sem acento e com sobrenome fora de ordem', () => {
    expect(studentSuggestions('souza joao', [], group)).toEqual([{ source: 'account', player: aluno, alreadyInGroup: false }]);
    expect(studentSuggestions('jo', [gambito], group)).toEqual([]);
  });

  it('prefere a ficha existente quando o resultado do Gambito tem o mesmo ID CBX', () => {
    expect(studentSuggestions('João', [gambito], group)).toEqual([{ source: 'account', player: aluno, alreadyInGroup: false }]);
  });

  it('não junta homônimos quando os IDs são diferentes', () => {
    const homonimo = { ...gambito, full_name: aluno.full_name, cbx_id: '99999' };
    expect(studentSuggestions('João', [homonimo], group).map((item) => item.source)).toEqual(['account', 'gambito']);
  });

  it('marca aluno já incluído pela ficha ou pelo cadastro do Gambito', () => {
    expect(studentSuggestions('João', [], { ...group, memberAccountIds: ['ficha'] })[0]?.alreadyInGroup).toBe(true);
    expect(studentSuggestions('João', [gambito], { ...group, memberIds: ['global'] })[0]?.alreadyInGroup).toBe(true);
  });
});
