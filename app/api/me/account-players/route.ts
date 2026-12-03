import { NextRequest, NextResponse } from 'next/server';
import { requireUser } from '@/lib/api/guards';
import {
  ACCOUNT_PLAYER_COLUMNS, accountPlayerErrorMessage, accountPlayerSchema, sortAccountPlayers, type AccountPlayer,
} from '@/lib/account-players';

// Enxadristas da própria conta (ela mesma, filhos, alunos). Cliente da sessão: a RLS de
// account_players só deixa cada conta ver e mexer nos seus.

export async function GET() {
  const gate = await requireUser();
  if (!gate.ok) return gate.response;
  const { data, error } = await gate.supabase.from('account_players').select(ACCOUNT_PLAYER_COLUMNS).eq('user_id', gate.user.id);
  if (error) return NextResponse.json({ error: 'Não foi possível carregar seus enxadristas.' }, { status: 500 });
  return NextResponse.json({ players: sortAccountPlayers((data ?? []) as AccountPlayer[]) }, { headers: { 'Cache-Control': 'no-store' } });
}

export async function POST(request: NextRequest) {
  const gate = await requireUser();
  if (!gate.ok) return gate.response;
  const parsed = accountPlayerSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: 'Confira os dados do enxadrista.' }, { status: 400 });
  const { data, error } = await gate.supabase
    .from('account_players')
    .insert({ ...parsed.data, user_id: gate.user.id })
    .select(ACCOUNT_PLAYER_COLUMNS)
    .single();
  if (error) return NextResponse.json({ error: accountPlayerErrorMessage(error) }, { status: error.code === '23505' ? 409 : 500 });
  return NextResponse.json({ player: data as AccountPlayer }, { status: 201 });
}
