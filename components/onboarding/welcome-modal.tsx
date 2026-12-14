'use client';

import { usePathname } from '@/i18n/navigation';
import { Modal } from '@/components/ui/modal';
import { Gambito } from '@/components/mascot/gambito';
import { AccountInterestsForm } from '@/components/onboarding/account-interests-form';
import { AccountAreaGuide } from '@/components/onboarding/account-area-guide';
import { useProfile, useUpdateAccountInterests } from '@/lib/hooks/use-auth';
import { getAccountAreaGuide, type AccountInterest } from '@/lib/account-interests';
import type { UserProfile } from '@/types/database';

/** Telas em que o popup atrapalharia: login, TV e painel durante a partida. */
function isQuietPath(pathname: string): boolean {
  return /^\/(entrar|auth)(\/|$)/.test(pathname) || /\/(tv|painel)(\/|$)/.test(pathname);
}

export function WelcomeModal() {
  const pathname = usePathname();
  const { data: profile } = useProfile();

  if (!profile || profile.account_interests === undefined || isQuietPath(pathname)) return null;
  if (profile.welcome_seen_at === null) return <WelcomeInterests key={profile.id} profile={profile} />;

  const area = getAccountAreaGuide(pathname, profile);
  if (!area || !profile.dismissed_area_guides || profile.dismissed_area_guides.includes(area.id)) return null;
  return <AccountAreaGuide key={`${profile.id}:${area.id}`} area={area} userId={profile.id} />;
}

function WelcomeInterests({ profile }: { profile: UserProfile }) {
  const update = useUpdateAccountInterests();
  const firstName = (profile.full_name ?? '').trim().split(/\s+/)[0];

  function save(interests: AccountInterest[]) {
    if (update.isPending) return;
    update.mutate({ profile, interests, fromWelcome: true });
  }

  function skip() {
    save([]);
  }

  return (
    <Modal title="Boas-vindas ao Gambito!" onClose={skip}>
      <div className="mb-3 flex items-center gap-3">
        <Gambito pose="acenando" alt="" className="w-14 shrink-0" />
        <p className="text-sm text-gray-600 dark:text-gray-400">
          {firstName ? `Olá, ${firstName}! ` : 'Olá! '}
          Vamos deixar o Gambito do seu jeito.
        </p>
      </div>
      <AccountInterestsForm initialInterests={[]} onSave={save} onSkip={skip} pending={update.isPending} failed={update.isError} />
    </Modal>
  );
}
