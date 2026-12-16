import { createAdminClient } from '@/lib/supabase/server';
import { isCheckinEnabled } from '@/lib/data/checkin';
import { CheckinButton } from '@/components/player-hub/checkin-button';
import { MyPlayerPhoto } from '@/components/player-hub/my-player-photo';

/** Ações privadas que não pertencem ao histórico público do enxadrista. */
export async function PlayerAccountTools({ userId }: { userId: string }) {
  const admin = createAdminClient();
  const [{ data: links }, checkinOn] = await Promise.all([
    admin.from('user_player_links').select('player_id, players(full_name)').eq('user_id', userId).eq('status', 'verified'),
    isCheckinEnabled(),
  ]);
  const players = (links ?? []).flatMap(({ player_id, players }) => players ? [{ id: player_id, name: players.full_name }] : []);
  if (!players.length) return null;

  const { data: entries } = checkinOn
    ? await admin.from('tournament_players')
        .select('id, player_id, tournaments!inner(name, checkin_enabled, checkin_opens_at, checkin_closes_at)')
        .in('player_id', players.map((p) => p.id))
        .neq('checkin_status', 'checked_in').eq('tournaments.checkin_enabled', true)
        .not('tournaments.status', 'in', '(draft,finished,cancelled)')
    : { data: null };
  const now = Date.now();
  const open = (entries ?? []).filter(({ tournaments: t }) => t &&
    (!t.checkin_opens_at || now >= Date.parse(t.checkin_opens_at)) &&
    (!t.checkin_closes_at || now <= Date.parse(t.checkin_closes_at)));

  return (
    <div className="mt-5 space-y-4">
      {open.length > 0 && (
        <section className="card account-area-card space-y-3 p-4">
          <h2 className="font-semibold">Confirmação de presença</h2>
          {open.map((entry) => (
            <div key={entry.id} className="flex flex-wrap items-center justify-between gap-2 text-sm">
              <p>{players.find((p) => p.id === entry.player_id)?.name} · {entry.tournaments?.name}</p>
              <CheckinButton tournamentPlayerId={entry.id} />
            </div>
          ))}
        </section>
      )}
      <details className="card p-4">
        <summary className="cursor-pointer py-2 font-semibold">Gerenciar fotos dos enxadristas vinculados</summary>
        <div className="mt-3 space-y-3">
          {players.map((p) => <MyPlayerPhoto key={p.id} playerId={p.id} playerName={p.name} />)}
        </div>
      </details>
    </div>
  );
}
