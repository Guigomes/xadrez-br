'use client';

import { useState } from 'react';
import { TournamentCard } from '@/components/tournament/tournament-card';
import { TournamentRow } from '@/components/tournament/tournament-row';
import { savePreferredView, type TournamentView } from '@/lib/utils/preferred-state';
import type { TournamentListItem } from '@/types/database';

const OPTIONS: { view: TournamentView; label: string; icon: string }[] = [
  { view: 'card', label: 'Cartões', icon: 'M4 5h6v6H4V5zm10 0h6v6h-6V5zM4 15h6v6H4v-6zm10 0h6v6h-6v-6z' },
  { view: 'list', label: 'Lista', icon: 'M4 6h16M4 12h16M4 18h16' },
];

/**
 * Cartões ou lista. O modo inicial vem do cookie pref_view (lido no servidor, o
 * HTML já chega no modo certo); trocar vale na hora e fica salvo para a próxima visita.
 */
export function TournamentListView({ tournaments, initialView }: { tournaments: TournamentListItem[]; initialView: TournamentView }) {
  const [view, setView] = useState<TournamentView>(initialView);

  function choose(next: TournamentView) {
    setView(next);
    savePreferredView(next);
  }

  return (
    <>
      <div className="flex items-center justify-between gap-3 mb-3">
        <p className="text-xs text-gray-400 dark:text-gray-500">
          {tournaments.length} torneio{tournaments.length !== 1 ? 's' : ''} encontrado{tournaments.length !== 1 ? 's' : ''}
        </p>
        <div role="group" aria-label="Modo de exibição" className="inline-flex rounded-lg border border-gray-200 dark:border-gray-700 overflow-hidden">
          {OPTIONS.map((option) => (
            <button
              key={option.view}
              type="button"
              onClick={() => choose(option.view)}
              aria-pressed={view === option.view}
              className={`flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium transition-colors ${
                view === option.view
                  ? 'bg-brand-600 text-white'
                  : 'bg-white text-gray-600 hover:bg-gray-50 dark:bg-gray-900 dark:text-gray-300 dark:hover:bg-gray-800'
              }`}
            >
              <svg className="h-3.5 w-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" aria-hidden="true">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d={option.icon} />
              </svg>
              {option.label}
            </button>
          ))}
        </div>
      </div>

      {view === 'list' ? (
        <div className="card divide-y divide-gray-100 dark:divide-gray-800 overflow-hidden">
          {tournaments.map((t) => (
            <TournamentRow key={t.id} tournament={t} />
          ))}
        </div>
      ) : (
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {tournaments.map((t) => (
            <TournamentCard key={t.id} tournament={t} />
          ))}
        </div>
      )}
    </>
  );
}
