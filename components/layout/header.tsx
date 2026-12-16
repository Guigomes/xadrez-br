'use client';

import { usePathname, Link } from '@/i18n/navigation';
import { useState, useEffect, useRef } from 'react';
import { useTranslations } from 'next-intl';
import { cn } from '@/lib/utils/cn';
import { useUser, useProfile, useSignOut, useAccountPlayerCount, type InitialUser } from '@/lib/hooks/use-auth';
import { useUnreadChatCount } from '@/lib/hooks/use-chat';
import { useMyStaffInvites } from '@/lib/hooks/use-staff';
import { ThemeToggle } from '@/components/ui/theme-toggle';
import { LinkLoadingIndicator } from '@/components/ui/link-loading-indicator';
import { ACCOUNT_INBOX_HREF, getHeaderAreaShortcuts, hasAccountInterest } from '@/lib/account-interests';
import { BILLING_UI_VISIBLE } from '@/lib/billing/visibility';
import { getLocalePrefix, stripLocale } from '@/i18n/routing';

/** Páginas que só existem para quem está logado: ao sair, vai para a página inicial. */
const LOGGED_ONLY = /^\/(admin|minha-area|conta|grupos|alertas|relatorios)(\/|$)|^\/torneios\/[^/]+\/(favoritos|meus-alunos)(\/|$)/;

/**
 * Depois de sair, recarrega a página inteira: as partes renderizadas no servidor (abas,
 * cartões, botões de logado) só somem assim. Página de logado vai para a inicial.
 */
function reloadAfterSignOut() {
  const path = window.location.pathname;
  if (LOGGED_ONLY.test(stripLocale(path))) window.location.assign(getLocalePrefix(path) || '/');
  else window.location.reload();
}

/** `showGuide`: há artigo do Guia publicado (o layout lê no servidor); sem nenhum, o link não aparece. */
export function Header({ initialUser, showGuide = false }: { initialUser?: InitialUser; showGuide?: boolean }) {
  const pathname = usePathname();
  const tBrand = useTranslations('brand');
  const tNav = useTranslations('nav');
  const tAccount = useTranslations('account');
  const { user: liveUser, loading } = useUser();
  // Enquanto o hook do cliente não resolveu (SSR + pré-hidratação), usa o
  // initialUser do servidor pra o primeiro paint sair correto. Depois passa a
  // confiar no liveUser, que reage a login/logout via onAuthStateChange.
  const user = loading ? (initialUser ?? null) : liveUser;
  const signOut = useSignOut();
  const { data: profile } = useProfile();
  const showArbiter = hasAccountInterest(profile, 'arbiter');
  const { data: accountPlayerCount = 0 } = useAccountPlayerCount();
  const personalLinks = [
    ...getHeaderAreaShortcuts(profile).map(({ id, href }) => ({ href, label: tAccount(id === 'organizer' ? 'myTournaments' : 'teacherArea') })),
    { href: '/conta', label: tAccount('settings') },
  ];
  // Selo de mensagens da equipe não lidas (caixa em /minha-area/mensagens).
  const { data: unread = 0 } = useUnreadChatCount(!!user);
  // Mantém convites e mensagens visíveis mesmo com as áreas agrupadas no resumo.
  const { data: inviteList } = useMyStaffInvites(!!user && showArbiter);
  const noticeCount = showArbiter ? inviteList?.length ?? 0 : 0;
  const inboxActive = pathname === ACCOUNT_INBOX_HREF || pathname.startsWith(`${ACCOUNT_INBOX_HREF}/`);
  const inboxLabel = unread ? tAccount('unreadMessages', { count: unread }) : tAccount('messages');
  const areaActive = pathname === '/minha-area';
  const [mobileOpen, setMobileOpen] = useState(false);
  const [dropdownOpen, setDropdownOpen] = useState(false);
  const dropdownRef = useRef<HTMLDivElement>(null);

  // Close dropdown on outside click
  useEffect(() => {
    if (!dropdownOpen) return;
    function handleClick(e: MouseEvent) {
      if (dropdownRef.current && !dropdownRef.current.contains(e.target as Node)) {
        setDropdownOpen(false);
      }
    }
    document.addEventListener('mousedown', handleClick);
    return () => document.removeEventListener('mousedown', handleClick);
  }, [dropdownOpen]);

  const navLinks = [
    { href: '/torneios', label: tNav('tournaments') },
    { href: '/series',      label: tNav('series') },
    { href: '/jogadores',     label: tNav('players') },
    ...(showGuide ? [{ href: '/guia', label: tNav('guide') }] : []),
    // Atalhos da conta no menu principal: Meus enxadristas quando há ficha cadastrada
    // e o Painel do desenvolvedor só para admin (saiu de Meus torneios).
    ...(user && accountPlayerCount ? [{ href: '/minha-area/jogadores', label: tNav('myPlayers') }] : []),
    ...(user && profile?.role === 'admin' ? [{ href: '/admin/dev', label: tNav('dev') }] : []),
    // Planos fora do menu enquanto as telas de assinatura estão desligadas (lib/billing/visibility.ts).
    ...(BILLING_UI_VISIBLE ? [{ href: '/planos', label: tNav('plans') }] : []),
    // Agenda fora do menu por enquanto (pedido do dono, 2026-12-01): a página continua
    // no ar pelo endereço direto, sem indexação.
    // Histórico e Notícias fora do menu para todos (pedido do dono, 2026-10-28) — as
    // páginas continuam no ar pelo endereço direto.
  ];

  return (
    <header className="sticky top-0 z-40 border-b border-gray-200 bg-white/90 backdrop-blur-md dark:border-gray-800 dark:bg-gray-950/90">
      <div className="container-app flex h-14 items-center justify-between gap-4">
        {/* Logo */}
        <Link href="/?home=1" className="flex items-center gap-2 font-bold text-brand-700 dark:text-brand-300">
          <span className="inline-flex items-center justify-center h-8 w-8 rounded-lg bg-brand-600 text-white shadow-sm text-lg leading-none">
            ♞
          </span>
          <span className="hidden sm:inline tracking-tight">{tBrand('name')}</span>
          <LinkLoadingIndicator />
        </Link>

        {/* Em tablet e celular, os mesmos links públicos ficam no hambúrguer. */}
        <nav className="hidden lg:flex items-center gap-1">
          {navLinks.map((link) => (
            <Link
              key={link.href}
              href={link.href}
              className={cn(
                'px-3 py-1.5 rounded-lg text-sm font-medium transition-colors',
                pathname.startsWith(link.href)
                  ? 'bg-brand-50 text-brand-700 dark:bg-brand-950 dark:text-brand-300'
                  : 'text-gray-600 hover:text-gray-900 hover:bg-gray-100 dark:text-gray-400 dark:hover:text-gray-100 dark:hover:bg-gray-800'
              )}
            >
              {link.label}
              <LinkLoadingIndicator />
            </Link>
          ))}
        </nav>

        {/* Right side */}
        <div className="flex items-center gap-2">
          {/* Seletor de idioma oculto temporariamente (components/ui/locale-switcher.tsx). */}
          <ThemeToggle />
          {user && (
            <Link
              href={ACCOUNT_INBOX_HREF}
              aria-label={inboxLabel}
              title={inboxLabel}
              aria-current={inboxActive ? 'page' : undefined}
              className={cn(
                'relative inline-flex size-11 shrink-0 items-center justify-center rounded-lg transition-colors hover:bg-gray-100 dark:hover:bg-gray-800',
                inboxActive ? 'bg-brand-50 text-brand-700 dark:bg-brand-950 dark:text-brand-300' : 'text-gray-600 dark:text-gray-400',
              )}
              onClick={() => setMobileOpen(false)}
            >
              <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" className="size-5">
                <rect x="3" y="5" width="18" height="14" rx="2" />
                <path d="m4 7 8 6 8-6" strokeLinecap="round" strokeLinejoin="round" />
              </svg>
              {unread > 0 && (
                <span aria-hidden="true" className="absolute right-0 top-0 min-w-4 rounded-full bg-red-600 px-0.5 text-center text-[10px] font-bold leading-4 tabular-nums text-white ring-2 ring-white dark:ring-gray-950">
                  {unread > 99 ? '99+' : unread}
                </span>
              )}
            </Link>
          )}

          {user && (
            <Link
              href="/minha-area"
              aria-current={areaActive ? 'page' : undefined}
              className="hidden min-h-9 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg bg-brand-600 px-3 py-1.5 text-sm font-semibold text-white transition-colors hover:bg-brand-700 lg:inline-flex"
            >
              {tAccount('myArea')}
              <LinkLoadingIndicator />
              {noticeCount > 0 && (
                <span className="rounded-full bg-white px-1.5 text-[11px] font-bold leading-5 text-brand-700">
                  {noticeCount > 99 ? '99+' : noticeCount}
                </span>
              )}
            </Link>
          )}

          {/* No computador, os atalhos pessoais e as preferências ficam no menu do avatar. */}
          {user ? (
            <div className="relative hidden lg:block" ref={dropdownRef}>
              <button
                onClick={() => setDropdownOpen(!dropdownOpen)}
                aria-expanded={dropdownOpen}
                className="flex min-h-11 items-center gap-2 rounded-lg px-3 py-2 text-sm font-medium text-gray-700 hover:bg-gray-100 dark:text-gray-300 dark:hover:bg-gray-800"
              >
                <span className="relative inline-flex h-7 w-7 items-center justify-center rounded-full bg-brand-100 text-brand-700 dark:bg-brand-900 dark:text-brand-300 text-xs font-bold">
                  <span aria-hidden="true">{user.email?.[0]?.toUpperCase()}</span>
                </span>
                <span className="hidden max-w-32 truncate sm:inline">{(profile?.full_name ?? '').trim().split(/\s+/)[0] || tAccount('settings')}</span>
              </button>
              {dropdownOpen && (
                <div className="absolute right-0 top-full mt-1 w-48 rounded-lg border border-gray-200 bg-white py-1 shadow-lg dark:border-gray-800 dark:bg-gray-900">
                  {personalLinks.map(({ href, label }) => (
                    <Link
                      key={href}
                      href={href}
                      aria-current={pathname === href ? 'page' : undefined}
                      className="block min-h-11 px-4 py-3 text-sm text-gray-700 hover:bg-gray-50 dark:text-gray-300 dark:hover:bg-gray-800"
                      onClick={() => setDropdownOpen(false)}
                    >
                      {label}
                    </Link>
                  ))}
                  <hr className="my-1 border-gray-200 dark:border-gray-800" />
                  <button
                    onClick={() => { signOut.mutate(undefined, { onSuccess: reloadAfterSignOut }); setDropdownOpen(false); }}
                    className="block min-h-11 w-full px-4 py-3 text-left text-sm text-red-600 hover:bg-red-50 dark:text-red-400 dark:hover:bg-red-950/30"
                  >
                    {tAccount('signOut')}
                  </button>
                </div>
              )}
            </div>
          ) : (
            <Link
              href="/entrar"
              className="rounded-lg bg-brand-600 px-3 py-1.5 text-sm font-medium text-white hover:bg-brand-700 transition-colors"
            >
              {tNav('signIn')}
            </Link>
          )}

          {/* Mobile menu button */}
          <button
            className="relative lg:hidden min-h-11 min-w-11 p-2 rounded-lg text-gray-600 hover:bg-gray-100 dark:text-gray-400 dark:hover:bg-gray-800"
            onClick={() => setMobileOpen(!mobileOpen)}
            aria-label={tNav('menu')}
            aria-expanded={mobileOpen}
          >
            {noticeCount > 0 && !mobileOpen && (
              <span className="absolute right-1.5 top-1.5 h-2.5 w-2.5 rounded-full bg-red-600 ring-2 ring-white dark:ring-gray-950" aria-hidden="true" />
            )}
            <svg className="h-5 w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
              {mobileOpen
                ? <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
                : <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 6h16M4 12h16M4 18h16" />
              }
            </svg>
          </button>
        </div>
      </div>

      {/* Mobile nav with transition */}
      <div
        inert={!mobileOpen}
        className={cn(
          'lg:hidden overflow-hidden transition-all duration-200 ease-in-out',
          // Aberto: até a altura da tela abaixo da barra (rola por dentro se
          // não couber). Um teto fixo (max-h-96) cortava o fim da lista — o
          // "Sair" sumiu quando entraram mais itens no menu.
          mobileOpen ? 'max-h-[calc(100dvh-3.5rem)] overflow-y-auto opacity-100' : 'max-h-0 opacity-0'
        )}
      >
        <div className="border-t border-gray-200 dark:border-gray-800 bg-white dark:bg-gray-950 px-4 pb-3 pt-2">
          {navLinks.map((link) => (
            <Link
              key={link.href}
              href={link.href}
              className="block min-h-11 py-3 text-sm font-medium text-gray-700 dark:text-gray-300"
              onClick={() => setMobileOpen(false)}
            >
              {link.label}
              <LinkLoadingIndicator />
            </Link>
          ))}
          {user && (
            <>
              <Link
                href="/minha-area"
                aria-current={areaActive ? 'page' : undefined}
                className={cn(
                  'mt-2 flex min-h-11 items-center gap-2 border-t border-gray-100 py-3 text-sm font-semibold dark:border-gray-800',
                  areaActive ? 'text-brand-700 dark:text-brand-400' : 'text-gray-700 dark:text-gray-300',
                )}
                onClick={() => setMobileOpen(false)}
              >
                {tAccount('myArea')}
                <LinkLoadingIndicator />
                {noticeCount > 0 && <span className="rounded-full bg-red-600 px-1.5 text-[11px] font-bold leading-5 text-white">{noticeCount > 99 ? '99+' : noticeCount}</span>}
              </Link>
              {personalLinks.map(({ href, label }) => (
                <Link
                  key={href}
                  href={href}
                  aria-current={pathname === href ? 'page' : undefined}
                  className="block min-h-11 py-3 text-sm font-medium text-gray-700 dark:text-gray-300"
                  onClick={() => setMobileOpen(false)}
                >
                  {label}
                  <LinkLoadingIndicator />
                </Link>
              ))}
              <button
                onClick={() => { signOut.mutate(undefined, { onSuccess: reloadAfterSignOut }); setMobileOpen(false); }}
                className="block min-h-11 w-full py-3 text-left text-sm font-medium text-red-600 dark:text-red-400"
              >
                {tAccount('signOut')}
              </button>
            </>
          )}
        </div>
      </div>
    </header>
  );
}
