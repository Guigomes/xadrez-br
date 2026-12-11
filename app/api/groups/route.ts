import { NextRequest, NextResponse } from 'next/server';
import { createClient } from '@/lib/supabase/server';
import { groupErrorMessage } from '@/lib/groups/hierarchy';

// Grupos da área do professor (migration 20261211150000): Escola (reúne turmas, com cidade/UF),
// Turma (solta ou dentro de uma escola) e Particulares. Cliente da sessão: a policy
// player_groups_own limita à própria conta e o gatilho guard_player_group confere a hierarquia.

const KINDS = ['club', 'school', 'coach'] as const;
type Kind = (typeof KINDS)[number];
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const UF = /^[A-Z]{2}$/;

function fields(body: Record<string, unknown>) {
  const name = String(body.name ?? '').trim().slice(0, 80);
  const kind: Kind = KINDS.includes(body.kind as Kind) ? (body.kind as Kind) : 'club';
  const parentId = kind === 'club' && typeof body.parentId === 'string' && UUID.test(body.parentId) ? body.parentId : null;
  const city = kind === 'school' ? String(body.city ?? '').trim().slice(0, 80) || null : null;
  const stateRaw = String(body.state ?? '').trim().toUpperCase();
  const state = kind === 'school' && UF.test(stateRaw) ? stateRaw : null;
  return { name, kind, parent_id: parentId, city, state };
}

function fail(error: { code?: string; message?: string }) {
  const message = groupErrorMessage(error.message);
  if (message) return NextResponse.json({ error: message }, { status: 409 });
  return NextResponse.json({ error: 'Não foi possível salvar o grupo.' }, { status: 500 });
}

export async function POST(request: NextRequest) {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: 'Faça login para criar um grupo.' }, { status: 401 });
  const row = fields(await request.json().catch(() => ({})));
  if (!row.name) return NextResponse.json({ error: 'Dê um nome ao grupo.' }, { status: 400 });
  const { data, error } = await supabase.from('player_groups').insert({ owner_id: user.id, ...row }).select('id').single();
  if (error) return fail(error);
  return NextResponse.json({ id: data.id });
}

export async function PATCH(request: NextRequest) {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: 'Não autenticado.' }, { status: 401 });
  const body = await request.json().catch(() => ({}));
  if (!body?.id || !UUID.test(body.id)) return NextResponse.json({ error: 'Pedido inválido.' }, { status: 400 });
  const row = fields(body);
  if (!row.name) return NextResponse.json({ error: 'Dê um nome ao grupo.' }, { status: 400 });
  const { data, error } = await supabase.from('player_groups').update(row).eq('id', body.id).select('id');
  if (error) return fail(error);
  if (!data?.length) return NextResponse.json({ error: 'Grupo não encontrado.' }, { status: 404 });
  return NextResponse.json({ ok: true });
}

export async function DELETE(request: NextRequest) {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: 'Não autenticado.' }, { status: 401 });
  const { id } = await request.json().catch(() => ({}));
  if (!id || !UUID.test(id)) return NextResponse.json({ error: 'Pedido inválido.' }, { status: 400 });
  // Turmas de uma escola excluída ficam soltas (parent_id on delete set null).
  const { error } = await supabase.from('player_groups').delete().eq('id', id);
  if (error) return NextResponse.json({ error: 'Não foi possível excluir o grupo.' }, { status: 500 });
  return NextResponse.json({ ok: true });
}
