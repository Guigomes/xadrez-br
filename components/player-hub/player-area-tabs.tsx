'use client';

import { Link, usePathname } from '@/i18n/navigation';
import { cn } from '@/lib/utils/cn';
import { useUnreadChatCount } from '@/lib/hooks/use-chat';
import { useMyStaffInvites } from '@/lib/hooks/use-staff';

/** `menuLabel`: nome no menu ☰, onde convive com os links públicos (ex.: "Enxadristas" do site). */
export interface PlayerAreaLink { href: string; label: string; menuLabel?: string; active: boolean; badge?: number }

/** Seções da área logada, usadas nas abas (computador) e no menu ☰ do cabeçalho (celular). */
export function playerAreaLinks(pathname: string, unread = 0, invites = 0): PlayerAreaLink[] {
  return [
    { href: '/minha-area', label: 'Minha área', active: pathname === '/minha-area' },
    // Torneios que a conta organiza (/admin).
    { href: '/admin', label: 'Meus torneios', active: pathname === '/admin' },
    { href: '/minha-area/jogadores', label: 'Enxadristas', menuLabel: 'Meus enxadristas', active: pathname.startsWith('/minha-area/jogadores') },
    { href: '/minha-area/mensagens', label: 'Mensagens', active: pathname.startsWith('/minha-area/mensagens'), badge: unread },
    // Alertas (/alertas) e Relatórios (/relatorios) ficam fora das abas até estarem prontos.
    { href: '/grupos', label: 'Professor', menuLabel: 'Área do professor', active: pathname.startsWith('/grupos') },
    // Convites de equipe e torneios que a conta arbitra; o selo conta os convites pendentes.
    { href: '/admin/arbitro', label: 'Árbitro', menuLabel: 'Área do árbitro', active: pathname.startsWith('/admin/arbitro'), badge: invites },
  ];
}

/**
 * Abas da área logada: Minha área · Meus torneios · Enxadristas · Mensagens (com selo de não
 * lidas) · Professor (grupos) · Árbitro (com selo de convites). Mesmo desenho das abas do torneio. No celular as abas não cabem:
 * somem e as mesmas seções ficam no menu ☰ do cabeçalho ("Sua área").
 */
export function PlayerAreaTabs() {
  const pathname = usePathname();
  const { data: unread = 0 } = useUnreadChatCount(true);
  const { data: inviteList } = useMyStaffInvites(true);
  const tabs = playerAreaLinks(pathname, unread, inviteList?.length ?? 0);
  return (
    <nav aria-label="Sua área" className="mb-6 hidden overflow-x-auto border-b border-gray-200 sm:flex dark:border-gray-800">
      {tabs.map((tab) => (
        <Link
          key={tab.href}
          href={tab.href}
          className={cn(
            'flex min-h-11 shrink-0 items-center gap-2 border-b-2 px-4 py-2.5 text-sm font-medium transition-colors',
            tab.active
              ? 'border-brand-600 text-brand-600 dark:border-brand-400 dark:text-brand-400'
              : 'border-transparent text-gray-500 hover:border-gray-300 hover:text-gray-700 dark:text-gray-400 dark:hover:text-gray-200',
          )}
        >
          {tab.label}
          {!!tab.badge && (
            <span className="inline-flex min-w-5 items-center justify-center rounded-full bg-red-600 px-1.5 text-[11px] font-bold leading-5 text-white">
              {tab.badge > 99 ? '99+' : tab.badge}
            </span>
          )}
        </Link>
      ))}
    </nav>
  );
}
