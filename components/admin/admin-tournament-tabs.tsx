'use client';

import { usePathname, Link } from '@/i18n/navigation';
import { cn } from '@/lib/utils/cn';
import { LinkLoadingIndicator } from '@/components/ui/link-loading-indicator';
import { TournamentTabIcon, type TournamentTabIconName } from '@/components/tournament/tournament-tab-icon';
import type { TournamentMode, TournamentStatus } from '@/types/database';

interface Props {
  slug: string;
  mode: TournamentMode;
  status: TournamentStatus;
  /** false quando não há classificação separada: a aba Emparceiramento some (a rota continua). */
  showPairing?: boolean;
}

/**
 * Abas do admin do torneio — mesmo padrão visual de TournamentTabs (público),
 * emoji incluso: os SVG monocromáticos que moravam aqui herdavam a cor da aba
 * (verde quando ativa, cinza quando não), e o organizador preferiu o visual
 * colorido que o público já tinha. Um jogo de ícones só nos dois lados.
 */
export function AdminTournamentTabs({ slug, mode, status, showPairing = true }: Props) {
  const pathname = usePathname();
  const base = `/admin/torneios/${slug}`;

  // A partir do torneio em andamento a montagem acabou: Emparceiramento e
  // Inscrições viram abas que não mudam mais nada (as telas já congelam por
  // status), e o que passa a importar é tocar as rodadas e acompanhar o
  // resultado. Por isso as duas somem e entram Rodadas e Classificação. As
  // rotas continuam existindo — some a navegação, não o acesso por link.
  const hasStarted = status === 'ongoing' || status === 'finished';

  // Emparceiramento (pairing_mode/classificação) e Inscrições (aprovar/
  // rejeitar) são ações de torneio NATIVO — torneio importado não pareia por
  // aqui (o chess-results já faz isso) nem recebe inscrição pública (o
  // roster vem do sync). Mesmo princípio de Rodadas/Participantes: sem ação
  // nenhuma pra oferecer, a aba some em vez de abrir numa tela sem uso.
  const tabs = [
    { href: base,              label: 'Visão geral', icon: 'overview' as TournamentTabIconName },
    // Torneio do app (mode='app') segue o importado: o celular pareia e lança, o site só mostra.
    ...(hasStarted || mode !== 'native'
      ? []
      : [
          ...(showPairing ? [{ href: `${base}/emparceiramento`, label: 'Emparceiramento', icon: 'pairing' as TournamentTabIconName }] : []),
          { href: `${base}/inscricoes`, label: 'Inscrições', icon: 'registrations' as TournamentTabIconName },
        ]),
    { href: `${base}/jogadores`, label: 'Participantes', icon: 'participants' as TournamentTabIconName },
    ...(hasStarted
      ? [
          { href: `${base}/rodadas`,    label: 'Rodadas', icon: 'rounds' as TournamentTabIconName },
          { href: `${base}/classificacao`, label: 'Classificação', icon: 'standings' as TournamentTabIconName },
          // Relatório: no nativo, só com o torneio encerrado (antes disso inscrições/check-in ainda
          // mudam). No importado não há inscrição nem check-in — é só o retrato do chess-results —,
          // então já vale como relatório parcial durante o torneio.
          ...(status === 'finished' || mode !== 'native' ? [{ href: `${base}/relatorio`, label: 'Relatório', icon: 'report' as TournamentTabIconName }] : []),
        ]
      : []),
    // Torneio importado não tem arbitragem local (é espelho do chess-results,
    // ninguém pareia/lança resultado por aqui) nem precisa da aba de import —
    // a sincronização mora no botão do cabeçalho (AdminTournamentChrome). A
    // rota /imports continua existindo pra quem editar a URL/grupo (mesmo
    // padrão de "some a navegação, não o acesso" já usado acima pro hasStarted).
    ...(mode !== 'native' ? [] : [{ href: `${base}/equipe`, label: 'Arbitragem', icon: 'staff' as TournamentTabIconName }]),
    // Súmula eletrônica (tablets do app nas mesas e transmissão ao vivo): só no nativo.
    ...(mode !== 'native' ? [] : [{ href: `${base}/sumulas`, label: 'Súmulas', icon: 'live' as TournamentTabIconName }]),
  ];

  return (
    <nav className="grid grid-cols-2 border-b border-gray-200 dark:border-gray-800 -mx-4 sm:mx-0 sm:flex sm:flex-wrap sm:overflow-x-auto sm:gap-0.5 sm:px-0">
      {tabs.map((tab) => {
        // "Visão geral" mora na raiz (href === base), que é PREFIXO de todas
        // as outras abas (${base}/edit, ${base}/groups, ...) — sem esse
        // caso especial, o startsWith abaixo marcaria ela como ativa em
        // qualquer sub-rota também. Mesmo tratamento de components/tournament/
        // tournament-tabs.tsx (público).
        const isActive = tab.href === base
          ? pathname === base
          : pathname === tab.href || pathname.startsWith(tab.href + '/');
        return (
          <Link
            key={tab.href}
            href={tab.href}
            className={cn(
              'flex min-h-11 flex-row items-center justify-center gap-2 px-3 py-2.5 text-sm font-medium border-b-2 transition-colors',
              'sm:px-4 sm:py-2.5 sm:text-sm sm:whitespace-nowrap',
              isActive
                ? 'border-brand-600 text-brand-600 dark:border-brand-400 dark:text-brand-400'
                : 'border-transparent text-gray-500 hover:text-gray-700 hover:border-gray-300 dark:text-gray-400 dark:hover:text-gray-200'
            )}
          >
            <TournamentTabIcon name={tab.icon} />
            <span>{tab.label}</span>
            <LinkLoadingIndicator />
          </Link>
        );
      })}
    </nav>
  );
}
