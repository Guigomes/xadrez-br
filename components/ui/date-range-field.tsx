'use client';

import { useEffect, useRef, useState } from 'react';
import { addDays, addMonths, endOfMonth, format, parseISO, startOfMonth, startOfWeek } from 'date-fns';
import { ptBR } from 'date-fns/locale';
import { cn } from '@/lib/utils/cn';

const ISO = 'yyyy-MM-dd';
const WEEKDAYS = ['D', 'S', 'T', 'Q', 'Q', 'S', 'S'];

interface DateRangeFieldProps {
  from: string;
  to: string;
  onChange: (from: string, to: string) => void;
  'aria-label'?: string;
}

/**
 * Um campo só para o período (AAAA-MM-DD): mostra "dd/MM/aaaa – dd/MM/aaaa" e abre um
 * calendário em que o 1º clique marca o início e o 2º o fim. Só confirma no 2º clique;
 * fechar antes (fora, Esc) descarta a escolha pela metade.
 */
export function DateRangeField({ from, to, onChange, 'aria-label': ariaLabel }: DateRangeFieldProps) {
  const [open, setOpen] = useState(false);
  const [anchor, setAnchor] = useState<string | null>(null);
  const [month, setMonth] = useState(() => startOfMonth(from ? parseISO(from) : new Date()));
  const rootRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    function close() { setOpen(false); setAnchor(null); }
    function onDown(e: MouseEvent) {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) close();
    }
    function onKey(e: KeyboardEvent) { if (e.key === 'Escape') close(); }
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  function toggle() {
    if (!open && from) setMonth(startOfMonth(parseISO(from)));
    setOpen(!open);
    setAnchor(null);
  }

  function pick(day: string) {
    if (!anchor) {
      setAnchor(day);
      return;
    }
    onChange(day < anchor ? day : anchor, day < anchor ? anchor : day);
    setAnchor(null);
    setOpen(false);
  }

  const start = anchor ?? from;
  const end = anchor ?? to;
  const first = startOfWeek(startOfMonth(month));
  const cells = Array.from({ length: Math.ceil((endOfMonth(month).getTime() - first.getTime()) / 86_400_000 / 7) * 7 }, (_, i) => addDays(first, i));
  const label = from && to
    ? `${format(parseISO(from), 'dd/MM/yyyy')} – ${format(parseISO(to), 'dd/MM/yyyy')}`
    : 'Período';

  return (
    <div ref={rootRef} className="relative">
      <button
        type="button"
        onClick={toggle}
        aria-label={ariaLabel}
        aria-expanded={open}
        className={cn(
          'flex h-10 w-full items-center justify-between gap-2 rounded-lg border px-3 text-sm transition-colors',
          'border-gray-300 bg-white text-gray-900 dark:border-gray-700 dark:bg-gray-900 dark:text-gray-100',
          'focus:outline-none focus:ring-2 focus:ring-brand-500 focus:border-brand-500',
        )}
      >
        <span className="truncate">{label}</span>
        <svg className="h-4 w-4 shrink-0 text-gray-400" fill="none" viewBox="0 0 24 24" stroke="currentColor" aria-hidden="true">
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M8 7V3m8 4V3m-9 8h10M5 21h14a2 2 0 002-2V7a2 2 0 00-2-2H5a2 2 0 00-2 2v12a2 2 0 002 2z" />
        </svg>
      </button>

      {open && (
        <div className="absolute left-0 z-30 mt-1 w-[19rem] max-w-[calc(100vw-2rem)] rounded-xl border border-gray-200 bg-white p-3 shadow-lg dark:border-gray-700 dark:bg-gray-900">
          <div className="mb-2 flex items-center justify-between">
            <button type="button" onClick={() => setMonth(addMonths(month, -1))} aria-label="Mês anterior"
              className="flex h-8 w-8 items-center justify-center rounded-lg text-gray-600 hover:bg-gray-100 dark:text-gray-300 dark:hover:bg-gray-800">‹</button>
            <span className="text-sm font-semibold capitalize text-gray-900 dark:text-gray-100">
              {format(month, 'MMMM yyyy', { locale: ptBR })}
            </span>
            <button type="button" onClick={() => setMonth(addMonths(month, 1))} aria-label="Próximo mês"
              className="flex h-8 w-8 items-center justify-center rounded-lg text-gray-600 hover:bg-gray-100 dark:text-gray-300 dark:hover:bg-gray-800">›</button>
          </div>
          <div className="grid grid-cols-7 text-center text-xs text-gray-400">
            {WEEKDAYS.map((d, i) => <span key={i} className="py-1">{d}</span>)}
          </div>
          <div className="grid grid-cols-7">
            {cells.map((date) => {
              const iso = format(date, ISO);
              if (date.getMonth() !== month.getMonth()) return <span key={iso} />;
              const isEdge = iso === start || iso === end;
              const inside = !!start && !!end && iso > start && iso < end;
              return (
                <button
                  key={iso}
                  type="button"
                  onClick={() => pick(iso)}
                  aria-pressed={isEdge}
                  className={cn(
                    'h-9 text-sm transition-colors',
                    isEdge && 'rounded-lg bg-brand-600 font-semibold text-white',
                    inside && 'bg-brand-100 text-brand-900 dark:bg-brand-900/40 dark:text-brand-100',
                    !isEdge && !inside && 'rounded-lg text-gray-700 hover:bg-gray-100 dark:text-gray-200 dark:hover:bg-gray-800',
                  )}
                >
                  {date.getDate()}
                </button>
              );
            })}
          </div>
          <p className="mt-2 text-center text-xs text-gray-400">
            {anchor ? 'Escolha o último dia' : 'Escolha o primeiro dia'}
          </p>
        </div>
      )}
    </div>
  );
}
