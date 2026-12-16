'use client';

import { useState, type ReactNode } from 'react';

const BATCH_SIZE = 5;

/** Revela mais itens sem substituir os que já estavam visíveis. */
export function ExpandableRows<T>({ rows, moreLabel, children }: {
  rows: readonly T[];
  moreLabel: string;
  children: (visible: T[]) => ReactNode;
}) {
  const [limit, setLimit] = useState(BATCH_SIZE);
  const remaining = rows.length - limit;
  return (
    <>
      {children(rows.slice(0, limit))}
      {remaining > 0 && (
        <button type="button" onClick={() => setLimit((n) => n + BATCH_SIZE)}
          className="mt-3 min-h-11 w-full rounded-lg border border-brand-200 px-3 py-2 text-sm font-semibold text-brand-700 hover:bg-brand-50 dark:border-brand-800 dark:text-brand-300 dark:hover:bg-brand-950">
          {moreLabel} <span className="font-normal">({remaining} restantes)</span>
        </button>
      )}
    </>
  );
}
