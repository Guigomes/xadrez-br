import { describe, expect, it } from 'vitest';
import { accountPlayerSituations } from '../account-player-situation';

const ficha = (id: string, over: Partial<{ player_id: string; cbx_id: string; fide_id: string }> = {}) =>
  ({ id, player_id: null, cbx_id: null, fide_id: null, ...over });
const reg = (over: Partial<{ account_player_id: string; player_id: string; cbx_id: string; fide_id: string }>) =>
  ({ account_player_id: null, player_id: null, cbx_id: null, fide_id: null, ...over });

describe('accountPlayerSituations', () => {
  it('marca inscrição pela ficha, pelo cadastro e pelo ID CBX/FIDE', () => {
    const out = accountPlayerSituations(
      [ficha('a'), ficha('b', { player_id: 'p-b' }), ficha('c', { cbx_id: '123' }), ficha('d', { fide_id: '9' }), ficha('e', { cbx_id: '777' })],
      [reg({ account_player_id: 'a' }), reg({ player_id: 'p-b' }), reg({ cbx_id: ' 123 ' }), reg({ fide_id: '9' })],
      [],
    );
    expect(Object.fromEntries(out)).toEqual({ a: 'registered', b: 'registered', c: 'registered', d: 'registered' });
  });

  it('participante vale mais que inscrição', () => {
    const out = accountPlayerSituations([ficha('a', { player_id: 'p-a' })], [reg({ account_player_id: 'a' })], ['p-a']);
    expect(out.get('a')).toBe('participant');
  });

  it('ID vazio não casa com inscrição sem ID', () => {
    const out = accountPlayerSituations([ficha('a', { cbx_id: '' })], [reg({ cbx_id: '' }), reg({ account_player_id: 'x' })], []);
    expect(out.size).toBe(0);
  });
});
