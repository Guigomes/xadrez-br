import { describe, expect, it } from 'vitest';
import {
  boardSpanLabel, boardsForPlayers, computeBoardOffsets, overlappingGroups, rectCells,
} from '../utils/board-numbering';

const groups = [{ id: 'a', boards: 5 }, { id: 'b', boards: 12 }, { id: 'c', boards: 0 }, { id: 'd', boards: 3 }];

describe('numeração das mesas', () => {
  it('por grupo, todos começam em 1', () => {
    expect([...computeBoardOffsets(groups, 'per_group').values()]).toEqual([0, 0, 0, 0]);
  });
  it('contínua, cada grupo segue o anterior', () => {
    expect([...computeBoardOffsets(groups, 'continuous').values()]).toEqual([0, 5, 17, 17]);
  });
  it('mesas são metade dos ativos', () => {
    expect(boardsForPlayers(11)).toBe(5);
    expect(boardsForPlayers(1)).toBe(0);
  });
  it('rótulo da faixa', () => {
    expect(boardSpanLabel(5, 12)).toBe('Mesas 6–17');
    expect(boardSpanLabel(17, 1)).toBe('Mesa 18');
    expect(boardSpanLabel(17, 0)).toBe('sem mesas');
  });
  it('acusa grupo que passou do espaço reservado', () => {
    expect(overlappingGroups([
      { id: 'a', name: 'A', boards: 6, offset: 0 }, { id: 'b', name: 'B', boards: 3, offset: 5 },
    ])).toEqual(['A']);
    expect(overlappingGroups([
      { id: 'a', name: 'A', boards: 5, offset: 0 }, { id: 'b', name: 'B', boards: 3, offset: 5 },
    ])).toEqual([]);
    // por grupo (tudo 0) nunca sobrepõe
    expect(overlappingGroups([
      { id: 'a', name: 'A', boards: 6, offset: 0 }, { id: 'b', name: 'B', boards: 3, offset: 0 },
    ])).toEqual([]);
  });
  it('retângulo arrastado em qualquer direção', () => {
    expect(rectCells(0, 1, 1, 2)).toEqual([[0, 1], [0, 2], [1, 1], [1, 2]]);
    expect(rectCells(1, 2, 0, 1)).toEqual([[0, 1], [0, 2], [1, 1], [1, 2]]);
    expect(rectCells(2, 3, 2, 3)).toEqual([[2, 3]]);
  });
});
