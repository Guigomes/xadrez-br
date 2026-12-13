'use client';

import { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { Link, usePathname, useRouter } from '@/i18n/navigation';
import { Modal } from '@/components/ui/modal';
import { Button } from '@/components/ui/button';
import { Gambito } from '@/components/mascot/gambito';
import { createClient } from '@/lib/supabase/client';
import { useProfile } from '@/lib/hooks/use-auth';

/** Telas em que o popup atrapalharia: login, TV e callback de autenticação. */
function isQuietPath(pathname: string): boolean {
  return /^\/(entrar|auth)(\/|$)/.test(pathname) || /\/(tv|painel)(\/|$)/.test(pathname);
}

const linkClass = 'mt-1 inline-block text-sm font-semibold text-brand-600 hover:underline dark:text-brand-400';

/**
 * Boas-vindas no primeiro login: só apresenta o que dá para fazer no Gambito (criar torneio,
 * acompanhar enxadristas, área do professor, área do árbitro), com um link para cada lugar.
 * As escolhas (notificações, "Sou professor") ficam em Minha conta (/conta), aberta pelo botão
 * principal. Aparece enquanto `user_profiles.welcome_seen_at` for nulo (migration
 * 20261212120000) e é marcado como visto ao fechar ou seguir um dos links, valendo para a
 * conta em qualquer aparelho.
 */
export function WelcomeModal() {
  const pathname = usePathname();
  const router = useRouter();
  const qc = useQueryClient();
  const { data: profile } = useProfile();
  const [closed, setClosed] = useState(false);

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

  const sections = [
    {
      title: 'Quer criar um torneio?',
      text: 'Comece agora: inscrições, emparceiramento e resultados ficam todos aqui.',
      href: '/admin/torneios/novo',
      link: 'Criar torneio →',
    },
    {
      title: 'Quer acompanhar enxadristas?',
      text: 'Cadastre você e os enxadristas pelos quais você é responsável.',
      href: '/minha-area/jogadores',
      link: 'Cadastrar enxadristas →',
    },
    {
      title: 'É professor?',
      text: 'Cadastre seus alunos, crie turmas e organize torneios internos com mais facilidade.',
      href: '/conta#professor',
      link: 'Ligar a área do professor →',
    },
    {
      title: 'É árbitro?',
      text: 'Diga ao organizador que você já tem conta no Gambito: ele pode enviar um convite para você. Os convites aparecem na área do árbitro.',
      href: '/admin/arbitro',
      link: 'Ver meus convites →',
    },
  ];

  return (
    <Modal title="Bem-vindo ao Gambito!" onClose={markSeen}>
      <div className="flex items-center gap-3">
        <Gambito pose="acenando" alt="Gambito acenando" className="w-16 shrink-0" />
        <p className="text-sm text-gray-600 dark:text-gray-400">
          {firstName ? `Olá, ${firstName}! ` : 'Olá! '}
          Aqui você pode criar torneios e acompanhar seus enxadristas e seus alunos.
        </p>
      </div>

      <div className="mt-2 divide-y divide-gray-200 dark:divide-gray-800">
        {sections.map((section) => (
          <section key={section.href} className="py-3">
            <h3 className="font-semibold text-gray-900 dark:text-gray-100">{section.title}</h3>
            <p className="mt-0.5 text-sm text-gray-600 dark:text-gray-400">{section.text}</p>
            <Link href={section.href} onClick={markSeen} className={linkClass}>
              {section.link}
            </Link>
          </section>
        ))}
      </div>

      <div className="mt-3 flex flex-wrap items-center justify-end gap-2">
        <Button variant="ghost" onClick={markSeen}>Agora não</Button>
        <Button onClick={() => { markSeen(); router.push('/conta'); }}>Configurar minha conta</Button>
      </div>
    </Modal>
  );
}
