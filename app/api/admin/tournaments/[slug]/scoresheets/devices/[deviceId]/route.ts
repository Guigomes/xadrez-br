import { NextResponse, type NextRequest } from 'next/server';
import { requireManager } from '@/lib/scoresheet/server';

type Params = { params: Promise<{ slug: string; deviceId: string }> };

/** Liga o tablet a uma mesa de um grupo (vale para as próximas rodadas) ou muda o nome. */
export async function PATCH(request: NextRequest, { params }: Params) {
  const { slug, deviceId } = await params;
  const gate = await requireManager(slug);
  if (!gate.ok) return gate.response;
  const body = await request.json().catch(() => ({}));

  const update: { pairing_group_id?: string | null; board_number?: number | null; label?: string | null } = {};
  if ('board' in body) {
    const board = body.board;
    if (board !== null && (!Number.isInteger(board) || board < 1 || board > 999)) {
      return NextResponse.json({ error: 'Mesa inválida.' }, { status: 400 });
    }
    update.board_number = board;
  }
  if ('groupId' in body) {
    if (body.groupId !== null) {
      const { data: group } = await gate.admin.from('pairing_groups').select('id')
        .eq('id', String(body.groupId)).eq('tournament_id', gate.tournament.id).maybeSingle();
      if (!group) return NextResponse.json({ error: 'Grupo não encontrado.' }, { status: 400 });
    }
    update.pairing_group_id = body.groupId;
  }
  if ('label' in body) update.label = typeof body.label === 'string' ? body.label.trim().slice(0, 40) || null : null;

  const { data, error } = await gate.admin.from('scoresheet_devices').update(update)
    .eq('id', deviceId).eq('tournament_id', gate.tournament.id).is('revoked_at', null).select('id').maybeSingle();
  if (error?.code === '23505') return NextResponse.json({ error: 'Outro tablet já está nesta mesa.' }, { status: 409 });
  if (error) return NextResponse.json({ error: 'Falha ao salvar.' }, { status: 500 });
  if (!data) return NextResponse.json({ error: 'Tablet não encontrado.' }, { status: 404 });
  return NextResponse.json({ ok: true });
}

/** Desliga o tablet do torneio (a credencial dele deixa de valer). */
export async function DELETE(_request: NextRequest, { params }: Params) {
  const { slug, deviceId } = await params;
  const gate = await requireManager(slug);
  if (!gate.ok) return gate.response;
  const { error } = await gate.admin.from('scoresheet_devices')
    .update({ revoked_at: new Date().toISOString(), board_number: null })
    .eq('id', deviceId).eq('tournament_id', gate.tournament.id);
  if (error) return NextResponse.json({ error: 'Falha ao desligar o tablet.' }, { status: 500 });
  return NextResponse.json({ ok: true });
}
