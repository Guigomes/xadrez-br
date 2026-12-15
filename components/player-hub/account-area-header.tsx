import type { ReactNode } from 'react';
import { Gambito, type GambitoPose } from '@/components/mascot/gambito';

export function AccountAreaHeader({ title, description, pose = 'acenando', children }: {
  title: string;
  description: ReactNode;
  pose?: GambitoPose;
  children?: ReactNode;
}) {
  return (
    <header className="rounded-2xl border border-brand-200/80 bg-gradient-to-br from-brand-100/70 to-brand-50/30 p-4 shadow-sm sm:p-6 dark:border-brand-900 dark:from-brand-950/80 dark:to-gray-900">
      <div className="flex items-center justify-between gap-3 sm:gap-5">
        <div className="min-w-0">
          <h1 className="text-xl font-bold text-gray-900 sm:text-2xl dark:text-gray-100">{title}</h1>
          <p className="mt-1.5 max-w-xl text-sm leading-relaxed text-gray-700 dark:text-gray-300">{description}</p>
        </div>
        <div className="shrink-0 rounded-full border border-white/70 bg-white/60 p-1.5 sm:p-2.5 dark:border-brand-800/70 dark:bg-brand-900/50">
          <Gambito pose={pose} className="w-12 sm:w-16" />
        </div>
      </div>
      {children && <div className="mt-4 flex flex-wrap items-center gap-2">{children}</div>}
    </header>
  );
}
