import { NextRequest, NextResponse } from 'next/server';
import { createClient } from '@/lib/supabase/server';
import { ACCOUNT_PLAYER_COLUMNS, accountPlayerErrorMessage, accountPlayerSchema } from '@/lib/account-players';
import { groupErrorMessage } from '@/lib/groups/hierarchy';

// Membros de um grupo da própria conta. Cliente da sessão: a policy
// player_group_members_own só deixa o dono do grupo mexer, o trigger
// check_group_member confere a ficha e a duplicidade, e enforce_group_players_limit
// aplica o limite de alunos (migration 20261201230000).
//
// POST aceita um enxadrista do cadastro (playerId), uma ficha da conta (accountPlayerId)
// ou um aluno novo (student: dados da ficha), que vira ficha 'student' e entra no grupo.

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

async function session() {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  return { supabase: supabase, user };
}

function fail(error: { message?: string; code?: string }) {
  if (error.message?.includes('PLAN_LIMIT')) {
    return NextResponse.json({ error: error.message.replace(/^.*PLAN_LIMIT:\s*/, 'Limite do plano: ') }, { status: 403 });
  }
  const hierarchy = groupErrorMessage(error.message);
  if (hierarchy) return NextResponse.json({ error: hierarchy }, { status: 409 });
  if (error.message?.includes('ACCOUNT_PLAYER_NOT_OWNED')) return NextResponse.json({ error: 'Aluno não encontrado.' }, { status: 404 });
  if (error.code === '42501') return NextResponse.json({ error: 'Grupo não encontrado.' }, { status: 404 });
  if (error.code === '23505') return NextResponse.json({ error: 'Este aluno já está no grupo.' }, { status: 409 });
  return NextResponse.json({ error: 'Não foi possível salvar.' }, { status: 500 });
}

export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { supabase, user } = await session();
  if (!user) return NextResponse.json({ error: 'Não autenticado.' }, { status: 401 });
  const body = await request.json().catch(() => ({}));
  const { playerId, accountPlayerId, student } = body ?? {};

  if (student) {
    const parsed = accountPlayerSchema.safeParse({ ...student, relation: 'student' });
    if (!parsed.success) return NextResponse.json({ error: 'Confira os dados do aluno.' }, { status: 400 });
    const { data: group } = await supabase.from('player_groups').select('id, kind').eq('id', id).maybeSingle();
    if (!group) return NextResponse.json({ error: 'Grupo não encontrado.' }, { status: 404 });
    if (group.kind === 'school') return NextResponse.json({ error: groupErrorMessage('SCHOOL_HAS_NO_MEMBERS') }, { status: 409 });
    // Aluno escolhido entre as sugestões do cadastro do Gambito: a ficha já nasce ligada a ele
    // (o gatilho de CBX/FIDE só liga quando o cadastro tem um desses IDs).
    let linkedPlayerId: string | null = null;
    if (typeof playerId === 'string' && UUID.test(playerId)) {
      const { data: found } = await supabase.from('players').select('id').eq('id', playerId).eq('is_test', false).maybeSingle();
      linkedPlayerId = found?.id ?? null;
    }
    const { data: created, error: createError } = await supabase
      .from('account_players').insert({ ...parsed.data, user_id: user.id, ...(linkedPlayerId ? { player_id: linkedPlayerId } : {}) })
      .select(ACCOUNT_PLAYER_COLUMNS).single();
    if (createError) {
      return NextResponse.json({ error: accountPlayerErrorMessage(createError) }, { status: createError.code === '23505' ? 409 : 500 });
    }
    const { error } = await supabase.from('player_group_members').insert({ group_id: id, account_player_id: created.id });
    if (error) {
      // A ficha só existe para entrar no grupo: sem o grupo, não fica sobrando.
      await supabase.from('account_players').delete().eq('id', created.id);
      return fail(error);
    }
    return NextResponse.json({ ok: true, player: created });
  }

  if (accountPlayerId && UUID.test(accountPlayerId)) {
    const { error } = await supabase.from('player_group_members').insert({ group_id: id, account_player_id: accountPlayerId });
    if (error) return fail(error);
    return NextResponse.json({ ok: true });
  }
  if (playerId && UUID.test(playerId)) {
    const { error } = await supabase.from('player_group_members').insert({ group_id: id, player_id: playerId });
    if (error) return fail(error);
    return NextResponse.json({ ok: true });
  }
  return NextResponse.json({ error: 'Escolha um aluno.' }, { status: 400 });
}

export async function PATCH(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { supabase, user } = await session();
  if (!user) return NextResponse.json({ error: 'Não autenticado.' }, { status: 401 });
  const { memberId, note } = await request.json().catch(() => ({}));
  if (!memberId || !UUID.test(memberId)) return NextResponse.json({ error: 'Pedido inválido.' }, { status: 400 });
  const clean = typeof note === 'string' ? note.trim().slice(0, 2000) || null : null;
  const { data, error } = await supabase
    .from('player_group_members').update({ note: clean }).eq('group_id', id).eq('id', memberId).select('id');
  if (error) return fail(error);
  if (!data?.length) return NextResponse.json({ error: 'Aluno não está no grupo.' }, { status: 404 });
  return NextResponse.json({ ok: true });
}

export async function DELETE(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { supabase, user } = await session();
  if (!user) return NextResponse.json({ error: 'Não autenticado.' }, { status: 401 });
  const { memberId } = await request.json().catch(() => ({}));
  if (!memberId || !UUID.test(memberId)) return NextResponse.json({ error: 'Pedido inválido.' }, { status: 400 });
  const { error } = await supabase.from('player_group_members').delete().eq('group_id', id).eq('id', memberId);
  if (error) return fail(error);
  return NextResponse.json({ ok: true });
}
