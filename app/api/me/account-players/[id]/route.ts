import { NextRequest, NextResponse } from 'next/server';
import { requireUser } from '@/lib/api/guards';
import { createAdminClient } from '@/lib/supabase/server';
import { accountPlayerPhotoPath, PLAYER_PHOTOS_BUCKET } from '@/lib/player-photos/config';
import {
  ACCOUNT_PLAYER_COLUMNS, accountPlayerErrorMessage, accountPlayerPatchSchema, type AccountPlayer,
} from '@/lib/account-players';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function PATCH(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const gate = await requireUser();
  if (!gate.ok) return gate.response;
  const { id } = await params;
  if (!UUID.test(id)) return NextResponse.json({ error: 'Enxadrista não encontrado.' }, { status: 404 });
  const parsed = accountPlayerPatchSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: 'Confira os dados do enxadrista.' }, { status: 400 });
  const { data, error } = await gate.supabase
    .from('account_players')
    .update(parsed.data)
    .eq('id', id)
    .eq('user_id', gate.user.id)
    .select(ACCOUNT_PLAYER_COLUMNS)
    .maybeSingle();
  if (error) return NextResponse.json({ error: accountPlayerErrorMessage(error) }, { status: error.code === '23505' ? 409 : 500 });
  if (!data) return NextResponse.json({ error: 'Enxadrista não encontrado.' }, { status: 404 });
  return NextResponse.json({ player: data as AccountPlayer });
}

/**
 * Tira o enxadrista da conta. Não apaga o cadastro global, inscrições nem histórico: as
 * inscrições já feitas só perdem a referência à ficha (on delete set null).
 */
export async function DELETE(_request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const gate = await requireUser();
  if (!gate.ok) return gate.response;
  const { id } = await params;
  if (!UUID.test(id)) return NextResponse.json({ error: 'Enxadrista não encontrado.' }, { status: 404 });
  const { data, error } = await gate.supabase
    .from('account_players')
    .delete()
    .eq('id', id)
    .eq('user_id', gate.user.id)
    .select('id');
  if (error) return NextResponse.json({ error: 'Não foi possível remover o enxadrista.' }, { status: 500 });
  if (!data?.length) return NextResponse.json({ error: 'Enxadrista não encontrado.' }, { status: 404 });
  // A foto guardada na ficha sai junto (melhor esforço; a autorização já caiu em cascata).
  const photo = accountPlayerPhotoPath(id);
  if (photo) await createAdminClient().storage.from(PLAYER_PHOTOS_BUCKET).remove([photo]).then(() => undefined, () => undefined);
  return NextResponse.json({ ok: true });
}
