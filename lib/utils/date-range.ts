import { addMonths, format, parseISO } from 'date-fns';

export interface DateRange {
  from: string | null;
  to: string | null;
}

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

/** Data AAAA-MM-DD válida, ou null (vazio/inválido = sem limite). */
export function parseDateParam(value: string | null | undefined): string | null {
  if (!value || !ISO_DATE.test(value)) return null;
  const d = parseISO(value);
  return Number.isNaN(d.getTime()) || format(d, 'yyyy-MM-dd') !== value ? null : value;
}

/** Padrão da lista de torneios: um mês antes e um mês depois de hoje. */
export function defaultDateRange(today: string): DateRange {
  const base = parseISO(today);
  return { from: format(addMonths(base, -1), 'yyyy-MM-dd'), to: format(addMonths(base, 1), 'yyyy-MM-dd') };
}

/**
 * Período da lista. Sem `from` nem `to` na URL vale o padrão; com qualquer um deles
 * (mesmo vazio) a URL manda, e vazio é "sem limite" daquele lado.
 */
export function resolveDateRange(from: string | undefined, to: string | undefined, today: string): DateRange {
  if (from === undefined && to === undefined) return defaultDateRange(today);
  return { from: parseDateParam(from), to: parseDateParam(to) };
}
