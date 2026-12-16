import React, { type PropsWithChildren } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { load } from 'cheerio';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const fixtures = vi.hoisted(() => ({ own: [] as Record<string, unknown>[] }));

vi.mock('@/i18n/navigation', () => ({
  Link: ({ children, ...props }: PropsWithChildren<{ href: string }>) => React.createElement('a', props, children),
}));
vi.mock('@/components/mascot/gambito', () => ({ Gambito: () => null }));
vi.mock('@/components/tournament/state-filter', () => ({ StateFilter: () => null }));
vi.mock('@/components/tournament/tournament-card', () => ({ TournamentCard: () => null }));
vi.mock('@/components/news/news-card', () => ({ NewsCard: () => null }));
vi.mock('@/components/feedback/whatsapp-feedback', () => ({
  WhatsappFeedback: () => React.createElement('div', { id: 'whatsapp-feedback' }),
}));
vi.mock('@/components/promo/promo-banner', () => ({ PromoBanner: () => null }));
vi.mock('@/lib/data/promo', () => ({ isPromoBannerEnabled: async () => false }));
vi.mock('@/lib/guia', () => ({ listArticles: () => [] }));
vi.mock('@/lib/supabase/server', () => ({
  createClient: async () => ({
    from(table: string) {
      const query = Promise.resolve({ data: table === 'tournaments' ? fixtures.own : [] });
      const chain = () => request;
      const request = Object.assign(query, { select: chain, eq: chain, neq: chain, in: chain, order: chain, limit: chain, lte: chain, gte: chain });
      return request;
    },
    rpc: async (_name: string, { p_status }: { p_status: string }) => ({
      data: ['ongoing', 'registration', 'finished'].includes(p_status)
        ? [{ id: p_status, start_date: '2026-12-16', name: p_status }]
        : [],
    }),
  }),
}));

import { MarketingHome } from '@/components/home/marketing-home';
import { OrganizerDashboard } from '@/components/home/organizer-dashboard';

function ownTournament(slug: string, status: string, displayStatus = status) {
  return {
    id: slug, slug, name: slug, status, tournament_display_status: displayStatus,
    start_date: '2026-12-16', is_public: true, rounds_count: 5, city: 'Anajás', state: 'PA',
  };
}

describe('prioridade dos torneios na home', () => {
  beforeEach(() => {
    vi.stubGlobal('React', React);
    fixtures.own = [];
  });
  afterEach(() => vi.unstubAllGlobals());

  it('não deixa históricos mais recentes tomar o lugar dos torneios ativos da conta', async () => {
    fixtures.own = [
      ownTournament('encerrado', 'finished'),
      ownTournament('cancelado', 'cancelled'),
      ownTournament('importado-ja-encerrado', 'ongoing', 'finished'),
      ownTournament('torneio-novo', 'registration'),
      ownTournament('em-preparacao', 'draft'),
    ];
    const dashboard = await OrganizerDashboard({ userId: 'user', userName: null, uf: 'PA' });
    const $ = load(renderToStaticMarkup(dashboard));
    const links = $('a.card').map((_, link) => $(link).attr('href')).get();
    expect(links).toEqual(['/admin/torneios/torneio-novo', '/admin/torneios/em-preparacao/editar']);
    expect($('a[href="/admin"]').text()).toContain('meus torneios');
  });

  it('mostra os próximos torneios quando a conta só tem histórico', async () => {
    fixtures.own = [ownTournament('meu-encerrado', 'finished')];
    const dashboard = await OrganizerDashboard({ userId: 'user', userName: null, uf: 'PA' });
    const $ = load(renderToStaticMarkup(await MarketingHome({ uf: 'PA', dashboard })));
    expect($('a.card[href*="/meu-encerrado"]')).toHaveLength(0);
    expect($('a[href="/admin"]').text()).toContain('meus torneios');

    const order = $('h2, #whatsapp-feedback').map((_, node) => $(node).attr('id') ?? $(node).text()).get();
    const upcoming = order.indexOf('Próximos torneios');
    const ongoing = order.indexOf('Acontecendo agora');
    const finished = order.indexOf('Finalizados');
    expect(upcoming).toBeGreaterThanOrEqual(0);
    expect(ongoing).toBeGreaterThan(upcoming);
    expect(finished).toBeGreaterThan(ongoing);
    expect(order.indexOf('whatsapp-feedback')).toBeGreaterThan(finished);
  });
});
