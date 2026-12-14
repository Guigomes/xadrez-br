'use client';

import { useEffect, useState } from 'react';
import { Link, useRouter } from '@/i18n/navigation';
import { useUser, useProfile, useUpdateMyName, useUpdateAccountInterests } from '@/lib/hooks/use-auth';
import { PageSpinner } from '@/components/ui/spinner';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Gambito } from '@/components/mascot/gambito';
import { AccountPushToggle } from '@/components/notifications/account-push-toggle';
import { TeacherToggle } from '@/components/groups/teacher-actions';
import { AccountInterestsForm } from '@/components/onboarding/account-interests-form';
import { ACCOUNT_INTERESTS, hasAccountInterest, showAccountTeacherSettings } from '@/lib/account-interests';

const shortcutClass = 'inline-flex min-h-11 items-center justify-center rounded-lg border border-gray-300 px-3 text-sm font-semibold text-brand-700 hover:bg-brand-50 dark:border-gray-700 dark:text-brand-300 dark:hover:bg-brand-950';

/**
 * Minha conta: nome da conta, avisos, área do professor e atalhos para enxadristas e área do árbitro. Dados de enxadrista ficam em "Meus
 * enxadristas" (account_players, migration 20261130120000): a conta cadastra ela mesma
 * e outras pessoas, e escolhe o enxadrista na inscrição.
 */
export default function AccountPage() {
  const router = useRouter();
  const { user, loading: loadingUser } = useUser();
  const { data: profile, isLoading: loadingProfile } = useProfile();
  const updateName = useUpdateMyName();
  const updateInterests = useUpdateAccountInterests();
  const profileName = profile?.full_name ?? '';

  const [fullName, setFullName] = useState('');
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    setFullName(profileName);
  }, [profileName]);

  useEffect(() => {
    if (!loadingUser && !user) router.push('/entrar');
  }, [loadingUser, user, router]);

  if (loadingUser || loadingProfile || !profile) return <PageSpinner />;
  const hasChanges = fullName !== profileName;
  const initialInterests = ACCOUNT_INTERESTS.filter(({ id }) => hasAccountInterest(profile, id)).map(({ id }) => id);
  const showPlayer = initialInterests.includes('player');
  const showTeacher = showAccountTeacherSettings(profile);
  const showArbiter = initialInterests.includes('arbiter');

  async function handleSave() {
    setError('');
    setSaved(false);
    if (!fullName.trim()) {
      setError('Informe seu nome.');
      return;
    }
    try {
      await updateName.mutateAsync(fullName);
      setSaved(true);
      setTimeout(() => setSaved(false), 2500);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao salvar.');
    }
  }

  return (
    <div className="container-app max-w-5xl py-6 sm:py-8">
      <header className="mb-4 flex items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-gray-900 dark:text-gray-100 mb-1">Minha conta</h1>
          <p className="break-all text-sm text-gray-500 dark:text-gray-400">{profile.email}</p>
        </div>
        <Gambito
          pose={hasChanges ? 'alerta' : 'aprovado'}
          alt={hasChanges ? 'Gambito lembra que há alterações para salvar' : 'Gambito confirma que a conta está atualizada'}
          className="w-14 shrink-0 sm:w-20"
        />
      </header>
      {(showPlayer || showTeacher) && (
        <nav aria-label="Atalhos da conta" className="mb-6 flex flex-wrap gap-2">
          {showPlayer && <Link href="/minha-area/jogadores" className={shortcutClass}>Meus enxadristas</Link>}
          {showTeacher && (
            profile.is_teacher || profile.account_interests?.includes('teacher')
              ? <Link href="/grupos" className={shortcutClass}>Área do professor</Link>
              : <a href="#professor" className={shortcutClass}>Área do professor</a>
          )}
        </nav>
      )}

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

          {error && (
            <p role="alert" className="rounded-lg bg-red-50 dark:bg-red-950/30 px-4 py-3 text-sm text-red-600 dark:text-red-400">
              {error}
            </p>
          )}

          <div className="flex items-center gap-3">
            <Button onClick={handleSave} className="min-h-11" loading={updateName.isPending} disabled={!hasChanges}>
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
            <div className="card p-5">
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
          {showTeacher && (
            <div id="professor" className="scroll-mt-20" tabIndex={-1}>
              <TeacherToggle isTeacher={!!profile.is_teacher} />
            </div>
          )}

          {showArbiter && (
            <div className="card p-5">
              <h3 className="font-semibold text-gray-900 dark:text-gray-100">Área do árbitro</h3>
              <p className="mt-1 text-sm text-gray-500 dark:text-gray-400">
                Peça ao organizador do torneio que convide você pelo nome ou e-mail da conta. O convite aparece na área do árbitro.
              </p>
              <Link href="/admin/arbitro" className="mt-1 inline-flex min-h-11 items-center text-sm font-semibold text-brand-600 hover:underline dark:text-brand-400">
                Abrir área do árbitro →
              </Link>
            </div>
          )}

          <AccountPushToggle />
        </section>
      </div>
    </div>
  );
}
