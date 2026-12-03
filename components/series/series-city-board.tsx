'use client';

import { Fragment, useState } from 'react';
import { Link } from '@/i18n/navigation';
import type { CityAthlete, Medals } from '@/lib/series/city-medals';

export interface CityBoardRow {
  key: string;
  label: string;
  athletes: number;
  festival: Medals;
  stagesTotal: Medals;
  byStage: Medals[];
  players: CityAthlete[];
}

const placeIcon = { 1: '🥇', 2: '🥈', 3: '🥉' } as const;
const count = (m: Medals) => m.gold + m.silver + m.bronze;
const medalText = (m: Medals) => `🥇${m.gold} 🥈${m.silver} 🥉${m.bronze}`;
/** "2ª Etapa – Três Lagoas" → "2ª"; "Grande Final – Campo Grande" → "Final". */
/** "2ª Etapa – Três Lagoas" → "Três Lagoas"; "Grande Final – Campo Grande" → "Final · Campo Grande". */
const stageCity = (label: string) => {
  const [head, city] = label.split(/\s+[–-]\s+/);
  if (/final/i.test(head)) return city ? `Final · ${city}` : 'Final';
  return city || head;
};

/** Abre e fecha com a altura animada (grid 0fr → 1fr), sem medir nada no JS. */
function Collapse({ open, id, children }: { open: boolean; id: string; children: React.ReactNode }) {
  return (
    <div
      id={id}
      className={'grid transition-[grid-template-rows] duration-300 ease-out motion-reduce:transition-none ' + (open ? 'grid-rows-[1fr]' : 'grid-rows-[0fr]')}
      aria-hidden={!open}
    >
      <div className="overflow-hidden" inert={!open}>{children}</div>
    </div>
  );
}

const placeCell: Record<number, string> = {
  1: 'bg-amber-100 font-bold text-amber-900 dark:bg-amber-900/50 dark:text-amber-200',
  2: 'bg-slate-200 font-bold text-slate-800 dark:bg-slate-700 dark:text-slate-100',
  3: 'bg-orange-100 font-bold text-orange-900 dark:bg-orange-900/40 dark:text-orange-200',
};

function PlayerList({ row, provisional, stageLabels }: { row: CityBoardRow; provisional: boolean; stageLabels: string[] }) {
  return (
    <>
    <p className="px-4 pt-3 text-xs text-gray-500 dark:text-gray-400">
      Cada selo é uma etapa que o atleta jogou, com o lugar dele na categoria. “No festival” é a classificação geral{provisional ? ' (não oficial)' : ''}.
    </p>
    <ul className="divide-y divide-gray-100 dark:divide-gray-800">
      {row.players.map((p) => {
        const body = (
          <>
            <span className="flex w-full min-w-0 items-start justify-between gap-2 sm:w-auto sm:flex-1">
              <span className="min-w-0">
                <span className="block break-words font-medium text-gray-900 dark:text-gray-100">{p.name}</span>
                <span className="block text-xs text-gray-500 dark:text-gray-400">{p.section}</span>
              </span>
              {p.festivalPlace && (
                <span className="shrink-0 rounded-full bg-amber-100 px-2 py-0.5 text-xs font-semibold text-amber-900 dark:bg-amber-900/40 dark:text-amber-200"
                  title={provisional ? 'Classificação geral do festival (não oficial)' : 'Classificação geral do festival'}>
                  {placeIcon[p.festivalPlace]} {p.festivalPlace}º no festival
                </span>
              )}
            </span>
            {/* Um selo por etapa jogada: a cidade da etapa em cima, o lugar na categoria embaixo. */}
            <span className="flex flex-wrap gap-1.5 sm:max-w-[60%] sm:justify-end">
              {p.places.map((place, k) => place == null ? null : (
                <span key={k} title={stageLabels[k]}
                  className={'flex min-w-[5.5rem] flex-col rounded-lg px-2 py-1 leading-tight ' + (place <= 3 ? placeCell[place] : 'bg-gray-100 text-gray-700 dark:bg-gray-800 dark:text-gray-300')}>
                  <span className="text-[10px] font-medium uppercase tracking-wide opacity-75">{stageCity(stageLabels[k])}</span>
                  <span className="text-xs font-semibold tabular-nums">
                    {place}º lugar{place <= 3 && <span aria-hidden> {placeIcon[place as 1 | 2 | 3]}</span>}
                  </span>
                </span>
              ))}
            </span>
          </>
        );
        const cls = 'flex flex-col gap-2 px-4 py-3 text-sm sm:flex-row sm:items-center sm:justify-between sm:gap-4';
        return (
          <li key={p.id}>
            {p.last ? (
              <Link href={`/torneios/${p.last.stageSlug}/jogadores/${p.last.tpId}`} className={cls + ' hover:bg-gray-50 dark:hover:bg-gray-800/60'}>{body}</Link>
            ) : (
              <div className={cls}>{body}</div>
            )}
          </li>
        );
      })}
    </ul>
    </>
  );
}

function ToggleButton({ open, onClick, controls, players }: { open: boolean; onClick: () => void; controls: string; players: number }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-expanded={open}
      aria-controls={controls}
      className="inline-flex min-h-9 items-center gap-1 rounded-lg px-2 text-xs font-semibold text-brand-600 hover:bg-brand-50 dark:text-brand-400 dark:hover:bg-brand-950/30"
    >
      {open ? 'Esconder enxadristas' : `Ver ${players} ${players === 1 ? 'enxadrista' : 'enxadristas'}`}
      <span aria-hidden className={'transition-transform duration-300 ' + (open ? 'rotate-180' : '')}>▾</span>
    </button>
  );
}

/**
 * Quadro de troféus por cidade da série. "Ver enxadristas" abre a lista da cidade logo
 * abaixo dela, com animação (mesma ideia da aba "Por país" do torneio).
 */
export function SeriesCityBoard({ rows, stageLabels, provisional }: { rows: CityBoardRow[]; stageLabels: string[]; provisional: boolean }) {
  const [open, setOpen] = useState<Set<string>>(new Set());
  const toggle = (key: string) => setOpen((prev) => {
    const next = new Set(prev);
    if (next.has(key)) next.delete(key); else next.add(key);
    return next;
  });

  return (
    <>
      <div className="mt-3 space-y-2 md:hidden">
        {rows.map((c, i) => {
          const isOpen = open.has(c.key);
          return (
            <div key={c.key} className={'overflow-hidden rounded-xl border bg-white dark:bg-gray-900 ' + (isOpen ? 'border-brand-400 dark:border-brand-700' : 'border-gray-200 dark:border-gray-800')}>
              <div className="p-3.5">
                <div className="flex items-center justify-between gap-3">
                  <span className="flex min-w-0 items-center gap-2.5">
                    <span className="w-6 shrink-0 text-center text-sm font-bold tabular-nums text-gray-400">{i + 1}º</span>
                    <span className="truncate font-semibold text-gray-900 dark:text-gray-100">{c.label}</span>
                  </span>
                  <span className="shrink-0 text-xs text-gray-500 dark:text-gray-400">{c.athletes} {c.athletes === 1 ? 'atleta' : 'atletas'}</span>
                </div>
                <dl className="mt-2.5 grid grid-cols-2 gap-1 text-center">
                  {([['Pódio no festival', c.festival], ['Troféus nas etapas', c.stagesTotal]] as const).map(([label, m]) => (
                    <div key={label} className="rounded-lg bg-gray-50 px-1 py-2 dark:bg-gray-800/60">
                      <dt className="text-[9px] uppercase tracking-wide text-gray-400">{label}</dt>
                      <dd className="mt-0.5 text-sm font-bold tabular-nums text-gray-800 dark:text-gray-100">{count(m) ? medalText(m) : '–'}</dd>
                    </div>
                  ))}
                </dl>
                <div className="mt-2 flex justify-end">
                  <ToggleButton open={isOpen} onClick={() => toggle(c.key)} controls={`cidade-m-${c.key}`} players={c.players.length} />
                </div>
              </div>
              <Collapse open={isOpen} id={`cidade-m-${c.key}`}>
                <div className="border-t border-gray-200 dark:border-gray-800"><PlayerList row={c} provisional={provisional} stageLabels={stageLabels} /></div>
              </Collapse>
            </div>
          );
        })}
      </div>

      <div className="mt-3 hidden overflow-x-auto rounded-xl border border-gray-200 md:block dark:border-gray-800">
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b border-gray-200 bg-gray-50 text-left text-xs text-gray-500 dark:border-gray-800 dark:bg-gray-900 dark:text-gray-400">
              <th className="px-3 py-2 font-semibold">#</th>
              <th className="px-3 py-2 font-semibold">Cidade</th>
              <th className="px-3 py-2 text-center font-semibold">Atletas</th>
              <th className="border-l border-gray-200 px-3 py-2 text-center font-semibold dark:border-gray-800" title="1º, 2º e 3º da classificação geral de cada categoria">Pódio no festival</th>
              <th className="border-l border-gray-200 px-3 py-2 text-center font-semibold dark:border-gray-800" title="1º, 2º e 3º de cada categoria, somando as etapas">Troféus nas etapas</th>
              <th className="px-2 py-2 text-center font-semibold">Total</th>
              {stageLabels.map((s) => (
                <th key={s} className="px-2 py-2 text-center font-semibold" title={s}>{s.split(/\s+[–-]\s+/)[0]}</th>
              ))}
              <th className="px-3 py-2"><span className="sr-only">Enxadristas</span></th>
            </tr>
          </thead>
          <tbody>
            {rows.map((c, i) => {
              const isOpen = open.has(c.key);
              return (
                <Fragment key={c.key}>
                  <tr className={'border-b border-gray-100 dark:border-gray-800/60' + (isOpen ? ' bg-brand-50/60 dark:bg-brand-950/20' : '')}>
                    <td className="px-3 py-2 tabular-nums text-gray-500">{i + 1}</td>
                    <td className="px-3 py-2 font-medium text-gray-800 dark:text-gray-200">{c.label}</td>
                    <td className="px-3 py-2 text-center tabular-nums">{c.athletes}</td>
                    <td className="whitespace-nowrap border-l border-gray-100 px-3 py-2 text-center font-semibold tabular-nums dark:border-gray-800">{count(c.festival) ? medalText(c.festival) : '–'}</td>
                    <td className="whitespace-nowrap border-l border-gray-100 px-3 py-2 text-center tabular-nums dark:border-gray-800">{count(c.stagesTotal) ? medalText(c.stagesTotal) : '–'}</td>
                    <td className="px-2 py-2 text-center tabular-nums">{count(c.stagesTotal) || '–'}</td>
                    {c.byStage.map((m, k) => (
                      <td key={k} className="px-2 py-2 text-center text-xs tabular-nums text-gray-500 dark:text-gray-400">
                        {count(m) ? `${m.gold}·${m.silver}·${m.bronze}` : '–'}
                      </td>
                    ))}
                    <td className="whitespace-nowrap px-2 py-1 text-right">
                      <ToggleButton open={isOpen} onClick={() => toggle(c.key)} controls={`cidade-d-${c.key}`} players={c.players.length} />
                    </td>
                  </tr>
                  <tr className={isOpen ? 'border-b border-gray-200 dark:border-gray-800' : ''}>
                    <td colSpan={7 + stageLabels.length} className="p-0">
                      <Collapse open={isOpen} id={`cidade-d-${c.key}`}>
                        <div className="bg-gray-50/60 px-2 py-1 dark:bg-gray-900/60"><PlayerList row={c} provisional={provisional} stageLabels={stageLabels} /></div>
                      </Collapse>
                    </td>
                  </tr>
                </Fragment>
              );
            })}
          </tbody>
        </table>
      </div>
    </>
  );
}
