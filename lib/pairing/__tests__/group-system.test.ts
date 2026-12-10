import { describe, expect, it } from 'vitest';
import { groupRounds, groupSystem, groupTiebreaks, roundsLabel, summarizeGroups, systemsLabel } from '../group-system';

const t = { tournament_type: 'swiss', rounds_count: 7, tiebreak_order: ['buchholz', 'sonneborn_berger'] };

describe('group-system', () => {
  it('grupo sem escolha segue o torneio', () => {
    expect(groupSystem(null, t)).toBe('swiss');
    expect(groupSystem({ pairing_system: null }, { ...t, tournament_type: 'round_robin' })).toBe('round_robin');
    expect(groupRounds({ rounds_count: null }, t)).toBe(7);
    expect(groupTiebreaks({ tiebreak_order: null }, t)).toEqual(['buchholz', 'sonneborn_berger']);
  });

  it('grupo com escolha própria vence o torneio', () => {
    expect(groupSystem({ pairing_system: 'round_robin' }, t)).toBe('round_robin');
    expect(groupRounds({ rounds_count: 5 }, t)).toBe(5);
    expect(groupTiebreaks({ tiebreak_order: ['wins'] }, t)).toEqual(['wins']);
    expect(groupTiebreaks({ tiebreak_order: [] }, t)).toEqual(['buchholz', 'sonneborn_berger']);
  });

  it('todos contra todos: rodadas saem do número de enxadristas', () => {
    expect(groupRounds({ pairing_system: 'round_robin', rounds_count: null }, t, 6)).toBe(5);
    expect(groupRounds({ pairing_system: 'round_robin', rounds_count: null }, t, 5)).toBe(5);
    // Sem elenco conhecido, usa o que está gravado (a geração grava n-1 / n).
    expect(groupRounds({ pairing_system: 'round_robin', rounds_count: 3 }, t)).toBe(3);
  });

  it('rótulos', () => {
    expect(roundsLabel([7])).toBe('7 rodadas');
    expect(roundsLabel([1])).toBe('1 rodada');
    expect(roundsLabel([5, 7, 6])).toBe('5 a 7 rodadas');
    expect(systemsLabel(['swiss', 'swiss'])).toBe('Suíço');
    expect(systemsLabel(['round_robin'])).toBe('Todos contra todos');
    expect(systemsLabel(['swiss', 'round_robin'])).toBe('Suíço e todos contra todos (por grupo)');
  });

  it('resumo do torneio com grupos diferentes', () => {
    const groups = [
      { id: 'a', name: 'Sub-7', pairing_system: 'round_robin' as const, rounds_count: null, tiebreak_order: ['sonneborn_berger', 'wins'] },
      { id: 'b', name: 'Sub-9', pairing_system: null, rounds_count: 6, tiebreak_order: null },
      { id: 'c', name: 'Sub-11', pairing_system: null, rounds_count: null, tiebreak_order: null },
    ];
    const s = summarizeGroups(groups, t, new Map([['a', 6]]));
    expect(s.roundsText).toBe('5 a 7 rodadas');
    expect(s.maxRounds).toBe(7);
    expect(s.systemText).toBe('Suíço e todos contra todos (por grupo)');
    expect(s.ownTiebreaks).toEqual([{ id: 'a', name: 'Sub-7', order: ['sonneborn_berger', 'wins'] }]);
  });

  it('resumo sem sistema próprio não fala em sistema por grupo', () => {
    const s = summarizeGroups([{ id: 'a', name: 'Absoluto', rounds_count: null }], t);
    expect(s).toEqual({ roundsText: '7 rodadas', maxRounds: 7, systemText: null, ownTiebreaks: [] });
    expect(summarizeGroups([], t).roundsText).toBe('7 rodadas');
  });
});
