'use client';

import { usePathname, Link } from '@/i18n/navigation';
import { useSearchParams } from 'next/navigation';
import { cn } from '@/lib/utils/cn';
import { useProfile } from '@/lib/hooks/use-auth';
import { LinkLoadingIndicator } from '@/components/ui/link-loading-indicator';
import { TournamentTabIcon, type TournamentTabIconName } from './tournament-tab-icon';

interface TournamentTabsProps {
  slug: string;
  roundsCount: number;
  currentRoundNumber: number | null;
  showStatistics?: boolean;
  /** Torneio com link de transmissão (tournaments.live_broadcast_url) ganha a aba "Acompanhe ao Vivo". */
  hasLiveBroadcast?: boolean;
  /** Torneio marcado como internacional ganha a aba "Por país". */
  showCountries?: boolean;
  /** Torneio com tournaments.show_city_ranking ganha a aba "Por cidade". */
  showCities?: boolean;
}

export function TournamentTabs({ slug, roundsCount, currentRoundNumber, showStatistics = false, hasLiveBroadcast = false, showCountries = false, showCities = false }: TournamentTabsProps) {
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const base = `/torneios/${slug}`;
  const selectedGroupId = searchParams.get('group');
  const standingsPath = `${base}/classificacao`;
  const standingsViews = [
    { href: standingsPath, label: 'Geral', carryContext: true },
    ...(showCountries ? [{ href: `${base}/paises`, label: 'Por país', carryContext: false }] : []),
    ...(showCities ? [{ href: `${base}/cidades`, label: 'Por cidade', carryContext: false }] : []),
  ];
  const currentStandingsView = standingsViews.find(({ href }) => pathname === href);
  // Aba do professor: só para quem ligou "Sou professor" (dado da conta, por isso no cliente).
  const { data: profile } = useProfile();

  // A ordem não muda no meio do torneio: memória espacial é mais útil que
  // promover a rodada atual e fazer as outras abas "andarem". As telas vazias
  // também ficam acessíveis antes da estreia, agora com mensagens próprias.
  const tabs = [
    // ?visao=geral: a página-base redireciona pra rodada atual quando o torneio está em
    // andamento (é o destino dos links de fora); clicar na aba é pedir a visão geral de
    // propósito, então o parâmetro desliga esse redirecionamento. Sem carryContext pra não
    // misturar o filtro de grupo na mesma query.
    { href: `${base}?visao=geral`, activePath: base, exact: true, label: 'Visão geral', icon: 'overview' as TournamentTabIconName, carryContext: false },
    // carryContext: false — a aba sempre abre com todos os grupos. O filtro
    // de grupo é escolha de DENTRO da própria aba (select "Grupo" ali), não
    // algo herdado de um link de fora — senão a aba nunca abria "zerada"
    // depois que a pessoa já tinha filtrado uma vez em qualquer outra aba.
    { href: `${base}/participantes`, activePath: `${base}/participantes`, label: 'Participantes', icon: 'participants' as TournamentTabIconName, carryContext: false },
    {
      href: `${base}/rodadas${currentRoundNumber ? `/${currentRoundNumber}` : ''}`,
      activePath: `${base}/rodadas`,
      label: `Rodadas · ${roundsCount}`,
      icon: 'rounds' as TournamentTabIconName,
    },
    { href: standingsPath, activePath: standingsPath, label: 'Classificação', icon: 'standings' as TournamentTabIconName },
    // Só os enxadristas que a pessoa segue, com classificação e a mesa da rodada atual de cada grupo.
    // Só para contas logadas (seguir enxadristas exige login).
    ...(profile ? [{ href: `${base}/favoritos`, activePath: `${base}/favoritos`, label: 'Meus favoritos', icon: 'favorites' as TournamentTabIconName, carryContext: false }] : []),
    // Linha inteira no celular (grade de 2 colunas): é a aba que mais se procura durante
    // a rodada e não pode ficar espremida ao lado de outra.
    ...(hasLiveBroadcast ? [{
      href: `${base}/ao-vivo`,
      activePath: `${base}/ao-vivo`,
      label: 'Acompanhe ao Vivo',
      icon: 'live' as TournamentTabIconName,
      mobileFull: true,
      carryContext: false,
    }] : []),
    ...(profile?.is_teacher ? [{
      href: `${base}/meus-alunos`,
      activePath: `${base}/meus-alunos`,
      label: 'Meus alunos',
      icon: 'participants' as TournamentTabIconName,
      carryContext: false,
    }] : []),
    ...(showStatistics ? [{
      href: `${base}/estatisticas`,
      activePath: `${base}/estatisticas`,
      label: 'Desempenho por Grupos',
      icon: 'statistics' as TournamentTabIconName,
      mobileFull: true,
    }] : []),
  ];

  function hrefWithContext(href: string, carryContext: boolean) {
    return carryContext && selectedGroupId ? `${href}?group=${encodeURIComponent(selectedGroupId)}` : href;
  }

  return (
    <>
      <nav aria-label="Navegação do torneio" className="grid grid-cols-2 border-b border-gray-200 dark:border-gray-800 -mx-4 sm:mx-0 sm:flex sm:flex-wrap sm:gap-0.5 sm:px-0">
        {tabs.map((tab) => {
          const isCurrentPath = pathname === tab.activePath;
          const isActive = isCurrentPath || (!tab.exact && (
            pathname.startsWith(`${tab.activePath}/`) || (tab.activePath === standingsPath && currentStandingsView)
          ));
          return (
            <Link
              key={tab.href}
              href={hrefWithContext(tab.href, tab.carryContext ?? true)}
              aria-current={isCurrentPath ? 'page' : isActive ? 'location' : undefined}
              className={cn(
                'flex min-h-11 flex-row items-center justify-center gap-2 px-3 py-2.5 text-sm font-medium border-b-2 transition-colors',
                'sm:px-4 sm:py-2.5 sm:text-sm sm:whitespace-nowrap',
                tab.mobileFull && 'col-span-2 sm:col-span-1',
                isActive
                  ? 'border-brand-600 text-brand-600 dark:border-brand-400 dark:text-brand-400'
                  : 'border-transparent text-gray-500 hover:text-gray-700 hover:border-gray-300 dark:text-gray-400 dark:hover:text-gray-200'
              )}
            >
              <TournamentTabIcon name={tab.icon} />
              {tab.label}
              <LinkLoadingIndicator />
            </Link>
          );
        })}
      </nav>
      {currentStandingsView && standingsViews.length > 1 && (
        <nav aria-label="Opções de classificação" className="flex flex-wrap gap-2 border-b border-gray-200 py-2 dark:border-gray-800">
          {standingsViews.map(({ href, label, carryContext }) => {
            const isActive = href === currentStandingsView.href;
            return (
              <Link
                key={href}
                href={hrefWithContext(href, carryContext)}
                aria-current={isActive ? 'page' : undefined}
                className={cn(
                  'inline-flex min-h-11 items-center rounded-lg px-3 text-sm font-semibold transition-colors',
                  isActive
                    ? 'bg-brand-50 text-brand-700 dark:bg-brand-950 dark:text-brand-300'
                    : 'text-gray-600 hover:bg-gray-100 dark:text-gray-300 dark:hover:bg-gray-800'
                )}
              >
                {label}
                <LinkLoadingIndicator />
              </Link>
            );
          })}
        </nav>
      )}
    </>
  );
}
