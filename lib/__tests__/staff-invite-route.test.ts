import { NextRequest } from 'next/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({ rpc: vi.fn(), notify: vi.fn() }));
vi.mock('@/lib/push', () => ({ sendUserNotification: mocks.notify }));
vi.mock('@/lib/api/guards', () => ({
  requireUser: async () => ({
    ok: true,
    supabase: {
      from: () => ({ select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: { id: 't1', name: 'Torneio' } }) }) }) }),
      rpc: mocks.rpc,
    },
  }),
}));
import { POST } from '../../app/api/admin/tournaments/[slug]/staff/route';

const call = (body: unknown) => POST(
  new NextRequest('https://x.test/api', { method: 'POST', body: JSON.stringify(body) }),
  { params: Promise.resolve({ slug: 'torneio' }) },
);

describe('convite de equipe com permissões de rodada', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.rpc.mockResolvedValue({ data: [{ staff_id: 's', user_id: 'u', notify: true }], error: null });
  });
  it('repassa as duas permissões marcadas pelo organizador', async () => {
    expect((await call({ email: 'a@b.c', role: 'arbiter', canPublishRounds: true, canFinishRounds: false })).status).toBe(200);
    expect(mocks.rpc).toHaveBeenCalledWith('invite_staff', expect.objectContaining({ p_can_publish: true, p_can_finish: false }));
  });
  it('sem marcar nada, o árbitro nasce sem permissão (só lança resultado)', async () => {
    await call({ email: 'a@b.c', role: 'arbiter' });
    expect(mocks.rpc).toHaveBeenCalledWith('invite_staff', expect.objectContaining({ p_can_publish: false, p_can_finish: false }));
  });
  it('valor que não é booleano verdadeiro não vira permissão', async () => {
    await call({ email: 'a@b.c', role: 'arbiter', canPublishRounds: 'true', canFinishRounds: 1 });
    expect(mocks.rpc).toHaveBeenCalledWith('invite_staff', expect.objectContaining({ p_can_publish: false, p_can_finish: false }));
  });
});
