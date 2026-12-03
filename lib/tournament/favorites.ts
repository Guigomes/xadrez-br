import type { Round, RoundPairingRow } from '@/types/database';

/**
 * Rodada "atual" de um grupo de emparceiramento: a mais avançada já publicada (rascunho não conta).
 * Cada grupo anda no seu ritmo, então a aba de favoritos resolve a rodada por grupo, não pelo
 * número global do torneio.
 */
export function currentRoundForGroup(rounds: Round[], groupId: string | null): Round | null {
  let current: Round | null = null;
  for (const round of rounds) {
    if (round.status === 'draft' || (round.pairing_group_id ?? null) !== (groupId ?? null)) continue;
    if (!current || round.round_number > current.round_number) current = round;
  }
  return current;
}

export interface FavoriteBoard {
  pairing: RoundPairingRow;
  color: 'white' | 'black';
  opponent: {
    tpId: string | null;
    name: string;
    fideName: string | null;
    title: string | null;
    rating: number | null;
    score: number | null;
    federation: string | null;
  };
  /** Pontos do favorito nesta partida (null enquanto não há resultado). */
  points: number | null;
}

/** Mesa do favorito na rodada, com a cor dele e os dados do adversário. */
export function findFavoriteBoard(pairings: RoundPairingRow[], tpId: string): FavoriteBoard | null {
  for (const pairing of pairings) {
    if (pairing.white_tp_id === tpId) {
      return {
        pairing,
        color: 'white',
        opponent: {
          tpId: pairing.black_tp_id,
          name: pairing.black_name,
          fideName: pairing.black_fide_name ?? null,
          title: pairing.black_title,
          rating: pairing.black_rating,
          score: pairing.black_score,
          federation: pairing.black_federation ?? null,
        },
        points: pairing.white_points,
      };
    }
    if (pairing.black_tp_id === tpId) {
      return {
        pairing,
        color: 'black',
        opponent: {
          tpId: pairing.white_tp_id,
          name: pairing.white_name,
          fideName: pairing.white_fide_name ?? null,
          title: pairing.white_title,
          rating: pairing.white_rating,
          score: pairing.white_score,
          federation: pairing.white_federation ?? null,
        },
        points: pairing.black_points,
      };
    }
  }
  return null;
}
