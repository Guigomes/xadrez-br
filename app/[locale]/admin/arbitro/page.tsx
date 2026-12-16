import { Link } from '@/i18n/navigation';
import { createClient } from '@/lib/supabase/server';
import { getSessionUser } from '@/lib/data/session';
import { Badge } from '@/components/ui/badge';
import { StaffInvites } from '@/components/admin/staff-invites';
import { AccountAreaHeader } from '@/components/player-hub/account-area-header';
import { PlayerAreaTabs } from '@/components/player-hub/player-area-tabs';
import { getTournamentStatusColor, getTournamentStatusLabel } from '@/lib/utils/chess';
import { joinInfo, tournamentDates, tournamentPlace } from '@/lib/tournament/display';
import type { TournamentStatus } from '@/types/database';

export const metadata = { title: 'Área do árbitro' };

interface ArbiterTournament {
  id: string;
  slug: string;
  name: string;
  status: TournamentStatus;
  start_date: string;
  start_date_pending: boolean | null;
  end_date: string | null;
  rounds_count: number;
  city: string | null;
  state: string | null;
  mode: string;
}

/**
 * Área do árbitro: convites de equipe pendentes (aceitar/recusar) e os torneios em que a conta
 * aceitou ser árbitro (`tournament_staff`, role `arbiter`). Quem é convidado como organizador da
 * equipe recebe o convite aqui também, mas o torneio aceito aparece em Meus torneios.
 */
export default async function ArbiterAreaPage() {
  const user = await getSessionUser();
  const supabase = await createClient();
  const { data: rows } = await supabase
    .from('tournament_staff')
    .select('tournaments(id, slug, name, status, start_date, start_date_pending, end_date, rounds_count, city, state, mode)')
    .eq('user_id', user!.id)
    .eq('role', 'arbiter')
    .eq('status', 'accepted');

  const tournaments = (rows ?? [])
    .map((r) => r.tournaments as unknown as ArbiterTournament | null)
    .filter((t): t is ArbiterTournament => !!t)
    .sort((a, b) => b.start_date.localeCompare(a.start_date));
  const active = tournaments.filter((t) => t.status !== 'finished' && t.status !== 'cancelled');
  const past = tournaments.filter((t) => t.status === 'finished' || t.status === 'cancelled');

  return (
    <div className="space-y-6">
      <PlayerAreaTabs />
      <AccountAreaHeader
        title="Área do árbitro"
        pose="pareamento"
        description="Vai arbitrar um torneio? É por aqui que você responde aos convites e abre os torneios da sua equipe."
      />

      <section>
        <h2 className="mb-3 text-lg font-bold text-gray-900 dark:text-gray-100">Convites</h2>
        <StaffInvites emptyText="Você não tem nenhum convite pra responder agora." />
      </section>

      <section>
        <h2 className="mb-3 text-lg font-bold text-gray-900 dark:text-gray-100">Torneios que você arbitra</h2>
        {tournaments.length === 0 ? (
          <p className="card p-4 text-sm text-gray-600 dark:text-gray-400">
            Ainda não tem nenhum torneio por aqui. Assim que você aceitar um convite pra arbitrar, ele aparece nesta lista.
          </p>
        ) : (
          <div className="space-y-6">
            {active.length > 0 && <TournamentList items={active} />}
            {past.length > 0 && (
              <div>
                {active.length > 0 && (
                  <h3 className="mb-2 text-sm font-semibold text-gray-500 dark:text-gray-400">Já encerrados</h3>
                )}
                <TournamentList items={past} />
              </div>
            )}
          </div>
        )}
      </section>
    </div>
  );
}

function TournamentList({ items }: { items: ArbiterTournament[] }) {
  return (
    <div className="space-y-3">
      {items.map((t) => {
        const ongoing = t.status === 'ongoing';
        // Torneio nativo em andamento vai direto às mesas da rodada.
        const openRounds = ongoing && t.mode === 'native';
        return (
          <Link
            key={t.id}
            href={openRounds ? `/admin/torneios/${t.slug}/rodadas` : `/admin/torneios/${t.slug}`}
            className={`card group flex flex-col items-start gap-3 p-4 transition-colors hover:bg-brand-50/60 sm:flex-row sm:items-center sm:justify-between dark:hover:bg-brand-950/40 ${ongoing ? 'account-area-card' : ''}`}
          >
            <div className="min-w-0 space-y-1">
              <Badge className={getTournamentStatusColor(t.status)}>{getTournamentStatusLabel(t.status)}</Badge>
              <p className="break-words font-semibold text-gray-900 dark:text-gray-100">{t.name}</p>
              <p className="text-xs text-gray-500 dark:text-gray-400">
                {joinInfo([tournamentPlace(t), tournamentDates(t), `${t.rounds_count} rodadas`])}
              </p>
            </div>
            <span className="inline-flex shrink-0 items-center gap-1.5 text-sm font-semibold text-brand-700 group-hover:underline dark:text-brand-400">
              {openRounds ? 'Abrir rodadas' : 'Abrir torneio'} <span aria-hidden="true">→</span>
            </span>
          </Link>
        );
      })}
    </div>
  );
}
