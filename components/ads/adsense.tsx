'use client';

import Script from 'next/script';
import { usePathname } from 'next/navigation';
import { stripLocale } from '@/i18n/routing';

const ADSENSE_SRC = 'https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js?client=ca-pub-3737758644488199';

// Páginas com texto próprio do site. A política do AdSense proíbe anúncio em tela sem conteúdo
// (login, conta, inscrição, arbitragem, TV, admin) e o revisor recusa o site inteiro por isso.
// Páginas que são só tabela ou lista de dados (visão geral do torneio, lista de torneios, agenda,
// série) ficam de fora enquanto o site passa pela revisão: o texto do torneio mora na notícia de
// resumo. Para liberar de novo depois da aprovação, volte `/torneios`, `/torneios/<slug>`,
// `/agenda` e `/series/<slug>` para a lista.
const AD_PATHS = [
  /^\/$/,
  /^\/noticias(\/[^/]+)?$/,
  /^\/sobre$/,
  /^\/guia(\/[^/]+)?$/,
];

export function adsAllowed(pathname: string): boolean {
  const path = stripLocale(pathname).replace(/\/+$/, '') || '/';
  return AD_PATHS.some((re) => re.test(path));
}

/**
 * Carrega o AdSense (anúncios automáticos) só nas páginas de conteúdo. A verificação de
 * propriedade do site continua na meta `google-adsense-account` do layout, em toda página.
 * Navegando para uma tela sem anúncio depois de o script já ter carregado, os blocos
 * inseridos ficam ocultos.
 */
export function AdSense() {
  const pathname = usePathname();
  if (!adsAllowed(pathname)) {
    return <style>{'ins.adsbygoogle,.google-auto-placed{display:none!important}'}</style>;
  }
  return <Script async src={ADSENSE_SRC} crossOrigin="anonymous" strategy="afterInteractive" />;
}
