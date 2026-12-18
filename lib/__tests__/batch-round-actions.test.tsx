import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { load } from 'cheerio';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { PairingGroup, Tournament } from '@/types/database';
import { BatchRounds } from '@/components/admin/batch-rounds';

const fixture = vi.hoisted(() => ({
  rounds: [] as { id: string; round_number: number; status: string }[][],
  ready: true,
}));

vi.mock('@tanstack/react-query', () => ({
  useQueries: ({ combine }: { combine: (r: unknown[]) => unknown }) =>
    combine(fixture.rounds.map((data) => ({ data, isSuccess: fixture.ready }))),
  useQuery: vi.fn(),
  useQueryClient: vi.fn(),
}));
vi.mock('@/lib/hooks/use-native-rounds', () => ({
  groupRoundsQueryOptions: vi.fn(),
  fetchRequestedByeIds: vi.fn(),
  generateNextRoundForGroup: vi.fn(),
  invalidateRoundQueries: vi.fn(),
  publishRoundById: vi.fn(),
}));
vi.mock('@/lib/hooks/use-tournament', () => ({
  roundPairingsOptions: vi.fn(),
  useTournamentPlayers: () => ({ isSuccess: true, data: [{ pairing_group_id: 'a' }, { pairing_group_id: 'b' }] }),
}));
vi.mock('@/components/ui/modal', () => ({ Modal: () => null }));
vi.mock('@/i18n/navigation', () => ({ useRouter: () => ({ push: () => {} }), Link: ({ children }: { children?: unknown }) => children }));
vi.mock('@/components/ui/spinner', () => ({ Spinner: () => null }));

const groups = [{ id: 'a', name: 'A' }, { id: 'b', name: 'B' }] as PairingGroup[];
const round = (status: string, round_number = 1) => ({ id: `r${round_number}`, status, round_number });

function screen(status: Tournament['status'] = 'ongoing', allowBatch = true, allowFinish = false) {
  const tournament = { status, tournament_type: 'swiss', rounds_count: 5 } as Tournament;
  return load(renderToStaticMarkup(
    <BatchRounds tournament={tournament} groups={groups} selectedGroupId="a" onSelectGroup={() => {}} allowBatch={allowBatch} allowFinish={allowFinish} />,
  ));
}

function buttons(status?: Tournament['status'], allowFinish = false) {
  const $ = screen(status, true, allowFinish);
  $('[aria-hidden="true"]').remove();
  return $('button:not([aria-pressed]):not([aria-expanded])').map((_, button) => $(button).text().trim()).get();
}

describe('botão de rodada de todos os grupos', () => {
  beforeAll(() => { vi.stubGlobal('React', React); });
  afterAll(() => vi.unstubAllGlobals());
  beforeEach(() => {
    fixture.rounds = [[], []];
    fixture.ready = true;
  });

  it('mostra só Gerar quando todos podem gerar a próxima rodada', () => {
    expect(buttons()).toEqual(['Gerar rodada de todos']);
    fixture.rounds = [[round('finished')], [round('finished')]];
    expect(buttons()).toEqual(['Gerar rodada de todos']);
  });

  it('mostra só Publicar depois de gerar os rascunhos', () => {
    fixture.rounds = [[round('draft')], [round('draft')]];
    expect(buttons()).toEqual(['Publicar rodada de todos']);
  });

  it('mantém Gerar se faltar um rascunho na mesma rodada', () => {
    fixture.rounds = [[round('draft')], []];
    expect(buttons()).toEqual(['Gerar rodada de todos']);
  });

  it('não mostra ação enquanto faltam dados ou o torneio não começou', () => {
    fixture.ready = false;
    expect(buttons()).toEqual([]);
    fixture.ready = true;
    expect(buttons('registration_closed')).toEqual([]);
  });

  it('não mostra ação com rodada em andamento ou grupos em rodadas diferentes', () => {
    fixture.rounds = [[round('ongoing')], [round('ongoing')]];
    expect(buttons()).toEqual([]);
    fixture.rounds = [[round('finished')], [round('finished'), round('finished', 2)]];
    expect(buttons()).toEqual([]);
  });

  it('resume os grupos sem liberar ações para quem só consulta as rodadas', () => {
    fixture.rounds = [[round('finished'), round('ongoing', 2)], [round('finished'), round('draft', 2)]];
    vi.stubGlobal('window', { localStorage: { getItem: () => '0', setItem: () => {} } });
    let $;
    try { $ = screen('ongoing', false); } finally { vi.stubGlobal('window', undefined); }
    const overview = $('section[aria-label="Andamento por grupo"]');
    expect(overview.find('button[aria-pressed="true"]').text()).toMatch(/Rodada 2.*Em andamento.*1 de 5 encerradas/);
    expect(overview.find('button[aria-pressed="false"]').text()).toContain('Rascunho');
    expect($('button:not([aria-pressed]):not([aria-expanded])')).toHaveLength(0);
  });

  it('começa recolhido e abre quando o navegador guardou essa escolha', () => {
    fixture.rounds = [[round('finished'), round('ongoing', 2)], [round('draft')]];
    vi.stubGlobal('window', { localStorage: { getItem: () => '0', setItem: () => {} } });
    try {
      expect(screen()('button[aria-expanded="true"]').text()).toContain('Ocultar');
    } finally {
      vi.stubGlobal('window', undefined);
    }
    vi.stubGlobal('window', { localStorage: { getItem: () => null, setItem: () => {} } });
    try {
      const $ = screen();
      const overview = $('section[aria-label="Andamento por grupo"]');
      expect(overview.find('button[aria-expanded="false"]').text()).toContain('Mostrar todos os grupos');
      expect(overview.find('ul')).toHaveLength(0);
      const options = overview.find('select option').map((_, o) => $(o).text()).get();
      expect(options).toEqual(['A · Rodada 2 (em andamento)', 'B · Rodada 1 (rascunho)']);
      expect(overview.find('select option[selected]').attr('value')).toBe('a');
    } finally {
      vi.stubGlobal('window', undefined);
    }
  });

  it('oferece Encerrar rodada de todos com grupo em andamento, só para quem pode encerrar', () => {
    fixture.rounds = [[round('ongoing')], [round('ongoing')]];
    expect(buttons('ongoing', true)).toEqual(['Encerrar rodada de todos']);
    expect(buttons('ongoing', false)).toEqual([]);
    // Um grupo ainda em rascunho não impede encerrar o outro.
    fixture.rounds = [[round('ongoing')], [round('draft')]];
    expect(buttons('ongoing', true)).toContain('Encerrar rodada de todos');
    fixture.rounds = [[round('finished')], [round('finished')]];
    expect(buttons('ongoing', true)).toEqual(['Gerar rodada de todos']);
  });
});

