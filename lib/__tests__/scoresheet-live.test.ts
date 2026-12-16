import { describe, expect, it } from 'vitest';
import {
  buildPgn, mergePlyTimes, newEnrollCode, normalizeEnrollCode, parseEvents, parsePlies, visiblePlies,
} from '@/lib/scoresheet/live';

const START = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR';
const E4 = 'rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR';

describe('código do tablet', () => {
  it('gera no formato XXXX-XXXX e aceita digitado de qualquer jeito', () => {
    const code = newEnrollCode();
    expect(code).toMatch(/^[2-9A-Z]{4}-[2-9A-Z]{4}$/);
    expect(normalizeEnrollCode(code.toLowerCase().replace('-', ' '))).toBe(code);
  });

  it('recusa letras que confundem e tamanho errado', () => {
    expect(normalizeEnrollCode('ABCD-EFG0')).toBeNull();
    expect(normalizeEnrollCode('ABCD-EFG')).toBeNull();
    expect(normalizeEnrollCode(42)).toBeNull();
  });
});

describe('lances do tablet', () => {
  it('aceita lance ilegal (a súmula grava tudo) mas recusa formato quebrado', () => {
    expect(parsePlies([{ san: 'Ra5', fen: E4 }, { san: '–', fen: E4, draw: true }]))
      .toEqual([{ san: 'Ra5', fen: E4 }, { san: '–', fen: E4, draw: true }]);
    expect(parsePlies([{ san: 'e4', fen: E4, uci: 'e2e4' }])).toEqual([{ san: 'e4', fen: E4, uci: 'e2e4' }]);
    expect(parsePlies([{ san: 'e4', fen: E4, uci: 'e2-e4' }])).toBeNull();
    expect(parsePlies([{ san: 'e4', fen: 'lixo' }])).toBeNull();
    expect(parsePlies([{ san: '', fen: START }])).toBeNull();
    expect(parsePlies('e4')).toBeNull();
  });

  it('eventos exigem sequência e tipo simples', () => {
    expect(parseEvents(undefined)).toEqual([]);
    expect(parseEvents([{ seq: 1, kind: 'move', at: 5 }])).toEqual([{ seq: 1, kind: 'move', payload: {}, at: 5 }]);
    expect(parseEvents([{ seq: 0, kind: 'move' }])).toBeNull();
    expect(parseEvents([{ seq: 1, kind: 'DROP TABLE' }])).toBeNull();
  });
});

describe('atraso da transmissão', () => {
  const plies = [{ san: 'e4', fen: E4 }, { san: 'e5', fen: START }, { san: 'Nf3', fen: START }];

  it('lance igual mantém a hora; corrigido ou novo ganha a hora atual', () => {
    const times = mergePlyTimes(plies.slice(0, 2), [100, 200], plies, 900);
    expect(times).toEqual([100, 200, 900]);
    const corrected = mergePlyTimes(plies, [100, 200, 300], [plies[0], { san: 'c5', fen: START }, plies[2]], 900);
    expect(corrected).toEqual([100, 900, 900]);
  });

  it('mostra só o que passou do atraso', () => {
    const now = 20 * 60_000;
    const times = [now - 15 * 60_000, now - 9 * 60_000, now - 60_000];
    expect(visiblePlies(plies, times, 10, now)).toHaveLength(1);
    expect(visiblePlies(plies, times, 0, now)).toHaveLength(3);
  });
});

describe('PGN da súmula', () => {
  it('monta cabeçalho e lances com traço e oferta de empate', () => {
    const pgn = buildPgn({
      event: 'Aberto "Teste"', date: '2026.12.16', round: 2, board: 5, white: 'Ana', black: 'Bia', result: '1/2-1/2',
      plies: [{ san: 'e4', fen: E4 }, { san: '–', fen: E4 }, { san: 'Nf3', fen: E4, draw: true }],
    });
    expect(pgn).toContain('[Event "Aberto \\"Teste\\""]');
    expect(pgn).toContain('[Board "5"]');
    expect(pgn).toContain('1. e4 {traço} 2. Nf3 {=} 1/2-1/2');
  });
});
