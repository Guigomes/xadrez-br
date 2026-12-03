import { readFileSync } from 'node:fs';
import React from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { isUuid, tournamentPlayerHref } from '../tournament/player-link';

const tpId = 'b0797fcc-f7d0-41a4-9adc-1ba9c1123263';
const mocks = vi.hoisted(() => ({
  tournament: { id: 'event' } as { id: string } | null,
  row: null as Record<string, string> | null,
  filters: [] as [string, string][],
  redirect: vi.fn((): never => { throw new Error('REDIRECT'); }),
  notFound: vi.fn((): never => { throw new Error('NOT_FOUND'); }),
}));
vi.mock('next/navigation', () => ({ notFound: mocks.notFound }));
vi.mock('@/i18n/navigation', () => ({ redirect: mocks.redirect }));
vi.mock('@/lib/data/tournament-page-data', () => ({
  getTournamentPageData: async () => (mocks.tournament ? { tournament: mocks.tournament } : null),
}));
vi.mock('@/lib/supabase/server', () => ({
  createClient: async () => ({
    from: (table: string) => {
      expect(table).toBe('tournament_players');
      const chain = {
        select: () => chain,
        eq: (column: string, value: string) => { mocks.filters.push([column, value]); return chain; },
        maybeSingle: async () => ({ data: mocks.row, error: null }),
      };
      return chain;
    },
  }),
}));
vi.mock('@/lib/tournament/player-link', async () => import('../tournament/player-link'));
vi.mock('../../app/[locale]/torneios/[slug]/jogadores/[tpId]/tournament-player-view', () => ({
  TournamentPlayerView: (props: { slug: string; tpId: string }) => props,
}));
import PlayerTournamentPage from '../../app/[locale]/torneios/[slug]/jogadores/[tpId]/page';

// A página é TSX compilada no modo clássico neste ambiente de teste.
vi.stubGlobal('React', React);

const open = (key: string, query: Record<string, string> = {}) => PlayerTournamentPage({
  params: Promise.resolve({ locale: 'pt', slug: 'final-2026', tpId: key }),
  searchParams: Promise.resolve(query),
});

describe('link do enxadrista no torneio', () => {
  it('usa o slug quando a tela o tem, senão o UUID', () => {
    expect(tournamentPlayerHref('final-2026', { id: tpId, slug: 'vitor-gabriel-felix-vilela' })).toBe('/torneios/final-2026/jogadores/vitor-gabriel-felix-vilela');
    expect(tournamentPlayerHref('final-2026', { id: tpId }, 'grupo')).toBe(`/torneios/final-2026/jogadores/${tpId}?group=grupo`);
    expect(isUuid(tpId)).toBe(true);
    expect(isUuid('vitor-gabriel-felix-vilela')).toBe(false);
  });
});

describe('página do enxadrista no torneio', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.tournament = { id: 'event' }; mocks.row = null; mocks.filters = [];
  });
  it('abre pelo slug, procurando só dentro do torneio', async () => {
    mocks.row = { id: tpId };
    const view = await open('vitor-gabriel-felix-vilela') as unknown as { props: { tpId: string } };
    expect(view.props.tpId).toBe(tpId);
    expect(mocks.filters).toEqual([['tournament_id', 'event'], ['slug', 'vitor-gabriel-felix-vilela']]);
  });
  it('redireciona o UUID antigo para o slug, mantendo a query', async () => {
    mocks.row = { slug: 'vitor-gabriel-felix-vilela' };
    await expect(open(tpId, { group: 'u11' })).rejects.toThrow('REDIRECT');
    expect(mocks.redirect).toHaveBeenCalledWith({ href: '/torneios/final-2026/jogadores/vitor-gabriel-felix-vilela?group=u11', locale: 'pt' });
    expect(mocks.filters).toEqual([['id', tpId], ['tournament_id', 'event']]);
  });
  it('UUID de outro torneio ou sem slug não redireciona: mostra como antes', async () => {
    const view = await open(tpId) as unknown as { props: { tpId: string } };
    expect(view.props.tpId).toBe(tpId);
    expect(mocks.redirect).not.toHaveBeenCalled();
  });
  it('slug desconhecido ou torneio inexistente dá 404', async () => {
    await expect(open('ninguem')).rejects.toThrow('NOT_FOUND');
    mocks.tournament = null;
    await expect(open('vitor-gabriel-felix-vilela')).rejects.toThrow('NOT_FOUND');
  });
});

describe('migration do slug', () => {
  it('slug estável por torneio, preenchido no insert e sem regravar updated_at no backfill', () => {
    const sql = readFileSync(new URL('../../supabase/migrations/20261203100000_tournament_player_slug.sql', import.meta.url), 'utf8');
    expect(sql).toContain('on public.tournament_players (tournament_id, slug)');
    expect(sql).toContain('before insert or update of slug on public.tournament_players');
    expect(sql).toContain('disable trigger trg_tournament_players_updated');
    expect(sql).toContain('enable trigger trg_tournament_players_updated');
    expect(sql).toContain('pg_advisory_xact_lock');
  });
});
