'use client';

import { useEffect, useState } from 'react';
import { useTranslations } from 'next-intl';
import { useRouter } from '@/i18n/navigation';
import { useUser, useProfile, useUpdateMyAccount, useUpdateAccountInterests } from '@/lib/hooks/use-auth';
import { PageSpinner } from '@/components/ui/spinner';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Gambito } from '@/components/mascot/gambito';
import { AccountPushToggle } from '@/components/notifications/account-push-toggle';
import { AccountInterestsForm } from '@/components/onboarding/account-interests-form';
import { SupportPhoneInput } from '@/components/onboarding/support-phone-input';
import { ACCOUNT_INTERESTS, hasAccountInterest } from '@/lib/account-interests';
import { normalizeSupportPhone } from '@/lib/account-support-phone';

/**
 * Preferências: dados da conta, interesses e avisos. Dados de enxadrista ficam em "Meus
 * enxadristas" (account_players, migration 20261130120000): a conta cadastra ela mesma
 * e outras pessoas, e escolhe o enxadrista na inscrição.
 */
export default function AccountPage() {
  const router = useRouter();
  const t = useTranslations('account');
  const { user, loading: loadingUser } = useUser();
  const { data: profile, isLoading: loadingProfile } = useProfile();
  const updateAccount = useUpdateMyAccount();
  const updateInterests = useUpdateAccountInterests();
  const profileName = profile?.full_name ?? '';

  const [fullName, setFullName] = useState('');
  const [phoneDraft, setPhoneDraft] = useState<string | null>(null);
  const [invalidPhone, setInvalidPhone] = useState(false);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    setFullName(profileName);
  }, [profileName]);

  useEffect(() => {
    if (!loadingUser && !user) router.push('/entrar');
  }, [loadingUser, user, router]);

  if (loadingUser || loadingProfile || !profile) return <PageSpinner />;
  const profilePhone = profile.support_phone ?? '';
  const phone = phoneDraft ?? profilePhone;
  const hasChanges = fullName !== profileName || phone !== profilePhone;
  const initialInterests = ACCOUNT_INTERESTS.filter(({ id }) => hasAccountInterest(profile, id)).map(({ id }) => id);

  async function handleSave() {
    setError('');
    setSaved(false);
    if (!fullName.trim()) {
      setError('Informe seu nome.');
      return;
    }
    const supportPhone = normalizeSupportPhone(phone);
    if (supportPhone === undefined) {
      setInvalidPhone(true);
      return;
    }
    try {
      await updateAccount.mutateAsync({ fullName, supportPhone: phone !== profilePhone ? supportPhone : undefined });
      setPhoneDraft(null);
      setSaved(true);
      setTimeout(() => setSaved(false), 2500);
    } catch {
      setError('Não deu pra salvar agora. Tente de novo.');
    }
  }

  return (
    <div className="container-app max-w-5xl py-6 sm:py-8">
      <header className="mb-4 flex items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-gray-900 dark:text-gray-100 mb-1">{t('settings')}</h1>
          <p className="break-all text-sm text-gray-500 dark:text-gray-400">{profile.email}</p>
        </div>
        <Gambito
          pose={hasChanges ? 'alerta' : 'aprovado'}
          alt={hasChanges ? 'Gambito lembra que há alterações para salvar' : 'Gambito confirma que a conta está atualizada'}
          className="w-14 shrink-0 sm:w-20"
        />
      </header>
      <div className="grid items-start gap-6 md:grid-cols-2">
        <section aria-labelledby="account-data" className="card space-y-4 p-4 sm:p-5">
          <h2 id="account-data" className="font-semibold text-gray-900 dark:text-gray-100">Dados da conta</h2>
          <Input
            label="Nome"
            placeholder="Seu nome"
            value={fullName}
            onChange={(e) => setFullName(e.target.value)}
            hint="Nome da conta: aparece para quem organiza torneios com você e para o Gambito saber quem está falando com ele."
          />
          {profile.support_phone !== undefined && (
            <SupportPhoneInput
              value={phone}
              onChange={(value) => { setPhoneDraft(value); setInvalidPhone(false); setSaved(false); }}
              disabled={updateAccount.isPending}
              invalid={invalidPhone}
            />
          )}

          {error && (
            <p role="alert" className="rounded-lg bg-red-50 dark:bg-red-950/30 px-4 py-3 text-sm text-red-600 dark:text-red-400">
              {error}
            </p>
          )}

          <div className="flex items-center gap-3">
            <Button onClick={handleSave} className="min-h-11" loading={updateAccount.isPending} disabled={!hasChanges}>
              Salvar
            </Button>
            <span className="text-sm font-medium text-green-600 dark:text-green-400" role="status">
              {saved ? '✓ Salvo' : ''}
            </span>
          </div>
        </section>

        <section aria-labelledby="account-areas" className="space-y-3">
          <h2 id="account-areas" className="font-semibold text-gray-900 dark:text-gray-100">Áreas e preferências</h2>
          {profile.account_interests !== undefined && (
            <div id="professor" className="card scroll-mt-20 p-5">
              <AccountInterestsForm
                key={profile.id}
                initialInterests={initialInterests}
                onSave={(interests) => updateInterests.mutate({ profile, interests })}
                pending={updateInterests.isPending}
                failed={updateInterests.isError}
                saved={updateInterests.isSuccess}
              />
            </div>
          )}
          <AccountPushToggle />
        </section>
      </div>
    </div>
  );
}
