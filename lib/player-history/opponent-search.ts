import { normalizeSearchText } from '@/lib/utils/text';

/** Filtra a lista exibida, preservando a ordenação e os registros do histórico. */
export function filterOpponents<T extends { name: string; cbxId: string | null }>(
  opponents: readonly T[],
  query: string,
): readonly T[] {
  const terms = normalizeSearchText(query).split(/\s+/).filter(Boolean);
  if (!terms.length) return opponents;

  return opponents.filter(({ name, cbxId }) => {
    const searchable = normalizeSearchText(name) + (cbxId ? ` cbx ${cbxId}` : '');
    return terms.every((term) => searchable.includes(term));
  });
}
