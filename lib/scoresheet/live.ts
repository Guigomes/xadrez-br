/**
 * Súmula eletrônica (tablet da mesa, app Gambito Torneios) e transmissão ao vivo — regras puras.
 * Plano: ../gambito-lite/docs/plano-sumula-eletronica.md
 */
import { createHash, randomBytes } from 'node:crypto';

/**
 * Meio-lance como o tablet envia: notação, posição depois do lance (só as peças), o toque
 * (`uci`, ex.: "e2e4", "g7g8n"; ausente no traço, para um tablet reserva refazer a súmula) e
 * oferta de empate.
 */
export type LivePly = { san: string; fen: string; uci?: string; draw?: boolean };

export const LIVE_VISIBILITY = ['logged_in', 'public'] as const;
export type LiveVisibility = (typeof LIVE_VISIBILITY)[number];

export const PROPOSED_RESULTS = ['1-0', '0-1', '1/2-1/2'] as const;
export type ProposedResult = (typeof PROPOSED_RESULTS)[number];

export const MAX_PLIES = 600;
export const MAX_EVENTS_PER_BATCH = 500;
export const ENROLL_CODE_MINUTES = 30;

// Sem 0/O, 1/I/L: o código é digitado no tablet.
const CODE_ALPHABET = '23456789ABCDEFGHJKMNPQRSTUVWXYZ';

/** Código de cadastro do tablet, ex.: "K7PQ-4XMA". */
export function newEnrollCode(): string {
  const bytes = randomBytes(8);
  const chars = Array.from(bytes, (b) => CODE_ALPHABET[b % CODE_ALPHABET.length]);
  return `${chars.slice(0, 4).join('')}-${chars.slice(4).join('')}`;
}

/** Aceita o código com ou sem hífen, minúsculo, com espaços. */
export function normalizeEnrollCode(input: unknown): string | null {
  if (typeof input !== 'string') return null;
  const c = input.toUpperCase().replace(/[^0-9A-Z]/g, '');
  if (c.length !== 8 || [...c].some((ch) => !CODE_ALPHABET.includes(ch))) return null;
  return `${c.slice(0, 4)}-${c.slice(4)}`;
}

/** Credencial do tablet (só o hash fica no banco). */
export function newDeviceSecret(): string {
  return randomBytes(32).toString('base64url');
}

export function sha256(text: string): string {
  return createHash('sha256').update(text).digest('hex');
}

/** Peças em notação FEN (só a primeira parte): 8 fileiras separadas por "/". */
const FEN_PLACEMENT = /^([pnbrqkPNBRQK1-8]{1,8}\/){7}[pnbrqkPNBRQK1-8]{1,8}$/;

/** Confere o formato do que o tablet mandou. Não confere legalidade (a súmula grava tudo). */
export function parsePlies(input: unknown): LivePly[] | null {
  if (!Array.isArray(input) || input.length > MAX_PLIES) return null;
  const out: LivePly[] = [];
  for (const p of input) {
    if (!p || typeof p !== 'object') return null;
    const { san, fen, uci, draw } = p as Record<string, unknown>;
    if (typeof san !== 'string' || san.length === 0 || san.length > 12) return null;
    if (typeof fen !== 'string' || !FEN_PLACEMENT.test(fen)) return null;
    if (uci !== undefined && (typeof uci !== 'string' || !/^([a-h][1-8]){2}[qrbn]?$/.test(uci))) return null;
    const ply: LivePly = { san, fen };
    if (typeof uci === 'string') ply.uci = uci;
    if (draw === true) ply.draw = true;
    out.push(ply);
  }
  return out;
}

/**
 * Quando cada meio-lance chegou. Lance igual ao que já estava mantém a hora antiga; lance novo
 * ou corrigido ganha a hora de agora (o atraso conta a partir da última mudança).
 */
export function mergePlyTimes(oldPlies: LivePly[], oldTimes: number[], next: LivePly[], now: number): number[] {
  const times: number[] = [];
  let same = true;
  for (let i = 0; i < next.length; i++) {
    same = same && i < oldPlies.length && oldPlies[i].san === next[i].san && oldPlies[i].fen === next[i].fen
      && typeof oldTimes[i] === 'number';
    times.push(same ? oldTimes[i] : now);
  }
  return times;
}

/** Meio-lances que o público já pode ver, com o atraso do torneio (organizador vê tudo). */
export function visiblePlies(plies: LivePly[], times: number[], delayMinutes: number, now: number): LivePly[] {
  if (delayMinutes <= 0) return plies;
  const cutoff = now - delayMinutes * 60_000;
  let n = 0;
  while (n < plies.length && typeof times[n] === 'number' && times[n] <= cutoff) n++;
  return plies.slice(0, n);
}

export function asPlies(json: unknown): LivePly[] {
  return Array.isArray(json) ? (json as LivePly[]) : [];
}

export function asTimes(json: unknown): number[] {
  return Array.isArray(json) ? (json as unknown[]).map((t) => (typeof t === 'number' ? t : 0)) : [];
}

/** Evento do registro como o tablet envia. */
export type DeviceEvent = { seq: number; kind: string; payload?: unknown; at?: number };

export function parseEvents(input: unknown): DeviceEvent[] | null {
  if (input === undefined) return [];
  if (!Array.isArray(input) || input.length > MAX_EVENTS_PER_BATCH) return null;
  const out: DeviceEvent[] = [];
  for (const e of input) {
    if (!e || typeof e !== 'object') return null;
    const { seq, kind, payload, at } = e as Record<string, unknown>;
    if (typeof seq !== 'number' || !Number.isInteger(seq) || seq < 1) return null;
    if (typeof kind !== 'string' || !/^[a-z_]{1,32}$/.test(kind)) return null;
    out.push({ seq, kind, payload: payload ?? {}, at: typeof at === 'number' ? at : undefined });
  }
  return out;
}

function pgnTag(value: string): string {
  return value.replace(/\\/g, '\\\\').replace(/"/g, '\\"');
}

/** PGN da súmula. Traço vira comentário; oferta de empate vira "{=}". Sem validar lances. */
export function buildPgn(game: {
  event: string; date: string; round: number; board: number;
  white: string; black: string; result: string | null; plies: LivePly[];
}): string {
  const result = game.result ?? '*';
  const tags = [
    ['Event', game.event], ['Site', 'Gambito Torneios'], ['Date', game.date],
    ['Round', String(game.round)], ['Board', String(game.board)],
    ['White', game.white], ['Black', game.black], ['Result', result], ['Annotator', 'Súmula eletrônica'],
  ].map(([k, v]) => `[${k} "${pgnTag(v)}"]`);
  const tokens: string[] = [];
  game.plies.forEach((p, i) => {
    if (i % 2 === 0) tokens.push(`${i / 2 + 1}.`);
    tokens.push(p.san === '–' || p.san === '-' ? '{traço}' : p.san);
    if (p.draw) tokens.push('{=}');
  });
  tokens.push(result);
  const lines: string[] = [];
  let line = '';
  for (const t of tokens) {
    if (line && line.length + 1 + t.length > 80) { lines.push(line); line = t; }
    else line = line ? `${line} ${t}` : t;
  }
  if (line) lines.push(line);
  return `${tags.join('\n')}\n\n${lines.join('\n')}\n`;
}
