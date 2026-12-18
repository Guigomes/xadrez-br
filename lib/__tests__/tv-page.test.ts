import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { load } from 'cheerio';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  tournament: { id: 'tv-test', name: 'Torneio da TV', city: 'Cidade', state: 'MS', is_public: true, status: 'ongoing', tv_settings: null as unknown },
  rounds: [] as { id: string; round_number: number; status: string; published_at: string | null; pairing_groups: { name: string } }[],
  groupCount: 1,
  standings: [] as { tp_id: string; pairing_group_id: string; rank: number; points: number }[],
  standingsError: false,
  rpc: vi.fn(), client: vi.fn(), filters: [] as string[][], error: false,
  display: vi.fn(),
  role: null as string | null, authError: false, profileError: false,
}));
vi.mock('@supabase/supabase-js', () => ({ createClient: mocks.client }));
vi.mock('@/lib/supabase/server', () => ({ createClient: async () => ({
  auth: { getUser: async () => ({ data: { user: mocks.role ? { id: 'viewer', is_anonymous: false } : null }, error: mocks.authError ? new Error('auth failed') : null }) },
  from: () => ({ select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: { role: mocks.role }, error: mocks.profileError ? new Error('profile failed') : null }) }) }) }),
}) }));
vi.mock('next/navigation', () => ({ notFound: () => { throw new Error('NOT_FOUND'); } }));
vi.mock('next-intl/server', () => ({ getLocale: async () => 'pt-BR' }));
vi.mock('qrcode', () => ({ default: { toString: async () => '<svg></svg>' } }));
vi.mock('@/lib/seo', () => ({ siteUrl: () => 'https://example.test' }));
vi.mock('@/lib/tournament/branding', async () => import('../tournament/branding'));
vi.mock('@/components/tournament/tournament-logo', async () => import('../../components/tournament/tournament-logo'));
vi.mock('@/components/tournament/tv-controls', () => ({ TvControls: ({ tournamentId }: { tournamentId: string }) => React.createElement('div', { 'data-tv': tournamentId }) }));
vi.mock('@/components/tournament/tv-pairing-card', () => ({ TvPairingCard: ({ pairing }: { pairing: { pairing_id: string } }) => React.createElement('article', null, pairing.pairing_id) }));
vi.mock('@/components/tournament/tv-display', () => ({ TvDisplay: (props: { header: React.ReactNode; rounds: React.ReactNode; standings: React.ReactNode; podium?: React.ReactNode; initialMode?: string }) => { mocks.display(props); return React.createElement('main', null, props.header, props.rounds, props.standings, props.podium); } }));
vi.mock('@/lib/tournament/podium', async () => import('../tournament/podium'));
vi.mock('@/components/tournament/tv-podium', () => ({ TvPodium: () => React.createElement('div', { 'data-podium': true }, 'Premiação') }));
vi.mock('@/components/tournament/tv-standings', () => ({ TvStandings: ({ rows }: { rows: { tp_id: string }[] }) => React.createElement('div', { 'data-standings': true }, rows.map((row) => row.tp_id).join(',')) }));
import TvPage from '../../app/[locale]/torneios/[slug]/painel/page';

describe('public TV page', () => {
  beforeEach(() => {
    vi.stubGlobal('React', React);
    mocks.tournament.id = 'tv-test';
    mocks.display.mockClear();
    mocks.role = null; mocks.authError = false; mocks.profileError = false;
    mocks.tournament.status = 'ongoing'; mocks.tournament.is_public = true; mocks.tournament.tv_settings = null;
    mocks.rounds = []; mocks.filters = []; mocks.groupCount = 1; mocks.error = false;
    mocks.standings = []; mocks.standingsError = false;
    mocks.rpc.mockReset().mockImplementation(async (name: string) => name === 'get_tournament_standings'
      ? { data: mocks.standings, error: mocks.standingsError ? new Error('unavailable') : null }
      : { data: [{ pairing_id: 'published-game' }], error: null });
    mocks.client.mockReset().mockReturnValue({ rpc: mocks.rpc, from: (table: string) => {
      let statuses: string[] = [];
      const result = () => ({
        data: table === 'tournaments' ? mocks.tournament : table === 'rounds'
          ? mocks.rounds.filter((r) => statuses.includes(r.status)).sort((a, b) => b.round_number - a.round_number)
          : Array.from({ length: mocks.groupCount }, (_, index) => ({ id: `group-${index}`, name: index ? 'Outro grupo' : 'Sub-10' })),
        count: mocks.groupCount, error: mocks.error ? new Error('database unavailable') : null,
      });
      const query = {
        select: () => query, eq: () => query, order: () => query,
        in: (_column: string, values: string[]) => { statuses = values; mocks.filters.push(values); return query; },
        maybeSingle: async () => result(),
        then: (resolve: (value: ReturnType<typeof result>) => unknown) => Promise.resolve(result()).then(resolve),
      };
      return query;
    } });
  });
  afterEach(() => vi.unstubAllGlobals());
  const render = async (grupo?: string) => renderToStaticMarkup(await TvPage({ params: Promise.resolve({ slug: 'tv-test' }), searchParams: Promise.resolve({ grupo }) }));
  const round = (id: string, n: number, status: string, group = 'group-0') => ({ id, round_number: n, status, published_at: '2026-10-31T12:00:00Z', pairing_group_id: group, pairing_groups: { name: 'Sub-10' } });

  it('uses a cookie-free public client, including when an organizer opens the TV', async () => {
    await render();
    expect(mocks.client.mock.calls[0][2]).toEqual({ auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } });
    expect(mocks.filters).toEqual([['ongoing', 'finished']]);
  });

  it.each(['draft', 'pending'])('does not select a %s round or call its privileged pairing RPC', async (status) => {
    mocks.rounds = [round('secret', 2, status)];
    expect(await render()).toContain('Aguardando a próxima rodada');
    expect(mocks.rpc.mock.calls.some(([name]) => name === 'get_round_pairings')).toBe(false);
  });

  it('prioritizes ongoing pairings over an already finished category', async () => {
    mocks.rounds = [round('done', 3, 'finished'), round('current', 2, 'ongoing')];
    const html = await render();
    expect(html).toContain('published-game');
    expect(html).toContain('data-tv="tv-test"');
    expect(mocks.rpc).toHaveBeenCalledWith('get_round_pairings', { p_round_id: 'current' });
    expect(mocks.display.mock.calls.at(-1)?.[0].roundState).toEqual({ id: 'current', number: 2, status: 'ongoing', publishedAt: '2026-10-31T12:00:00Z' });
  });

  it('retains the latest finished results between rounds without exposing the next draft', async () => {
    mocks.rounds = [round('draft', 3, 'draft'), round('last', 2, 'finished'), round('old', 1, 'finished')];
    const html = await render();
    expect(html).toContain('Finalizada · aguardando a próxima rodada');
    expect(mocks.rpc).toHaveBeenCalledWith('get_round_pairings', { p_round_id: 'last' });
    expect(mocks.display.mock.calls.at(-1)?.[0].roundState.status).toBe('finished');
    expect(mocks.display.mock.calls.at(-1)?.[0].tournamentEnded).toBe(false);
  });

  it('keeps nine boards in one ordered list with shared column headings, not a two-card grid', async () => {
    mocks.rounds = [round('current', 1, 'ongoing')];
    mocks.rpc.mockImplementation(async (name: string) => ({
      data: name === 'get_tournament_standings' ? [] : Array.from({ length: 9 }, (_, index) => ({ pairing_id: `board-${index + 1}` })),
      error: null,
    }));
    const $ = load(await render());
    const list = $('[data-tv-pairing-list]');
    expect(list).toHaveLength(1);
    expect(list.find('[role="list"] > article')).toHaveLength(9);
    expect(list.find('article').map((_, row) => $(row).text()).get()).toEqual(
      Array.from({ length: 9 }, (_, index) => `board-${index + 1}`),
    );
    expect(list.find('[aria-hidden="true"]').text()).toContain('MesaBrancasResultadoPretas');
    expect(list.hasClass('2xl:grid-cols-2')).toBe(false);
    // Rodada, grupo e títulos das colunas presos no topo; só as mesas rolam.
    const sticky = list.find('[data-tv-sticky]');
    expect(sticky.hasClass('sticky')).toBe(true);
    expect(sticky.find('h2').text()).toContain('Rodada');
    expect(sticky.find('[role="list"]')).toHaveLength(0);
  });

  it('labels the final round as a finished tournament, not waiting for another round', async () => {
    mocks.tournament.status = 'finished'; mocks.rounds = [round('last', 6, 'finished')];
    const html = await render();
    expect(html).toContain('Torneio encerrado');
    expect(html).not.toContain('aguardando a próxima rodada');
    expect(mocks.display.mock.calls.at(-1)?.[0].tournamentEnded).toBe(true);
  });

  it('shows the group name only when there are multiple groups', async () => {
    mocks.rounds = [round('current', 1, 'ongoing')]; mocks.groupCount = 2;
    expect(await render()).toContain('Sub-10');
    mocks.groupCount = 1;
    expect(await render()).not.toContain('Sub-10');
  });

  it('rejects draft tournaments regardless of the public-list flag', async () => {
    mocks.tournament.status = 'draft'; await expect(render()).rejects.toThrow('NOT_FOUND');
    mocks.tournament.is_public = false;
    await expect(render()).rejects.toThrow('NOT_FOUND');
  });

  it('opens an unlisted tournament by direct link without login and keeps the QR and published games', async () => {
    mocks.tournament.is_public = false;
    mocks.rounds = [round('draft', 4, 'draft'), round('current', 3, 'ongoing')];
    const html = await render();
    expect(html).toContain('Torneio da TV');
    expect(html).toContain('published-game');
    expect(html).toContain('acompanhe pelo celular');
    expect(mocks.filters).toEqual([['ongoing', 'finished']]);
    expect(mocks.rpc).toHaveBeenCalledWith('get_round_pairings', { p_round_id: 'current' });
  });

  it('does not present a query failure as an empty waiting room', async () => {
    mocks.error = true; await expect(render()).rejects.toThrow('Não foi possível');
    mocks.error = false; mocks.rounds = [round('current', 1, 'ongoing')];
    mocks.rpc.mockImplementation(async (name: string) => name === 'get_tournament_standings'
      ? { data: [], error: null }
      : { data: null, error: new Error('unavailable') });
    await expect(render()).rejects.toThrow('Não foi possível carregar as mesas');
  });

  it('loads live standings with the same public client and keeps the selected group only', async () => {
    mocks.groupCount = 2; mocks.rounds = [round('current', 2, 'ongoing')];
    mocks.standings = [
      { tp_id: 'rank-first', pairing_group_id: 'group-0', rank: 1, points: 1.5 },
      { tp_id: 'other-group', pairing_group_id: 'group-1', rank: 1, points: 2 },
      { tp_id: 'rank-second', pairing_group_id: 'group-0', rank: 2, points: 1 },
    ];
    const html = await render();
    expect(html).toContain('rank-first,rank-second');
    expect(html).not.toContain('other-group');
    expect(mocks.rpc).toHaveBeenCalledWith('get_tournament_standings', { p_tournament_id: 'tv-test' });
  });

  it('can show the initial standings before a round is published', async () => {
    mocks.standings = [{ tp_id: 'initial-player', pairing_group_id: 'group-0', rank: 1, points: 0 }];
    expect(await render()).toContain('initial-player');
    expect(mocks.rpc.mock.calls.some(([name]) => name === 'get_round_pairings')).toBe(false);
  });

  it('does not disguise a standings failure as an empty ranking', async () => {
    mocks.standingsError = true;
    await expect(render()).rejects.toThrow('Não foi possível carregar a classificação');
  });

  it('shows the Chess And Kids logo only on the original event, not a copy', async () => {
    mocks.tournament.id = '23cdc35b-b47a-4424-8cac-a32d878bd328';
    expect(await render()).toContain('alt="Logo Chess And Kids"');
    mocks.tournament.id = '01980ef8-a405-4bb5-b8bb-1550ed47ea00';
    expect(await render()).not.toContain('Logo Chess And Kids');
  });

  it('makes podium mode available only for a truly finished tournament', async () => {
    mocks.role = 'admin';
    await render(); expect(mocks.display.mock.calls[0][0].podium).toBeUndefined();
    mocks.tournament.status = 'finished';
    const html = await render(); expect(html).toContain('data-podium');
    expect(mocks.display.mock.calls.at(-1)?.[0].initialMode).toBe('alternate');
  });
  it('opens the final-standings podium link directly, but does not bypass the ongoing gate', async () => {
    mocks.role = 'admin';
    const params = Promise.resolve({ slug: 'test' });
    const searchParams = Promise.resolve({ exibir: 'podio' });
    mocks.tournament.status = 'finished';
    renderToStaticMarkup(await TvPage({ params, searchParams }));
    expect(mocks.display.mock.calls.at(-1)?.[0].initialMode).toBe('podium');
    mocks.tournament.status = 'ongoing';
    renderToStaticMarkup(await TvPage({ params, searchParams }));
    expect(mocks.display.mock.calls.at(-1)?.[0].initialMode).toBe('alternate');
  });
  it.each([null, 'organizer', 'arbiter', 'public_user'])('does not send the podium to a %s viewer, even by direct link', async (role) => {
    mocks.role = role; mocks.tournament.status = 'finished';
    const html = renderToStaticMarkup(await TvPage({
      params: Promise.resolve({ slug: 'test' }), searchParams: Promise.resolve({ exibir: 'podio' }),
    }));
    expect(html).not.toContain('data-podium');
    expect(html).toContain('data-standings');
    expect(mocks.display.mock.calls.at(-1)?.[0].podium).toBeUndefined();
    // Sem pódio, o pedido de pódio cai no modo padrão da configuração (Alternar).
    expect(mocks.display.mock.calls.at(-1)?.[0].initialMode).toBe('alternate');
  });
  it.each(['authError', 'profileError'] as const)('withholds the podium on %s without hiding the public TV', async (error) => {
    mocks.role = 'admin'; mocks.tournament.status = 'finished'; mocks[error] = true;
    expect(await render()).not.toContain('data-podium');
    expect(mocks.display.mock.calls.at(-1)?.[0].podium).toBeUndefined();
  });
it('shows one group at a time, chosen by ?grupo=, with a group selector only when there are several', async () => {
    mocks.groupCount = 2;
    mocks.rounds = [round('sub10-r2', 2, 'ongoing'), round('outro-r3', 3, 'finished', 'group-1'), round('outro-r4', 4, 'ongoing', 'group-1')];
    await render();
    // Sem escolha: primeiro grupo na ordem (Sub-10 antes de "Outro grupo") com rodada em andamento.
    expect(mocks.rpc).toHaveBeenCalledWith('get_round_pairings', { p_round_id: 'sub10-r2' });
    const select = mocks.display.mock.calls.at(-1)?.[0].groupSelect;
    expect(select?.props).toMatchObject({ selectedId: 'group-0', groups: [{ id: 'group-0', name: 'Sub-10' }, { id: 'group-1', name: 'Outro grupo' }] });

    mocks.rpc.mockClear();
    const html = await render('group-1');
    expect(mocks.rpc).toHaveBeenCalledWith('get_round_pairings', { p_round_id: 'outro-r4' });
    expect(mocks.display.mock.calls.at(-1)?.[0].groupSelect?.props.selectedId).toBe('group-1');
    expect(html).toContain('Outro grupo');

    mocks.rpc.mockClear();
    await render('grupo-de-outro-torneio');
    expect(mocks.rpc).toHaveBeenCalledWith('get_round_pairings', { p_round_id: 'sub10-r2' });

    mocks.rpc.mockClear();
    mocks.rounds = [round('sub10-r5', 5, 'finished'), round('outro-r4', 4, 'ongoing', 'group-1')];
    await render();
    expect(mocks.rpc).toHaveBeenCalledWith('get_round_pairings', { p_round_id: 'outro-r4' });

    mocks.groupCount = 1; mocks.rounds = [round('only', 1, 'ongoing')];
    await render();
    expect(mocks.display.mock.calls.at(-1)?.[0].groupSelect).toBeUndefined();
  });

  it('waits on the chosen group even when another group has a round', async () => {
    mocks.groupCount = 2; mocks.rounds = [round('sub10-r1', 1, 'ongoing')];
    const html = await render('group-1');
    expect(html).toContain('Aguardando a próxima rodada');
    expect(html).toContain('Outro grupo');
    expect(mocks.rpc.mock.calls.some(([name]) => name === 'get_round_pairings')).toBe(false);
  });

  it('applies the organizer settings: mode, timing and a fixed group', async () => {
    mocks.groupCount = 2;
    mocks.rounds = [round('sub10-r1', 1, 'ongoing'), round('outro-r1', 1, 'ongoing', 'group-1')];
    mocks.tournament.tv_settings = { display: 'standings', groups: 'group-1', screenSeconds: 30, rowsPerMinute: 20, edgePauseSeconds: 3 };
    await render();
    const props = mocks.display.mock.calls.at(-1)?.[0];
    expect(props.initialMode).toBe('standings');
    expect(props.timing).toEqual({ fitMs: 30_000, topHoldMs: 3000, bottomHoldMs: 3000, rowsPerMinute: 20 });
    expect(props.groupSelect.props).toMatchObject({ selectedId: 'group-1', rotating: false, canRotate: true });
    expect(props.rotateTo).toBeNull();
    expect(mocks.rpc).toHaveBeenCalledWith('get_round_pairings', { p_round_id: 'outro-r1' });
  });

  it('rotates through the groups with published rounds by default', async () => {
    mocks.groupCount = 2;
    mocks.rounds = [round('sub10-r1', 1, 'ongoing'), round('outro-r1', 1, 'ongoing', 'group-1')];
    await render();
    let props = mocks.display.mock.calls.at(-1)?.[0];
    expect(props.groupSelect.props).toMatchObject({ selectedId: 'group-0', rotating: true, canRotate: true });
    expect(props.rotateTo).toBe('group-1');
    // Escolher um grupo na TV para o rodízio; ?rodizio=1 (navegação do próprio rodízio) mantém.
    await render('group-1');
    expect(mocks.display.mock.calls.at(-1)?.[0].rotateTo).toBeNull();
    renderToStaticMarkup(await TvPage({ params: Promise.resolve({ slug: 'tv-test' }), searchParams: Promise.resolve({ grupo: 'group-1', rodizio: '1' }) }));
    props = mocks.display.mock.calls.at(-1)?.[0];
    expect(props.rotateTo).toBe('group-0');
    // Só um grupo com rodada: nada para revezar.
    mocks.rounds = [round('sub10-r1', 1, 'ongoing')];
    await render();
    expect(mocks.display.mock.calls.at(-1)?.[0].rotateTo).toBeNull();
  });
});
