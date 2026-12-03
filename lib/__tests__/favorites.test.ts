import { describe, expect, it } from 'vitest';
import { currentRoundForGroup, findFavoriteBoard } from '@/lib/tournament/favorites';
import type { Round, RoundPairingRow } from '@/types/database';

function round(over: Partial<Round>): Round {
  return {
    id: 'r', tournament_id: 't', round_number: 1, status: 'finished', pairing_group_id: null,
    published_at: null, created_at: '', updated_at: '', ...over,
  };
}

function pairing(over: Partial<RoundPairingRow>): RoundPairingRow {
  return {
    pairing_id: 'p', board_number: 1,
    white_tp_id: 'w', white_name: 'Branca', white_rating: 1500, white_rank: 1, white_score: 2,
    black_tp_id: 'b', black_name: 'Preto', black_rating: 1400, black_rank: 2, black_score: 1,
    result: '*', white_points: null, black_points: null, is_bye: false, manual_override: false,
    white_title: null, black_title: null, ...over,
  };
}

describe('currentRoundForGroup', () => {
  it('pega a rodada publicada mais avançada do grupo e ignora rascunho', () => {
    const rounds = [
      round({ id: 'a1', round_number: 1, pairing_group_id: 'A' }),
      round({ id: 'a2', round_number: 2, pairing_group_id: 'A', status: 'ongoing' }),
      round({ id: 'a3', round_number: 3, pairing_group_id: 'A', status: 'draft' }),
      round({ id: 'b1', round_number: 1, pairing_group_id: 'B' }),
    ];
    expect(currentRoundForGroup(rounds, 'A')?.id).toBe('a2');
    expect(currentRoundForGroup(rounds, 'B')?.id).toBe('b1');
  });

  it('devolve null sem rodada publicada', () => {
    expect(currentRoundForGroup([round({ status: 'draft' })], null)).toBeNull();
    expect(currentRoundForGroup([], 'A')).toBeNull();
  });

  it('grupo nulo só casa com rodadas sem grupo', () => {
    const rounds = [round({ id: 'x', pairing_group_id: 'A' }), round({ id: 'y', pairing_group_id: null })];
    expect(currentRoundForGroup(rounds, null)?.id).toBe('y');
  });
});

describe('findFavoriteBoard', () => {
  const pairings = [pairing({ pairing_id: '1', white_tp_id: 'w', black_tp_id: 'b', white_points: 1, black_points: 0 })];

  it('favorito de brancas: adversário é o preto', () => {
    const board = findFavoriteBoard(pairings, 'w');
    expect(board?.color).toBe('white');
    expect(board?.opponent.name).toBe('Preto');
    expect(board?.opponent.rating).toBe(1400);
    expect(board?.points).toBe(1);
  });

  it('favorito de pretas: adversário é o branco', () => {
    const board = findFavoriteBoard(pairings, 'b');
    expect(board?.color).toBe('black');
    expect(board?.opponent.name).toBe('Branca');
    expect(board?.points).toBe(0);
  });

  it('sem mesa na rodada devolve null', () => {
    expect(findFavoriteBoard(pairings, 'zzz')).toBeNull();
  });
});
