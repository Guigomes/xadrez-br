'use client';

// Cartão de uma mesa no lançamento de resultados. Usado pela tela de resultados
// de uma rodada (um grupo) e pela visão de arbitragem da aba Rodadas.
import { useEffect, useRef, useState } from 'react';
import { Badge } from '@/components/ui/badge';
import { winnerSide } from '@/lib/utils/chess';
import { boardLabel } from '@/lib/utils/board-numbering';
import { WhitePawn, BlackPawn } from '@/components/tournament/piece-icons';
import { PlayerScoreSummary } from '@/components/tournament/player-score-summary';
import type { EnteredResult, ResultSubmission } from '@/lib/utils/round-results';
import type { StaffRow } from '@/lib/hooks/use-staff';
import type { RoundPairingRow } from '@/types/database';

export const RESULT_MAIN: { value: EnteredResult; label: string; score: string; side?: 'white' | 'black' }[] = [
  { value: '1-0', label: 'Brancas', score: '1 – 0', side: 'white' },
  { value: '1/2-1/2', label: 'Empate', score: '½ – ½' },
  { value: '0-1', label: 'Pretas', score: '0 – 1', side: 'black' },
];
export const RESULT_WO: { value: EnteredResult; label: string }[] = [
  { value: 'forfeit_black', label: 'WO pretas' },
  { value: 'forfeit_white', label: 'WO brancas' },
  { value: 'double_forfeit', label: 'WO duplo' },
  { value: '*', label: 'Limpar' },
];
const MAIN = RESULT_MAIN;
const WO = RESULT_WO;

/**
 * Lançamento por mesa com trava contra toque duplo, erro por mesa e rolagem
 * até a próxima mesa pendente (só no primeiro lançamento; correção fica onde está).
 */
export function useBoardResultSubmit(
  games: RoundPairingRow[],
  save: (submission: ResultSubmission) => Promise<unknown>,
) {
  const submitting = useRef(new Set<string>());
  const boardRefs = useRef<Record<string, HTMLDivElement | null>>({});
  const [boardErrors, setBoardErrors] = useState<Record<string, string>>({});

  async function submit(p: RoundPairingRow, result: EnteredResult, shouldScroll?: () => boolean) {
    if (submitting.current.has(p.pairing_id) || p.result === result) return false;
    submitting.current.add(p.pairing_id);
    const wasPending = p.result === '*';
    setBoardErrors((previous) => ({ ...previous, [p.pairing_id]: '' }));
    try {
      await save({ pairingId: p.pairing_id, result });
      if (wasPending && shouldScroll?.() !== false) {
        const next = games.find((g) => g.result === '*' && g.pairing_id !== p.pairing_id && !submitting.current.has(g.pairing_id));
        if (next) boardRefs.current[next.pairing_id]?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      }
      return true;
    } catch (e) {
      const message = e && typeof e === 'object' && 'message' in e ? String(e.message) : 'Erro ao lançar resultado';
      setBoardErrors((previous) => ({ ...previous, [p.pairing_id]: `Não foi possível salvar. O resultado anterior foi restaurado. ${message}` }));
      if (shouldScroll?.() !== false) boardRefs.current[p.pairing_id]?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      return false;
    } finally {
      submitting.current.delete(p.pairing_id);
    }
  }

  return { submit, submitting, boardRefs, boardErrors };
}

/**
 * Enquanto houver resultado salvando, fechar a aba ou recarregar pergunta antes: sair no
 * meio descarta o envio e a mesa volta a ficar sem resultado.
 */
export function useWarnWhileSaving(saving: boolean) {
  useEffect(() => {
    if (!saving) return;
    const warn = (event: BeforeUnloadEvent) => { event.preventDefault(); };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [saving]);
}

export interface ResultBoardCardProps {
  pairing: RoundPairingRow;
  boardGroupName?: string | null;
  roundLabel?: string;
  saving: boolean;
  /** Encerramento da rodada em andamento: trava os botões. */
  busy: boolean;
  canEnter: boolean;
  locked: boolean;
  assignedTo?: string;
  isMine: boolean;
  isOrganizer: boolean;
  /** Membro da equipe: pode assumir mesa livre. */
  canAssignSelf: boolean;
  selfUserId?: string;
  staff?: StaffRow[];
  staffName: (userId: string) => string;
  assignBusy: boolean;
  onSubmit: (result: EnteredResult) => void;
  onAssign: (userId: string) => void;
  onUnassign: () => void;
  error?: string;
  cardRef?: (el: HTMLDivElement | null) => void;
}

export function ResultBoardCard({
  pairing: p, boardGroupName, roundLabel, saving, busy, canEnter, locked, assignedTo, isMine, isOrganizer, canAssignSelf,
  selfUserId, staff, staffName, assignBusy, onSubmit, onAssign, onUnassign, error, cardRef,
}: ResultBoardCardProps) {
  const pending = p.result === '*';
  const boardNumber = p.board_number;
  const label = boardLabel(boardNumber, boardGroupName);
  const spokenLabel = label.replace(/^Mesa/, 'mesa');
  return (
    <div
      ref={cardRef}
      data-board={boardNumber ?? undefined}
      className={`card p-4 shadow-md shadow-gray-900/10 dark:shadow-black/30 ${pending
        ? 'border-gray-300 dark:border-gray-700'
        : 'border-l-4 border-green-500 dark:border-green-600'}`}
    >
      <div className="flex items-center justify-between mb-3 gap-2 flex-wrap">
        <div>
          <h2 className="break-words text-base font-semibold tabular-nums text-gray-700 dark:text-gray-300">{label}</h2>
          {roundLabel && <p className="text-xs font-medium text-gray-500 dark:text-gray-400">{roundLabel}</p>}
        </div>
        {saving && <span role="status" className="text-xs text-gray-500 dark:text-gray-400">Salvando…</span>}
        <span className="flex items-center gap-1.5">
          {assignedTo ? (
            <>
              <Badge className={isMine
                ? 'bg-brand-50 text-brand-700 dark:bg-brand-950/50 dark:text-brand-300'
                : 'bg-gray-100 text-gray-600 dark:bg-gray-800 dark:text-gray-400'}>
                ⚖️ {isMine ? 'Sua mesa' : staffName(assignedTo)}
              </Badge>
              {(isMine || isOrganizer) && boardNumber != null && (
                <button
                  onClick={() => onUnassign()}
                  disabled={assignBusy}
                  className="text-xs text-gray-400 hover:text-red-500"
                >
                  liberar
                </button>
              )}
            </>
          ) : boardNumber != null && canAssignSelf ? (
            <button
              onClick={() => onAssign(selfUserId!)}
              disabled={assignBusy || !selfUserId}
              className="text-xs font-medium text-brand-600 dark:text-brand-400 hover:underline"
            >
              Assumir mesa
            </button>
          ) : null}
          {isOrganizer && boardNumber != null && (staff?.length ?? 0) > 0 && (
            <select
              className="rounded-md border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-950 px-1.5 py-0.5 text-xs"
              value=""
              onChange={(e) => {
                if (e.target.value) onAssign(e.target.value);
              }}
            >
              <option value="">atribuir…</option>
              {staff!.map((s) => (
                <option key={s.user_id} value={s.user_id}>{s.full_name || s.email}</option>
              ))}
            </select>
          )}
        </span>
      </div>
      {locked && pending && (
        <p className="mb-2 text-xs text-amber-600 dark:text-amber-400">
          Mesa atendida por {staffName(assignedTo!)} — só ele(a) ou um organizador lança o resultado.
        </p>
      )}
      <div className="mb-4 grid gap-3">
        <div data-result-player="white" className="flex min-w-0 items-start gap-2.5">
          <WhitePawn className="h-10 w-8 shrink-0" />
          <div className="min-w-0">
            <p className={`break-words text-lg leading-6 ${winnerSide(p.result, 'white') === 'winner' ? 'font-bold text-brand-700 dark:text-brand-300' : 'font-semibold text-gray-900 dark:text-gray-100'}`}>
              <span className="sr-only">Brancas: </span>{p.white_name}
              {winnerSide(p.result, 'white') === 'winner' && <span aria-label="Vencedor" className="ml-2 inline-block align-middle text-2xl leading-none">🏆</span>}
            </p>
            <PlayerScoreSummary rating={p.white_rating} score={p.white_score} className="text-sm text-gray-500 dark:text-gray-400" />
          </div>
        </div>
        <div data-result-player="black" className="flex min-w-0 items-start gap-2.5">
          <BlackPawn className="h-10 w-8 shrink-0" />
          <div className="min-w-0">
            <p className={`break-words text-lg leading-6 ${winnerSide(p.result, 'black') === 'winner' ? 'font-bold text-brand-700 dark:text-brand-300' : 'font-semibold text-gray-900 dark:text-gray-100'}`}>
              <span className="sr-only">Pretas: </span>{p.black_name}
              {winnerSide(p.result, 'black') === 'winner' && <span aria-label="Vencedor" className="ml-2 inline-block align-middle text-2xl leading-none">🏆</span>}
            </p>
            <PlayerScoreSummary rating={p.black_rating} score={p.black_score} className="text-sm text-gray-500 dark:text-gray-400" />
          </div>
        </div>
      </div>

      {/* Botões continuam visíveis e clicáveis mesmo com resultado
          já lançado — o resultado selecionado só fica destacado em
          verde. A partida pode ser corrigida a qualquer momento até
          a rodada encerrar (sem precisar de um link "corrigir" à
          parte pra reabrir os botões). */}
      {canEnter ? (
        <>
          <p className="mb-2 text-sm font-medium text-gray-600 dark:text-gray-300">Quem venceu?</p>
          <div role="group" aria-label={`Resultado da ${spokenLabel}`} className="grid grid-cols-3 gap-2">
            {MAIN.map((r) => {
              const active = p.result === r.value;
              return (
                <button
                  key={r.value}
                  type="button"
                  disabled={saving || busy}
                  aria-pressed={active}
                  onClick={() => onSubmit(r.value)}
                  className={`min-h-14 rounded-lg border px-1 py-2 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 disabled:cursor-wait disabled:opacity-60 ${
                    active
                      ? 'border-green-600 bg-green-600 text-white'
                      : 'border-gray-200 bg-white text-gray-700 hover:bg-gray-50 dark:border-gray-700 dark:bg-gray-950 dark:text-gray-300 dark:hover:bg-gray-800'
                  }`}
                >
                  <span className="flex items-center justify-center gap-1">
                    {r.side === 'white' && <WhitePawn className="h-5 w-4 shrink-0" />}
                    {r.side === 'black' && <BlackPawn className="h-5 w-4 shrink-0" />}
                    <span>{r.label}</span>
                  </span>
                  <span className="mt-0.5 block text-xs font-normal tabular-nums opacity-75">{r.score}</span>
                </button>
              );
            })}
          </div>
          <div role="group" aria-label={`WO e correções da ${spokenLabel}`} className="mt-1 grid grid-cols-4 gap-1">
            {WO.map((r) => {
              const active = r.value !== '*' && p.result === r.value;
              return (
                <button
                  key={r.value}
                  type="button"
                  disabled={saving || busy}
                  aria-pressed={active}
                  onClick={() => onSubmit(r.value)}
                  className={`min-h-11 rounded-md px-1 text-xs leading-tight transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 disabled:cursor-wait disabled:opacity-60 ${
                    active
                      ? 'bg-green-600 text-white'
                      : 'text-gray-500 hover:bg-gray-100 hover:text-gray-700 dark:text-gray-400 dark:hover:bg-gray-800 dark:hover:text-gray-200'
                  }`}
                >
                  {r.label}
                </button>
              );
            })}
          </div>
        </>
      ) : !pending ? (
        <p className="border-t border-gray-100 pt-3 text-center text-base font-medium text-gray-600 dark:border-gray-800 dark:text-gray-300">
          {p.result === 'forfeit_white' ? 'WO (0–1)'
            : p.result === 'forfeit_black' ? 'WO (1–0)'
            : p.result === 'double_forfeit' ? 'WO duplo'
            : p.result === '1/2-1/2' ? '½ – ½' : p.result}
        </p>
      ) : null}
      {error && (
        <p role="alert" className="mt-3 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-600 dark:bg-red-950/30 dark:text-red-400">
          {error}
        </p>
      )}
    </div>
  );
}
