/**
 * Numeração das mesas entre grupos de emparceiramento (migration 20261216210000).
 * per_group: cada grupo começa na mesa 1. continuous: segue de um grupo para o outro.
 * O deslocamento (board_offset) fica gravado no grupo; a mesa gravada já é a final.
 */
export type BoardNumbering = 'per_group' | 'continuous';

export const BOARD_NUMBERING_LABEL: Record<BoardNumbering, string> = {
  per_group: 'Cada grupo começa na mesa 1',
  continuous: 'Numeração contínua entre os grupos',
};

/** O grupo só qualifica a mesa quando sua numeração pode se repetir. */
export function boardLabel(
  number: number | null | undefined,
  groupName?: string | null,
  numbering?: BoardNumbering | null,
): string {
  if (number == null) return 'Mesa';
  return `Mesa ${number}${groupName && numbering !== 'continuous' ? ` - ${groupName}` : ''}`;
}

/** Mesas de um grupo = metade dos enxadristas ativos (o bye não ocupa mesa). */
export const boardsForPlayers = (activePlayers: number) => Math.floor(activePlayers / 2);

/** Deslocamento de cada grupo, na ordem recebida (a mesma ordem que a tela e a RPC usam). */
export function computeBoardOffsets(
  groups: ReadonlyArray<{ id: string; boards: number }>,
  mode: BoardNumbering,
): Map<string, number> {
  const offsets = new Map<string, number>();
  let next = 0;
  for (const group of groups) {
    offsets.set(group.id, mode === 'continuous' ? next : 0);
    next += group.boards;
  }
  return offsets;
}

/** Primeira e última mesa do grupo (null se ele não tem mesas). */
export function boardSpan(offset: number, boards: number): { from: number; to: number } | null {
  return boards > 0 ? { from: offset + 1, to: offset + boards } : null;
}

/** "Mesas 1–5", "Mesa 6" ou "sem mesas". */
export function boardSpanLabel(offset: number, boards: number): string {
  const span = boardSpan(offset, boards);
  if (!span) return 'sem mesas';
  return span.from === span.to ? `Mesa ${span.from}` : `Mesas ${span.from}–${span.to}`;
}

/** Grupos cujas mesas passam do espaço reservado antes do próximo grupo (entrada de participante depois de salvar). */
export function overlappingGroups(
  groups: ReadonlyArray<{ id: string; name: string; boards: number; offset: number }>,
): string[] {
  const names: string[] = [];
  groups.forEach((group, i) => {
    const next = groups[i + 1];
    if (next && next.offset > group.offset && group.offset + group.boards > next.offset) names.push(group.name);
  });
  return names;
}

/** Células (linha, coluna) de um retângulo arrastado, em qualquer direção. */
export function rectCells(r0: number, c0: number, r1: number, c1: number): Array<[number, number]> {
  const cells: Array<[number, number]> = [];
  for (let r = Math.min(r0, r1); r <= Math.max(r0, r1); r++) {
    for (let c = Math.min(c0, c1); c <= Math.max(c0, c1); c++) cells.push([r, c]);
  }
  return cells;
}
