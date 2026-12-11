import { Link } from '@/i18n/navigation';
import { Badge } from '@/components/ui/badge';
import { getTournamentStatusColor, getTournamentStatusLabel } from '@/lib/utils/chess';
import type { TournamentListItem } from '@/types/database';
import { tournamentDates, tournamentPlace } from '@/lib/tournament/display';

/** Linha compacta da lista de torneios (modo "lista"); o modo cartões usa TournamentCard. */
export function TournamentRow({ tournament }: { tournament: TournamentListItem }) {
  const isOngoing = tournament.status === 'ongoing';

  return (
    <Link
      href={`/torneios/${tournament.slug}`}
      className="flex items-center gap-3 px-4 py-3 hover:bg-gray-50 dark:hover:bg-gray-800/50 transition-colors group"
    >
      <div className="min-w-0 flex-1">
        <h3 className="font-semibold text-sm text-gray-900 dark:text-gray-100 group-hover:text-brand-600 dark:group-hover:text-brand-400 transition-colors break-words">
          {tournament.name}
        </h3>
        <p className="text-xs text-gray-500 dark:text-gray-400 break-words">
          {tournamentPlace(tournament)}
          <span className="md:hidden">{tournamentPlace(tournament) ? ' · ' : ''}{tournamentDates(tournament) ?? 'Data a definir'}</span>
        </p>
      </div>
      <span className="hidden md:block w-44 shrink-0 text-xs text-gray-500 dark:text-gray-400">
        {tournamentDates(tournament) ?? 'Data a definir'}
      </span>
      <span className="hidden lg:block w-28 shrink-0 text-xs text-gray-500 dark:text-gray-400">
        {tournament.player_count} participante{tournament.player_count !== 1 ? 's' : ''}
      </span>
      <span className="hidden lg:block w-24 shrink-0 text-xs text-gray-500 dark:text-gray-400">
        {tournament.rounds_count} rodadas
      </span>
      <span className="hidden xl:block w-24 shrink-0 text-xs text-gray-500 dark:text-gray-400 truncate">
        {tournament.time_control}
      </span>
      <Badge className={`shrink-0 ${getTournamentStatusColor(tournament.status)}`}>
        {isOngoing && (
          <span className="mr-1.5 inline-block h-1.5 w-1.5 rounded-full bg-green-500 animate-pulse" />
        )}
        {getTournamentStatusLabel(tournament.status)}
      </Badge>
    </Link>
  );
}
