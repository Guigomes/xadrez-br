import type { Metadata } from 'next';
import { Link } from '@/i18n/navigation';
import { Badge } from '@/components/ui/badge';
import { getSessionProfile } from '@/lib/data/session';
import { listArticles } from '@/lib/guia';

export const metadata: Metadata = {
  title: 'Guia do xadrez de torneio',
  description:
    'Como funcionam torneios de xadrez: sistema suíço, desempates, rating CBX e FIDE, ritmos, regras na mesa e dicas ' +
    'para pais, jogadores e organizadores.',
  alternates: { canonical: '/guia' },
};

export default async function GuiaListPage() {
  const isAdmin = (await getSessionProfile())?.role === 'admin';
  const articles = listArticles({ includeDrafts: isAdmin });

  return (
    <div className="container-app max-w-3xl py-8">
      <h1 className="text-2xl font-bold text-gray-900 dark:text-gray-100">Guia do xadrez de torneio</h1>
      <p className="mt-1 text-sm text-gray-500 dark:text-gray-400">
        Regras, formatos e dicas para quem joga, acompanha ou organiza torneios de xadrez.
      </p>

      {articles.length === 0 ? (
        <p className="mt-8 text-sm text-gray-500 dark:text-gray-400">Nenhum artigo publicado ainda.</p>
      ) : (
        <ul className="mt-6 space-y-3">
          {articles.map((a) => (
            <li key={a.slug}>
              <Link
                href={`/guia/${a.slug}`}
                className="block rounded-xl border border-gray-200 p-4 transition-colors hover:border-brand-300 hover:bg-brand-50/40 dark:border-gray-800 dark:hover:border-brand-700 dark:hover:bg-brand-950/20"
              >
                <div className="flex flex-wrap items-center gap-2">
                  <h2 className="font-semibold text-gray-900 dark:text-gray-100">{a.title}</h2>
                  {a.draft && (
                    <Badge className="bg-amber-100 text-amber-800 dark:bg-amber-900/40 dark:text-amber-300">Rascunho</Badge>
                  )}
                </div>
                {a.description && <p className="mt-1 text-sm text-gray-600 dark:text-gray-400">{a.description}</p>}
              </Link>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
