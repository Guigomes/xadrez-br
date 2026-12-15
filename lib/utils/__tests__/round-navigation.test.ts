import { describe, expect, it } from 'vitest';
import { afterRoundFinishHref, nextRoundAction, resolveRoundSelection, roundPreparationHref } from '../round-navigation';

const round = (n: number, status: 'draft' | 'ongoing' | 'finished') => ({ id: `r${n}`, round_number: n, status });

describe('round preparation navigation', () => {
  it('opens preparation after all existing rounds have finished, not the old pairing', () => {
    expect(resolveRoundSelection([round(1, 'finished')], 6, null, null)).toBe(2);
    expect(resolveRoundSelection([round(2, 'finished'), round(1, 'finished')], 6, null, null)).toBe(3);
  });
  it('still allows an explicit history selection', () => {
    expect(resolveRoundSelection([round(1, 'finished')], 6, 'r1', null)).toBe('r1');
  });
  it('opens the unfinished round or existing draft by default', () => {
    expect(resolveRoundSelection([round(1, 'finished'), round(2, 'draft')], 6, null, null)).toBe('r2');
    expect(resolveRoundSelection([round(1, 'ongoing')], 6, null, null)).toBe('r1');
  });
  it('does not resurrect the old cached ongoing round on arrival from finish', () => {
    expect(resolveRoundSelection([round(1, 'ongoing')], 6, null, '2')).toBe(2);
  });
  it('opens the generated target draft on reload rather than hiding it again', () => {
    expect(resolveRoundSelection([round(1, 'finished'), round(2, 'draft')], 6, null, '2')).toBe('r2');
  });
  it('does not prepare a nonexistent next round after the final round', () => {
    expect(resolveRoundSelection([round(6, 'finished')], 6, null, null)).toBe('r6');
    expect(resolveRoundSelection([round(6, 'finished')], 6, null, '7')).toBe('r6');
  });
  it.each(['', '0', '-1', 'NaN', '1.5', '999999999999999999999999'])('ignores invalid preparation parameter %s', (prepare) => {
    expect(resolveRoundSelection([round(1, 'ongoing')], 6, null, prepare)).toBe('r1');
  });
  it('still lets the organizer mark absences before generating the first round', () => {
    expect(resolveRoundSelection([], 6, null, null)).toBe(1);
  });
  it('preserves the group and requested next number in the preparation link', () => {
    const url = new URL(roundPreparationHref('torneio', 'sub-10', 2), 'https://example.test');
    expect(url.pathname).toBe('/admin/torneios/torneio/rodadas');
    expect(url.searchParams.get('group')).toBe('sub-10');
    expect(url.searchParams.get('prepare')).toBe('2');
    expect(url.searchParams.has('round')).toBe(false);
    expect(url.searchParams.has('ausencias')).toBe(false);
  });
  it('opens the absences editor only when asked for in the preparation link', () => {
    const url = new URL(roundPreparationHref('torneio', 'sub-10', 2, true), 'https://example.test');
    expect(url.searchParams.get('group')).toBe('sub-10');
    expect(url.searchParams.get('prepare')).toBe('2');
    expect(url.searchParams.get('ausencias')).toBe('1');
  });
  it('goes to the updated standings of the finished group and preserves the closed round ID', () => {
    const url = new URL(afterRoundFinishHref('torneio', 'sub-10', 'r1'), 'https://example.test');
    expect(url.pathname).toBe('/admin/torneios/torneio/classificacao');
    expect(url.searchParams.get('group')).toBe('sub-10');
    expect(url.searchParams.get('encerrada')).toBe('r1');
  });
});

describe('actions after closing a round', () => {
  const closed = round(2, 'finished');

  it('offers generation only when the next round has not been created', () => {
    expect(nextRoundAction([closed], closed, 3, 'ongoing')).toBe('generate');
    expect(nextRoundAction([closed, round(3, 'draft')], closed, 3, 'ongoing')).toBe('review');
  });
  it('offers no next round after the group limit, the tournament finish or a later publication', () => {
    expect(nextRoundAction([closed], closed, 2, 'ongoing')).toBeNull();
    expect(nextRoundAction([closed], closed, 3, 'finished')).toBeNull();
    expect(nextRoundAction([closed, round(3, 'ongoing')], closed, 4, 'ongoing')).toBeNull();
    expect(nextRoundAction([closed, round(3, 'finished'), round(4, 'draft')], closed, 4, 'ongoing')).toBeNull();
  });
});
