'use client';

import { useLinkStatus } from 'next/link';
import { createPortal } from 'react-dom';
import { cn } from '@/lib/utils/cn';
import styles from './loading.module.css';

/** Use dentro de um Link. A barra fica visível mesmo com o menu móvel recolhido. */
export function LinkLoadingIndicator() {
  const { pending } = useLinkStatus();
  if (!pending) return null;

  return createPortal(
    <div aria-hidden="true" className={cn(
      'pointer-events-none fixed inset-x-0 top-0 z-50 h-[3px] bg-brand-100 text-brand-600 dark:bg-brand-950 dark:text-brand-400',
      styles.track, styles.reveal,
    )}>
      <span className={styles.segment} />
    </div>,
    document.body,
  );
}
