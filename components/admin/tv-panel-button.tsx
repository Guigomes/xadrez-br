'use client';

import { useState } from 'react';
import { Link } from '@/i18n/navigation';
import { Modal } from '@/components/ui/modal';
import { useMyTournamentRole } from '@/lib/hooks/use-staff';

const buttonClass = 'inline-flex items-center gap-1.5 rounded-lg border border-gray-200 px-3 py-1.5 text-xs font-medium text-gray-600 hover:bg-gray-50 dark:border-gray-700 dark:text-gray-400 dark:hover:bg-gray-800';
const optionClass = 'flex min-h-11 w-full items-start gap-3 rounded-xl border border-gray-200 p-4 text-left hover:border-brand-400 hover:bg-brand-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 dark:border-gray-700 dark:hover:border-brand-600 dark:hover:bg-brand-950/40';

function TvIcon() {
  return (
    <svg className="h-4 w-4 shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor" aria-hidden="true">
      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9.75 17L9 20l-1 1h8l-1-1-.75-3M3 13h18M5 17h14a2 2 0 002-2V5a2 2 0 00-2-2H5a2 2 0 00-2 2v10a2 2 0 002 2z" />
    </svg>
  );
}

/**
 * "Painel para TV" no painel do torneio. O organizador escolhe entre mostrar o painel e
 * configurá-lo; o árbitro (que não configura) abre o painel direto, como o público.
 */
export function TvPanelButton({ slug, tournamentId }: { slug: string; tournamentId: string }) {
  const role = useMyTournamentRole(tournamentId);
  const [open, setOpen] = useState(false);
  const panelHref = `/torneios/${slug}/painel`;

  if (role.data !== 'organizer') {
    return (
      <Link href={panelHref} target="_blank" className={buttonClass}>
        <TvIcon /> Painel para TV
      </Link>
    );
  }
  return (
    <>
      <button type="button" className={buttonClass} aria-haspopup="dialog" onClick={() => setOpen(true)}>
        <TvIcon /> Painel para TV
      </button>
      {open && (
        <Modal title="Painel para TV" onClose={() => setOpen(false)}>
          <div className="space-y-3">
            <Link href={panelHref} target="_blank" data-dialog-focus className={optionClass} onClick={() => setOpen(false)}>
              <span aria-hidden="true" className="text-2xl leading-none">📺</span>
              <span>
                <span className="block font-semibold text-gray-900 dark:text-gray-100">Mostrar o painel</span>
                <span className="block text-sm text-gray-600 dark:text-gray-400">Abre o painel numa aba nova. Leve para a TV e use Tela cheia.</span>
              </span>
            </Link>
            <Link href={`/admin/torneios/${slug}/painel-tv`} className={optionClass} onClick={() => setOpen(false)}>
              <span aria-hidden="true" className="text-2xl leading-none">⚙️</span>
              <span>
                <span className="block font-semibold text-gray-900 dark:text-gray-100">Configurar o painel</span>
                <span className="block text-sm text-gray-600 dark:text-gray-400">Escolha o que aparece (rodada, classificação ou os dois), os grupos e o ritmo da tela.</span>
              </span>
            </Link>
          </div>
        </Modal>
      )}
    </>
  );
}
