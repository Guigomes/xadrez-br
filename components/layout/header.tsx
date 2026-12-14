'use client';

import { usePathname, Link } from '@/i18n/navigation';
import { useState, useEffect, useRef } from 'react';
import { useTranslations } from 'next-intl';
import { cn } from '@/lib/utils/cn';
import { useUser, useProfile, useSignOut, type InitialUser } from '@/lib/hooks/use-auth';
import { useUnreadChatCount } from '@/lib/hooks/use-chat';
import { useMyStaffInvites } from '@/lib/hooks/use-staff';
import { ThemeToggle } from '@/components/ui/theme-toggle';
import { playerAreaLinks } from '@/components/player-hub/player-area-tabs';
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
  // Toda conta pode organizar e ser convidada para arbitrar: o Painel vale para qualquer logado.
  const canManage = !!profile;
  // Selo de mensagens da equipe não lidas (caixa em /minha-area/mensagens).
  const { data: unread = 0 } = useUnreadChatCount(!!user);
  // Convites de equipe pendentes (Área do árbitro, /admin/arbitro). Número no Painel
  // para quem não ativou as notificações também perceber o convite.
  const { data: inviteList } = useMyStaffInvites(!!user);
  const invites = inviteList?.length ?? 0;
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
        </Link>

        {/* Desktop nav — só a partir de lg; em tablet (md-lg) o hambúrguer
            continua sendo o único menu, senão a barra fica com logo, 4 links,
            toggle de tema, botão Painel e dropdown de conta todos espremidos
            num viewport de 768-1023px. */}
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
            </Link>
          ))}
        </nav>

        {/* Right side */}
        <div className="flex items-center gap-2">
          {/* Seletor de idioma oculto temporariamente (components/ui/locale-switcher.tsx). */}
          <ThemeToggle />

          {user && canManage && (
            <Link
              href={invites > 0 ? '/admin/arbitro' : '/admin'}
              className="hidden sm:inline-flex items-center gap-1.5 rounded-lg bg-brand-600 px-3 py-1.5 text-sm font-semibold text-white hover:bg-brand-700 transition-colors"
            >
              {tNav('panel')}
              {invites > 0 && (
                <span className="rounded-full bg-white px-1.5 text-[11px] font-bold leading-5 text-brand-700" aria-label={`${invites} convite(s) para equipe`}>
                  {invites}
                </span>
              )}
            </Link>
          )}

          {/* Avatar+dropdown só a partir de lg, mesmo ponto onde o botão
              hambúrguer some agora. Abaixo disso os dois apareciam lado a lado
              abrindo menus com o mesmo conteúdo (Painel / Minha conta) — o
              menu mobile ganhou "Sair" e passa a ser o único até 1024px. */}
          {user ? (
            <div className="relative hidden lg:block" ref={dropdownRef}>
              <button
                onClick={() => setDropdownOpen(!dropdownOpen)}
                className="flex min-h-11 items-center gap-2 rounded-lg px-3 py-2 text-sm font-medium text-gray-700 hover:bg-gray-100 dark:text-gray-300 dark:hover:bg-gray-800"
              >
                <span className="relative inline-flex h-7 w-7 items-center justify-center rounded-full bg-brand-100 text-brand-700 dark:bg-brand-900 dark:text-brand-300 text-xs font-bold">
                  {user.email?.[0]?.toUpperCase()}
                  {(unread > 0 || invites > 0) && <span className="absolute -right-0.5 -top-0.5 h-2.5 w-2.5 rounded-full bg-red-600 ring-2 ring-white dark:ring-gray-950" aria-label="Avisos pendentes" />}
                </span>
                {/* Primeiro nome no botão: "Minha conta" já é um item do menu. */}
                <span className="hidden max-w-32 truncate sm:inline">{(profile?.full_name ?? '').trim().split(/\s+/)[0] || tAccount('myAccount')}</span>
              </button>
              {dropdownOpen && (
                <div className="absolute right-0 top-full mt-1 w-48 rounded-lg border border-gray-200 bg-white py-1 shadow-lg dark:border-gray-800 dark:bg-gray-900">
                  {canManage && (
                    <Link
                      href="/admin"
                      className="flex min-h-11 items-center justify-between gap-2 px-4 py-3 text-sm text-gray-700 hover:bg-gray-50 dark:text-gray-300 dark:hover:bg-gray-800"
                      onClick={() => setDropdownOpen(false)}
                    >
                      Meus torneios
                    </Link>
                  )}
                  <Link
                    href="/minha-area"
                    className="block min-h-11 px-4 py-3 text-sm text-gray-700 hover:bg-gray-50 dark:text-gray-300 dark:hover:bg-gray-800"
                    onClick={() => setDropdownOpen(false)}
                  >
                    Minha área de enxadrista
                  </Link>
                  {profile?.is_teacher && (
                    <Link
                      href="/grupos"
                      className="block min-h-11 px-4 py-3 text-sm text-gray-700 hover:bg-gray-50 dark:text-gray-300 dark:hover:bg-gray-800"
                      onClick={() => setDropdownOpen(false)}
                    >
                      Área do professor
                    </Link>
                  )}
                  <Link
                    href="/admin/arbitro"
                    className="flex min-h-11 items-center justify-between gap-2 px-4 py-3 text-sm text-gray-700 hover:bg-gray-50 dark:text-gray-300 dark:hover:bg-gray-800"
                    onClick={() => setDropdownOpen(false)}
                  >
                    Área do árbitro
                    {invites > 0 && <span className="rounded-full bg-red-600 px-1.5 text-[11px] font-bold leading-5 text-white" aria-label={`${invites} convite(s) para equipe`}>{invites}</span>}
                  </Link>
                  <Link
                    href="/minha-area/mensagens"
                    className="flex min-h-11 items-center justify-between px-4 py-3 text-sm text-gray-700 hover:bg-gray-50 dark:text-gray-300 dark:hover:bg-gray-800"
                    onClick={() => setDropdownOpen(false)}
                  >
                    Mensagens
                    {unread > 0 && <span className="rounded-full bg-red-600 px-1.5 text-[11px] font-bold leading-5 text-white">{unread}</span>}
                  </Link>
                  <Link
                    href="/conta"
                    className="block min-h-11 px-4 py-3 text-sm text-gray-700 hover:bg-gray-50 dark:text-gray-300 dark:hover:bg-gray-800"
                    onClick={() => setDropdownOpen(false)}
                  >
                    {tAccount('myAccount')}
                  </Link>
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
          >
            {/* Abaixo de sm o botão Painel some: o ponto avisa que há convite no menu. */}
            {invites > 0 && !mobileOpen && (
              <span className="absolute right-1.5 top-1.5 h-2.5 w-2.5 rounded-full bg-red-600 ring-2 ring-white sm:hidden dark:ring-gray-950" aria-hidden="true" />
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
            </Link>
          ))}
          {user && (
            <>
              {/* Seções da área logada (no celular, as abas da página somem e ficam só aqui). */}
              <p className="mt-2 border-t border-gray-100 pt-3 text-xs font-semibold uppercase tracking-wide text-gray-400 dark:border-gray-800 dark:text-gray-500">Sua área</p>
              {playerAreaLinks(pathname, unread, invites)
                .filter((link) => link.href !== '/grupos' || profile?.is_teacher || link.active)
                .map((link) => (
                  <Link
                    key={link.href}
                    href={link.href}
                    aria-current={link.active ? 'page' : undefined}
                    className={cn(
                      'flex min-h-11 items-center gap-2 py-3 text-sm font-medium',
                      link.active ? 'text-brand-600 dark:text-brand-400' : 'text-gray-700 dark:text-gray-300',
                    )}
                    onClick={() => setMobileOpen(false)}
                  >
                    {link.active && <span aria-hidden="true" className="h-5 w-1 rounded-full bg-brand-600 dark:bg-brand-400" />}
                    {link.menuLabel ?? link.label}
                    {!!link.badge && <span className="rounded-full bg-red-600 px-1.5 text-[11px] font-bold leading-5 text-white">{link.badge}</span>}
                  </Link>
                ))}
              <div className="mt-2 border-t border-gray-100 pt-1 dark:border-gray-800" />
              <Link
                href="/conta"
                className="block min-h-11 py-3 text-sm font-medium text-gray-700 dark:text-gray-300"
                onClick={() => setMobileOpen(false)}
              >
                {tAccount('myAccount')}
              </Link>
              {/* Único caminho de logout no mobile depois que o dropdown do
                  avatar passou a ser md-only. */}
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
