'use client';

import { useTranslations } from 'next-intl';
import { Link } from '@/i18n/navigation';
import { useUser } from '@/lib/hooks/use-auth';

/** `showGuide`: há artigo do Guia publicado (o layout lê no servidor); sem nenhum, o link não aparece. */
export function Footer({ showGuide = false }: { showGuide?: boolean }) {
  const { user } = useUser();
  const t = useTranslations('footer');

  return (
    <footer className="border-t border-gray-200 dark:border-gray-800 mt-16">
      <div className="container-app py-8 flex flex-col sm:flex-row items-center justify-between gap-4 text-sm text-gray-500 dark:text-gray-400">
        <div className="flex items-center gap-2">
          <span className="text-lg">♟</span>
          <span>{t('copyright', { year: new Date().getFullYear() })}</span>
        </div>
        <div className="flex flex-wrap justify-center gap-x-4 gap-y-2">
          <Link href="/torneios" className="hover:text-gray-900 dark:hover:text-gray-100 transition-colors">
            {t('tournaments')}
          </Link>
          <Link href="/jogadores" className="hover:text-gray-900 dark:hover:text-gray-100 transition-colors">
            {t('players')}
          </Link>
          {!user && (
            <Link href="/entrar" className="hover:text-gray-900 dark:hover:text-gray-100 transition-colors">
              {t('organizers')}
            </Link>
          )}
          {showGuide && (
            <Link href="/guia" className="hover:text-gray-900 dark:hover:text-gray-100 transition-colors">
              {t('guide')}
            </Link>
          )}
          <Link href="/sobre"className="hover:text-gray-900 dark:hover:text-gray-100 transition-colors">
            {t('about')}
          </Link>
          <Link href="/privacidade" className="hover:text-gray-900 dark:hover:text-gray-100 transition-colors">
            {t('privacy')}
          </Link>
          <Link href="/termos" className="hover:text-gray-900 dark:hover:text-gray-100 transition-colors">
            {t('terms')}
          </Link>
          <Link href="/contato" className="hover:text-gray-900 dark:hover:text-gray-100 transition-colors">
            {t('contact')}
          </Link>
        </div>
      </div>
    </footer>
  );
}
