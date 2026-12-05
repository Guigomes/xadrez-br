'use client';

import type { MouseEvent, ReactNode } from 'react';
import { useRouter } from '@/i18n/navigation';

interface Props {
  href: string;
  className?: string;
  children: ReactNode;
}

/**
 * Linha de tabela que abre `href` ao ser tocada, sem cobrir a página com um link esticado.
 * O truque do link com `after:absolute after:inset-0` depende de `position: relative` no `<tr>`;
 * no WebKit (todos os navegadores do iOS) o bloco de referência vira um ancestral maior e o link
 * da última linha passa a cobrir também os campos acima, como a busca de participantes.
 * Links e controles dentro da linha continuam funcionando por conta própria.
 */
export function ClickableRow({ href, className, children }: Props) {
  const router = useRouter();

  function onClick(event: MouseEvent<HTMLTableRowElement>) {
    if (event.defaultPrevented || event.button !== 0) return;
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    if ((event.target as HTMLElement).closest('a, button, input, select, textarea, label')) return;
    // Quem está selecionando texto da linha não quer navegar.
    if (window.getSelection()?.toString()) return;
    router.push(href);
  }

  return <tr className={className} onClick={onClick}>{children}</tr>;
}
