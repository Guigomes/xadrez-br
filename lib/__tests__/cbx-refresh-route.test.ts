import { NextRequest, NextResponse } from 'next/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const id = '11111111-2222-4333-8444-555555555555';
const mocks = vi.hoisted(() => ({
  gate: { ok: true } as { ok: boolean; response?: Response },
  player: null as Record<string, unknown> | null,
  update: vi.fn(), fetchCbx: vi.fn(),
}));
vi.mock('@/lib/api/guards', () => ({ requireUser: async () => mocks.gate }));
vi.mock('@/lib/cbx/profile', () => ({ fetchCbxProfile: mocks.fetchCbx }));
vi.mock('@/lib/supabase/server', () => ({
  createAdminClient: () => ({
    from: () => ({
      select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: mocks.player, error: null }) }) }),
      update: (patch: unknown) => ({ eq: async () => { mocks.update(patch); return { error: null }; } }),
    }),
  }),
}));
import { POST } from '../../app/api/players/[playerId]/cbx-refresh/route';

const call = (playerId = id) => POST(new NextRequest('https://x.test/api'), { params: Promise.resolve({ playerId }) });
const base = { cbx_id: '123', rating_std: 1000, rating_rpd: 900, rating_blz: 800, cbx_rating_checked_at: null };

describe('POST /api/players/[id]/cbx-refresh', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.gate = { ok: true };
    mocks.player = { ...base };
    mocks.fetchCbx.mockResolvedValue({ ratingStd: 1100, ratingRpd: 950, ratingBlz: 820 });
  });
  it('exige conta logada', async () => {
    mocks.gate = { ok: false, response: NextResponse.json({ error: 'Não autenticado.' }, { status: 401 }) };
    expect((await call()).status).toBe(401);
    expect(mocks.fetchCbx).not.toHaveBeenCalled();
  });
  it('rejeita id que não é UUID', async () => {
    expect((await call('abc')).status).toBe(404);
  });
  it('sem ID CBX devolve 400', async () => {
    mocks.player = { ...base, cbx_id: null };
    expect((await call()).status).toBe(400);
  });
  it('consulta a CBX e grava só os três ratings', async () => {
    const res = await call();
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body).toMatchObject({ ratingStd: 1100, ratingRpd: 950, ratingBlz: 820, fromCache: false });
    expect(mocks.update).toHaveBeenCalledWith(expect.objectContaining({ rating_std: 1100, rating_rpd: 950, rating_blz: 820 }));
    expect(Object.keys(mocks.update.mock.calls[0][0]).sort()).toEqual(['cbx_rating_checked_at', 'rating_blz', 'rating_rpd', 'rating_std']);
  });
  it('dentro de 1 hora devolve o que já tem, sem ir à CBX', async () => {
    mocks.player = { ...base, cbx_rating_checked_at: new Date(Date.now() - 10 * 60_000).toISOString() };
    const body = await (await call()).json();
    expect(body).toMatchObject({ fromCache: true, ratingStd: 1000 });
    expect(body.retryInMinutes).toBeGreaterThan(40);
    expect(mocks.fetchCbx).not.toHaveBeenCalled();
    expect(mocks.update).not.toHaveBeenCalled();
  });
  it('depois de 1 hora consulta de novo', async () => {
    mocks.player = { ...base, cbx_rating_checked_at: new Date(Date.now() - 2 * 3600_000).toISOString() };
    expect((await (await call()).json()).fromCache).toBe(false);
    expect(mocks.fetchCbx).toHaveBeenCalledTimes(1);
  });
  it('falha da CBX vira 502 sem vazar a mensagem', async () => {
    mocks.fetchCbx.mockRejectedValue(new Error('HTTP 500 interno'));
    const res = await call();
    expect(res.status).toBe(502);
    expect(JSON.stringify(await res.json())).not.toContain('HTTP 500');
  });
  it('ID inexistente na CBX devolve 404 e página sem rating não apaga nada', async () => {
    mocks.fetchCbx.mockResolvedValueOnce(null);
    expect((await call()).status).toBe(404);
    mocks.fetchCbx.mockResolvedValueOnce({ ratingStd: null, ratingRpd: null, ratingBlz: null });
    expect((await call()).status).toBe(422);
    expect(mocks.update).not.toHaveBeenCalled();
  });
});
