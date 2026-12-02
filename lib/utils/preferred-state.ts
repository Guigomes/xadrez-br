import { BR_STATES } from '@/lib/utils/chess';

/**
 * Último estado (UF) escolhido no filtro de torneios, guardado em cookie
 * próprio do site para a tela inicial já abrir filtrada no servidor (o HTML
 * chega pronto, sem piscar a lista de todos os estados). É só preferência de
 * navegação: não identifica ninguém e não sai do domínio.
 */
export const PREFERRED_STATE_COOKIE = 'pref_uf';

const ONE_YEAR_SECONDS = 60 * 60 * 24 * 365;

/** Última situação escolhida no filtro de torneios (cookie próprio, mesma ideia do estado). */
export const PREFERRED_STATUS_COOKIE = 'pref_status';

const FILTER_STATUSES = ['ongoing', 'registration_closed', 'registration', 'published', 'finished'] as const;
export type FilterStatus = (typeof FILTER_STATUSES)[number];

/** Situação válida do filtro, ou null (vazio/valor desconhecido = todas). */
export function parsePreferredStatus(value: string | null | undefined): FilterStatus | null {
  return FILTER_STATUSES.find((s) => s === value) ?? null;
}

/** UF válida em maiúsculas, ou null (vazio/valor desconhecido = todos os estados). */
export function parsePreferredState(value: string | null | undefined): string | null {
  const uf = (value ?? '').trim().toUpperCase();
  return BR_STATES.some((s) => s.uf === uf) ? uf : null;
}

/** Filtra uma lista pelo estado escolhido (null = todos). */
export function filterByState<T extends { state: string | null }>(items: T[], uf: string | null): T[] {
  return uf ? items.filter((t) => (t.state ?? '').toUpperCase() === uf) : items;
}

/** Grava (ou apaga, com vazio) a preferência. Só no navegador. */
export function savePreferredState(uf: string): void {
  const valid = parsePreferredState(uf);
  document.cookie = valid
    ? `${PREFERRED_STATE_COOKIE}=${valid}; path=/; max-age=${ONE_YEAR_SECONDS}; SameSite=Lax`
    : `${PREFERRED_STATE_COOKIE}=; path=/; max-age=0; SameSite=Lax`;
}

/** Grava (ou apaga, com vazio) a última situação do filtro. Só no navegador. */
export function savePreferredStatus(status: string): void {
  const valid = parsePreferredStatus(status);
  document.cookie = valid
    ? `${PREFERRED_STATUS_COOKIE}=${valid}; path=/; max-age=${ONE_YEAR_SECONDS}; SameSite=Lax`
    : `${PREFERRED_STATUS_COOKIE}=; path=/; max-age=0; SameSite=Lax`;
}

/** Último modo de exibição da lista de torneios (cartões ou lista), em cookie próprio. */
export const PREFERRED_VIEW_COOKIE = 'pref_view';

export type TournamentView = 'card' | 'list';

/** Modo válido da lista de torneios; qualquer outro valor cai em cartões. */
export function parsePreferredView(value: string | null | undefined): TournamentView {
  return value === 'list' ? 'list' : 'card';
}

/** Grava o modo de exibição da lista de torneios. Só no navegador. */
export function savePreferredView(view: TournamentView): void {
  document.cookie = `${PREFERRED_VIEW_COOKIE}=${parsePreferredView(view)}; path=/; max-age=${ONE_YEAR_SECONDS}; SameSite=Lax`;
}
