import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { load } from 'cheerio';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

const fixture = vi.hoisted(() => ({ status: 'finished', role: 'organizer' as string | null }));

vi.mock('@/i18n/navigation', () => ({
  useRouter: () => ({ push: () => {} }),
  Link: ({ href, children, className }: { href: string; children?: React.ReactNode; className?: string }) =>
    React.createElement('a', { href, className }, children),
}));
vi.mock('@/components/ui/modal', () => ({
  Modal: ({ title, children }: { title: string; children?: React.ReactNode }) =>
    React.createElement('dialog', { 'data-title': title }, children),
}));
vi.mock('@/lib/hooks/use-native-rounds', () => ({
  useGroups: () => ({ data: [{ id: 'g', name: 'Absoluto' }] }),
  useGenerateRound: () => ({ isPending: false, isSuccess: false, isError: false, mutate: () => {} }),
}));
vi.mock('@/lib/hooks/use-staff', () => ({ useMyTournamentRole: () => ({ data: fixture.role }) }));
vi.mock('@/lib/hooks/use-tournament', () => ({
  useTournament: () => ({ data: { mode: 'native', status: fixture.status, rounds_count: 4, tournament_type: 'swiss' } }),
  useTournamentRounds: () => ({ data: [{ id: 'r4', round_number: 4, status: 'finished', pairing_group_id: 'g' }] }),
}));

import { RoundFinishNotice } from '@/components/admin/round-finish-notice';
import { trfFilename } from '@/components/admin/trf-export-card';

const render = () => load(renderToStaticMarkup(
  <RoundFinishNotice slug="teste" tournamentId="t" roundId="r4" />,
));

describe('aviso de torneio encerrado', () => {
  beforeAll(() => { vi.stubGlobal('React', React); });
  afterAll(() => vi.unstubAllGlobals());
  beforeEach(() => { fixture.status = 'finished'; fixture.role = 'organizer'; });

  it('parabeniza o organizador e aponta o TRF no Relatório', () => {
    const $ = render();
    const dialog = $('dialog[data-title="Torneio encerrado!"]');
    expect(dialog).toHaveLength(1);
    expect(dialog.text()).toContain('concluído com sucesso');
    expect(dialog.text()).toContain('arquivo TRF para enviar à CBX');
    expect(dialog.find('a').map((_, a) => $(a).attr('href')).get()).toEqual(['/torneios/teste/painel?exibir=podio', '/admin/torneios/teste/relatorio']);
    expect($('section').text()).toContain('O arquivo TRF para a CBX está no Relatório');
  });

  it('não abre o aviso para árbitro nem com o torneio em andamento', () => {
    fixture.role = 'arbiter';
    expect(render()('dialog')).toHaveLength(0);
    fixture.role = 'organizer';
    fixture.status = 'ongoing';
    expect(render()('dialog')).toHaveLength(0);
  });
});

describe('nome do arquivo TRF', () => {
  it('usa o nome enviado pelo servidor ou o padrão', () => {
    expect(trfFilename('attachment; filename="torneio-absoluto.trf"', 'x.trf')).toBe('torneio-absoluto.trf');
    expect(trfFilename(null, 'x.trf')).toBe('x.trf');
  });
});
