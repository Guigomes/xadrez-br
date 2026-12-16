import { NextResponse, type NextRequest } from 'next/server';
import { requireManager } from '@/lib/scoresheet/server';
import { ENROLL_CODE_MINUTES, LIVE_VISIBILITY, newEnrollCode, sha256 } from '@/lib/scoresheet/live';

type Params = { params: Promise<{ slug: string }> };

/** Painel da súmula eletrônica: configuração, tablets e partidas com resultado proposto. */
export async function GET(_request: NextRequest, { params }: Params) {
  const gate = await requireManager((await params).slug);
  if (!gate.ok) return gate.response;
  const { admin, tournament } = gate;

  const [settings, devices, groups, games] = await Promise.all([
    admin.from('tournaments').select('live_scoresheets, live_delay_minutes').eq('id', tournament.id).single(),
    admin.from('scoresheet_devices')
      .select('id, label, pairing_group_id, board_number, battery_pct, charging, screen_state, app_version, last_seen_at, created_at')
      .eq('tournament_id', tournament.id).is('revoked_at', null).order('created_at'),
    admin.from('pairing_groups').select('id, name').eq('tournament_id', tournament.id).order('sort_order'),
    admin.from('live_games')
      .select('pairing_id, status, proposed_result, updated_at, plies, pairings!inner(board_number, result, rounds!inner(round_number, status, pairing_group_id))')
      .eq('tournament_id', tournament.id)
      .in('pairings.rounds.status', ['pending', 'ongoing']),
  ]);
  if (settings.error || devices.error || groups.error || games.error) {
    return NextResponse.json({ error: 'Falha ao carregar a súmula eletrônica.' }, { status: 500 });
  }

  return NextResponse.json({
    mode: tournament.mode,
    liveScoresheets: settings.data.live_scoresheets,
    liveDelayMinutes: settings.data.live_delay_minutes,
    groups: groups.data,
    devices: devices.data,
    games: (games.data ?? []).map((g) => {
      const p = Array.isArray(g.pairings) ? g.pairings[0] : g.pairings;
      const r = p ? (Array.isArray(p.rounds) ? p.rounds[0] : p.rounds) : null;
      return {
        pairingId: g.pairing_id,
        status: g.status,
        proposedResult: g.proposed_result,
        officialResult: p?.result ?? null,
        board: p?.board_number ?? null,
        round: r?.round_number ?? null,
        groupId: r?.pairing_group_id ?? null,
        plies: Array.isArray(g.plies) ? g.plies.length : 0,
        updatedAt: g.updated_at,
      };
    }),
  });
}

/** Liga/desliga a transmissão e muda o atraso. */
export async function PATCH(request: NextRequest, { params }: Params) {
  const gate = await requireManager((await params).slug);
  if (!gate.ok) return gate.response;
  const body = await request.json().catch(() => ({}));
  const update: { live_scoresheets?: string | null; live_delay_minutes?: number } = {};
  if ('liveScoresheets' in body) {
    if (body.liveScoresheets !== null && !LIVE_VISIBILITY.includes(body.liveScoresheets)) {
      return NextResponse.json({ error: 'Visibilidade inválida.' }, { status: 400 });
    }
    update.live_scoresheets = body.liveScoresheets;
  }
  if ('liveDelayMinutes' in body) {
    const d = body.liveDelayMinutes;
    if (!Number.isInteger(d) || d < 0 || d > 60) return NextResponse.json({ error: 'Atraso entre 0 e 60 minutos.' }, { status: 400 });
    update.live_delay_minutes = d;
  }
  const { error } = await gate.admin.from('tournaments').update(update).eq('id', gate.tournament.id);
  if (error) return NextResponse.json({ error: 'Falha ao salvar.' }, { status: 500 });
  return NextResponse.json({ ok: true });
}

/** Gera um código para cadastrar tablets (vale 30 minutos e serve para vários tablets). */
export async function POST(_request: NextRequest, { params }: Params) {
  const gate = await requireManager((await params).slug);
  if (!gate.ok) return gate.response;
  if (gate.tournament.mode !== 'native') {
    return NextResponse.json({ error: 'A súmula eletrônica só funciona em torneios criados no site.' }, { status: 409 });
  }
  const code = newEnrollCode();
  const expiresAt = new Date(Date.now() + ENROLL_CODE_MINUTES * 60_000).toISOString();
  // Código antigo do torneio deixa de valer.
  await gate.admin.from('scoresheet_enroll_codes').delete().eq('tournament_id', gate.tournament.id);
  const { error } = await gate.admin.from('scoresheet_enroll_codes').insert({
    code_hash: sha256(code), tournament_id: gate.tournament.id, created_by: gate.userId, expires_at: expiresAt,
  });
  if (error) return NextResponse.json({ error: 'Não foi possível gerar o código.' }, { status: 500 });
  return NextResponse.json({ code, expiresAt });
}
