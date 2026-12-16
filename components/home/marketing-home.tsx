import { Link } from '@/i18n/navigation';
import Image from 'next/image';
import { createClient } from '@/lib/supabase/server';
import { TournamentCard } from '@/components/tournament/tournament-card';
import { NewsCard } from '@/components/news/news-card';
import { WhatsappFeedback } from '@/components/feedback/whatsapp-feedback';
import { PromoBanner } from '@/components/promo/promo-banner';
import { isPromoBannerEnabled } from '@/lib/data/promo';
import { StateFilter } from '@/components/tournament/state-filter';
import type { TournamentListItem } from '@/types/database';
import type { NewsCardData } from '@/components/news/news-card';
import { SeriesHighlight, type HighlightSeries } from '@/components/home/series-highlight';
import { todayInBrazil } from '@/lib/utils/date';
import { listArticles } from '@/lib/guia';

/**
 * Home pública de marketing. O produto nasceu como "acompanhe torneios ao vivo"
 * e a home refletia isso, mas o núcleo hoje é criar e rodar torneios nativos —
 * quem chega aqui precisa entender em 5 segundos que dá pra montar um torneio,
 * não só assistir a um. Acompanhar continua existindo (é o que traz o público
 * enxadrista), só que como caminho secundário.
 *
 * É a home de TODO MUNDO agora — anônimo, logado-não-organizador e organizador.
 * O organizador não tem mais home separada: recebe o próprio dashboard pelo slot
 * `dashboard`, que entra NO LUGAR do hero (ver a prop). Antes a home dele
 * substituía esta página inteira, e ele perdia torneios ao vivo, notícias e
 * recursos.
 */

const STEPS = [
  {
    n: 1,
    title: 'Crie o torneio',
    body: 'Nome, cidade, datas, ritmo e número de rodadas. Menos de dois minutos.',
  },
  {
    n: 2,
    title: 'Defina as classificações',
    body: 'Sub-12, feminino, faixa de rating — marque o que usar e cada enxadrista cai na categoria certa sozinho.',
  },
  {
    n: 3,
    title: 'Abra as inscrições',
    body: 'Compartilhe o link. Os enxadristas se inscrevem sozinhos e você aprova com um clique.',
  },
  {
    n: 4,
    title: 'Rode as rodadas',
    body: 'Emparceiramento automático, resultado lançado na hora e classificação sempre atualizada.',
  },
];

const FEATURES = [
  {
    icon: '♟',
    title: 'Emparceiramento automático',
    body: 'Sistema suíço com critérios de desempate configuráveis.',
  },
  {
    icon: '🔗',
    title: 'Link de inscrição',
    body: 'Os enxadristas preenchem os próprios dados. Você só aprova.',
  },
  {
    icon: '🏷️',
    title: 'Classificações automáticas',
    body: 'Idade, sexo e rating derivam a categoria de cada participante.',
  },
  {
    icon: '📱',
    title: 'Página pública ao vivo',
    body: 'Enxadristas e família acompanham mesa e resultado pelo celular.',
  },
  {
    icon: '🔄',
    title: 'Rating oficial da CBX',
    body: 'Consulta o rating pelo ID cadastrado, sem digitar na mão.',
  },
  {
    icon: '🖨️',
    title: 'Pronto para o salão',
    body: 'Planilhas de emparceiramento e classificação prontas para imprimir.',
  },
];

const FEATURED_GUIDE_SLUGS = [
  'como-funciona-o-sistema-suico',
  'desempates-no-xadrez',
  'primeiro-torneio-do-seu-filho',
];

interface MarketingHomeProps {
  /** Sem CTA, omite o conteúdo de organização para a conta que não escolheu essa área. */
  ctaHref?: string;
  /** Estado escolhido no filtro (cookie pref_uf), lido por app/page.tsx. */
  uf: string | null;
  /**
   * Bloco que substitui o hero. Passado só pra organizador logado
   * (`OrganizerDashboard`, em app/page.tsx): pra quem já usa o produto, o hero
   * é discurso de venda ocupando a primeira tela, e o que importa é o próprio
   * trabalho — então o dashboard assume o topo e o hero sai. Todas as outras
   * seções (Como funciona, Recursos, torneios, notícias, fechamento) continuam
   * públicas continuam disponíveis. Sem dashboard, o hero depende do CTA.
   */
  dashboard?: React.ReactNode;
}

export async function MarketingHome({ ctaHref, uf, dashboard }: MarketingHomeProps) {
  const supabase = await createClient();

  const pState = uf ?? undefined;
  const ufQuery = uf ? `&uf=${uf}` : '';

  // "Próximos" = tudo que ainda vai começar: inscrições abertas, encerradas ou só
  // publicado. Antes só entrava 'registration', e torneio com inscrições encerradas
  // sumia da home enquanto os encerrados continuavam aparecendo.
  const [{ data: ongoing }, { data: openReg }, { data: closedReg }, { data: published }, { data: finished }, promoEnabled] = await Promise.all([
    supabase.rpc('search_tournaments', { p_status: 'ongoing', p_state: pState, p_limit: 3 }),
    supabase.rpc('search_tournaments', { p_status: 'registration', p_state: pState, p_limit: 3 }),
    supabase.rpc('search_tournaments', { p_status: 'registration_closed', p_state: pState, p_limit: 3 }),
    supabase.rpc('search_tournaments', { p_status: 'published', p_state: pState, p_limit: 3 }),
    supabase.rpc('search_tournaments', { p_status: 'finished', p_state: pState, p_limit: 3 }),
    isPromoBannerEnabled(),
  ]);
  // Circuito/festival em andamento (série publicada cujo período ainda não acabou)
  // ganha um destaque antes da lista de torneios. Filtra pelo estado escolhido, como o resto.
  const today = todayInBrazil();
  let seriesQuery = supabase
    .from('tournament_series')
    .select('slug, name, organizer_name, state, start_date, end_date, series_tournaments(label, tournament:tournaments(slug, name, start_date))')
    .eq('status', 'published')
    .lte('start_date', today)
    .gte('end_date', today)
    .order('end_date')
    .limit(2);
  if (pState) seriesQuery = seriesQuery.eq('state', pState);
  const { data: seriesRaw } = await seriesQuery;
  const highlights: HighlightSeries[] = (seriesRaw ?? []).map((s) => ({
    slug: s.slug, name: s.name, organizer_name: s.organizer_name, state: s.state,
    start_date: s.start_date, end_date: s.end_date,
    stages: (s.series_tournaments ?? []).flatMap((st) => (st.tournament
      ? [{ label: st.label, name: st.tournament.name, slug: st.tournament.slug, start_date: st.tournament.start_date }]
      : [])),
  }));

  const upcoming = [...(openReg ?? []), ...(closedReg ?? []), ...(published ?? [])]
    .sort((a, b) => a.start_date.localeCompare(b.start_date) || a.name.localeCompare(b.name, 'pt-BR'))
    .slice(0, 3);
  const hasTournaments = (upcoming?.length ?? 0) > 0 || (ongoing?.length ?? 0) > 0 || (finished?.length ?? 0) > 0;

  // RLS (news_select_public, migration 059) já esconde rascunho — não precisa
  // filtrar status aqui.
  // Só as colunas que NewsCard usa — sem isso o corpo inteiro (body_md, às
  // vezes grande) viajava pra montar 3 cards que só mostram capa+resumo.
  const { data: newsRaw } = await supabase
    .from('news')
    .select('id, slug, cover_path, cover_alt, scope, state, published_at, title, summary')
    .order('published_at', { ascending: false })
    .limit(3);
  // `scope` é `text` no banco; a app restringe a NewsScope.
  const news = newsRaw as NewsCardData[] | null;
  const guideBySlug = new Map(listArticles().map((article) => [article.slug, article]));
  const featuredGuides = FEATURED_GUIDE_SLUGS.flatMap((slug) => {
    const article = guideBySlug.get(slug);
    return article ? [article] : [];
  });

  return (
    <div>
      {/* Com o dashboard, o filtro sobe para o topo: vale para "Meus
          torneios" e para os torneios públicos abaixo, um seletor só. */}
      {dashboard && (
        <div className="container-app pt-6">
          <StateFilter value={uf} label="Mostrando torneios de:" />
        </div>
      )}
      {dashboard}

      {/* Hero — só pra quem ainda não é organizador; com `dashboard` presente,
          ele já ocupou este lugar. */}
      {!dashboard && ctaHref && (
      <section className="relative overflow-hidden bg-gradient-to-br from-brand-700 via-brand-800 to-brand-900 text-white">
        <div className="chess-pattern pointer-events-none absolute inset-0" />
        {/* Brilho radial — dá profundidade ao gradiente chapado. */}
        <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_at_top_right,rgba(255,255,255,0.18),transparent_60%)]" />
        <div
          className="pointer-events-none absolute inset-y-0 right-0 hidden select-none flex-col justify-center gap-4 pr-10 lg:flex xl:pr-20"
          aria-hidden="true"
        >
          <span className="-rotate-6 text-[150px] leading-none text-white/10 drop-shadow-sm">♞</span>
          <span className="rotate-6 pl-20 text-[80px] leading-none text-white/[0.07]">♛</span>
        </div>

        <div className="container-app relative py-16 sm:py-24">
          <div className="max-w-2xl">
            <div className="mb-5">
              <Image
                src="/mascot/gambito-acenando.png"
                alt="Gambito, o mascote do sistema, acenando"
                width={56}
                height={56}
                className="h-14 w-14 shrink-0 rounded-full object-cover object-top ring-2 ring-white/20"
              />
            </div>
            <h1 className="mb-4 text-3xl font-bold leading-tight sm:text-5xl">
              Organize seu torneio de xadrez do começo ao fim
            </h1>
            <p className="mb-8 text-lg leading-relaxed text-brand-100">
              Inscrição online, emparceiramento automático, classificação por categoria
              e uma página pública ao vivo — tudo no navegador.
            </p>
            <div className="flex flex-col gap-3 sm:flex-row">
              <Link
                href={ctaHref}
                className="inline-flex items-center justify-center gap-2 rounded-xl bg-white px-6 py-3.5 font-semibold text-brand-700 shadow-lg shadow-brand-950/20 transition-transform hover:scale-[1.02] hover:bg-brand-50"
              >
                Criar meu torneio
                <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M17 8l4 4m0 0l-4 4m4-4H3" />
                </svg>
              </Link>
              <Link
                href="/torneios"
                className="inline-flex items-center justify-center gap-2 rounded-xl border border-white/30 px-6 py-3.5 font-semibold text-white transition-colors hover:bg-white/10"
              >
                <span aria-hidden="true">♟</span> Acompanhar torneios
              </Link>
            </div>
          </div>
        </div>
      </section>
      )}

      <div className="container-app pt-6">
        <WhatsappFeedback />
      </div>

      {highlights.length > 0 && (
        <div className="container-app space-y-4 pt-6">
          {highlights.map((s) => <SeriesHighlight key={s.slug} series={s} today={today} />)}
        </div>
      )}

      {/* Torneios reais — prova de que tem torneio rodando, logo depois do
          hero: pedido do usuário pra quem chega aqui ver isso antes das
          seções de venda (Como funciona/Recursos). Ordem de prioridade:
          inscrição aberta (o que dá pra agir agora) → em andamento → só por
          último os finalizados, pra fechar a prova sem ser o primeiro
          destaque. Cada bloco mostra até 3 e manda pra aba (/torneios?
          status=...) pra ver todos — não é lista completa aqui. */}
      {/* Com estado escolhido a seção fica mesmo vazia: some com ela e o
          filtro iria junto, sem jeito de voltar para "Todos os estados". */}
      {(hasTournaments || uf) && (
        <section className="border-b border-gray-200 dark:border-gray-800">
          <div className="container-app space-y-10 py-12 sm:py-16">
            {!dashboard && <StateFilter value={uf} />}

            {!hasTournaments && (
              <p className="text-sm text-gray-500 dark:text-gray-400">
                Nenhum torneio publicado em {uf} no momento.{' '}
                <Link href="/torneios" className="text-brand-600 hover:underline dark:text-brand-400">
                  Ver torneios de todos os estados
                </Link>
              </p>
            )}
            {(upcoming?.length ?? 0) > 0 && (
              <div>
                <div className="mb-4 flex items-center justify-between">
                  <h2 className="text-lg font-bold text-gray-900 dark:text-gray-100">Próximos torneios</h2>
                  <Link href={`/torneios${uf ? `?uf=${uf}` : ''}`} className="text-sm text-brand-600 hover:underline dark:text-brand-400">
                    Ver todos
                  </Link>
                </div>
                <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                  {(upcoming as unknown as TournamentListItem[]).map((t) => (
                    <TournamentCard key={t.id} tournament={t} />
                  ))}
                </div>
              </div>
            )}

            {(ongoing?.length ?? 0) > 0 && (
              <div>
                <div className="mb-4 flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <span className="inline-block h-2 w-2 animate-pulse rounded-full bg-green-500" />
                    <h2 className="text-lg font-bold text-gray-900 dark:text-gray-100">Acontecendo agora</h2>
                  </div>
                  <Link href={`/torneios?status=ongoing${ufQuery}`} className="text-sm text-brand-600 hover:underline dark:text-brand-400">
                    Ver todos
                  </Link>
                </div>
                <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                  {(ongoing as unknown as TournamentListItem[]).map((t) => (
                    <TournamentCard key={t.id} tournament={t} />
                  ))}
                </div>
              </div>
            )}

            {(finished?.length ?? 0) > 0 && (
              <div>
                <div className="mb-4 flex items-center justify-between">
                  <h2 className="text-lg font-bold text-gray-900 dark:text-gray-100">Finalizados</h2>
                  <Link href={`/torneios?status=finished${ufQuery}`} className="text-sm text-brand-600 hover:underline dark:text-brand-400">
                    Ver todos
                  </Link>
                </div>
                <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                  {(finished as unknown as TournamentListItem[]).map((t) => (
                    <TournamentCard key={t.id} tournament={t} />
                  ))}
                </div>
              </div>
            )}
            {promoEnabled && <PromoBanner />}
          </div>
        </section>
      )}

      {featuredGuides.length > 0 && (
        <section aria-labelledby="home-chess-guide" className="container-app py-10 sm:py-12">
          <div className="mb-4 flex flex-wrap items-start justify-between gap-x-5 gap-y-2">
            <div>
              <h2 id="home-chess-guide" className="text-xl font-bold text-gray-900 dark:text-gray-100">
                Guia do xadrez de torneio
              </h2>
              <p className="mt-1 text-sm text-gray-600 dark:text-gray-400">
                Da primeira rodada ao desempate: entenda o que acontece no torneio e como ler a classificação.
              </p>
            </div>
            <Link href="/guia" className="inline-flex min-h-11 items-center gap-1 text-sm font-semibold text-brand-700 hover:underline dark:text-brand-400">
              Ver todos os guias <span aria-hidden="true">→</span>
            </Link>
          </div>
          <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {featuredGuides.map((article) => (
              <li key={article.slug}>
                <Link href={`/guia/${article.slug}`} className="card group block h-full p-4 hover:border-brand-400 dark:hover:border-brand-600">
                  <h3 className="font-semibold text-brand-700 group-hover:underline dark:text-brand-400">{article.title}</h3>
                  <p className="mt-1 text-sm leading-relaxed text-gray-600 dark:text-gray-400">{article.description}</p>
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )}

      {/* Como funciona — dá o modelo mental do fluxo antes de qualquer clique.
          É o mesmo caminho que o tour guiado percorre dentro do painel. */}
      {ctaHref && <section className="border-b border-gray-200 bg-gray-50 dark:border-gray-800 dark:bg-gray-900/50">
        <div className="container-app py-12 sm:py-16">
          <h2 className="mb-2 text-center text-2xl font-bold text-gray-900 dark:text-gray-100">
            Como funciona
          </h2>
          <p className="mx-auto mb-10 max-w-xl text-center text-sm text-gray-500 dark:text-gray-400">
            Quatro etapas do zero ao primeiro pareamento na mesa.
          </p>
          <ol className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {STEPS.map((s) => (
              <li key={s.n} className="card p-5">
                {/* Número e título na mesma linha: no mobile os 4 passos viram
                    uma coluna só, e empilhar o círculo acima do texto esticava
                    demais a página. */}
                <div className="mb-2 flex items-center gap-3">
                  <span className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-brand-600 text-sm font-bold text-white">
                    {s.n}
                  </span>
                  <p className="font-semibold text-gray-900 dark:text-gray-100">{s.title}</p>
                </div>
                <p className="text-sm leading-relaxed text-gray-600 dark:text-gray-400">{s.body}</p>
              </li>
            ))}
          </ol>
        </div>
      </section>}

      {/* Recursos */}
      {ctaHref && <section className="container-app py-12 sm:py-16">
        <h2 className="mb-2 text-center text-2xl font-bold text-gray-900 dark:text-gray-100">
          O que vem pronto
        </h2>
        <p className="mx-auto mb-10 max-w-xl text-center text-sm text-gray-500 dark:text-gray-400">
          O trabalho chato do organizador, resolvido.
        </p>
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {FEATURES.map((f) => (
            <div key={f.title} className="card p-5 transition-colors hover:border-brand-200 dark:hover:border-brand-800">
              <span
                className="mb-3 inline-flex h-12 w-12 items-center justify-center rounded-xl bg-brand-50 text-2xl leading-none text-brand-600 dark:bg-brand-950/60 dark:text-brand-400"
                aria-hidden="true"
              >
                {f.icon}
              </span>
              <p className="mb-1 font-semibold text-gray-900 dark:text-gray-100">{f.title}</p>
              <p className="text-sm leading-relaxed text-gray-600 dark:text-gray-400">{f.body}</p>
            </div>
          ))}
        </div>
      </section>}

      {/* Notícias — depois dos torneios de propósito: quem chegou aqui pra
          organizar já passou pelo CTA, e a notícia é o motivo de voltar entre
          um torneio e outro. Com menos de 2 publicadas a seção não aparece:
          uma nota solitária na home fica pior do que não ter seção nenhuma. */}
      {(news?.length ?? 0) >= 2 && (
        <section className="container-app py-12 sm:py-16">
          <div className="mb-4 flex items-center justify-between">
            <h2 className="text-lg font-bold text-gray-900 dark:text-gray-100">Notícias</h2>
            <Link href="/noticias" className="text-sm text-brand-600 hover:underline dark:text-brand-400">
              Ver todas
            </Link>
          </div>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {(news ?? []).map((n) => (
              <NewsCard key={n.id} news={n} />
            ))}
          </div>
        </section>
      )}

      {/* Fechamento */}
      {ctaHref && <section className="container-app py-12 sm:py-16">
        <div className="card overflow-hidden bg-gradient-to-br from-brand-50 to-white p-8 text-center sm:p-12 dark:from-brand-950/40 dark:to-gray-900">
          {/* Showcase central: o Gambito aparece grande e INTEIRO (sem corte
              circular) — é o único lugar que mostra o mascote em tamanho de
              destaque, o resto usa avatar pequeno. object-contain preserva a
              proporção retrato do sticker. */}
          <Image
            src="/mascot/gambito-comemorando.png"
            alt="Gambito comemorando"
            width={224}
            height={336}
            className="mx-auto mb-4 h-auto w-40 object-contain drop-shadow-xl sm:w-52"
          />
          <h2 className="mb-2 text-2xl font-bold text-gray-900 dark:text-gray-100">
            Seu próximo torneio começa aqui
          </h2>
          <p className="mx-auto mb-6 max-w-md text-gray-600 dark:text-gray-400">
            Escolar, de clube ou aberto — monte a estrutura uma vez e deixe o sistema
            cuidar de pareamento, classificação e divulgação.
          </p>
          <div className="flex flex-col items-center justify-center gap-3 sm:flex-row">
            <Link
              href={ctaHref}
              className="inline-flex items-center gap-2 rounded-xl bg-brand-600 px-6 py-3 font-semibold text-white transition-colors hover:bg-brand-700"
            >
              Criar meu torneio
              <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M17 8l4 4m0 0l-4 4m4-4H3" />
              </svg>
            </Link>
            <Link
              href="/jogadores"
              className="text-sm font-medium text-gray-600 hover:text-brand-600 dark:text-gray-400 dark:hover:text-brand-400"
            >
              Sou enxadrista, quero buscar meu histórico →
            </Link>
          </div>
        </div>
      </section>}
    </div>
  );
}
