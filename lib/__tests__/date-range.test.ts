import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { defaultDateRange, parseDateParam, resolveDateRange } from '../utils/date-range';

describe('período da lista de torneios', () => {
  it('padrão é um mês antes e um mês depois de hoje', () => {
    expect(defaultDateRange('2026-12-02')).toEqual({ from: '2026-11-02', to: '2027-01-02' });
    expect(defaultDateRange('2026-03-31')).toEqual({ from: '2026-02-28', to: '2026-04-30' });
  });
  it('sem from/to na URL vale o padrão; com qualquer um a URL manda', () => {
    expect(resolveDateRange(undefined, undefined, '2026-12-02')).toEqual({ from: '2026-11-02', to: '2027-01-02' });
    expect(resolveDateRange('', '', '2026-12-02')).toEqual({ from: null, to: null });
    expect(resolveDateRange('2026-12-10', undefined, '2026-12-02')).toEqual({ from: '2026-12-10', to: null });
  });
  it('data inválida vira sem limite', () => {
    expect(parseDateParam('2026-02-31')).toBeNull();
    expect(parseDateParam('amanhã')).toBeNull();
    expect(parseDateParam('2026-12-02')).toBe('2026-12-02');
  });
  it('a função do banco filtra por sobreposição de datas', () => {
    const sql = readFileSync(new URL('../../supabase/migrations/20261203110000_search_tournaments_date_range.sql', import.meta.url), 'utf8');
    expect(sql).toContain('coalesce(t.end_date, t.start_date) >= p_date_from');
    expect(sql).toContain('t.start_date <= p_date_to');
  });
});
