'use client';

import { useEffect, useState } from 'react';
import { Link } from '@/i18n/navigation';
import { IconButton } from '@/components/ui/action-icon';

const DISMISS_KEY = 'gambito:who-plays-dismissed';

/**
 * Boas-vindas de quem ainda não cadastrou nenhum enxadrista na conta: um botão leva ao
 * cadastro (lá se escolhe você ou outra pessoa). Para quem ainda não ligou a área do
 * professor, oferece também essa opção. O × esconde neste navegador; tudo continua em
 * Meus enxadristas e em Configurações.
 */
export function WhoPlaysCard({ showTeacher = false }: { showTeacher?: boolean }) {
  const [hidden, setHidden] = useState(true);
  useEffect(() => {
    try { setHidden(window.localStorage.getItem(DISMISS_KEY) === '1'); } catch { setHidden(false); }
  }, []);
  if (hidden) return null;

  function dismiss() {
    try { window.localStorage.setItem(DISMISS_KEY, '1'); } catch { /* sem armazenamento: só esconde agora */ }
    setHidden(true);
  }

  return (
    <section className="card mb-6 flex items-start gap-3 border-brand-200 bg-brand-50/60 p-4 dark:border-brand-900 dark:bg-brand-950/20">
      <div className="min-w-0 flex-1">
        <p className="text-sm text-gray-700 dark:text-gray-300">
          <span className="font-semibold text-gray-900 dark:text-gray-100">Vai jogar um torneio?</span>{' '}
          Cadastre você ou os enxadristas sob sua responsabilidade para se inscrever mais rápido.
        </p>
        <Link href="/minha-area/jogadores" className="mt-3 inline-flex min-h-11 items-center rounded-lg bg-brand-600 px-4 text-sm font-semibold text-white hover:bg-brand-700">
          Cadastrar
        </Link>
        {showTeacher && (
          <p className="mt-4 border-t border-brand-200 pt-3 text-sm text-gray-700 dark:border-brand-900 dark:text-gray-300">
            <span className="font-semibold text-gray-900 dark:text-gray-100">Dá aula de xadrez?</span>{' '}
            Ligue a área do professor para organizar suas turmas e inscrever os alunos de uma vez.{' '}
            <Link href="/conta#professor" className="font-semibold text-brand-600 hover:underline dark:text-brand-400">Ligar a área do professor →</Link>
          </p>
        )}
      </div>
      <IconButton icon="close" label="Fechar" size="sm" onClick={dismiss} className="-mr-1 -mt-1" />
    </section>
  );
}
