'use client';

import { useMemo, useState } from 'react';
import { Chip } from '@/components/admin/classification-ui';
import { EmptyState } from '@/components/ui/empty-state';
import { rankingColumns, type RankedTable } from '@/lib/series/official-ranking';

interface Props {
  source: string;
  pageUrl: string | null;
  tables: RankedTable[];
}

/** "ETP1" → "1ª etapa" (rótulo curto "1ª"); "Final" fica igual. */
function stageLabel(header: string): { short: string; long: string } {
  const m = header.match(/^etp\s*(\d+)$/i) ?? header.match(/^etapa\s*(\d+)$/i);
  if (m) return { short: `${m[1]}ª`, long: `${m[1]}ª etapa` };
  return { short: header, long: header };
}

/**
 * Classificação geral oficial (planilha do organizador), uma aba por categoria.
 * Mostra as colunas como vieram: posição, atleta, escola, município, pontos por
 * etapa, descarte e total — sem recalcular nada.
 */
export function OfficialRankingView({ source, pageUrl, tables }: Props) {
  const [active, setActive] = useState(0);
  const table = tables[active];

  const cols = useMemo(() => rankingColumns(table?.headers ?? []), [table]);
  const computed = tables.find((t) => t.computed)?.computed;

  if (!tables.length) return <EmptyState icon="📊" title="Classificação oficial indisponível" />;

  return (
    <div className="space-y-4">
      <p className="text-xs text-gray-500 dark:text-gray-400">
        Classificação geral oficial publicada pela {source}
        {pageUrl && (
          <>
            {' '}(<a href={pageUrl} target="_blank" rel="noopener noreferrer" className="text-brand-600 hover:underline dark:text-brand-400">ver no site</a>)
          </>
        )}
        . Pontos por etapa, descarte e total vêm da planilha oficial, atualizada após cada etapa.
      </p>
      {computed && (
        <p className="rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900 dark:border-amber-900/60 dark:bg-amber-950/30 dark:text-amber-200">
          <strong>Provisório:</strong> a coluna <strong>{stageLabel(computed.header).long}</strong> ainda não está na planilha da {source}.
          O Gambito calculou pela classificação da {computed.stageLabel} (1º ao 10º de cada categoria: 20, 16, 14, 12, 10, 8, 6, 4, 2 e 1),
          descartou a etapa de menor pontuação de cada atleta e, no empate, usou o resultado nessa última etapa, como manda o regulamento.
          Vale a planilha oficial quando a {source} publicar.
        </p>
      )}

      <div className="flex flex-wrap gap-1.5">
        {tables.map((t, i) => (
          <Chip key={t.label} active={i === active} onClick={() => setActive(i)}>{t.label}</Chip>
        ))}
      </div>

      {table.error ? (
        <EmptyState icon="⚠️" title={table.error} description="Tente de novo em alguns minutos." />
      ) : !table.rows.length ? (
        <EmptyState icon="📊" title="Ninguém pontuou nesta categoria ainda" />
      ) : (
        <div className="card overflow-x-auto">
          <table className="min-w-full text-sm">
            <thead>
              <tr className="border-b border-gray-200 dark:border-gray-800">
                <th className="w-10 py-3 px-3 text-left text-xs font-semibold text-gray-500 dark:text-gray-400">#</th>
                <th className="py-3 px-3 text-left text-xs font-semibold text-gray-500 dark:text-gray-400">Atleta</th>
                {cols.stages.map((i) => (
                  <th key={i} title={stageLabel(table.headers[i]).long} className="hidden py-3 px-2 text-center text-xs font-semibold text-gray-500 dark:text-gray-400 sm:table-cell">
                    {stageLabel(table.headers[i]).short}
                    {table.computed?.header === table.headers[i] && <span className="text-amber-600 dark:text-amber-400" title="Calculado pelo Gambito (provisório)">*</span>}
                  </th>
                ))}
                {cols.discard >= 0 && (
                  <th className="hidden py-3 px-2 text-center text-xs font-semibold text-gray-500 dark:text-gray-400 sm:table-cell">Descarte</th>
                )}
                <th className="py-3 px-3 text-center text-xs font-semibold text-gray-500 dark:text-gray-400">Total</th>
              </tr>
            </thead>
            <tbody>
              {table.rows.map((r, ri) => {
                const stagePoints = cols.stages.map((i) => r[i] || '–');
                return (
                  <tr key={ri} className="border-b border-gray-100 dark:border-gray-800/60">
                    <td className="py-3 px-3 align-top tabular-nums text-gray-500 dark:text-gray-400">{cols.pos >= 0 ? r[cols.pos] : ri + 1}</td>
                    <td className="py-3 px-3">
                      <span className="font-medium text-gray-900 dark:text-gray-100">{r[cols.name]}</span>
                      <span className="mt-0.5 block text-xs text-gray-400 dark:text-gray-500">
                        {[cols.school >= 0 ? r[cols.school] : '', cols.city >= 0 ? r[cols.city] : ''].filter(Boolean).join(' · ')}
                      </span>
                      {/* No celular as colunas de etapa somem: os pontos viram uma linha. */}
                      <span className="mt-0.5 block text-xs tabular-nums text-gray-500 dark:text-gray-400 sm:hidden">
                        {cols.stages.map((i, k) => `${stageLabel(table.headers[i]).short} ${stagePoints[k]}`).join(' · ')}
                        {cols.discard >= 0 && r[cols.discard] && r[cols.discard] !== '0' ? ` · descarte ${r[cols.discard]}` : ''}
                      </span>
                    </td>
                    {cols.stages.map((i, k) => (
                      <td key={i} className="hidden py-3 px-2 text-center tabular-nums text-gray-600 dark:text-gray-400 sm:table-cell">{stagePoints[k]}</td>
                    ))}
                    {cols.discard >= 0 && (
                      <td className="hidden py-3 px-2 text-center tabular-nums text-gray-500 dark:text-gray-400 sm:table-cell">{r[cols.discard] || '–'}</td>
                    )}
                    <td className="py-3 px-3 text-center font-bold tabular-nums text-gray-900 dark:text-gray-100">{cols.total >= 0 ? r[cols.total] : '–'}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
