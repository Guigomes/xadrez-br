import { NextRequest } from 'next/server';
import { createAdminClient } from '@/lib/supabase/server';
import { requireUser } from '@/lib/api/guards';
import { playerPhotoPath, type PlayerPhotoPermissions } from '@/lib/player-photos/config';
import { photoJson, photoStatusResponse, photoUploadResponse } from '@/lib/player-photos/server';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
type Context = { params: Promise<{ playerId: string }> };
type AdminClient = ReturnType<typeof createAdminClient>;

/**
 * Foto do enxadrista enviada pela própria conta vinculada a ele (vínculo
 * VERIFICADO em user_player_links — nunca por nome). Ninguém mais envia,
 * nem o Dev. O arquivo continua privado (bucket player-photos); onde ele
 * aparece (pódio, perfil público) é escolha da conta, em player_photo_permissions.
 */
async function requireLinkedPlayer(playerId: string) {
  const gate = await requireUser();
  if (!gate.ok) return { error: gate.response };
  const path = playerPhotoPath(playerId);
  if (!path) return { error: photoJson({ error: 'Enxadrista inválido.' }, 400) };
  const admin = createAdminClient();
  const { data: link, error } = await admin.from('user_player_links').select('id')
    .eq('user_id', gate.user.id).eq('player_id', playerId).eq('status', 'verified').maybeSingle();
  if (error) return { error: photoJson({ error: 'Não foi possível verificar o vínculo com o enxadrista.' }, 503) };
  if (!link) return { error: photoJson({ error: 'Só a conta vinculada a este enxadrista pode cuidar da foto dele.' }, 403) };
  return { admin, path, userId: gate.user.id };
}

async function readPermissions(admin: AdminClient, playerId: string): Promise<PlayerPhotoPermissions | null> {
  const { data, error } = await admin.from('player_photo_permissions')
    .select('show_on_podium, show_on_profile').eq('player_id', playerId).maybeSingle();
  if (error) return null;
  return { showOnPodium: data?.show_on_podium ?? false, showOnProfile: data?.show_on_profile ?? false };
}

async function savePermissions(admin: AdminClient, playerId: string, userId: string, permissions: PlayerPhotoPermissions, photoUpdatedAt?: string) {
  const { error } = await admin.from('player_photo_permissions').upsert({
    player_id: playerId,
    show_on_podium: permissions.showOnPodium,
    show_on_profile: permissions.showOnProfile,
    updated_by: userId,
    updated_at: new Date().toISOString(),
    // Foto enviada para o próprio jogador passa a valer no lugar da que veio de uma ficha.
    ...(photoUpdatedAt ? { photo_updated_at: photoUpdatedAt, source_account_player_id: null } : {}),
  }, { onConflict: 'player_id' });
  return !error;
}

export async function GET(_request: NextRequest, { params }: Context) {
  const { playerId } = await params;
  const gate = await requireLinkedPlayer(playerId);
  if (gate.error) return gate.error;
  const [status, permissions] = await Promise.all([photoStatusResponse(gate.admin!, gate.path!), readPermissions(gate.admin!, playerId)]);
  if (!status.ok) return status;
  if (!permissions) return photoJson({ error: 'Não foi possível consultar onde a foto aparece.' }, 503);
  return photoJson({ ...(await status.json()), ...permissions });
}

export async function PUT(request: NextRequest, { params }: Context) {
  const { playerId } = await params;
  const gate = await requireLinkedPlayer(playerId);
  if (gate.error) return gate.error;
  return photoUploadResponse(request, gate.admin!, gate.path!, async (form, updatedAt) => {
    const permissions = { showOnPodium: form.get('show_on_podium') === '1', showOnProfile: form.get('show_on_profile') === '1' };
    return await savePermissions(gate.admin!, playerId, gate.userId!, permissions, updatedAt) ? permissions : null;
  });
}

/** Troca só onde a foto aparece, sem reenviar a imagem. */
export async function PATCH(request: NextRequest, { params }: Context) {
  const { playerId } = await params;
  const gate = await requireLinkedPlayer(playerId);
  if (gate.error) return gate.error;
  const origin = request.headers.get('origin');
  if (origin && origin !== request.nextUrl.origin) return photoJson({ error: 'Origem inválida.' }, 403);
  const body = await request.json().catch(() => null) as Partial<PlayerPhotoPermissions> | null;
  if (typeof body?.showOnPodium !== 'boolean' || typeof body?.showOnProfile !== 'boolean') {
    return photoJson({ error: 'Escolha onde a foto pode aparecer.' }, 400);
  }
  const permissions = { showOnPodium: body.showOnPodium, showOnProfile: body.showOnProfile };
  if (!await savePermissions(gate.admin!, playerId, gate.userId!, permissions)) {
    return photoJson({ error: 'Não foi possível salvar. Tente novamente.' }, 503);
  }
  return photoJson(permissions);
}
