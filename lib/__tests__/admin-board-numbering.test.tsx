import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { load } from 'cheerio';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

const fixture = vi.hoisted(() => ({
  tournament: { id: 't1', slug: 'teste', status: 'registration_open', mode: 'native', created_by: 'owner' },
  role: 'organizer',
  staff: [] as { status: string; id: string; user_id: string; role: string; full_name: string }[],
  groups: 2,
  hasRounds: false as boolean | undefined,
  queriedAssignments: false,
}));

vi.mock('@/lib/hooks/use-tournament', () => ({
  useTournament: () => ({ data: fixture.tournament }),
}));
vi.mock('@/lib/hooks/use-staff', () => ({
  useStaff: () => ({ data: fixture.staff }),
  useMyTournamentRole: () => ({ data: fixture.role }),
  useStaffCandidates: () => ({}),
  useInviteStaff: () => ({}),
  useRemoveStaff: () => ({}),
  useSetStaffRoundPermissions: () => ({}),
}));
vi.mock('@/lib/hooks/use-auth', () => ({
  useUser: () => ({ user: { id: 'owner' } }),
}));
vi.mock('@/lib/hooks/use-native-rounds', () => ({
  useGroups: () => ({
    data: Array.from({ length: fixture.groups }, (_, i) => ({ id: String(i), name: `Grupo ${i + 1}`, board_offset: 0 })),
  }),
}));
vi.mock('@/lib/supabase/client', () => ({ createClient: vi.fn() }));
vi.mock('@/components/ui/dialog-provider', () => ({ useDialogs: () => ({ confirmAction: vi.fn() }) }));
vi.mock('@tanstack/react-query', () => ({
  useQueryClient: () => ({}),
  useQuery: ({ queryKey, enabled }: { queryKey: string[]; enabled: boolean }) => {
    if (queryKey[0] === 'tournament-players-by-group') return { data: new Map([['0', 4], ['1', 6]]) };
    if (queryKey[0] === 'tournament-has-rounds') return { data: fixture.hasRounds };
    if (queryKey[0] === 'board-arbiters') {
      fixture.queriedAssignments = enabled;
      return {};
    }
    throw new Error(`Consulta não simulada: ${queryKey.join(', ')}`);
  },
}));

let AdminStaffPage: typeof import('../../app/[locale]/admin/torneios/[slug]/equipe/page').default;
const params = Object.assign(Promise.resolve({ slug: 'teste' }), { status: 'fulfilled', value: { slug: 'teste' } });

function screen() {
  const $ = load(renderToStaticMarkup(<AdminStaffPage params={params} />));
  return { $,
    numbering: $('section[aria-labelledby="numeracao-mesas"]'),
    assignments: $('section[aria-labelledby="mesas-por-arbitro"]'),
  };
}

describe('numeração das mesas em Arbitragem', () => {
  beforeAll(async () => {
    vi.stubGlobal('React', React);
    ({ default: AdminStaffPage } = await import('../../app/[locale]/admin/torneios/[slug]/equipe/page'));
  });
  afterAll(() => vi.unstubAllGlobals());
  beforeEach(() => {
    fixture.tournament.mode = 'native';
    fixture.tournament.status = 'registration_open';
    fixture.role = 'organizer';
    fixture.staff = [];
    fixture.groups = 2;
    fixture.hasRounds = false;
    fixture.queriedAssignments = false;
  });

  it('permite escolher a numeração mesmo sem árbitro e com inscrições abertas', () => {
    const { numbering, assignments } = screen();
    expect(numbering.find('fieldset:not([disabled]) input[type="radio"]')).toHaveLength(2);
    expect(assignments).toHaveLength(0);
    expect(fixture.queriedAssignments).toBe(false);
  });

  it('não permite editar antes de verificar se já existe uma rodada', () => {
    fixture.hasRounds = undefined;
    const { numbering } = screen();
    expect(numbering.find('fieldset[disabled]')).toHaveLength(1);
    expect(numbering.find('button[disabled]').text()).toContain('Salvar numeração');
  });

  it('bloqueia a edição após gerar a primeira rodada', () => {
    fixture.hasRounds = true;
    const { numbering } = screen();
    expect(numbering.find('fieldset[disabled]')).toHaveLength(1);
    expect(numbering.text()).toContain('depois de gerar a primeira rodada');
    expect(numbering.text()).not.toContain('Salvar numeração');
  });

  it('mantém a atribuição disponível quando as inscrições fecham e há outro árbitro', () => {
    fixture.tournament.status = 'registration_closed';
    fixture.staff = [{ status: 'accepted', id: 's1', user_id: 'arbiter', role: 'arbiter', full_name: 'Árbitro Exemplo' }];
    const { numbering, assignments } = screen();
    expect(numbering).toHaveLength(1);
    expect(assignments).toHaveLength(1);
    expect(fixture.queriedAssignments).toBe(true);
  });

  it('não mostra a escolha se houver um grupo só', () => {
    fixture.groups = 1;
    expect(screen().numbering).toHaveLength(0);
  });

  it('não dá a escolha de numeração ao árbitro sem permissão de organizador', () => {
    fixture.tournament.status = 'ongoing';
    fixture.role = 'arbiter';
    const { numbering, assignments } = screen();
    expect(numbering).toHaveLength(0);
    expect(assignments).toHaveLength(1);
  });
});
