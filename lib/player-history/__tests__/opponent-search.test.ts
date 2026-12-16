import { describe, expect, it } from 'vitest';
import { filterOpponents } from '../opponent-search';

const ana = { name: 'Ana Beatriz dos Santos', cbxId: null };
const joao = { name: 'João Vítor Mendes', cbxId: '123456' };
const jose = { name: 'José Mendes', cbxId: '789456' };
const sorted = [jose, ana, joao];

describe('busca no histórico de adversários', () => {
  it('ignora acentos, maiúsculas e ordem dos termos', () => {
    expect(filterOpponents(sorted, '  MENDES joao ')).toEqual([joao]);
    expect(filterOpponents(sorted, 'Beatriz')).toEqual([ana]);
  });

  it('encontra o ID CBX com ou sem prefixo', () => {
    expect(filterOpponents(sorted, '123456')).toEqual([joao]);
    expect(filterOpponents(sorted, 'CBX 789456')).toEqual([jose]);
  });

  it('preserva a ordem e retorna a lista inteira ao limpar', () => {
    expect(filterOpponents(sorted, 'mendes')).toEqual([jose, joao]);
    expect(filterOpponents(sorted, '  ')).toBe(sorted);
    expect(filterOpponents(sorted, 'inexistente')).toEqual([]);
  });
});
