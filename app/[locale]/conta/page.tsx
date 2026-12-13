'use client';

import { useEffect, useState } from 'react';
import { Link, useRouter } from '@/i18n/navigation';
import { useUser, useProfile, useUpdateMyName } from '@/lib/hooks/use-auth';
import { PageSpinner } from '@/components/ui/spinner';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Gambito } from '@/components/mascot/gambito';
import { AccountPushToggle } from '@/components/notifications/account-push-toggle';
import { TeacherToggle } from '@/components/groups/teacher-actions';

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

  const [fullName, setFullName] = useState('');
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (profile) setFullName(profile.full_name ?? '');
  }, [profile]);

  useEffect(() => {
    if (!loadingUser && !user) router.push('/entrar');
  }, [loadingUser, user, router]);

  if (loadingUser || loadingProfile || !profile) return <PageSpinner />;
  const hasChanges = fullName !== (profile.full_name ?? '');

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
    <div className="container-app py-8 max-w-lg">
      <div className="mb-6 flex items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-bold text-gray-900 dark:text-gray-100 mb-1">Minha conta</h1>
          <p className="text-sm text-gray-500 dark:text-gray-400">{profile.email}</p>
        </div>
        <Gambito
          pose={hasChanges ? 'alerta' : 'aprovado'}
          alt={hasChanges ? 'Gambito lembra que há alterações para salvar' : 'Gambito confirma que a conta está atualizada'}
          className="w-20 shrink-0 sm:w-28"
        />
      </div>

      <div className="card p-5 space-y-4">
        <Input
          label="Nome"
          placeholder="Seu nome"
          value={fullName}
          onChange={(e) => setFullName(e.target.value)}
          hint="Nome da conta: aparece para quem organiza torneios com você e para o Gambito saber quem está falando com ele."
        />

        {error && (
          <p className="rounded-lg bg-red-50 dark:bg-red-950/30 px-4 py-3 text-sm text-red-600 dark:text-red-400">
            {error}
          </p>
        )}

        <div className="flex items-center gap-3">
          <Button onClick={handleSave} loading={updateName.isPending} disabled={!hasChanges}>
            Salvar
          </Button>
          {saved && (
            <span className="text-sm font-medium text-green-600 dark:text-green-400" aria-live="polite">
              ✓ Salvo
            </span>
          )}
        </div>
      </div>

      <div className="card mt-4 p-5">
        <h2 className="font-semibold text-gray-900 dark:text-gray-100">Meus enxadristas</h2>
        <p className="mt-1 text-sm text-gray-500 dark:text-gray-400">
          Cadastre seus dados de enxadrista ou os dos enxadristas pelos quais você é responsável. Na inscrição, é só escolher o enxadrista.
        </p>
        <Link href="/minha-area/jogadores" className="mt-3 inline-block text-sm font-semibold text-brand-600 hover:underline dark:text-brand-400">
          Gerenciar enxadristas →
        </Link>
      </div>

      <div className="card mt-4 p-5">
        <h2 className="font-semibold text-gray-900 dark:text-gray-100">Área do árbitro</h2>
        <p className="mt-1 text-sm text-gray-500 dark:text-gray-400">
          É árbitro? Peça ao organizador do torneio que convide você pelo nome ou e-mail da conta. O convite aparece na área do árbitro.
        </p>
        <Link href="/admin/arbitro" className="mt-3 inline-block text-sm font-semibold text-brand-600 hover:underline dark:text-brand-400">
          Abrir área do árbitro →
        </Link>
      </div>

      <div id="professor" className="mt-4 scroll-mt-24">
        <TeacherToggle isTeacher={!!profile.is_teacher} />
      </div>

      <div className="mt-4">
        <AccountPushToggle />
      </div>
    </div>
  );
}
