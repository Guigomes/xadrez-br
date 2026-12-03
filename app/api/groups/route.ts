import { NextRequest, NextResponse } from 'next/server';
import { createClient } from '@/lib/supabase/server';

// Grupos de enxadristas da própria conta. Cliente da sessão: a policy
// player_groups_own garante que cada conta só mexe nos seus e que a escola
// (school_id, migration 20261201230000) também é dela.

const KINDS = ['club', 'school', 'coach'];
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const schoolOf = (value: unknown) => (typeof value === 'string' && UUID.test(value) ? value : null);

function fail(error: { code?: string }) {
  if (error.code === '42501') return NextResponse.json({ error: 'Escola não encontrada.' }, { status: 404 });
  return NextResponse.json({ error: 'Não foi possível salvar o grupo.' }, { status: 500 });
}

export async function POST(request: NextRequest) {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: 'Faça login para criar um grupo.' }, { status: 401 });
  const { name, kind, schoolId } = await request.json().catch(() => ({}));
  const cleanName = String(name ?? '').trim().slice(0, 80);
  if (!cleanName) return NextResponse.json({ error: 'Dê um nome ao grupo.' }, { status: 400 });
  const { data, error } = await supabase
    .from('player_groups')
    .insert({ owner_id: user.id, name: cleanName, kind: KINDS.includes(kind) ? kind : 'club', school_id: schoolOf(schoolId) })
    .select('id').single();
  if (error) return fail(error);
  return NextResponse.json({ id: data.id });
}

export async function PATCH(request: NextRequest) {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: 'Não autenticado.' }, { status: 401 });
  const { id, name, kind, schoolId } = await request.json().catch(() => ({}));
  if (!id || !UUID.test(id)) return NextResponse.json({ error: 'Pedido inválido.' }, { status: 400 });
  const cleanName = String(name ?? '').trim().slice(0, 80);
  if (!cleanName) return NextResponse.json({ error: 'Dê um nome ao grupo.' }, { status: 400 });
  const { data, error } = await supabase
    .from('player_groups')
    .update({ name: cleanName, kind: KINDS.includes(kind) ? kind : 'club', school_id: schoolOf(schoolId) })
    .eq('id', id).select('id');
  if (error) return fail(error);
  if (!data?.length) return NextResponse.json({ error: 'Grupo não encontrado.' }, { status: 404 });
  return NextResponse.json({ ok: true });
}

export async function DELETE(request: NextRequest) {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: 'Não autenticado.' }, { status: 401 });
  const { id } = await request.json().catch(() => ({}));
  if (!id) return NextResponse.json({ error: 'Pedido inválido.' }, { status: 400 });
  const { error } = await supabase.from('player_groups').delete().eq('id', id);
  if (error) return NextResponse.json({ error: 'Não foi possível excluir o grupo.' }, { status: 500 });
  return NextResponse.json({ ok: true });
}
