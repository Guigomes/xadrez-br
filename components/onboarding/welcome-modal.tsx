'use client';

import { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { Link, usePathname } from '@/i18n/navigation';
import { Modal } from '@/components/ui/modal';
import { Button } from '@/components/ui/button';
import { Gambito } from '@/components/mascot/gambito';
import { AccountPushToggle } from '@/components/notifications/account-push-toggle';
import { TEACHER_TERMS_DECLARATION } from '@/components/groups/teacher-actions';
import { createClient } from '@/lib/supabase/client';
import { useProfile } from '@/lib/hooks/use-auth';

/** Telas em que o popup atrapalharia: login, TV e callback de autenticação. */
function isQuietPath(pathname: string): boolean {
  return /^\/(entrar|auth)(\/|$)/.test(pathname) || /\/(tv|painel)(\/|$)/.test(pathname);
}

const linkButton =
  'inline-flex min-h-11 items-center rounded-lg bg-brand-600 px-4 text-sm font-semibold text-white hover:bg-brand-700';

/**
 * Boas-vindas no primeiro login: notificações, enxadristas da conta, área do professor e
 * criação de torneio. Aparece enquanto `user_profiles.welcome_seen_at` for nulo (migration
 * 20261212120000) e é marcado como visto ao fechar ou seguir um dos links, valendo para a
 * conta em qualquer aparelho. Tudo continua em Configurações e em Minha área.
 */
export function WelcomeModal() {
  const pathname = usePathname();
  const qc = useQueryClient();
  const { data: profile } = useProfile();
  const [closed, setClosed] = useState(false);
  const [accepted, setAccepted] = useState(false);
  const [teacherBusy, setTeacherBusy] = useState(false);
  const [teacherError, setTeacherError] = useState('');

  // Só nulo explícito abre: sem a coluna (migration ainda não aplicada) o campo vem undefined e nada aparece.
  if (closed || !profile || profile.welcome_seen_at !== null || isQuietPath(pathname)) return null;
  const userId = profile.id;
  const firstName = (profile.full_name ?? '').trim().split(/\s+/)[0];

  function markSeen() {
    setClosed(true);
    const seenAt = new Date().toISOString();
    createClient()
      .from('user_profiles')
      .update({ welcome_seen_at: seenAt })
      .eq('id', userId)
      .then(({ error }) => {
        if (error) console.error('[WelcomeModal]', error);
        qc.setQueryData(['profile', userId], (old: typeof profile) => (old ? { ...old, welcome_seen_at: seenAt } : old));
      });
  }

  async function turnTeacherOn() {
    if (!accepted) { setTeacherError('Marque a declaração para ligar a área do professor.'); return; }
    setTeacherBusy(true);
    setTeacherError('');
    const { error } = await createClient().rpc('set_i_am_teacher', { p_on: true, p_accept_terms: true });
    if (error) setTeacherError('Não foi possível salvar. Tente de novo.');
    await qc.invalidateQueries({ queryKey: ['profile'] });
    setTeacherBusy(false);
  }

  return (
    <Modal title="Bem-vindo ao Gambito!" onClose={markSeen}>
      <div className="flex items-center gap-3">
        <Gambito pose="acenando" alt="Gambito acenando" className="w-16 shrink-0" />
        <p className="text-sm text-gray-600 dark:text-gray-400">
          {firstName ? `Olá, ${firstName}! ` : 'Olá! '}
          Algumas escolhas rápidas para começar. Dá para mudar tudo depois em Configurações.
        </p>
      </div>

      <div className="mt-4 divide-y divide-gray-200 dark:divide-gray-800">
        <section className="py-4">
          <h3 className="font-semibold text-gray-900 dark:text-gray-100">Notificações</h3>
          <p className="mb-3 mt-1 text-sm text-gray-600 dark:text-gray-400">
            Receba neste aparelho convites para a equipe de um torneio, alertas de torneios novos e respostas do suporte.
          </p>
          <AccountPushToggle variant="button" />
        </section>

        <section className="py-4">
          <h3 className="font-semibold text-gray-900 dark:text-gray-100">Vai jogar torneios?</h3>
          <p className="mb-3 mt-1 text-sm text-gray-600 dark:text-gray-400">
            Cadastre você ou os enxadristas sob sua responsabilidade para se inscrever mais rápido.
          </p>
          <Link href="/minha-area/jogadores" onClick={markSeen} className={linkButton}>
            Cadastrar enxadrista
          </Link>
        </section>

        <section className="py-4">
          <h3 className="font-semibold text-gray-900 dark:text-gray-100">Dá aula de xadrez?</h3>
          {profile.is_teacher ? (
            <p className="mt-1 text-sm text-gray-600 dark:text-gray-400">
              Área do professor ligada.{' '}
              <Link href="/grupos" onClick={markSeen} className="font-semibold text-brand-600 hover:underline dark:text-brand-400">
                Abrir área do professor →
              </Link>
            </p>
          ) : (
            <>
              <p className="mt-1 text-sm text-gray-600 dark:text-gray-400">
                Ligue a área do professor para organizar escolas, turmas e alunos e inscrever todos de uma vez.
              </p>
              <label className="mt-3 flex items-start gap-2 text-sm text-gray-600 dark:text-gray-400">
                <input type="checkbox" className="mt-0.5 h-4 w-4 shrink-0" checked={accepted} onChange={(e) => setAccepted(e.target.checked)} />
                <span>
                  {TEACHER_TERMS_DECLARATION}{' '}
                  <Link href="/termos" target="_blank" className="underline">Termos de Uso</Link>
                </span>
              </label>
              <Button size="sm" variant="secondary" className="mt-3" loading={teacherBusy} onClick={turnTeacherOn}>
                Sou professor
              </Button>
              {teacherError && <p className="mt-2 text-sm text-red-600 dark:text-red-400">{teacherError}</p>}
            </>
          )}
        </section>

        <section className="py-4">
          <h3 className="font-semibold text-gray-900 dark:text-gray-100">Vai organizar um torneio?</h3>
          <p className="mb-3 mt-1 text-sm text-gray-600 dark:text-gray-400">
            Crie o torneio, receba as inscrições e faça os emparceiramentos aqui mesmo.
          </p>
          <Link href="/admin/torneios/novo" onClick={markSeen} className="text-sm font-semibold text-brand-600 hover:underline dark:text-brand-400">
            Criar torneio →
          </Link>
        </section>
      </div>

      <div className="mt-2 flex justify-end">
        <Button onClick={markSeen}>Começar</Button>
      </div>
    </Modal>
  );
}
