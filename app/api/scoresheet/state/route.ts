import { NextResponse, type NextRequest } from 'next/server';
import { authDevice, currentGame } from '@/lib/scoresheet/server';
import { asPlies } from '@/lib/scoresheet/live';

/**
 * Estado do tablet (e sinal de vida): mesa atribuída, partida da rodada aberta e, se o servidor
 * já tem lances dessa partida, os lances (para um tablet reserva continuar de onde parou).
 * O corpo traz bateria e estado da tela, que o organizador vê no painel.
 */
export async function POST(request: NextRequest) {
  const auth = await authDevice(request);
  if (!auth.ok) return auth.response;
  const { admin, device } = auth;
  const body = await request.json().catch(() => ({}));

  const battery = Number.isInteger(body?.battery) && body.battery >= 0 && body.battery <= 100 ? body.battery : null;
  await admin.from('scoresheet_devices').update({
    last_seen_at: new Date().toISOString(),
    battery_pct: battery,
    charging: typeof body?.charging === 'boolean' ? body.charging : null,
    screen_state: typeof body?.screen === 'string' ? body.screen.slice(0, 30) : null,
    app_version: typeof body?.appVersion === 'string' ? body.appVersion.slice(0, 20) : undefined,
  }).eq('id', device.id);

  const [{ data: tournament }, { data: group }, game] = await Promise.all([
    admin.from('tournaments').select('name, slug, status').eq('id', device.tournament_id).maybeSingle(),
    device.pairing_group_id
      ? admin.from('pairing_groups').select('name').eq('id', device.pairing_group_id).maybeSingle()
      : Promise.resolve({ data: null }),
    currentGame(admin, device),
  ]);

  let live = null;
  if (game) {
    const { data } = await admin.from('live_games')
      .select('plies, status, proposed_result, device_id').eq('pairing_id', game.pairingId).maybeSingle();
    if (data) live = { plies: asPlies(data.plies), status: data.status, proposedResult: data.proposed_result };
  }

  return NextResponse.json({
    device: { id: device.id, label: device.label, board: device.board_number, group: group?.name ?? null },
    tournament: tournament ? { name: tournament.name, slug: tournament.slug, status: tournament.status } : null,
    game,
    live,
  }, { headers: { 'Cache-Control': 'no-store' } });
}
