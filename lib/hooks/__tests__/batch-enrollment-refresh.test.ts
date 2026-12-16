import type { MutationObserverOptions, QueryClient as QueryClientType } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  client: null as QueryClientType | null,
  rpc: vi.fn(),
}));

vi.mock('@tanstack/react-query', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@tanstack/react-query')>();
  return {
    ...actual,
    useQueryClient: () => mocks.client,
    useMutation: (options: MutationObserverOptions) => ({
      mutateAsync: new actual.MutationObserver(mocks.client!, options).mutate,
    }),
  };
});

vi.mock('@/lib/supabase/client', () => ({
  createClient: () => ({
    from: (table: string) => {
      const query = {
        select: () => query,
        eq: () => query,
        insert: () => query,
        single: async () => ({
          data: table === 'tournaments' ? { max_participants: null } : { id: 'participant' },
          error: null,
        }),
      };
      return query;
    },
    rpc: mocks.rpc,
  }),
}));

import { QueryClient, QueryObserver } from '@tanstack/react-query';
import { useSyncCbxRating } from '../use-player';
import { invalidateTournamentPlayerLists, tournamentKeys, useAddTournamentPlayer } from '../use-tournament';

const tournamentId = 'tournament';
let unsubscribe: (() => void)[];

function watchLists() {
  return [tournamentKeys.players(tournamentId), ['registrations', tournamentId], ['organizer-subscription', tournamentId]]
    .map((queryKey) => {
      const queryFn = vi.fn(async () => []);
      const observer = new QueryObserver(mocks.client!, { queryKey, queryFn, initialData: [], refetchOnMount: false });
      unsubscribe.push(observer.subscribe(() => {}));
      return queryFn;
    });
}

describe('atualização das listas na inclusão de participantes', () => {
  beforeEach(() => {
    mocks.client = new QueryClient();
    mocks.rpc.mockReset().mockResolvedValue({ error: null });
    unsubscribe = [];
  });
  afterEach(() => {
    unsubscribe.forEach((stop) => stop());
    mocks.client?.clear();
    vi.unstubAllGlobals();
  });

  it('mantém a atualização automática na inclusão individual', async () => {
    const reads = watchLists();
    await useAddTournamentPlayer(tournamentId).mutateAsync({ player_id: 'player' });
    expect(reads.map((read) => read.mock.calls.length)).toEqual([1, 1, 1]);
  });

  it('grava oito inscrições mantendo as listas intactas até a única atualização do lote', async () => {
    const reads = watchLists();
    const mutation = useAddTournamentPlayer(tournamentId, { refetchOnSettled: false });
    for (let i = 1; i <= 8; i++) {
      await mutation.mutateAsync({ player_id: `player-${i}`, account_player_id: `student-${i}` });
    }
    expect(mocks.rpc).toHaveBeenCalledTimes(8);
    expect(reads.map((read) => read.mock.calls.length)).toEqual([0, 0, 0]);
    await invalidateTournamentPlayerLists(mocks.client!, tournamentId);
    expect(reads.map((read) => read.mock.calls.length)).toEqual([1, 1, 1]);
  });

  it('não recarrega a lista a cada resposta da CBX no lote, mas mantém o padrão fora dele', async () => {
    const [readPlayers] = watchLists();
    vi.stubGlobal('fetch', vi.fn(async () => Response.json({ fromCache: false })));
    await useSyncCbxRating(tournamentId, { refetchOnSuccess: false }).mutateAsync('player');
    expect(readPlayers).not.toHaveBeenCalled();
    await useSyncCbxRating(tournamentId).mutateAsync('player');
    expect(readPlayers).toHaveBeenCalledTimes(1);
  });
});
