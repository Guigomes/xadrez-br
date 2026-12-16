import { readFileSync } from 'node:fs';
import { NextRequest } from 'next/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { PLAYER_PHOTO_MAX_BYTES, playerPhotoFileError, playerPhotoPath } from '../player-photos/config';

const mocks = vi.hoisted(() => ({
  user: { id: 'dev' } as { id: string } | null,
  role: 'admin', linked: true, linkError: false, profileError: false,
  admin: vi.fn(), upload: vi.fn(), list: vi.fn(), prepare: vi.fn(), upsert: vi.fn(),
  permission: null as { show_on_podium: boolean; show_on_profile: boolean } | null,
}));
vi.mock('@/lib/player-photos/config', async () => import('../player-photos/config'));
vi.mock('@/lib/player-photos/image', () => ({ preparePlayerPhoto: mocks.prepare }));
vi.mock('@/lib/supabase/server', () => ({
  createClient: async () => ({ auth: { getUser: async () => ({ data: { user: mocks.user } }) },
    from: () => ({ select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: { role: mocks.role }, error: mocks.profileError ? new Error('private') : null }) }) }) }),
  }),
  createAdminClient: mocks.admin,
}));
import * as devRoute from '../../app/api/admin/players/[playerId]/photo/route';
import { GET, PATCH, PUT } from '../../app/api/me/players/[playerId]/photo/route';

const id = '11111111-2222-4333-8444-555555555555';
const context = (playerId = id) => ({ params: Promise.resolve({ playerId }) });
const request = (photo?: File, headers: Record<string, string> = {}, consent = true) => {
  const form = new FormData();
  if (photo) form.set('photo', photo);
  if (consent) form.set('consent', '1');
  return new NextRequest(`https://example.test/api/me/players/${id}/photo`, { method: 'PUT', body: form, headers });
};
const image = () => new File(['image'], 'photo.jpg', { type: 'image/jpeg' });
const patch = (body: unknown, headers: Record<string, string> = {}) =>
  new NextRequest(`https://example.test/api/me/players/${id}/photo`, { method: 'PATCH', body: JSON.stringify(body), headers });

/** players (Dev) e user_player_links (enxadrista) usam a mesma cadeia: select().eq()...maybeSingle(). */
function adminClient() {
  const chain: { eq: () => typeof chain; maybeSingle: () => Promise<{ data: { id: string } | null; error: Error | null }> } = {
    eq: () => chain,
    maybeSingle: async () => ({ data: !mocks.linkError && mocks.linked ? { id } : null, error: mocks.linkError ? new Error('private') : null }),
  };
  const permission: { eq: () => typeof permission; maybeSingle: () => Promise<{ data: typeof mocks.permission; error: null }> } = {
    eq: () => permission,
    maybeSingle: async () => ({ data: mocks.permission, error: null }),
  };
  return {
    from: (table: string) => table === 'player_photo_permissions' ? { select: () => permission, upsert: mocks.upsert } : { select: () => chain },
    storage: { from: (bucket: string) => { expect(bucket).toBe('player-photos'); return { upload: mocks.upload, list: mocks.list }; } },
  };
}

describe('player photo input', () => {
  it('uses an exact global UUID, never a player name, external URL or arbitrary path', () => {
    expect(playerPhotoPath(id)).toBe(`${id}/photo.webp`);
    for (const input of ['Miguel Oliveira', '../other', `${id}/extra`, 'https://example.test/photo.jpg']) expect(playerPhotoPath(input)).toBeNull();
  });
  it('restricts image types and input size, including empty files', () => {
    expect(playerPhotoFileError(image())).toBeNull();
    expect(playerPhotoFileError({ size: 0, type: 'image/png' })).toContain('vazia');
    expect(playerPhotoFileError({ size: PLAYER_PHOTO_MAX_BYTES + 1, type: 'image/jpeg' })).toContain('3 MB');
    expect(playerPhotoFileError({ size: 30, type: 'image/svg+xml' })).toContain('JPG');
    expect(playerPhotoFileError({ size: 30, type: 'image/gif' })).toContain('JPG');
  });
});

describe('photo API of the linked player', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.user = { id: 'parent' }; mocks.role = 'public_user'; mocks.linked = true; mocks.linkError = false; mocks.profileError = false;
    mocks.upload.mockResolvedValue({ data: {}, error: null }); mocks.list.mockResolvedValue({ data: [], error: null });
    mocks.prepare.mockResolvedValue(Buffer.from('normalized-webp'));
    mocks.admin.mockImplementation(adminClient);
    mocks.permission = null; mocks.upsert.mockResolvedValue({ error: null });
  });
  it('denies anonymous callers before constructing a privileged client or reading a file', async () => {
    mocks.user = null;
    expect((await PUT(request(image()), context())).status).toBe(401);
    expect((await GET(request(), context())).status).toBe(401);
    expect(mocks.admin).not.toHaveBeenCalled(); expect(mocks.prepare).not.toHaveBeenCalled();
  });
  it('denies any account without a verified link to the player, even an admin', async () => {
    mocks.linked = false;
    for (const role of ['public_user', 'admin']) {
      mocks.role = role;
      expect((await PUT(request(image()), context())).status).toBe(403);
      expect((await GET(request(), context())).status).toBe(403);
    }
    expect(mocks.upload).not.toHaveBeenCalled(); expect(mocks.prepare).not.toHaveBeenCalled();
  });
  it('fails closed when the link cannot be read', async () => {
    mocks.linkError = true;
    expect((await PUT(request(image()), context())).status).toBe(503);
    expect(mocks.upload).not.toHaveBeenCalled();
  });
  it('does not accept arbitrary player paths', async () => {
    expect((await PUT(request(image()), context('../other'))).status).toBe(400);
    expect(mocks.upload).not.toHaveBeenCalled();
  });
  it('reports only association metadata, with no public/signed URL or image content', async () => {
    mocks.list.mockResolvedValue({ data: [{ name: 'photo.webp', updated_at: '2026-10-31T14:00:00Z' }], error: null });
    const response = await GET(request(), context());
    expect(await response.json()).toEqual({ hasPhoto: true, updatedAt: '2026-10-31T14:00:00Z', showOnPodium: false, showOnProfile: false });
    expect(response.headers.get('Cache-Control')).toBe('no-store');
    expect(mocks.list).toHaveBeenCalledWith(id, { limit: 10, search: 'photo.webp' });
  });
  it('distinguishes a missing photo from a storage failure', async () => {
    expect(await (await GET(request(), context())).json()).toEqual({ hasPhoto: false, updatedAt: null, showOnPodium: false, showOnProfile: false });
    mocks.list.mockResolvedValue({ data: null, error: new Error('internal secret') });
    const failed = await GET(request(), context());
    expect(failed.status).toBe(503); expect(await failed.text()).not.toContain('internal secret');
  });
  it('requires consent and rejects cross-origin, missing, oversized or invalid photos before upload', async () => {
    expect((await PUT(request(image(), {}, false), context())).status).toBe(400);
    expect((await PUT(request(image(), { origin: 'https://evil.test' }), context())).status).toBe(403);
    expect((await PUT(request(), context())).status).toBe(400);
    expect((await PUT(request(image(), { 'content-length': String(PLAYER_PHOTO_MAX_BYTES + 100_000) }), context())).status).toBe(413);
    expect((await PUT(request(new File(['svg'], 'image.svg', { type: 'image/svg+xml' })), context())).status).toBe(400);
    mocks.prepare.mockRejectedValue(new Error('decode error'));
    expect((await PUT(request(image()), context())).status).toBe(400);
    expect(mocks.upload).not.toHaveBeenCalled();
  });
  it('replaces only the linked player photo after successful validation', async () => {
    const response = await PUT(request(image()), context());
    expect(response.status).toBe(200); expect(await response.json()).toMatchObject({ hasPhoto: true });
    expect(mocks.upload).toHaveBeenCalledWith(`${id}/photo.webp`, Buffer.from('normalized-webp'), { contentType: 'image/webp', cacheControl: '0', upsert: true });
    expect(response.headers.get('Cache-Control')).toBe('no-store');
  });
  it('reports where the linked account allowed the photo to appear', async () => {
    mocks.permission = { show_on_podium: true, show_on_profile: false };
    expect(await (await GET(request(), context())).json()).toMatchObject({ showOnPodium: true, showOnProfile: false });
  });
  it('saves the chosen places together with the photo; nothing checked means nowhere', async () => {
    const form = new FormData();
    form.set('photo', image()); form.set('consent', '1'); form.set('show_on_profile', '1');
    const response = await PUT(new NextRequest(`https://example.test/api/me/players/${id}/photo`, { method: 'PUT', body: form }), context());
    expect(await response.json()).toMatchObject({ hasPhoto: true, showOnPodium: false, showOnProfile: true });
    expect(mocks.upsert).toHaveBeenCalledWith(expect.objectContaining({
      player_id: id, show_on_podium: false, show_on_profile: true, updated_by: 'parent', photo_updated_at: expect.any(String),
    }), { onConflict: 'player_id' });
    await PUT(request(image()), context());
    expect(mocks.upsert).toHaveBeenLastCalledWith(expect.objectContaining({ show_on_podium: false, show_on_profile: false }), { onConflict: 'player_id' });
  });
  it('does not report success when the places cannot be saved', async () => {
    mocks.upsert.mockResolvedValue({ error: new Error('internal secret') });
    const response = await PUT(request(image()), context());
    expect(response.status).toBe(503); expect(await response.text()).not.toContain('internal secret');
  });
  it('changes only the places, for the linked account only', async () => {
    const response = await PATCH(patch({ showOnPodium: true, showOnProfile: false }), context());
    expect(await response.json()).toEqual({ showOnPodium: true, showOnProfile: false });
    expect(mocks.upsert.mock.calls[0][0]).not.toHaveProperty('photo_updated_at');
    expect(mocks.upload).not.toHaveBeenCalled();
    expect((await PATCH(patch({ showOnPodium: 'yes', showOnProfile: false }), context())).status).toBe(400);
    expect((await PATCH(patch({ showOnPodium: true, showOnProfile: true }, { origin: 'https://evil.test' }), context())).status).toBe(403);
    mocks.linked = false;
    expect((await PATCH(patch({ showOnPodium: true, showOnProfile: true }), context())).status).toBe(403);
    mocks.user = null;
    expect((await PATCH(patch({ showOnPodium: true, showOnProfile: true }), context())).status).toBe(401);
    expect(mocks.upsert).toHaveBeenCalledTimes(1);
  });
  it('does not announce success or expose internal errors if storage fails', async () => {
    mocks.upload.mockResolvedValue({ data: null, error: new Error('internal secret') });
    const response = await PUT(request(image()), context());
    expect(response.status).toBe(503); expect(await response.text()).not.toContain('internal secret');
  });
});

describe('Dev photo API is status-only', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.user = { id: 'dev' }; mocks.role = 'admin'; mocks.linked = true; mocks.linkError = false; mocks.profileError = false;
    mocks.list.mockResolvedValue({ data: [], error: null }); mocks.admin.mockImplementation(adminClient);
  });
  it('has no upload handler', () => {
    expect('PUT' in devRoute).toBe(false);
  });
  it.each(['organizer', 'arbiter', 'public_user'])('denies a signed-in %s', async (role) => {
    mocks.role = role;
    expect((await devRoute.GET(request(), context())).status).toBe(403);
    expect(mocks.admin).not.toHaveBeenCalled();
  });
  it('fails closed when the trusted profile cannot be read', async () => {
    mocks.profileError = true;
    expect((await devRoute.GET(request(), context())).status).toBe(503);
    expect(mocks.admin).not.toHaveBeenCalled();
  });
  it('lets the Dev check whether a player has a photo', async () => {
    expect(await (await devRoute.GET(request(), context())).json()).toEqual({ hasPhoto: false, updatedAt: null });
  });
});

describe('private photo storage contract', () => {
  it('leaves public player fields unchanged and blocks direct client access to the private bucket', () => {
    const migration = readFileSync(new URL('../../supabase/migrations/20261031144822_player_photos_private_storage.sql', import.meta.url), 'utf8');
    expect(migration).toContain("'player-photos', 'player-photos', false");
    expect(migration).toContain('as restrictive for all to anon, authenticated');
    expect(migration).toContain("using (bucket_id <> 'player-photos')");
    expect(migration).toContain("with check (bucket_id <> 'player-photos')");
    expect(migration).not.toMatch(/alter\s+table\s+(public\.)?players/i);
  });
  it('does not render an image, preview or download URL in the Dev screen', () => {
    const page = readFileSync(new URL('../../app/[locale]/admin/dev/fotos-jogadores/page.tsx', import.meta.url), 'utf8');
    expect(page).not.toMatch(/<img|<Image|createObjectURL|getPublicUrl|createSignedUrl/);
    expect(page).not.toMatch(/method: 'PUT'/);
    expect(page).toContain("profile?.role !== 'admin'");
  });
  it('shows the photo to the responsible only through the private route, never a bucket URL', () => {
    const mine = readFileSync(new URL('../../components/player-hub/account-player-photo.tsx', import.meta.url), 'utf8');
    expect(mine).toContain('/api/me/account-players/');
    expect(mine).not.toMatch(/getPublicUrl|createSignedUrl/);
    const route = readFileSync(new URL('../../app/api/me/account-players/[id]/photo/route.ts', import.meta.url), 'utf8');
    expect(route).toContain(".eq('user_id', gate.user.id)");
    expect(route).not.toMatch(/getPublicUrl|createSignedUrl/);
  });
});
