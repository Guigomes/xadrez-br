import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { load } from 'cheerio';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import type { Tournament } from '@/types/database';
import { TournamentResultsPanel } from '@/components/admin/arbiter-rounds';

vi.mock('@/i18n/navigation', () => ({ useRouter: () => ({ push: vi.fn() }), Link: () => null }));
vi.mock('@/lib/hooks/use-auth', () => ({ useUser: () => ({ user: { id: 'mine' } }) }));
vi.mock('@/lib/hooks/use-native-rounds', () => ({
  useGroups: () => ({ data: [{ id: 'a', name: 'Sub7' }, { id: 'b', name: 'Sub9' }] }),
  useRoundTransition: () => ({}), useSetArbiterResult: () => ({}),
  arbiterResultMutationKey: vi.fn(), roundTransitionMutationKey: vi.fn(),
}));
vi.mock('@/lib/hooks/use-tournament', () => ({
  useTournamentRounds: () => ({ data: [
    { id: 'ra', pairing_group_id: 'a', status: 'ongoing', round_number: 1 },
    { id: 'rb', pairing_group_id: 'b', status: 'ongoing', round_number: 2 },
  ] }),
  roundPairingsOptions: (id: string) => ({ queryKey: ['pairings', id] }),
}));
vi.mock('@/lib/hooks/use-staff', () => ({
  useStaff: () => ({ data: [] }), useChangeBoardArbiter: () => ({}),
  useMyRoundPermissions: () => ({ data: { canFinish: true } }),
  boardArbitersOptions: (id: string) => ({ queryKey: ['assignments', id] }),
}));
vi.mock('@tanstack/react-query', () => ({
  useMutationState: () => [],
  useQueries: ({ queries }: { queries: { queryKey: [string, string] }[] }) =>
    queries.map(({ queryKey: [scope, id] }) => ({
      data: scope === 'assignments'
        ? [{ board_number: 1, user_id: id === 'a' ? 'mine' : 'other' }]
        : [{ pairing_id: id, board_number: 1, result: '*', is_bye: false, white_name: 'Brancas', black_name: 'Pretas' }],
    })),
}));
vi.mock('@/components/ui/spinner', () => ({ PageSpinner: () => null }));

const view = (isOrganizer: boolean, mode: Tournament['board_numbering'] = 'per_group', group?: string) => load(renderToStaticMarkup(
  <TournamentResultsPanel isOrganizer={isOrganizer} initialGroupId={group}
    tournament={{ id: 't', slug: 'teste', board_numbering: mode, status: 'ongoing', created_by: 'mine' } as Tournament} />,
));

describe('painel de resultados do torneio', () => {
  beforeAll(() => { vi.stubGlobal('React', React); });
  afterAll(() => vi.unstubAllGlobals());

  it('abre todos os grupos para o organizador e distingue números repetidos', () => {
    const $ = view(true);
    expect($('[data-board] h2').map((_, element) => $(element).text()).get()).toEqual(['Mesa 1 - Sub7', 'Mesa 1 - Sub9']);
    expect($('[aria-label="Resultado da mesa 1 - Sub9"]')).toHaveLength(1);
    expect($('select option').map((_, element) => $(element).text()).get()).toEqual(['Todos os grupos', 'Sub7', 'Sub9']);
  });

  it('começa pelas mesas do árbitro mesmo quando há partidas em outros grupos', () => {
    const $ = view(false);
    expect($('[data-board] h2').text()).toBe('Mesa 1 - Sub7');
    expect($('button[aria-pressed="true"]').text()).toContain('Só minhas mesas');
  });

  it('abre o grupo escolhido e não repete o grupo no rótulo da numeração contínua', () => {
    const $ = view(true, 'continuous', 'b');
    expect($('[data-board] h2').text()).toBe('Mesa 1');
    expect($('[data-board]').text()).toContain('Sub9 · Rodada 2');
    expect($('option[selected]').text()).toBe('Sub9');
  });
});
