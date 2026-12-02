import { describe, expect, it } from 'vitest';
import { parsePreferredView } from '../utils/preferred-state';

describe('modo de exibição da lista de torneios', () => {
  it('só "list" muda o modo; vazio ou desconhecido abre em cartões', () => {
    expect(parsePreferredView('list')).toBe('list');
    expect(parsePreferredView('card')).toBe('card');
    expect(parsePreferredView(undefined)).toBe('card');
    expect(parsePreferredView('tabela')).toBe('card');
  });
});
