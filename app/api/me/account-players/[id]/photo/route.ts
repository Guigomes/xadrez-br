import { NextRequest } from 'next/server';
import { createAdminClient } from '@/lib/supabase/server';
import { requireUser } from '@/lib/api/guards';
import {
  accountPlayerPhotoPath, playerPhotoPath, resolvedPlayerPhotoPath, type PlayerPhotoPermissions,
} from '@/lib/player-photos/config';
import { photoImageResponse, photoJson, photoStatusResponse, photoUploadResponse } from '@/lib/player-photos/server';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
type Context = { params: Promise<{ id: string }> };
type AdminClient = ReturnType<typeof createAdminClient>;

/**
 * Foto de um enxadrista da conta, no cadastro da ficha (Meus enxadristas, Meus alunos).
 * Só o dono da ficha. Dois destinos (migration 20261216180000):
 * - ficha com vínculo verificado da conta ao cadastro global: a foto é a do jogador
 *   (player-photos/<player>/photo.webp e player_photo_permissions), como antes;
 * - senão: a foto fica na ficha (account-players/<ficha>/photo.webp e colunas photo_* da
 *   ficha). Quando a ficha ganha cadastro global, o gatilho leva a autorização ao jogador.
 * O responsável sempre vê a foto (?imagem=1); pódio e perfil público, só se autorizou.
 */
async function resolve(id: string) {
  const gate = await requireUser();
  if (!gate.ok) return { error: gate.response };
  const fichaPath = accountPlayerPhotoPath(id);
  if (!fichaPath) return { error: photoJson({ error: 'Enxadrista não encontrado.' }, 404) };
  const admin = createAdminClient();
  const { data: ficha, error } = await admin.from('account_players')
    .select('id, player_id, photo_updated_at, photo_show_on_podium, photo_show_on_profile')
    .eq('id', id).eq('user_id', gate.user.id).maybeSingle();
  if (error) return { error: photoJson({ error: 'Não foi possível consultar o enxadrista.' }, 503) };
  if (!ficha) return { error: photoJson({ error: 'Enxadrista não encontrado.' }, 404) };

  if (ficha.player_id) {
    const { data: link } = await admin.from('user_player_links').select('id')
      .eq('user_id', gate.user.id).eq('player_id', ficha.player_id).eq('status', 'verified').maybeSingle();
    if (link) {
      const { data: row, error: rowError } = await admin.from('player_photo_permissions')
        .select('show_on_podium, show_on_profile, photo_updated_at, source_account_player_id')
        .eq('player_id', ficha.player_id).maybeSingle();
      if (rowError) return { error: photoJson({ error: 'Não foi possível consultar onde a foto aparece.' }, 503) };
      return {
        admin, userId: gate.user.id, ficha, mode: 'player' as const,
        uploadPath: playerPhotoPath(ficha.player_id)!,
        readPath: resolvedPlayerPhotoPath(ficha.player_id, row?.source_account_player_id)!,
        permissions: { showOnPodium: row?.show_on_podium ?? false, showOnProfile: row?.show_on_profile ?? false },
      };
    }
  }
  return {
    admin, userId: gate.user.id, ficha, mode: 'ficha' as const,
    uploadPath: fichaPath, readPath: fichaPath,
    permissions: { showOnPodium: ficha.photo_show_on_podium, showOnProfile: ficha.photo_show_on_profile },
  };
}

type Resolved = Exclude<Awaited<ReturnType<typeof resolve>>, { error: unknown }>;

async function savePermissions(r: Resolved, permissions: PlayerPhotoPermissions, photoUpdatedAt?: string): Promise<boolean> {
  const admin: AdminClient = r.admin;
  if (r.mode === 'player') {
    const { error } = await admin.from('player_photo_permissions').upsert({
      player_id: r.ficha.player_id!,
      show_on_podium: permissions.showOnPodium,
      show_on_profile: permissions.showOnProfile,
      updated_by: r.userId,
      updated_at: new Date().toISOString(),
      ...(photoUpdatedAt ? { photo_updated_at: photoUpdatedAt, source_account_player_id: null } : {}),
    }, { onConflict: 'player_id' });
    return !error;
  }
  const { error } = await admin.from('account_players').update({
    photo_show_on_podium: permissions.showOnPodium,
    photo_show_on_profile: permissions.showOnProfile,
    ...(photoUpdatedAt ? { photo_updated_at: photoUpdatedAt } : {}),
  }).eq('id', r.ficha.id);
  if (error) return false;
  // Ficha já ligada ao cadastro (sem vínculo da conta, ex.: aluno): a foto vale para o
  // jogador se ele ainda não tem uma. O gatilho só cobre a ligação nova.
  const updatedAt = photoUpdatedAt ?? r.ficha.photo_updated_at;
  if (r.ficha.player_id && updatedAt) {
    await admin.from('player_photo_permissions').upsert({
      player_id: r.ficha.player_id,
      show_on_podium: permissions.showOnPodium,
      show_on_profile: permissions.showOnProfile,
      photo_updated_at: updatedAt,
      source_account_player_id: r.ficha.id,
      updated_by: r.userId,
      updated_at: new Date().toISOString(),
    }, { onConflict: 'player_id', ignoreDuplicates: true });
  }
  return true;
}

export async function GET(request: NextRequest, { params }: Context) {
  const { id } = await params;
  const r = await resolve(id);
  if ('error' in r) return r.error;
  if (request.nextUrl.searchParams.get('imagem') === '1') return photoImageResponse(r.admin, r.readPath);
  const status = await photoStatusResponse(r.admin, r.readPath);
  if (!status.ok) return status;
  return photoJson({ ...(await status.json()), ...r.permissions });
}

export async function PUT(request: NextRequest, { params }: Context) {
  const { id } = await params;
  const r = await resolve(id);
  if ('error' in r) return r.error;
  return photoUploadResponse(request, r.admin, r.uploadPath, async (form, updatedAt) => {
    const permissions = { showOnPodium: form.get('show_on_podium') === '1', showOnProfile: form.get('show_on_profile') === '1' };
    return await savePermissions(r, permissions, updatedAt) ? permissions : null;
  });
}

/** Troca só onde a foto aparece, sem reenviar a imagem. */
export async function PATCH(request: NextRequest, { params }: Context) {
  const { id } = await params;
  const r = await resolve(id);
  if ('error' in r) return r.error;
  const origin = request.headers.get('origin');
  if (origin && origin !== request.nextUrl.origin) return photoJson({ error: 'Origem inválida.' }, 403);
  const body = await request.json().catch(() => null) as Partial<PlayerPhotoPermissions> | null;
  if (typeof body?.showOnPodium !== 'boolean' || typeof body?.showOnProfile !== 'boolean') {
    return photoJson({ error: 'Escolha onde a foto pode aparecer.' }, 400);
  }
  const permissions = { showOnPodium: body.showOnPodium, showOnProfile: body.showOnProfile };
  if (!await savePermissions(r, permissions)) return photoJson({ error: 'Não foi possível salvar. Tente novamente.' }, 503);
  return photoJson(permissions);
}
