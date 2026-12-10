/**
 * Faixas de mesas digitadas pelo organizador na atribuição em lote
 * ("1-2", "1,3,5-8", "3 a 4"). Devolve os números em ordem, sem repetição.
 */
export function parseBoardRanges(input: string): { boards: number[]; error?: string } {
  // "3 a 4", "3 até 4" e "3 - 4" viram "3-4" antes de separar por vírgula/espaço.
  const text = input.trim().replace(/(\d)\s*(?:-|até|a)\s*(\d)/gi, '$1-$2');
  if (!text) return { boards: [] };
  const boards = new Set<number>();
  for (const raw of text.split(/[,;\s]+/)) {
    const part = raw.trim();
    if (!part) continue;
    const range = part.match(/^(\d+)-(\d+)$/);
    const single = part.match(/^\d+$/);
    if (range) {
      const from = Number(range[1]);
      const to = Number(range[2]);
      if (from < 1 || to < from) return { boards: [], error: `Faixa inválida: ${part}` };
      if (to - from > 500) return { boards: [], error: `Faixa grande demais: ${part}` };
      for (let n = from; n <= to; n++) boards.add(n);
    } else if (single) {
      const n = Number(part);
      if (n < 1) return { boards: [], error: `Mesa inválida: ${part}` };
      boards.add(n);
    } else {
      return { boards: [], error: `Não entendi "${part}". Use algo como 1-2, 5, 7-8.` };
    }
  }
  return { boards: [...boards].sort((a, b) => a - b) };
}

/** Inverso de parseBoardRanges: [1,2,3,5] vira "1-3, 5". */
export function formatBoardRanges(boards: number[]): string {
  const sorted = [...new Set(boards)].sort((a, b) => a - b);
  const parts: string[] = [];
  for (let i = 0; i < sorted.length; i++) {
    const start = sorted[i];
    let end = start;
    while (sorted[i + 1] === end + 1) end = sorted[++i];
    parts.push(end === start ? String(start) : `${start}-${end}`);
  }
  return parts.join(', ');
}
