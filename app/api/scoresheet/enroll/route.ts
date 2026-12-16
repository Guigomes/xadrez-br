import { NextResponse, type NextRequest } from 'next/server';
import { createAdminClient } from '@/lib/supabase/server';
import { newDeviceSecret, normalizeEnrollCode, sha256 } from '@/lib/scoresheet/live';

/**
 * Tablet da súmula entra no torneio com o código que o organizador gerou (válido por 30 min,
 * pode cadastrar vários tablets). Devolve a credencial do tablet uma única vez; o banco guarda
 * só o hash.
 */
export async function POST(request: NextRequest) {
  const body = await request.json().catch(() => null);
  const code = normalizeEnrollCode(body?.code);
  if (!code) return NextResponse.json({ error: 'Código inválido. Confira as 8 letras e números.' }, { status: 400 });
  const label = typeof body?.label === 'string' ? body.label.trim().slice(0, 40) || null : null;
  const appVersion = typeof body?.appVersion === 'string' ? body.appVersion.slice(0, 20) : null;

  const admin = createAdminClient();
  const { data: row, error } = await admin
    .from('scoresheet_enroll_codes')
    .select('tournament_id, expires_at, tournaments(name, slug, mode)')
    .eq('code_hash', sha256(code))
    .maybeSingle();
  if (error) return NextResponse.json({ error: 'Falha ao conferir o código. Tente de novo.' }, { status: 503 });
  if (!row || new Date(row.expires_at).getTime() < Date.now()) {
    return NextResponse.json({ error: 'Código não encontrado ou vencido. Peça um novo ao organizador.' }, { status: 404 });
  }
  const t = Array.isArray(row.tournaments) ? row.tournaments[0] : row.tournaments;
  if (!t || t.mode !== 'native') {
    return NextResponse.json({ error: 'A súmula eletrônica só funciona em torneios criados no site.' }, { status: 409 });
  }

  const secret = newDeviceSecret();
  const { data: device, error: insertError } = await admin
    .from('scoresheet_devices')
    .insert({ tournament_id: row.tournament_id, secret_hash: sha256(secret), label, app_version: appVersion, last_seen_at: new Date().toISOString() })
    .select('id')
    .single();
  if (insertError || !device) return NextResponse.json({ error: 'Não foi possível cadastrar o tablet.' }, { status: 500 });

  return NextResponse.json({
    deviceId: device.id,
    secret,
    tournament: { id: row.tournament_id, name: t.name, slug: t.slug },
  });
}
