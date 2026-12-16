import { NextRequest, NextResponse } from 'next/server';
import { createAdminClient } from '@/lib/supabase/server';
import { playerPhotoPath, resolvedPlayerPhotoPath, PLAYER_PHOTOS_BUCKET } from '@/lib/player-photos/config';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
const missing = () => new NextResponse(null, { status: 404, headers: { 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' } });

/**
 * Foto do perfil público do enxadrista, só quando a conta vinculada autorizou
 * (player_photo_permissions.show_on_profile). Entrega os bytes, nunca a URL
 * do bucket privado. Cache curto: desautorizar some do site em minutos.
 */
export async function GET(_request: NextRequest, { params }: { params: Promise<{ playerId: string }> }) {
  const { playerId } = await params;
  const path = playerPhotoPath(playerId);
  if (!path) return missing();
  const admin = createAdminClient();
  const { data: permission, error } = await admin.from('player_photo_permissions')
    .select('show_on_profile, source_account_player_id').eq('player_id', playerId.toLowerCase()).maybeSingle();
  if (error || !permission?.show_on_profile) return missing();
  // A foto pode estar no arquivo da ficha que a trouxe (migration 20261216180000).
  const file = resolvedPlayerPhotoPath(playerId, permission.source_account_player_id);
  if (!file) return missing();
  const photo = await admin.storage.from(PLAYER_PHOTOS_BUCKET).download(file);
  if (photo.error || !photo.data) return missing();
  return new NextResponse(photo.data, {
    headers: {
      'Content-Type': 'image/webp',
      'Cache-Control': 'public, max-age=300, s-maxage=300',
      'X-Content-Type-Options': 'nosniff',
      'Content-Disposition': 'inline; filename="jogador.webp"',
    },
  });
}
