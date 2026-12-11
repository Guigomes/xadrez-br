'use client';

import { useEffect, useState } from 'react';
import { Link } from '@/i18n/navigation';

const DISMISS_KEY = 'gambito:who-plays-dismissed';

/**
 * Boas-vindas de quem ainda não cadastrou nenhum enxadrista na conta: pergunta se vai
 * cadastrar a si mesmo ou outras pessoas. "Agora não" esconde neste navegador.
 */
export function WhoPlaysCard() {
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
    <section className="card mb-6 border-brand-200 bg-brand-50/60 p-5 dark:border-brand-900 dark:bg-brand-950/20">
      <h2 className="text-lg font-bold text-gray-900 dark:text-gray-100">Quem vai jogar?</h2>
      <p className="mt-1 text-sm text-gray-600 dark:text-gray-400">
        Cadastre uma vez só os seus dados de enxadrista ou os dos enxadristas pelos quais você é responsável e use nas inscrições.
      </p>
      <div className="mt-4 flex flex-wrap gap-2">
        <Link href="/minha-area/jogadores?novo=eu" className="inline-flex min-h-11 items-center rounded-lg bg-brand-600 px-4 text-sm font-semibold text-white hover:bg-brand-700">
          Eu mesmo
        </Link>
        <Link href="/minha-area/jogadores?novo=outro" className="inline-flex min-h-11 items-center rounded-lg border border-gray-300 bg-white px-4 text-sm font-semibold text-gray-800 hover:bg-gray-50 dark:border-gray-700 dark:bg-gray-900 dark:text-gray-200">
          Sob minha responsabilidade
        </Link>
        <button type="button" onClick={dismiss} className="inline-flex min-h-11 items-center px-3 text-sm text-gray-500 hover:text-gray-700 dark:text-gray-400">
          Agora não
        </button>
      </div>
    </section>
  );
}
