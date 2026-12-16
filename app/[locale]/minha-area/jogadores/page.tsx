import type { Metadata } from 'next';
import { Suspense } from 'react';
import { createClient } from '@/lib/supabase/server';
import { getSessionUser, redirectToLogin } from '@/lib/data/session';
import { PlayerAreaTabs } from '@/components/player-hub/player-area-tabs';
import { AccountPlayersManager } from '@/components/player-hub/account-players-manager';
import { PlayerAccountTools } from '@/components/player-hub/player-account-tools';
import { ACCOUNT_PLAYER_COLUMNS, type AccountPlayer } from '@/lib/account-players';

export const metadata: Metadata = { title: 'Meus enxadristas' };

/**
 * Enxadristas da conta: ela mesma e quem está sob a responsabilidade dela. A inscrição em
 * torneio oferece estes enxadristas para preencher o formulário.
 */
export default async function AccountPlayersPage({ searchParams }: { searchParams: Promise<{ novo?: string }> }) {
  const user = await getSessionUser();
  if (!user) return redirectToLogin('/minha-area/jogadores');
  const { novo } = await searchParams;
  const supabase = await createClient();
  const { data } = await supabase.from('account_players').select(ACCOUNT_PLAYER_COLUMNS).eq('user_id', user.id).neq('relation', 'student');

  return (
    <div className="container-app max-w-3xl py-6 sm:py-8">
      <PlayerAreaTabs />
      <AccountPlayersManager
        initialPlayers={(data ?? []) as AccountPlayer[]}
        startOpen={!!novo}
      />
      <Suspense fallback={null}>
        <PlayerAccountTools userId={user.id} />
      </Suspense>
    </div>
  );
}
