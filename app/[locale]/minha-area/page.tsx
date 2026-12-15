import type { Metadata } from 'next';
import { Link } from '@/i18n/navigation';
import { getSessionProfile, getSessionUser, redirectToLogin } from '@/lib/data/session';
import { createClient } from '@/lib/supabase/server';
import { getAccountAreas, type AccountInterest } from '@/lib/account-interests';
import { AccountInboxLink } from '@/components/player-hub/player-area-tabs';
import { AccountAreaHeader } from '@/components/player-hub/account-area-header';

export const metadata: Metadata = { title: 'Minha área' };

type Overview = Partial<Record<AccountInterest, Record<string, number>>>;

export default async function AccountOverviewPage() {
  const [user, profile] = await Promise.all([getSessionUser(), getSessionProfile()]);
  if (!user) return redirectToLogin('/minha-area');

  const areas = getAccountAreas(profile);
  const result = areas.length
    ? await (await createClient()).rpc('get_my_account_overview', { p_areas: areas.map(({ id }) => id) })
    : null;
  const overview = result?.data as Overview | null | undefined;

  return (
    <div className="container-app max-w-5xl py-6 sm:py-8">
      <AccountAreaHeader title="Minha área" description="Acompanhe suas áreas e acesse seus atalhos em um só lugar.">
        <AccountInboxLink />
      </AccountAreaHeader>
      {result?.error && (
        <p className="mt-4 text-sm text-gray-600 dark:text-gray-400">Não foi possível carregar os números agora. Os atalhos continuam disponíveis.</p>
      )}
      {areas.length ? (
        <div className="mt-5 grid gap-4 sm:grid-cols-2">
          {areas.map((area) => (
            <section key={area.id} className="card flex flex-col border-l-4 border-l-brand-500 p-4 shadow-sm sm:p-5 dark:border-l-brand-500">
              <h2 className="font-semibold text-gray-900 dark:text-gray-100">{area.title}</h2>
              <dl className="my-4 grid auto-cols-fr grid-flow-col gap-2">
                {area.metrics.map(({ key, label }) => (
                  <div className="flex flex-col-reverse justify-end rounded-lg bg-gray-50 p-2 dark:bg-gray-800/60 sm:p-3" key={key}>
                    <dt className="text-xs leading-tight text-gray-600 dark:text-gray-400">{label}</dt>
                    <dd className="mb-1 text-xl font-bold tabular-nums text-gray-900 dark:text-gray-100">{overview?.[area.id]?.[key] ?? '—'}</dd>
                  </div>
                ))}
              </dl>
              <Link href={area.href} className="mt-auto inline-flex min-h-11 items-center gap-2 self-start text-sm font-semibold text-brand-700 hover:underline dark:text-brand-400">
                Abrir {area.title.toLocaleLowerCase('pt-BR')} <span aria-hidden="true">→</span>
              </Link>
            </section>
          ))}
        </div>
      ) : (
        <p className="card mt-5 p-4 text-sm text-gray-600 dark:text-gray-400">
          Escolha seus interesses em <Link href="/conta" className="font-semibold text-brand-700 underline dark:text-brand-400">Preferências</Link> para ver o resumo das suas áreas.
        </p>
      )}
    </div>
  );
}
