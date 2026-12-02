import { NextRequest } from 'next/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const playerId = '11111111-2222-4333-8444-555555555555';
const mocks = vi.hoisted(() => ({
  permission: null as { show_on_profile: boolean } | null, permissionError: false,
  download: vi.fn(), eq: vi.fn(),
}));
vi.mock('@/lib/player-photos/config', async () => import('../player-photos/config'));
vi.mock('@/lib/supabase/server', () => ({
  createAdminClient: () => ({
    from: (table: string) => {
      expect(table).toBe('player_photo_permissions');
      return { select: () => ({ eq: (column: string, value: string) => { mocks.eq(column, value); return { maybeSingle: async () => ({ data: mocks.permission, error: mocks.permissionError ? new Error('private') : null }) }; } }) };
    },
    storage: { from: (bucket: string) => { expect(bucket).toBe('player-photos'); return { download: mocks.download }; } },
  }),
}));
import { GET } from '../../app/api/players/[playerId]/photo/route';

const get = (id = playerId) => GET(new NextRequest(`https://example.test/api/players/${id}/photo`), { params: Promise.resolve({ playerId: id }) });

describe('foto do perfil público', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.permission = { show_on_profile: true }; mocks.permissionError = false;
    mocks.download.mockResolvedValue({ data: new Blob(['webp']), error: null });
  });
  it('entrega a foto autorizada, sem URL do bucket, com cache curto', async () => {
    const response = await get();
    expect(response.status).toBe(200); expect(await response.text()).toBe('webp');
    expect(response.headers.get('Content-Type')).toBe('image/webp');
    expect(response.headers.get('Cache-Control')).toBe('public, max-age=300, s-maxage=300');
    expect(mocks.download).toHaveBeenCalledWith(`${playerId}/photo.webp`);
    expect(mocks.eq).toHaveBeenCalledWith('player_id', playerId);
  });
  it('não mostra sem autorização do perfil, nem em erro, nem com caminho arbitrário', async () => {
    mocks.permission = null; expect((await get()).status).toBe(404);
    mocks.permission = { show_on_profile: false }; expect((await get()).status).toBe(404);
    mocks.permission = { show_on_profile: true }; mocks.permissionError = true; expect((await get()).status).toBe(404);
    expect((await get('../outro')).status).toBe(404);
    expect(mocks.download).not.toHaveBeenCalled();
  });
  it('sem arquivo no bucket responde 404 sem cache', async () => {
    mocks.download.mockResolvedValue({ data: null, error: new Error('private') });
    const response = await get();
    expect(response.status).toBe(404); expect(response.headers.get('Cache-Control')).toBe('no-store');
  });
});
