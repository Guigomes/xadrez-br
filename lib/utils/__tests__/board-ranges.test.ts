import { describe, expect, it } from 'vitest';
import { formatBoardRanges, parseBoardRanges } from '../board-ranges';

describe('parseBoardRanges', () => {
  it('lê faixas e números soltos, em ordem e sem repetir', () => {
    expect(parseBoardRanges('1-2')).toEqual({ boards: [1, 2] });
    expect(parseBoardRanges('5, 1,3-4 ,3')).toEqual({ boards: [1, 3, 4, 5] });
    expect(parseBoardRanges('3 a 5; 8')).toEqual({ boards: [3, 4, 5, 8] });
    expect(parseBoardRanges('1 - 2 7')).toEqual({ boards: [1, 2, 7] });
    expect(parseBoardRanges('2 até 3')).toEqual({ boards: [2, 3] });
  });

  it('vazio não atribui nada', () => {
    expect(parseBoardRanges('  ')).toEqual({ boards: [] });
  });

  it('recusa texto, faixa invertida e mesa zero', () => {
    expect(parseBoardRanges('mesa 1').error).toBeTruthy();
    expect(parseBoardRanges('4-2').error).toMatch(/Faixa inválida/);
    expect(parseBoardRanges('0').error).toMatch(/Mesa inválida/);
    expect(parseBoardRanges('1-9999').error).toMatch(/grande demais/);
  });
});

describe('formatBoardRanges', () => {
  it('junta números seguidos em faixa', () => {
    expect(formatBoardRanges([5, 1, 2, 3, 8, 9])).toBe('1-3, 5, 8-9');
    expect(formatBoardRanges([])).toBe('');
  });

  it('volta ao mesmo conjunto quando relido', () => {
    const boards = [1, 2, 4, 6, 7, 8];
    expect(parseBoardRanges(formatBoardRanges(boards)).boards).toEqual(boards);
  });
});
