'use client';

import { useRouter } from '@/i18n/navigation';
import { useSearchParams } from 'next/navigation';
import { useEffect, useState, useTransition } from 'react';
import { Input } from '@/components/ui/input';
import { Select } from '@/components/ui/select';
import { DateRangeField } from '@/components/ui/date-range-field';
import { BR_STATES } from '@/lib/utils/chess';
import { savePreferredState, savePreferredStatus } from '@/lib/utils/preferred-state';

/**
 * Só os controles são client — a lista em si passou a ser renderizada no
 * servidor (app/torneios/page.tsx). O estado dos filtros vive na URL, então
 * o resultado é compartilhável, sobrevive ao "voltar" do navegador e chega
 * pronto no primeiro HTML em vez de depender de hidratar pra buscar.
 */
export function TournamentFilters({ uf: state, status, from, to }: { uf: string; status: string; from: string; to: string }) {
  const router = useRouter();
  const params = useSearchParams();
  const [isPending, startTransition] = useTransition();

  const [query, setQuery] = useState(params.get('q') ?? '');

  // Estado e situação efetivos vêm do servidor (URL ou, sem filtro na URL, o último
  // usado) e sempre seguem explícitos na URL, senão a busca por texto os perderia.
  // As datas sempre seguem explícitas na URL (o servidor só usa o padrão quando não vêm).
  function buildUrl(over: { q?: string; uf?: string; status?: string; from?: string; to?: string }) {
    const next = new URLSearchParams();
    const values = { q: query, uf: state, status, ...over };
    for (const [key, value] of Object.entries(values)) if (value) next.set(key, value);
    next.set('from', over.from ?? from);
    next.set('to', over.to ?? to);
    return `/torneios?${next.toString()}`;
  }

  // A busca por texto é digitada letra a letra — sem debounce, cada tecla
  // viraria uma navegação. Estado (select) não precisa: muda de uma vez só.
  useEffect(() => {
    const current = params.get('q') ?? '';
    if (query === current) return;
    const t = setTimeout(() => {
      startTransition(() => router.replace(buildUrl({ q: query }), { scroll: false }));
    }, 350);
    return () => clearTimeout(t);
    // buildUrl lê state/status; mudar o filtro já navega sozinho, não deve disparar de novo.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [query, params, router]);

  function setParam(key: 'uf' | 'status', value: string) {
    startTransition(() => router.replace(buildUrl({ [key]: value }), { scroll: false }));
  }

  function setRange(nextFrom: string, nextTo: string) {
    startTransition(() => router.replace(buildUrl({ from: nextFrom, to: nextTo }), { scroll: false }));
  }

  return (
    <>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4 mb-6">
        <Input
          placeholder="Buscar por nome ou cidade..."
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          aria-label="Buscar torneios"
        />
        <Select
          value={state}
          onChange={(e) => {
            // Mesmo estado vale para a tela inicial na próxima visita.
            savePreferredState(e.target.value);
            setParam('uf', e.target.value);
          }}
          aria-label="Filtrar por estado"
        >
          <option value="">Todos os estados</option>
          {BR_STATES.map((s) => (
            <option key={s.uf} value={s.uf}>{s.uf} – {s.name}</option>
          ))}
        </Select>
        <Select
          value={status}
          onChange={(e) => {
            // Abre nesta situação na próxima visita.
            savePreferredStatus(e.target.value);
            setParam('status', e.target.value);
          }}
          aria-label="Filtrar por situação"
        >
          <option value="">Todas as situações</option>
          <option value="published">Publicados</option>
          <option value="registration">Inscrições abertas</option>
          <option value="registration_closed">Inscrições encerradas</option>
          <option value="ongoing">Em andamento</option>
          <option value="finished">Encerrados</option>
        </Select>
        <DateRangeField from={from} to={to} onChange={setRange} aria-label="Período dos torneios" />
      </div>
      {isPending && (
        <p className="text-xs text-brand-600 dark:text-brand-400 -mt-3 mb-3 animate-pulse">
          Atualizando resultados...
        </p>
      )}
    </>
  );
}
