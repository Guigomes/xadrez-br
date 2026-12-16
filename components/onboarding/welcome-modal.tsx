'use client';

import { useState, useTransition } from 'react';
import { usePathname, useRouter } from '@/i18n/navigation';
import { Modal } from '@/components/ui/modal';
import { Gambito } from '@/components/mascot/gambito';
import { AccountInterestsForm } from '@/components/onboarding/account-interests-form';
import { AccountAreaGuide } from '@/components/onboarding/account-area-guide';
import { SupportPhoneInput } from '@/components/onboarding/support-phone-input';
import { useProfile, useUpdateAccountInterests } from '@/lib/hooks/use-auth';
import { getAccountAreaGuide, type AccountInterest } from '@/lib/account-interests';
import { normalizeSupportPhone } from '@/lib/account-support-phone';
import type { UserProfile } from '@/types/database';

/** Telas em que o popup atrapalharia: login, TV e painel durante a partida. */
function isQuietPath(pathname: string): boolean {
  return /^\/(entrar|auth)(\/|$)/.test(pathname) || /\/(tv|painel)(\/|$)/.test(pathname);
}

export function WelcomeModal() {
  const pathname = usePathname();
  const router = useRouter();
  const { data: profile } = useProfile();
  const [openingArea, startNavigation] = useTransition();

  // O perfil pode fechar as boas-vindas antes de a próxima rota estar pronta.
  if (openingArea) {
    return (
      <div className="fixed inset-0 z-50 flex flex-col items-center justify-center gap-3 bg-white px-4 dark:bg-gray-950" role="status">
        <Gambito pose="acenando" alt="" className="w-16" />
        <p className="text-sm font-medium text-gray-700 dark:text-gray-200">Abrindo sua área…</p>
      </div>
    );
  }

  if (!profile || profile.account_interests === undefined || isQuietPath(pathname)) return null;
  if (profile.welcome_seen_at === null) {
    return <WelcomeInterests key={profile.id} profile={profile}
      navigate={(destination) => startNavigation(() => router.replace(destination))} />;
  }

  const area = getAccountAreaGuide(pathname, profile);
  if (!area || !profile.dismissed_area_guides || profile.dismissed_area_guides.includes(area.id)) return null;
  return <AccountAreaGuide key={`${profile.id}:${area.id}`} area={area} userId={profile.id} />;
}

function WelcomeInterests({ profile, navigate }: { profile: UserProfile; navigate: (destination: string) => void }) {
  const update = useUpdateAccountInterests();
  const [phone, setPhone] = useState('');
  const [invalidPhone, setInvalidPhone] = useState(false);
  const firstName = (profile.full_name ?? '').trim().split(/\s+/)[0];

  function save(interests: AccountInterest[]) {
    if (update.isPending) return;
    const supportPhone = normalizeSupportPhone(phone);
    if (supportPhone === undefined) {
      setInvalidPhone(true);
      return;
    }
    update.mutate({ profile, interests, navigateFromWelcome: navigate, supportPhone: supportPhone ?? undefined });
  }

  function skip() {
    if (!update.isPending) update.mutate({ profile, interests: [] });
  }

  return (
    <Modal title="Boas-vindas ao Gambito!" onClose={skip}>
      <div className="mb-3 flex items-center gap-3">
        <Gambito pose="acenando" alt="" className="w-14 shrink-0" />
        <p className="text-sm text-gray-600 dark:text-gray-400">
          {firstName ? `Oi, ${firstName}! ` : 'Oi! '}
          Vamos deixar o Gambito do seu jeito.
        </p>
      </div>
      <AccountInterestsForm initialInterests={[]} onSave={save} onSkip={skip} pending={update.isPending} failed={update.isError}>
        {profile.support_phone !== undefined && (
          <SupportPhoneInput
            value={phone}
            onChange={(value) => { setPhone(value); setInvalidPhone(false); }}
            disabled={update.isPending}
            invalid={invalidPhone}
          />
        )}
      </AccountInterestsForm>
    </Modal>
  );
}
