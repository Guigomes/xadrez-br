import { MutationObserver, QueryClient, type MutationObserverOptions } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AccountInterest } from '../account-interests';
import type { UserProfile } from '@/types/database';

const mocks = vi.hoisted(() => ({
  client: null as QueryClient | null,
  pathname: '/',
  refresh: vi.fn(),
  single: vi.fn(),
}));

vi.mock('@tanstack/react-query', async (original) => ({
  ...await original<typeof import('@tanstack/react-query')>(),
  useQueryClient: () => mocks.client,
  useMutation: (options: unknown) => options,
}));
vi.mock('@/i18n/navigation', () => ({
  usePathname: () => mocks.pathname,
  useRouter: () => ({ refresh: mocks.refresh }),
}));
vi.mock('@/lib/supabase/client', () => ({
  createClient: () => ({ from: () => ({ update: () => ({ eq: () => ({ select: () => ({ single: mocks.single }) }) }) }) }),
}));

import { useUpdateAccountInterests as captureOptions } from '../hooks/use-auth';

const key = ['profile', 'account'];
const profile = { id: 'account', account_interests: null, welcome_seen_at: null } as UserProfile;
type Variables = { profile: UserProfile; interests: AccountInterest[]; navigateFromWelcome?: (destination: string) => void };

describe('navegação após salvar interesses', () => {
  let client: QueryClient;
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.pathname = '/';
    client = new QueryClient();
    client.setQueryData(key, profile);
    mocks.client = client;
  });
  afterEach(() => client.clear());

  function save(interests: AccountInterest[], navigateFromWelcome?: Variables['navigateFromWelcome']) {
    mocks.single.mockResolvedValue({ data: { account_interests: interests, welcome_seen_at: 'saved' }, error: null });
    const observer = new MutationObserver(client, captureOptions() as unknown as MutationObserverOptions<unknown, Error, Variables>);
    return observer.mutate({ profile, interests, navigateFromWelcome });
  }

  it.each([
    [['teacher'], '/grupos'],
    [['teacher', 'organizer'], '/minha-area'],
  ] satisfies [AccountInterest[], string][])('inicia a transição para %j antes de fechar as boas-vindas', async (interests, destination) => {
    const navigate = vi.fn(() => expect(client.getQueryData(key)).toBe(profile));
    await save(interests, navigate);
    expect(navigate).toHaveBeenCalledExactlyOnceWith(destination);
    expect(client.getQueryData(key)).toMatchObject({ account_interests: interests, welcome_seen_at: 'saved' });
    expect(mocks.refresh).not.toHaveBeenCalled();
  });

  it('permanece na página ao pular, editar preferências ou já estar no destino', async () => {
    const navigate = vi.fn();
    await save([], navigate);
    await save(['teacher']);
    mocks.pathname = '/grupos';
    await save(['teacher'], navigate);
    expect(navigate).not.toHaveBeenCalled();
    expect(mocks.refresh).toHaveBeenCalledTimes(3);
  });
});
