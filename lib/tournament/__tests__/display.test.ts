import { describe, expect, it } from 'vitest';
import { joinInfo, resolveStartDate, tournamentDates, tournamentPlace } from '@/lib/tournament/display';

describe('campos opcionais do torneio', () => {
  it('local só com o que foi informado', () => {
    expect(tournamentPlace({ city: 'Campo Grande', state: 'MS' })).toBe('Campo Grande, MS');
    expect(tournamentPlace({ city: 'Campo Grande', state: null })).toBe('Campo Grande');
    expect(tournamentPlace({ city: '', state: 'MS' }, '/')).toBe('MS');
    expect(tournamentPlace({ city: null, state: null })).toBeNull();
  });

  it('data a definir não aparece', () => {
    expect(tournamentDates({ start_date: '2026-12-11', end_date: null, start_date_pending: true })).toBeNull();
    expect(tournamentDates({ start_date: '2026-12-11', end_date: null })).toMatch(/11 de dez/);
  });

  it('linha de resumo pula os vazios', () => {
    expect(joinInfo([null, '12 de dez', '', '5 rodadas'])).toBe('12 de dez · 5 rodadas');
  });

  it('data de início vazia vira provisória e pendente', () => {
    expect(resolveStartDate({ start_date: '2026-12-20', end_date: '2026-12-21' })).toEqual({ start_date: '2026-12-20', start_date_pending: false, end_date: '2026-12-21' });
    const pending = resolveStartDate({ start_date: '', end_date: '2026-12-21' }, { start_date: '2026-12-01', start_date_pending: true });
    expect(pending).toEqual({ start_date: '2026-12-01', start_date_pending: true, end_date: null });
    expect(resolveStartDate({}).start_date).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });
});
