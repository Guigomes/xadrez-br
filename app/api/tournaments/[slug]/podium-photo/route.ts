import { NextRequest, NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';
import { createAdminClient } from '@/lib/supabase/server';
import { buildPodiumOptions, buildTeamPodiumOptions } from '@/lib/tournament/podium';
import { loadTeamTournament, teamStandingsFrom } from '@/lib/teams/load';
import { playerPhotoPath, resolvedPlayerPhotoPath, PLAYER_PHOTOS_BUCKET } from '@/lib/player-photos/config';
import type { Database, StandingRow } from '@/types/database';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
const headers = { 'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff' };
const missing = () => new NextResponse(null, { status: 404, headers });

/** Leitura pública da foto de quem realmente está no pódio de um torneio encerrado, só se a conta
 * autorizou (show_on_podium). Sem URL assinada, caminho de storage arbitrário nem bucket público. */
export async function GET(request: NextRequest, { params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const player = request.nextUrl.searchParams.get('player') ?? '';
  const category = request.nextUrl.searchParams.get('category') ?? '';
  const path = playerPhotoPath(player);
  if (!path || !category || category.length > 200 || slug.length > 200) return missing();
  const client = createClient<Database>(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });
  const { data: tournament, error } = await client.from('tournaments')
    .select('id, status, has_absolute_classification, has_female_classification, format, team_primary_score').eq('slug', slug).maybeSingle();
  if (error || !tournament || tournament.status !== 'finished') return missing();
  let winners: string[];
  if (tournament.format === 'team') {
    // Duplas: a foto é de um membro de uma dupla do pódio.
    let data;
    try { data = await loadTeamTournament(client, tournament.id); } catch { return missing(); }
    const option = buildTeamPodiumOptions(teamStandingsFrom(data, tournament.team_primary_score === 'board' ? 'board' : 'match'), data.teams, tournament)
      .find((item) => item.id === category);
    winners = option?.players.flatMap((place) => (place.members ?? []).map((m) => m.playerId)) ?? [];
  } else {
    const result = await client.rpc('get_tournament_standings', { p_tournament_id: tournament.id });
    if (result.error) return missing();
    const option = buildPodiumOptions((result.data ?? []) as StandingRow[], tournament).find((item) => item.id === category);
    winners = option?.players.map((winner) => winner.playerId) ?? [];
  }
  if (!winners.some((id) => id.toLowerCase() === player.toLowerCase())) return missing();

  // O acesso privilegiado ao storage vem depois de conferir o torneio encerrado e o vencedor.
  const admin = createAdminClient();
  // Só aparece no pódio se a conta vinculada ao enxadrista autorizou.
  const { data: permission, error: permissionError } = await admin.from('player_photo_permissions')
    .select('show_on_podium, source_account_player_id').eq('player_id', player.toLowerCase()).maybeSingle();
  if (permissionError || !permission?.show_on_podium) return missing();
  const file = resolvedPlayerPhotoPath(player, permission.source_account_player_id);
  if (!file) return missing();
  const photo = await admin.storage.from(PLAYER_PHOTOS_BUCKET).download(file);
  if (photo.error || !photo.data) return missing();
  return new NextResponse(photo.data, { headers: { ...headers, 'Content-Type': 'image/webp', 'Content-Disposition': 'inline; filename="podium-player.webp"' } });
}
