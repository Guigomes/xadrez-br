import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { requireUser } from '@/lib/api/guards';

// Escolas do professor (teacher_schools, migration 20261201230000). Cliente da sessão:
// a RLS teacher_schools_own só deixa cada conta ver e mexer nas suas.

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const fields = {
  name: z.string().trim().min(1).max(120),
  city: z.string().trim().max(80).nullable().optional().transform((v) => v || null),
  state: z.string().trim().regex(/^[A-Za-z]{2}$/).nullable().optional().or(z.literal('')).transform((v) => (v ? v.toUpperCase() : null)),
};
const createSchema = z.object(fields).strict();
// A tela só arquiva e reativa.
const patchSchema = z.object({ id: z.string().regex(UUID), archived: z.boolean() }).strict();

export async function POST(request: NextRequest) {
  const gate = await requireUser();
  if (!gate.ok) return gate.response;
  const parsed = createSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: 'Confira os dados da escola.' }, { status: 400 });
  const { data, error } = await gate.supabase
    .from('teacher_schools').insert({ ...parsed.data, owner_id: gate.user.id }).select('id').single();
  if (error) return NextResponse.json({ error: 'Não foi possível salvar a escola.' }, { status: 500 });
  return NextResponse.json({ id: data.id }, { status: 201 });
}

export async function PATCH(request: NextRequest) {
  const gate = await requireUser();
  if (!gate.ok) return gate.response;
  const parsed = patchSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: 'Confira os dados da escola.' }, { status: 400 });
  const { id, archived } = parsed.data;
  const { data, error } = await gate.supabase.from('teacher_schools')
    .update({ archived_at: archived ? new Date().toISOString() : null }).eq('id', id).select('id');
  if (error) return NextResponse.json({ error: 'Não foi possível salvar a escola.' }, { status: 500 });
  if (!data?.length) return NextResponse.json({ error: 'Escola não encontrada.' }, { status: 404 });
  return NextResponse.json({ ok: true });
}
