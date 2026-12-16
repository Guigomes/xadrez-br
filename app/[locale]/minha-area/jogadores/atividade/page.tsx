import { getLocale } from 'next-intl/server';
import { redirect } from '@/i18n/navigation';

/** Mantém os links antigos válidos, sem duplicar resultados e inscrições. */
export default async function PlayerActivityPage() {
  return redirect({ href: '/minha-area/jogadores', locale: await getLocale() });
}
