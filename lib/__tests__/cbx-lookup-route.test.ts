import { NextRequest } from 'next/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { GET } from '@/app/api/players/cbx-lookup/route';

const { maybeSingle, fetchCbxProfile } = vi.hoisted(() => ({
  maybeSingle: vi.fn(), fetchCbxProfile: vi.fn(),
}));

vi.mock('@/lib/cbx/profile', () => ({ fetchCbxProfile }));
vi.mock('@/lib/supabase/server', () => ({
  createClient: async () => {
    const query = {
      select: () => query, eq: () => query, order: () => query, limit: () => query, maybeSingle,
    };
    return { from: () => query };
  },
}));

const localPlayer = {
  full_name: 'Enxadrista do Gambito', birth_year: null, sex: null, state: null, city: null,
  federation: 'BRA', fide_id: null, club_or_school: null,
};
const cbxPlayer = { playerName: 'Enxadrista da CBX', birthYear: 2011, state: 'MS', fideId: '12345' };

const get = (params = 'id=789&fallbackOnly=1') =>
  GET(new NextRequest(`https://example.test/api/players/cbx-lookup?${params}`));

beforeEach(() => {
  vi.resetAllMocks();
  maybeSingle.mockResolvedValue({ data: null, error: null });
  fetchCbxProfile.mockResolvedValue(cbxPlayer);
});

describe('consulta de ID CBX no cadastro de participante', () => {
  it('usa o cadastro local incompleto sem consultar a CBX', async () => {
    maybeSingle.mockResolvedValue({ data: localPlayer, error: null });
    const res = await get();
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ...localPlayer, source: 'gambito' });
    expect(fetchCbxProfile).not.toHaveBeenCalled();
  });

  it('consulta a CBX quando o ID não existe no Gambito', async () => {
    const res = await get();
    expect(res.status).toBe(200);
    expect(fetchCbxProfile).toHaveBeenCalledWith('789');
    expect(await res.json()).toMatchObject({ source: 'cbx', full_name: cbxPlayer.playerName, birth_year: 2011, state: 'MS', fide_id: '12345' });
  });

  it('não confunde falha na consulta local com ID inexistente', async () => {
    maybeSingle.mockResolvedValue({ data: null, error: { message: 'falha local' } });
    expect((await get()).status).toBe(503);
    expect(fetchCbxProfile).not.toHaveBeenCalled();
  });

  it('responde 404 quando não há cadastro em nenhuma fonte', async () => {
    fetchCbxProfile.mockResolvedValue(null);
    expect((await get()).status).toBe(404);
  });

  it('preserva o complemento de cadastros incompletos fora do cadastro manual', async () => {
    maybeSingle.mockResolvedValue({ data: localPlayer, error: null });
    expect(await (await get('id=789')).json()).toMatchObject({ full_name: localPlayer.full_name, state: 'MS' });
    expect(fetchCbxProfile).toHaveBeenCalledWith('789');
  });
});
