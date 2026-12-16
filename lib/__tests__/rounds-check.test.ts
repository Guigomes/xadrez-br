import { describe, expect, it } from 'vitest';
import { checkGroupRounds } from '@/lib/pairing/rounds-check';

const swiss = { tournament_type: 'swiss', rounds_count: 5 };

describe('checkGroupRounds', () => {
  it('não avisa quando as rodadas cabem', () => {
    expect(checkGroupRounds([{ name: 'Absoluto', players: 12 }], swiss)).toEqual([]);
  });

  it('aviso forte com rodadas iguais ou acima dos participantes', () => {
    const [w] = checkGroupRounds([{ name: 'Absoluto', players: 5 }], swiss);
    expect(w.level).toBe('strong');
    expect(w.message).toContain('até 2 rodadas');
  });

  it('aviso leve acima da metade', () => {
    const [w] = checkGroupRounds([{ name: 'Absoluto', players: 8 }], swiss);
    expect(w.level).toBe('light');
    expect(w.message).toContain('até 4');
  });

  it('usa as rodadas do grupo e cita o grupo quando há vários', () => {
    const out = checkGroupRounds(
      [{ name: 'Sub-8', players: 4, rounds_count: 3 }, { name: 'Sub-12', players: 20 }],
      swiss,
    );
    expect(out).toHaveLength(1);
    expect(out[0].group).toBe('Sub-8');
    expect(out[0].message.startsWith('Sub-8')).toBe(true);
  });

  it('ignora todos contra todos', () => {
    expect(checkGroupRounds([{ name: 'A', players: 3, pairing_system: 'round_robin' }], swiss)).toEqual([]);
    expect(checkGroupRounds([{ name: 'A', players: 3 }], { tournament_type: 'round_robin', rounds_count: 9 })).toEqual([]);
  });

  it('grupo vazio ou com um só é aviso forte', () => {
    expect(checkGroupRounds([{ name: 'A', players: 1 }], swiss)[0].level).toBe('strong');
  });
});
