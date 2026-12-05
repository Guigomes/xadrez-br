import { Link } from '@/i18n/navigation';
import { ClickableRow } from '@/components/tournament/clickable-row';
import { notFound } from 'next/navigation';
import { createClient } from '@/lib/supabase/server';
import { getTournamentPageData } from '@/lib/data/tournament-page-data';
import { getFinishedStandings } from '@/lib/data/finished-cache';
import { EmptyState } from '@/components/ui/empty-state';
import { Badge } from '@/components/ui/badge';
import { OriginBadge } from '@/components/player/origin-badge';
import { isInternationalTournament, federationName } from '@/lib/utils/federation';
import { getLocale } from 'next-intl/server';
import { localizedTitle } from '@/lib/utils/player-title';
import { playerDisplayName } from '@/lib/utils/player-name';
import { cn } from '@/lib/utils/cn';
import { ExternalIdLinks } from '@/components/player/external-id-links';
import { compareParticipantOrder, compareGroupNames, formatScore, tournamentRating } from '@/lib/utils/chess';
import { AutoSubmitSelect } from '@/components/ui/auto-submit-select';
import { tournamentPlayerHref } from '@/lib/tournament/player-link';

interface Props {
  params: Promise<{ slug: string }>;
  searchParams: Promise<{ group?: string; page?: string; q?: string; pais?: string; ordem?: string }>;
  countryCode?: string;
}

/** Um torneio grande passa de 250 inscritos; renderizar tudo de uma vez era o
 *  gargalo real da aba (não a consulta, que roda em ~700ms). */
const PAGE_SIZE = 50;

/** Ordenações da lista de enxadristas de um país (aba "Por país"). A 1ª é a padrão. */
const COUNTRY_SORTS = [
  { key: 'colocacao', label: 'Colocação' },
  { key: 'pontos', label: 'Pontos' },
  { key: 'grupo', label: 'Seção' },
  { key: 'rating', label: 'Rating' },
  { key: 'nome', label: 'Nome' },
] as const;
type CountrySort = (typeof COUNTRY_SORTS)[number]['key'];

export async function ParticipantsView({ params, searchParams, countryCode }: Props) {
  const { slug } = await params;
  const { group: selectedGroupId, page: pageParam, q, pais: countryParam, ordem: sortParam } = await searchParams;
  const searchQuery = q?.trim().slice(0, 80) ?? '';

  const pageNum = Math.max(1, Number.parseInt(pageParam ?? '1', 10) || 1);
  const from = (pageNum - 1) * PAGE_SIZE;

  // Mesma chamada que o layout já fez pra este slug — cache() do React
  // dedupe dentro do request, não é uma segunda viagem ao Supabase.
  const data = await getTournamentPageData(slug);
  if (!data) notFound();
  const { tournament } = data;
  const international = isInternationalTournament(tournament.is_international);
  if (countryCode && !international) notFound();
  const selectedCountry = international ? (countryCode ?? countryParam)?.trim().toUpperCase() : undefined;
  if (countryCode && !/^[A-Z]{3}$/.test(selectedCountry ?? '')) notFound();
  const locale = await getLocale();
  // Lista de um país: cabe inteira (a maior delegação do Mundial tem ~180), então busca tudo,
  // ordena aqui e pagina depois — a ordem padrão é a colocação, não o ranking inicial.
  const countrySort: CountrySort | null = countryCode
    ? (COUNTRY_SORTS.find((o) => o.key === sortParam)?.key ?? 'colocacao')
    : null;

  const supabase = await createClient();

  // Página de enxadristas e lista de grupos são independentes — rodam juntas.
  // O filtro por grupo voltou a ser feito em SQL (era em JS): com paginação
  // ele PRECISA entrar antes do range, senão a página 2 de um grupo traria
  // as linhas erradas. Se o id vier inválido de uma URL velha, o resultado
  // é vazio e cai no empty state — melhor que ignorar o filtro em silêncio.
  let playersQuery = supabase
    .from('tournament_players')
    .select(
      `
        id, player_id, initial_ranking, current_score, current_rank, status, pairing_group_id, fide_rating, national_rating,
        player:players!inner(id, full_name, fide_name, title, rating_std, rating_rpd, rating_blz, state, city, federation, cbx_id, fide_id, club_or_school),
        category:tournament_categories(id, name, pairing_group_id)
      `,
      { count: 'exact' },
    )
    .eq('tournament_id', tournament.id);

  if (selectedGroupId) {
    playersQuery = playersQuery.eq('pairing_group_id', selectedGroupId);
  }

  if (selectedCountry) playersQuery = playersQuery.eq('player.federation', selectedCountry);

  // A busca fica no banco, mas em duas etapas para não depender de filtros
  // PostgREST em relações aninhadas: encontra os enxadristas e depois restringe
  // as inscrições deste torneio aos ids encontrados.
  if (searchQuery) {
    const term = searchQuery.replace(/[,%_()."'\\]/g, ' ').replace(/\s+/g, ' ').trim();
    if (term) {
      const filter = [
        'full_name', 'fide_name', 'title', 'fide_id', 'cbx_id', 'club_or_school', 'city', 'state', 'federation',
      ].map((field) => `${field}.ilike.%${term}%`).join(',');
      const { data: matchingPlayers } = await supabase
        .from('players')
        .select('id')
        .or(filter)
        .limit(2000);
      const matchingIds = (matchingPlayers ?? []).map((player) => player.id);
      playersQuery = matchingIds.length > 0
        ? playersQuery.in('player_id', matchingIds)
        : playersQuery.eq('player_id', '00000000-0000-0000-0000-000000000000');
    } else {
      playersQuery = playersQuery.eq('player_id', '00000000-0000-0000-0000-000000000000');
    }
  }

  const loadStandings = async () => {
    const cached = data.effectiveStatus === 'finished' ? await getFinishedStandings(tournament.id) : null;
    return cached ? { data: cached } : supabase.rpc('get_tournament_standings', { p_tournament_id: tournament.id });
  };

  const [{ data: pairingGroups }, { data: playersData, count }, { data: standingsData }] = await Promise.all([
    supabase
      .from('pairing_groups')
      .select('id, name')
      .eq('tournament_id', tournament.id)
      .order('sort_order', { ascending: true }),
    playersQuery
      .order('initial_ranking', { ascending: true, nullsFirst: false })
      .range(countrySort ? 0 : from, countrySort ? 999 : from + PAGE_SIZE - 1),
    // Encerrado: classificação do cache do servidor (lib/data/finished-cache.ts).
    loadStandings(),
  ]);

  const groups = [...(pairingGroups ?? [])].sort((a, b) => compareGroupNames(a.name, b.name));
  const groupById = new Map(groups.map((group) => [group.id, group]));
  const hasGroups = groups.length > 0;
  // Todo torneio nativo nasce com UM grupo chamado "Absoluto"
  // (lib/utils/create-tournament-setup.ts), então com um grupo só os chips
  // seriam "Todos" e "Absoluto" filtrando exatamente o mesmo conjunto — e a
  // coluna "Grupo" repetiria o mesmo nome em toda linha. Filtro de grupo só
  // faz sentido a partir de dois. (Não confundir com o "Absoluto" da
  // classificação, que é o eixo transversal `has_absolute_classification`.)
  const showGroupFilter = groups.length > 1;
  // Enquanto o seed não foi gerado (initial_ranking todo null), a ordem do
  // banco não significa nada — reordena por rating/nome (chess.ts). Só dentro
  // da página atual: com seed gerado a ordem do banco já é a definitiva, e sem
  // seed nenhuma ordem entre páginas seria estável de qualquer jeito.
  // Rating mostrado = o do ritmo escolhido pelo organizador no torneio nativo (o mesmo do ranking
  // inicial). Importado e app gravam o rating da fonte em rating_std, qualquer que seja o ritmo.
  const ratingKind = tournament.mode === 'native' ? tournament.rating_kind : 'std';
  const ratingLabel = tournament.mode === 'native' ? ({ std: 'clássico', rpd: 'rápido', blz: 'blitz' } as const)[ratingKind] : null;
  // Rating FIDE publicado pela fonte do importado (chess-results "EloI"), por participante.
  // A coluna só aparece quando alguém do torneio tem; aí o rating da fonte é o nacional.
  const showFide = (playersData ?? []).some((tp) => tp.fide_rating);
  const ratingHeader = ratingLabel ? `Rating ${ratingLabel}` : showFide ? 'Rating nacional' : 'Rating';
  // Rating da época do torneio (national_rating, gravado pelo robô) antes do cadastro atual.
  const ratingOf = (tp: { national_rating?: number | null; player: { rating_std: number | null; rating_rpd: number | null; rating_blz: number | null } | null }) =>
    tournamentRating(tournament, tp.player, tp.national_rating);

  // Sem seed, a ordem é por rating — o do ritmo do torneio, igual ao ranking inicial que vai sair.
  const byRating = (tp: NonNullable<typeof playersData>[number]) => ({
    initial_ranking: tp.initial_ranking,
    player: { rating_std: ratingOf(tp), full_name: tp.player?.full_name },
  });
  const seeded = playersData ? [...playersData].sort((a, b) => compareParticipantOrder(byRating(a), byRating(b))) : playersData;

  // A posição da categoria segue exatamente a ordem devolvida pela mesma RPC
  // usada na aba Classificação. Ao filtrar uma categoria, aquela tela apenas
  // renumera as linhas restantes (1, 2, 3...), preservando pontos e desempates.
  // Quando não há uma subcategoria, o próprio grupo (ex.: "6 Abs") é a
  // classificação correspondente do participante.
  const standings = standingsData ?? [];
  const countries = [...new Set(standings.map((row) => row.federation?.toUpperCase()).filter((code): code is string => Boolean(code)))]
    .sort((a, b) => federationName(a).localeCompare(federationName(b), 'pt-BR'));
  if (countryCode && !countries.includes(selectedCountry!)) notFound();
  const groupHasResults = new Map<string, boolean>();
  const groupKey = (id: string | null) => id ?? '__ungrouped__';
  for (const row of standings) {
    const key = groupKey(row.pairing_group_id);
    if ((row.games_played ?? 0) > 0 || Number(row.points) > 0) {
      groupHasResults.set(key, true);
    }
  }

  // Desempenho (pontos e colocação) só aparece depois do primeiro resultado de alguma rodada:
  // antes disso seria "0 pts" para todo mundo.
  const showPerformance = [...groupHasResults.values()].some(Boolean);

  const categoryCounters = new Map<string, number>();
  const performanceByTpId = new Map<string, {
    points: number;
    categoryRank: number | null;
    classificationName: string;
    hasResults: boolean;
  }>();
  for (const row of standings) {
    const key = groupKey(row.pairing_group_id);
    let categoryRank = row.rank ?? null;
    if (row.category_id) {
      const categoryKey = `${key}:${row.category_id}`;
      categoryRank = (categoryCounters.get(categoryKey) ?? 0) + 1;
      categoryCounters.set(categoryKey, categoryRank);
    }
    performanceByTpId.set(row.tp_id, {
      points: Number(row.points ?? 0),
      categoryRank,
      classificationName: row.category_name ?? row.pairing_group_name ?? 'Geral',
      hasResults: groupHasResults.get(key) === true,
    });
  }

  // Colocação = posição na própria seção (14º vem antes de 31º), igual ao "Melhor colocação"
  // da aba Por país; empate na posição: mais pontos, depois nome.
  const rankByTp = new Map(standings.map((row) => [row.tp_id, row.rank ?? null]));
  const groupOrder = new Map(groups.map((g, i) => [g.id, i]));
  let players = seeded;
  if (countrySort && seeded) {
    type TP = NonNullable<typeof seeded>[number];
    const name = (tp: TP) => playerDisplayName(tp.player?.full_name, tp.player?.fide_name, locale);
    const points = (tp: TP) => performanceByTpId.get(tp.id)?.points ?? Number(tp.current_score ?? 0);
    const placement = (tp: TP) => rankByTp.get(tp.id) ?? Number.POSITIVE_INFINITY;
    const byName = (a: TP, b: TP) => name(a).localeCompare(name(b), 'pt-BR');
    const sorters: Record<CountrySort, (a: TP, b: TP) => number> = {
      colocacao: (a, b) => (placement(a) - placement(b)) || points(b) - points(a) || byName(a, b),
      pontos: (a, b) => points(b) - points(a) || placement(a) - placement(b) || byName(a, b),
      grupo: (a, b) => (groupOrder.get(a.pairing_group_id ?? '') ?? 999) - (groupOrder.get(b.pairing_group_id ?? '') ?? 999)
        || (rankByTp.get(a.id) ?? 9999) - (rankByTp.get(b.id) ?? 9999) || byName(a, b),
      rating: (a, b) => (ratingOf(b) ?? -1) - (ratingOf(a) ?? -1) || byName(a, b),
      nome: byName,
    };
    players = [...seeded].sort(sorters[countrySort]).slice(from, from + PAGE_SIZE);
  }

  const total = count ?? 0;
  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const base = countryCode
    ? `/torneios/${slug}/paises/${selectedCountry}`
    : `/torneios/${slug}/participantes`;

  /** Preserva o filtro de grupo ao paginar, e omite `page=1` da URL. */
  function pageHref(n: number) {
    const qs = new URLSearchParams();
    if (selectedGroupId) qs.set('group', selectedGroupId);
    if (searchQuery) qs.set('q', searchQuery);
    if (selectedCountry && !countryCode) qs.set('pais', selectedCountry);
    if (countrySort && countrySort !== COUNTRY_SORTS[0].key) qs.set('ordem', countrySort);
    if (n > 1) qs.set('page', String(n));
    const s = qs.toString();
    return s ? `${base}?${s}` : base;
  }

  if (!players?.length && !hasGroups) {
    return (
      <EmptyState
        icon="👥"
        title="Nenhum participante cadastrado"
        description="Os participantes serão listados assim que inscritos."
      />
    );
  }

  const activeGroup = hasGroups && selectedGroupId
    ? groups.find((g) => g.id === selectedGroupId)
    : null;

  const showGroupColumn = !activeGroup && showGroupFilter;

  return (
    <div>
      {countryCode && (
        <div className="mb-5">
          <Link href={`/torneios/${slug}/paises?pais=${selectedCountry}#selecao`} className="inline-flex min-h-11 items-center text-sm font-medium text-brand-600 dark:text-brand-400">← Voltar ao desempenho por país</Link>
          <h2 className="text-xl font-bold text-gray-900 dark:text-gray-100">Enxadristas · {federationName(selectedCountry!)}</h2>
          <p className="mt-1 text-sm text-gray-500">Busque um enxadrista ou filtre por grupo. Toque no nome para abrir a ficha e as partidas.</p>
        </div>
      )}
      <form action={base} className="card mb-5 grid gap-3 p-3 sm:grid-cols-2 sm:items-end lg:flex lg:flex-wrap">
        {international && !countryCode && (
          <label className="block lg:min-w-48 lg:flex-1">
            <span className="mb-1 block text-xs font-medium text-gray-500 dark:text-gray-400">País</span>
            <select name="pais" defaultValue={selectedCountry ?? ''} className="min-h-11 w-full rounded-lg border border-gray-300 bg-white px-3 text-sm text-gray-800 focus:border-brand-500 focus:outline-none focus:ring-2 focus:ring-brand-500/20 dark:border-gray-700 dark:bg-gray-900 dark:text-gray-200">
              <option value="">Todos os países</option>
              {countries.map((code) => <option key={code} value={code}>{federationName(code)} ({code})</option>)}
            </select>
          </label>
        )}
        {showGroupFilter && (
          <label className="block lg:min-w-48 lg:flex-1">
            <span className="mb-1 block text-xs font-medium text-gray-500 dark:text-gray-400">Grupo</span>
            <select
              name="group"
              defaultValue={selectedGroupId ?? ''}
              className="min-h-10 w-full rounded-lg border border-gray-300 bg-white px-3 text-sm text-gray-800 focus:border-brand-500 focus:outline-none focus:ring-2 focus:ring-brand-500/20 dark:border-gray-700 dark:bg-gray-900 dark:text-gray-200"
            >
              <option value="">Todos os grupos</option>
              {groups.map((group) => <option key={group.id} value={group.id}>{group.name}</option>)}
            </select>
          </label>
        )}
        {countrySort && (
          <label className="block lg:min-w-44">
            <span className="mb-1 block text-xs font-medium text-gray-500 dark:text-gray-400">Ordenar por</span>
            <AutoSubmitSelect
              name="ordem"
              defaultValue={countrySort}
              className="min-h-10 w-full rounded-lg border border-gray-300 bg-white px-3 text-sm text-gray-800 focus:border-brand-500 focus:outline-none focus:ring-2 focus:ring-brand-500/20 dark:border-gray-700 dark:bg-gray-900 dark:text-gray-200"
            >
              {COUNTRY_SORTS.map((o) => <option key={o.key} value={o.key}>{o.label}</option>)}
            </AutoSubmitSelect>
          </label>
        )}
        <label className={cn('block lg:min-w-64 lg:flex-[2]', !showGroupFilter && !international && 'sm:col-span-2')}>
          <span className="mb-1 block text-xs font-medium text-gray-500 dark:text-gray-400">Buscar participante</span>
          <input
            type="search"
            name="q"
            defaultValue={searchQuery}
            placeholder={international ? 'Nome, FIDE, título ou clube' : 'Nome, FIDE, CBX, escola, cidade ou UF'}
            className="min-h-10 w-full rounded-lg border border-gray-300 bg-white px-3 text-sm text-gray-800 placeholder:text-gray-400 focus:border-brand-500 focus:outline-none focus:ring-2 focus:ring-brand-500/20 dark:border-gray-700 dark:bg-gray-900 dark:text-gray-200"
          />
        </label>
        <button type="submit" className="min-h-10 rounded-lg bg-brand-600 px-4 text-sm font-semibold text-white transition-colors hover:bg-brand-700 dark:bg-brand-500 dark:hover:bg-brand-600">
          Buscar
        </button>
      </form>

      {!players?.length ? (
        <EmptyState
          icon="👥"
          title="Nenhum participante encontrado"
          description="Tente outro nome ou ajuste os filtros selecionados."
        />
      ) : (
        <>
          <p className="text-sm text-gray-500 dark:text-gray-400 mb-4">
            {activeGroup ? (
              <>
                <span className="font-medium text-gray-700 dark:text-gray-300">{activeGroup.name}</span>
                {' — '}
              </>
            ) : null}
            {searchQuery
              ? `${total} resultado${total !== 1 ? 's' : ''}`
              : `${total} participante${total !== 1 ? 's' : ''} inscrito${total !== 1 ? 's' : ''}`}
            {totalPages > 1 && (
              <span className="text-gray-400 dark:text-gray-500">
                {' · '}página {pageNum} de {totalPages}
              </span>
            )}
            {searchQuery && (
              <Link
                href={`${base}?${new URLSearchParams({ ...(selectedGroupId ? { group: selectedGroupId } : {}), ...(selectedCountry && !countryCode ? { pais: selectedCountry } : {}), ...(countrySort && countrySort !== COUNTRY_SORTS[0].key ? { ordem: countrySort } : {}) })}`}
                className="ml-2 font-medium text-brand-600 hover:underline dark:text-brand-400"
              >
                Limpar busca
              </Link>
            )}
          </p>

          {/* Uma tabela só pros dois tamanhos de tela. Antes eram DUAS árvores
              no mesmo HTML (tabela `hidden sm:block` + lista `sm:hidden`), o
              que dobrava o custo de render: 275 inscritos viravam 550 blocos,
              metade invisível. Agora cada inscrito é uma linha; no mobile as
              colunas secundárias somem e os dados aparecem numa sub-linha
              dentro da célula do nome. */}
          <div className="overflow-x-auto">
            <table className="min-w-full text-sm">
              <thead className="hidden sm:table-header-group">
                <tr className="border-b border-gray-200 dark:border-gray-800">
                  <th className="py-3 px-3 text-left text-xs font-semibold text-gray-500 dark:text-gray-400">{activeGroup ? 'Inicial' : '#'}</th>
                  <th className="py-3 px-3 text-left text-xs font-semibold text-gray-500 dark:text-gray-400">Enxadrista</th>
                  {showGroupColumn && (
                    <th className="py-3 px-3 text-left text-xs font-semibold text-gray-500 dark:text-gray-400">Grupo</th>
                  )}
                  <th className="py-3 px-3 text-left text-xs font-semibold text-gray-500 dark:text-gray-400">Categoria</th>
                  {showPerformance && (
                    <th className="py-3 px-3 text-left text-xs font-semibold text-gray-500 dark:text-gray-400">Desempenho</th>
                  )}
                  <th className="py-3 px-3 text-center text-xs font-semibold text-gray-500 dark:text-gray-400" title={ratingLabel ? `Rating ${ratingLabel}, o ritmo deste torneio` : undefined}>
                    {ratingHeader}
                  </th>
                  {showFide && (
                    <th className="py-3 px-3 text-center text-xs font-semibold text-gray-500 dark:text-gray-400" title="Rating FIDE no ritmo deste torneio, como publicado na fonte">
                      Rating FIDE
                    </th>
                  )}
                  <th className="py-3 px-3 text-left text-xs font-semibold text-gray-500 dark:text-gray-400">Cidade</th>
                  <th className="py-3 px-3 text-center text-xs font-semibold text-gray-500 dark:text-gray-400">{international ? 'País' : 'UF'}</th>
                  <th className="py-3 px-3 text-left text-xs font-semibold text-gray-500 dark:text-gray-400">Escola/Clube</th>
                  <th className="py-3 px-3 text-left text-xs font-semibold text-gray-500 dark:text-gray-400">IDs</th>
                </tr>
              </thead>
              <tbody>
                {players.map((tp, i) => {
                  const cat = tp.category;
                  const player = tp.player;
                  const playerGroup = tp.pairing_group_id
                    ? groupById.get(tp.pairing_group_id)
                    : null;
                  const performance = performanceByTpId.get(tp.id) ?? {
                    points: Number(tp.current_score ?? 0),
                    categoryRank: cat?.id ? null : (tp.current_rank ?? null),
                    classificationName: cat?.name ?? playerGroup?.name ?? 'Geral',
                    hasResults: tp.current_rank !== null && ['ongoing', 'finished'].includes(tournament.status),
                  };
                  const performanceLabel = performance.hasResults
                    ? (performance.categoryRank
                        ? `${performance.categoryRank}º em ${performance.classificationName}`
                        : 'Sem posição')
                    : 'Aguardando resultados';
                  // Importações antigas gravavam "Clube/Cidade" em `city`.
                  // Até a próxima sincronização preencher club_or_school,
                  // apresenta o dado no rótulo correto sem duplicá-lo.
                  const displayClub = player?.club_or_school
                    ?? (tournament.mode === 'imported' ? player?.city : null);
                  const displayCity = tournament.mode === 'imported'
                    && displayClub?.trim().toLocaleLowerCase('pt-BR') === player?.city?.trim().toLocaleLowerCase('pt-BR')
                    ? null
                    : player?.city;

                  return (
                    <ClickableRow
                      key={tp.id}
                      // Linha inteira leva ao enxadrista; o link do nome segue existindo (teclado, abrir em nova aba)
                      // e os outros links (grupo, CBX/FIDE) abrem o próprio destino.
                      href={tournamentPlayerHref(slug, tp, tp.pairing_group_id)}
                      className="cursor-pointer border-b border-gray-100 dark:border-gray-800/60 hover:bg-gray-50 dark:hover:bg-gray-800/30 transition-colors"
                    >
                      <td className="py-3 px-3 align-top text-gray-400 dark:text-gray-500 tabular-nums sm:align-middle">
                        {activeGroup ? (tp.initial_ranking ?? from + i + 1) : from + i + 1}
                      </td>
                      <td className="py-3 px-3">
                        <Link
                          href={tournamentPlayerHref(slug, tp, tp.pairing_group_id)}
                          className="font-medium text-gray-900 dark:text-gray-100 hover:text-brand-600 dark:hover:text-brand-400 transition-colors"
                        >
                          {player?.title && <span className="mr-1 text-gray-400 dark:text-gray-500">{localizedTitle(player.title, locale)}</span>}
                          {playerDisplayName(player?.full_name, player?.fide_name, locale)}
                        </Link>
                        {tp.status === 'withdrawn' && (
                          <Badge className="ml-2 bg-red-100 text-red-700 dark:bg-red-900/30 dark:text-red-400">
                            Retirado
                          </Badge>
                        )}
                        {/* Só no mobile: o resumo do que as colunas escondidas
                            à direita mostrariam. */}
                        <span className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-gray-400 sm:hidden">
                          {playerGroup?.name && <span className="font-medium text-brand-600 dark:text-brand-400">{playerGroup.name}</span>}
                          <OriginBadge state={player?.state} federation={player?.federation} international={international} />
                          {cat?.name && <span>{cat.name}</span>}
                          {showPerformance && (
                            <span className="font-medium text-gray-600 dark:text-gray-300">
                              {formatScore(performance.points)} pts · {performanceLabel}
                            </span>
                          )}
                          {displayCity && <span>{displayCity}</span>}
                          {displayClub && <span>{displayClub}</span>}
                          {ratingOf(tp) && <span>Rating {ratingLabel ? `${ratingLabel} ` : showFide ? 'nacional ' : ''}{ratingOf(tp)}</span>}
                          {tp.fide_rating && <span>Rating FIDE {tp.fide_rating}</span>}
                          <span><ExternalIdLinks cbxId={player?.cbx_id} fideId={player?.fide_id} /></span>
                        </span>
                      </td>
                      {showGroupColumn && (
                        <td className="hidden py-3 px-3 sm:table-cell">
                          {playerGroup ? (
                            <Link
                              href={`${base}?group=${playerGroup.id}`}
                              className="text-xs text-brand-600 hover:underline dark:text-brand-400"
                            >
                              {playerGroup.name}
                            </Link>
                          ) : '–'}
                        </td>
                      )}
                      <td className="hidden py-3 px-3 sm:table-cell">
                        {cat?.name ? (
                          <Badge className="bg-brand-50 text-brand-700 dark:bg-brand-950/50 dark:text-brand-300 text-xs">
                            {cat.name}
                          </Badge>
                        ) : '–'}
                      </td>
                      {showPerformance && (
                        <td
                          className="hidden py-3 px-3 text-gray-700 dark:text-gray-300 sm:table-cell whitespace-nowrap"
                          title="Pontuação e posição na classificação da categoria"
                        >
                          <span className="font-semibold tabular-nums">{formatScore(performance.points)} pts</span>
                          <span className="block text-xs text-gray-400 dark:text-gray-500">{performanceLabel}</span>
                        </td>
                      )}
                      <td className="hidden py-3 px-3 text-center tabular-nums text-gray-700 dark:text-gray-300 sm:table-cell">
                        {ratingOf(tp) ?? '–'}
                      </td>
                      {showFide && (
                        <td className="hidden py-3 px-3 text-center tabular-nums text-gray-700 dark:text-gray-300 sm:table-cell">
                          {tp.fide_rating ?? '–'}
                        </td>
                      )}
                      <td className="hidden py-3 px-3 text-gray-500 dark:text-gray-400 sm:table-cell">
                        {displayCity || '–'}
                      </td>
                      <td className="hidden py-3 px-3 text-center sm:table-cell">
                        <OriginBadge state={player?.state} federation={player?.federation} international={international} />
                      </td>
                      <td className="hidden py-3 px-3 text-gray-500 dark:text-gray-400 sm:table-cell">
                        {displayClub || '–'}
                      </td>
                      <td className="hidden py-3 px-3 text-gray-500 dark:text-gray-400 sm:table-cell whitespace-nowrap">
                        {player?.cbx_id || player?.fide_id ? <span><ExternalIdLinks cbxId={player?.cbx_id} fideId={player?.fide_id} /></span> : '–'}
                      </td>
                    </ClickableRow>
                  );
                })}
              </tbody>
            </table>
          </div>

          {totalPages > 1 && (
            <nav className="mt-5 flex items-center justify-between gap-3" aria-label="Paginação">
              {pageNum > 1 ? (
                <Link
                  href={pageHref(pageNum - 1)}
                  className="rounded-lg border border-gray-200 px-3 py-1.5 text-sm font-medium text-gray-600 hover:bg-gray-50 dark:border-gray-700 dark:text-gray-400 dark:hover:bg-gray-800"
                >
                  ← Anterior
                </Link>
              ) : <span />}
              <span className="text-xs text-gray-400 dark:text-gray-500 tabular-nums">
                {from + 1}–{Math.min(from + PAGE_SIZE, total)} de {total}
              </span>
              {pageNum < totalPages ? (
                <Link
                  href={pageHref(pageNum + 1)}
                  className="rounded-lg border border-gray-200 px-3 py-1.5 text-sm font-medium text-gray-600 hover:bg-gray-50 dark:border-gray-700 dark:text-gray-400 dark:hover:bg-gray-800"
                >
                  Próxima →
                </Link>
              ) : <span />}
            </nav>
          )}
        </>
      )}
    </div>
  );
}
