import Image from 'next/image';
import { cn } from '@/lib/utils/cn';
import styles from './loading.module.css';

export function Spinner({ className }: { className?: string }) {
  return (
    <svg
      className={cn('animate-spin text-brand-500', className ?? 'h-5 w-5')}
      viewBox="0 0 24 24"
      fill="none"
      aria-label="Carregando..."
      role="status"
    >
      <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
      <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z" />
    </svg>
  );
}

export function PageSpinner({ label = 'Carregando…' }: { label?: string } = {}) {
  return (
    <div className="flex min-h-[40vh] items-center justify-center px-4 py-6" role="status">
      <div className={cn('flex max-w-full flex-col items-center gap-3 text-center', styles.reveal)}>
        <Image src="/icons/icon-72x72.png?v=mascote" alt="" width={56} height={56} unoptimized
          className="rounded-xl shadow-sm ring-1 ring-brand-200/70 dark:ring-brand-800/80" />
        <p className="text-sm font-medium text-gray-700 dark:text-gray-300">{label}</p>
        <span aria-hidden="true" className={cn('h-1 w-24 rounded-full bg-brand-100 text-brand-600 dark:bg-brand-950 dark:text-brand-400', styles.track)}>
          <span className={styles.segment} />
        </span>
      </div>
    </div>
  );
}
