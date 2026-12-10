import { describe, expect, it, vi } from 'vitest';

vi.mock('@/lib/supabase/client', () => ({ createClient: () => ({}) }));
import { isTransientSaveError } from '../use-native-rounds';

describe('isTransientSaveError', () => {
  it('repete quando o banco estoura o tempo, trava ou a rede cai', () => {
    expect(isTransientSaveError({ code: '57014', message: 'canceling statement due to statement timeout' })).toBe(true);
    expect(isTransientSaveError({ code: '55P03', message: 'lock timeout' })).toBe(true);
    expect(isTransientSaveError(new TypeError('Failed to fetch'))).toBe(true);
  });

  it('não repete recusa de regra (mesa de outro árbitro, rodada encerrada)', () => {
    expect(isTransientSaveError({ code: 'P0001', message: 'BOARD_LOCKED' })).toBe(false);
    expect(isTransientSaveError({ code: '42501', message: 'FORBIDDEN' })).toBe(false);
    expect(isTransientSaveError(null)).toBe(false);
  });
});
