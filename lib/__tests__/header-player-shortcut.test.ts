import React, { type PropsWithChildren } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { load } from 'cheerio';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const account = vi.hoisted(() => ({ hasSession: true, playerCount: 1 }));

vi.mock('@/i18n/navigation', () => ({
  usePathname: () => '/',
  Link: ({ children, ...props }: PropsWithChildren<{ href: string }>) => React.createElement('a', props, children),
}));
vi.mock('next-intl', () => ({ useTranslations: () => (key: string) => key }));
vi.mock('@/lib/hooks/use-auth', () => ({
  useUser: () => ({ loading: false, user: account.hasSession ? { email: 'user@example.test' } : null }),
  useProfile: () => ({ data: { account_interests: ['organizer', 'player', 'teacher'], is_teacher: true } }),
  useSignOut: () => ({ mutate: vi.fn() }),
  useAccountPlayerCount: () => ({ data: account.playerCount }),
}));
vi.mock('@/lib/hooks/use-chat', () => ({ useUnreadChatCount: () => ({ data: 0 }) }));
vi.mock('@/lib/hooks/use-staff', () => ({ useMyStaffInvites: () => ({ data: [] }) }));
vi.mock('@/components/ui/theme-toggle', () => ({ ThemeToggle: () => null }));
vi.mock('@/components/ui/link-loading-indicator', () => ({ LinkLoadingIndicator: () => null }));

import { Header } from '@/components/layout/header';

describe('atalho Meus enxadristas no menu', () => {
  beforeEach(() => {
    vi.stubGlobal('React', React);
    account.hasSession = true;
    account.playerCount = 1;
  });
  afterEach(() => vi.unstubAllGlobals());

  const render = () => load(renderToStaticMarkup(React.createElement(Header)));

  it('mostra o atalho só uma vez, logo depois de Minha área no menu móvel', () => {
    const $ = render();
    const mobile = $('[inert] a').map((_, link) => $(link).attr('href')).get();
    const ownArea = mobile.indexOf('/minha-area');
    expect(ownArea).toBeGreaterThanOrEqual(0);
    expect(mobile.slice(ownArea, ownArea + 3)).toEqual(['/minha-area', '/minha-area/jogadores', '/admin']);
    expect($('a[href="/minha-area/jogadores"]')).toHaveLength(1);
    expect($('nav a[href="/jogadores"]')).toHaveLength(1);
  });

  it('mantém o atalho oculto sem fichas ou sem sessão', () => {
    account.playerCount = 0;
    expect(render()('a[href="/minha-area/jogadores"]')).toHaveLength(0);
    account.playerCount = 1;
    account.hasSession = false;
    expect(render()('a[href="/minha-area/jogadores"]')).toHaveLength(0);
  });
});
