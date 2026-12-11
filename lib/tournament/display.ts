import { formatDateRange, todayInBrazil } from '@/lib/utils/date';

/**
 * Campos opcionais do torneio (migration 20261211190000): cidade, UF e organizador podem
 * faltar e a data de início pode estar "a definir". O que não foi informado não aparece.
 */

type Place = { city?: string | null; state?: string | null };
type Dates = { start_date: string; end_date?: string | null; start_date_pending?: boolean | null };

/** "Cidade, UF", só a cidade, só a UF ou null. */
export function tournamentPlace(t: Place, separator = ', '): string | null {
  const parts = [t.city?.trim(), t.state?.trim()].filter(Boolean);
  return parts.length ? parts.join(separator) : null;
}

/** Período do torneio, ou null com data de início a definir. */
export function tournamentDates(t: Dates): string | null {
  return t.start_date_pending ? null : formatDateRange(t.start_date, t.end_date ?? null);
}

/** Junta pedaços de uma linha de resumo ("Campo Grande, MS · 12 de dez · 5 rodadas"), sem os vazios. */
export function joinInfo(parts: Array<string | null | undefined | false>, separator = ' · '): string {
  return parts.filter((p): p is string => !!p && !!p.trim()).join(separator);
}

/**
 * Data de início a gravar a partir do formulário. Vazia = a definir: guarda uma data
 * provisória (a atual, se já houver, ou hoje) com start_date_pending, e o fim fica vazio.
 */
export function resolveStartDate(
  values: { start_date?: string | null; end_date?: string | null },
  current?: { start_date: string; start_date_pending?: boolean | null },
): { start_date: string; start_date_pending: boolean; end_date: string | null } {
  if (values.start_date) {
    return { start_date: values.start_date, start_date_pending: false, end_date: values.end_date || null };
  }
  return { start_date: current?.start_date ?? todayInBrazil(), start_date_pending: true, end_date: null };
}

/** Texto vazio vira null (cidade, UF, organizador, árbitro). */
export function blankToNull(value: string | null | undefined): string | null {
  const trimmed = value?.trim();
  return trimmed ? trimmed : null;
}
