'use client';

// Mesas da aba Arbitragem: numeração entre grupos e atribuição de mesas aos árbitros.
// A atribuição é por grupo e número da mesa (board_arbiters) e vale para todas as rodadas, então
// pode ficar pronta antes da rodada 1. A mesa gravada já é o número final (numeração por grupo ou
// contínua: migration 20261216210000). Dois jeitos de atribuir: faixas digitadas (só organizador) e
// pintar a grade, tocando ou arrastando sobre várias mesas. O árbitro (não organizador) só pega mesa
// livre para si e só solta a própria; o banco (assign/unassign_board_arbiter) garante isso.
import { useEffect, useMemo, useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { createClient } from '@/lib/supabase/client';
import { useGroups } from '@/lib/hooks/use-native-rounds';
import { tournamentKeys } from '@/lib/hooks/use-tournament';
import type { StaffRow } from '@/lib/hooks/use-staff';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { compareGroupNames } from '@/lib/utils/chess';
import { parseBoardRanges } from '@/lib/utils/board-ranges';
import {
  BOARD_NUMBERING_LABEL, boardSpanLabel, boardsForPlayers, computeBoardOffsets, overlappingGroups, rectCells,
  type BoardNumbering,
} from '@/lib/utils/board-numbering';
import type { Tournament } from '@/types/database';

interface Arbiter { userId: string; name: string }
interface Assignment { pairing_group_id: string; board_number: number; user_id: string }
type Brush = string | 'free';
type Drag = { r0: number; c0: number; r1: number; c1: number };

const COLORS = [
  'bg-sky-100 text-sky-800 dark:bg-sky-900/40 dark:text-sky-200',
  'bg-amber-100 text-amber-800 dark:bg-amber-900/40 dark:text-amber-200',
  'bg-violet-100 text-violet-800 dark:bg-violet-900/40 dark:text-violet-200',
  'bg-emerald-100 text-emerald-800 dark:bg-emerald-900/40 dark:text-emerald-200',
  'bg-rose-100 text-rose-800 dark:bg-rose-900/40 dark:text-rose-200',
  'bg-lime-100 text-lime-800 dark:bg-lime-900/40 dark:text-lime-200',
];
const key = (groupId: string, board: number) => `${groupId}:${board}`;

export function BoardAssignmentBatch({
  tournament, currentUserId, staff, isOrganizer, showAssignments,
}: {
  tournament: Tournament;
  currentUserId?: string;
  staff: StaffRow[];
  isOrganizer: boolean;
  showAssignments: boolean;
}) {
  const tournamentId = tournament.id;
  const ownerId = tournament.created_by;
  const qc = useQueryClient();
  const { data: groupsRaw } = useGroups(tournamentId);
  const groups = useMemo(
    () => [...(groupsRaw ?? [])].sort((a, b) => compareGroupNames(a.name, b.name)),
    [groupsRaw],
  );
  const showNumbering = isOrganizer && groups.length > 1;

  const { data: playersByGroup } = useQuery({
    queryKey: ['tournament-players-by-group', tournamentId],
    enabled: !!tournamentId && (showAssignments || showNumbering),
    queryFn: async () => {
      const { data, error } = await createClient()
        .from('tournament_players').select('pairing_group_id')
        .eq('tournament_id', tournamentId).eq('status', 'active');
      if (error) throw error;
      const counts = new Map<string, number>();
      for (const row of data ?? []) {
        if (row.pairing_group_id) counts.set(row.pairing_group_id, (counts.get(row.pairing_group_id) ?? 0) + 1);
      }
      return counts;
    },
  });
  const { data: existing } = useQuery({
    queryKey: ['board-arbiters', 'tournament', tournamentId, 'all'],
    enabled: !!tournamentId && showAssignments,
    queryFn: async (): Promise<Assignment[]> => {
      const { data, error } = await createClient()
        .from('board_arbiters').select('pairing_group_id, board_number, user_id')
        .eq('tournament_id', tournamentId);
      if (error) throw error;
      return data ?? [];
    },
  });
  const { data: hasRounds, isError: hasRoundsError } = useQuery({
    queryKey: ['tournament-has-rounds', tournamentId],
    enabled: !!tournamentId && showNumbering,
    queryFn: async () => {
      const { count, error } = await createClient()
        .from('rounds').select('id', { count: 'exact', head: true }).eq('tournament_id', tournamentId);
      if (error) throw error;
      return (count ?? 0) > 0;
    },
  });

  const arbiters: Arbiter[] = useMemo(() => {
    const list = staff
      .filter((s) => s.status === 'accepted')
      .map((s) => ({ userId: s.user_id, name: s.full_name || s.email || 'Árbitro' }));
    if (!list.some((a) => a.userId === ownerId)) {
      list.unshift({ userId: ownerId, name: ownerId === currentUserId ? 'Você (organizador)' : 'Organizador' });
    }
    return list;
  }, [staff, ownerId, currentUserId]);

  const [ranges, setRanges] = useState<Record<string, string>>({});
  const [painted, setPainted] = useState<Map<string, string | null>>(new Map());
  const [brush, setBrush] = useState<Brush>('');
  const [drag, setDrag] = useState<Drag | null>(null);
  const [progress, setProgress] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [confirmClear, setConfirmClear] = useState(false);
  const [mode, setMode] = useState<BoardNumbering | null>(null);
  const [savingMode, setSavingMode] = useState(false);
  const [numberingMessage, setNumberingMessage] = useState<{ error: boolean; text: string } | null>(null);

  const boardsOf = (groupId: string) => boardsForPlayers(playersByGroup?.get(groupId) ?? 0);
  const maxBoards = Math.max(0, ...groups.map((g) => boardsOf(g.id)));
  const savedMode = tournament.board_numbering ?? 'per_group';
  const chosenMode = hasRounds ? savedMode : mode ?? savedMode;
  const expectedOffsets = useMemo(
    () => computeBoardOffsets(groups.map((g) => ({ id: g.id, boards: boardsForPlayers(playersByGroup?.get(g.id) ?? 0) })), chosenMode),
    [groups, playersByGroup, chosenMode],
  );
  const numberingDirty = chosenMode !== savedMode || groups.some((g) => (expectedOffsets.get(g.id) ?? 0) !== g.board_offset);
  const overlaps = overlappingGroups(groups.map((g) => ({ id: g.id, name: g.name, boards: boardsOf(g.id), offset: g.board_offset })));

  const effectiveBrush: Brush = isOrganizer ? (brush || arbiters[0]?.userId || 'free') : (brush || currentUserId || 'free');
  const colorOf = (userId: string) => COLORS[Math.max(0, arbiters.findIndex((a) => a.userId === userId)) % COLORS.length];
  const nameOf = (userId: string) => arbiters.find((a) => a.userId === userId)?.name ?? 'Árbitro';
  const initialsById = useMemo(() => {
    const base = arbiters.map((a) => {
      const words = a.name.split(/\s+/).filter((w) => /^\p{L}/u.test(w));
      const picked = words.length > 1 ? [words[0], words[words.length - 1]] : words.slice(0, 1);
      return picked.map((w) => w[0].toUpperCase()).join('') || '?';
    });
    return new Map(arbiters.map((a, i) => {
      const same = base.filter((b) => b === base[i]).length;
      const order = base.slice(0, i + 1).filter((b) => b === base[i]).length;
      return [a.userId, same > 1 ? `${base[i]}${order}` : base[i]];
    }));
  }, [arbiters]);
  const initials = (userId: string) => initialsById.get(userId) ?? '?';

  const current = useMemo(
    () => new Map((existing ?? []).map((e) => [key(e.pairing_group_id, e.board_number), e.user_id])),
    [existing],
  );

  // Plano = faixas digitadas + o que foi pintado (pintado vale por último). null = liberar.
  const parsed = arbiters.map((a) => ({ arbiter: a, ...parseBoardRanges(ranges[a.userId] ?? '') }));
  const parseErrors = parsed.filter((p) => p.error);
  const plan = new Map<string, string | null>();
  const conflicts = new Set<string>();
  for (const { arbiter, boards, error: parseError } of parsed) {
    if (parseError) continue;
    for (const g of groups) {
      for (const b of boards) {
        if (b <= g.board_offset || b > g.board_offset + boardsOf(g.id)) continue;
        const k = key(g.id, b);
        if (plan.has(k) && plan.get(k) !== arbiter.userId) conflicts.add(k);
        plan.set(k, arbiter.userId);
      }
    }
  }
  for (const [k, who] of painted) plan.set(k, who);
  const changes = [...plan].filter(([k, who]) => (current.get(k) ?? null) !== who);

  // O que o pincel pode fazer em uma mesa: organizador, tudo; árbitro, só pegar mesa livre ou soltar a sua.
  function canPaint(k: string): boolean {
    if (isOrganizer) return true;
    const owner = current.get(k);
    if (effectiveBrush === 'free') return owner === currentUserId;
    return !owner || owner === currentUserId;
  }

  function paint(cells: Array<[number, number]>) {
    const target = effectiveBrush === 'free' ? null : effectiveBrush;
    const keys = cells.flatMap(([r, c]) => {
      const g = groups[r];
      if (!g || c >= boardsOf(g.id)) return [];
      const k = key(g.id, g.board_offset + c + 1);
      return canPaint(k) ? [k] : [];
    });
    if (!keys.length) return;
    setPainted((prev) => {
      const next = new Map(prev);
      const undo = keys.length === 1 && next.get(keys[0]) === target && next.has(keys[0]);
      for (const k of keys) {
        if (undo || (current.get(k) ?? null) === target) next.delete(k);
        else next.set(k, target);
      }
      return next;
    });
  }
  const paintRef = useRef(paint);
  paintRef.current = paint;
  const dragRef = useRef(drag);
  dragRef.current = drag;

  const dragging = drag !== null;
  useEffect(() => {
    if (!dragging) return;
    const move = (e: PointerEvent) => {
      const el = document.elementFromPoint(e.clientX, e.clientY)?.closest<HTMLElement>('[data-cell]');
      if (!el) return;
      const r = Number(el.dataset.r);
      const c = Number(el.dataset.c);
      setDrag((d) => (d && !(d.r1 === r && d.c1 === c) ? { ...d, r1: r, c1: c } : d));
    };
    const up = () => {
      const d = dragRef.current;
      setDrag(null);
      if (d) paintRef.current(rectCells(d.r0, d.c0, d.r1, d.c1));
    };
    const cancel = () => setDrag(null);
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', cancel);
    return () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      window.removeEventListener('pointercancel', cancel);
    };
  }, [dragging]);

  const inDrag = (r: number, c: number) => !!drag
    && r >= Math.min(drag.r0, drag.r1) && r <= Math.max(drag.r0, drag.r1)
    && c >= Math.min(drag.c0, drag.c1) && c <= Math.max(drag.c0, drag.c1);

  async function saveNumbering() {
    if (hasRounds !== false || !numberingDirty || savingMode) return;
    setSavingMode(true);
    setNumberingMessage(null);
    try {
      const { error: rpcError } = await createClient().rpc('set_board_numbering', {
        p_tournament_id: tournamentId, p_mode: chosenMode, p_group_order: groups.map((g) => g.id),
      });
      if (rpcError) throw new Error(rpcError.message.replace(/^BOARDS_LOCKED:\s*/, ''));
      setPainted(new Map());
      await Promise.all([
        qc.invalidateQueries({ queryKey: ['pairing-groups', tournamentId] }),
        qc.invalidateQueries({ queryKey: tournamentKeys.detail(tournament.slug) }),
        qc.invalidateQueries({ queryKey: ['board-arbiters'] }),
      ]);
      setMode(null);
      setNumberingMessage({ error: false, text: 'Numeração das mesas salva.' });
    } catch (e) {
      qc.invalidateQueries({ queryKey: ['tournament-has-rounds', tournamentId] });
      setNumberingMessage({ error: true, text: e instanceof Error ? e.message : 'Não foi possível salvar a numeração.' });
    } finally {
      setSavingMode(false);
    }
  }

  // Uma chamada só, em transação (set_board_arbiters): antes era uma ida ao servidor por mesa.
  async function sendBatch(items: Array<{ group_id: string; board: number; user_id: string | null }>) {
    const { data, error: rpcError } = await createClient().rpc('set_board_arbiters', {
      p_tournament_id: tournamentId, p_items: items,
    });
    if (rpcError) throw new Error(rpcError.message.replace(/^[A-Z_]+:\s*/, ''));
    return data ?? 0;
  }

  async function apply() {
    setBusy(true);
    setError('');
    setProgress('Gravando…');
    try {
      const done = await sendBatch(changes.map(([k, who]) => {
        const [groupId, board] = k.split(':');
        return { group_id: groupId, board: Number(board), user_id: who };
      }));
      setProgress(`${done} ${done === 1 ? 'mesa atualizada' : 'mesas atualizadas'}.`);
      setRanges({});
      setPainted(new Map());
    } catch (e) {
      setError(`Nada foi gravado: ${e instanceof Error ? e.message : 'erro ao gravar'}`);
      setProgress('');
    } finally {
      setBusy(false);
      qc.invalidateQueries({ queryKey: ['board-arbiters'] });
    }
  }

  async function clearAll() {
    setBusy(true);
    setError('');
    setConfirmClear(false);
    setProgress('Liberando…');
    try {
      await sendBatch((existing ?? []).map((e) => ({ group_id: e.pairing_group_id, board: e.board_number, user_id: null })));
      setProgress('Todas as mesas estão livres.');
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Erro ao liberar mesas');
      setProgress('');
    } finally {
      setBusy(false);
      qc.invalidateQueries({ queryKey: ['board-arbiters'] });
    }
  }

  if (groups.length === 0 || (!showNumbering && !showAssignments)) return null;

  const brushChips: Array<{ id: Brush; label: string; color?: string; initials?: string }> = isOrganizer
    ? [
      ...arbiters.map((a) => ({ id: a.userId, label: a.name, color: colorOf(a.userId), initials: initials(a.userId) })),
      { id: 'free', label: 'Liberar mesa' },
    ]
    : [
      { id: currentUserId ?? 'me', label: 'Pegar mesas livres', color: colorOf(currentUserId ?? ''), initials: initials(currentUserId ?? '') },
      { id: 'free', label: 'Soltar as minhas' },
    ];

  return (
    <div className="space-y-5">
      {showNumbering && (
        <section className="card account-area-card space-y-3 p-4 sm:p-5" aria-labelledby="numeracao-mesas">
          <div>
            <h3 id="numeracao-mesas" className="font-semibold text-gray-900 dark:text-gray-100">Numeração das mesas</h3>
            <p className="mt-1 text-sm text-gray-600 dark:text-gray-400">
              Vale em todo o sistema: rodadas, TV, resultados, avisos e atribuição aos árbitros.
            </p>
          </div>
          <fieldset className="space-y-2" disabled={hasRounds !== false || savingMode}>
            <legend className="sr-only">Como numerar as mesas</legend>
            {(['per_group', 'continuous'] as const).map((value) => (
              <label key={value} className="flex min-h-11 cursor-pointer items-start gap-2 rounded-lg border border-gray-200 p-3 text-sm dark:border-gray-800">
                <input
                  type="radio" name="board-numbering" className="mt-0.5" checked={chosenMode === value}
                  onChange={() => { setMode(value); setNumberingMessage(null); }}
                />
                <span>
                  <span className="block font-medium text-gray-900 dark:text-gray-100">{BOARD_NUMBERING_LABEL[value]}</span>
                  <span className="block text-gray-600 dark:text-gray-400">
                    {value === 'per_group'
                      ? 'Cada grupo tem as suas mesas 1, 2, 3… Cabe quando os grupos jogam em salas ou horários separados.'
                      : 'As mesas seguem de um grupo para o outro: o segundo grupo continua de onde o primeiro parou.'}
                  </span>
                </span>
              </label>
            ))}
          </fieldset>
          <ul className="grid gap-x-4 gap-y-0.5 text-xs text-gray-600 dark:text-gray-400 sm:grid-cols-2" aria-label="Mesas de cada grupo">
            {groups.map((g) => (
              <li key={g.id} className="break-words">
                <strong className="font-medium text-gray-800 dark:text-gray-200">{g.name}:</strong>{' '}
                {boardSpanLabel(hasRounds ? g.board_offset : expectedOffsets.get(g.id) ?? 0, boardsOf(g.id))}
              </li>
            ))}
          </ul>
          {hasRounds ? (
            <p className="area-notice">A numeração não muda depois de gerar a primeira rodada: os números já estão nas partidas.</p>
          ) : (
            <>
              {!numberingDirty && overlaps.length > 0 && (
                <p className="area-notice">Entraram participantes depois de salvar. Salve de novo para reorganizar as mesas de {overlaps.join(', ')}.</p>
              )}
              {hasRoundsError && <p role="alert" className="text-sm text-red-700 dark:text-red-400">Não foi possível verificar se já há rodadas. Recarregue a página para tentar de novo.</p>}
              {numberingDirty && <p className="text-xs text-amber-700 dark:text-amber-400">Mudanças ainda não salvas.{showAssignments && ' As mesas já atribuídas a árbitros acompanham a nova numeração.'}</p>}
              <Button type="button" className="min-h-11" loading={savingMode} disabled={hasRounds !== false || !numberingDirty || savingMode} onClick={saveNumbering}>
                Salvar numeração
              </Button>
            </>
          )}
          {numberingMessage && (
            <p role={numberingMessage.error ? 'alert' : 'status'} className={numberingMessage.error ? 'text-sm text-red-700 dark:text-red-400' : 'text-sm text-green-700 dark:text-green-400'}>
              {numberingMessage.text}
            </p>
          )}
        </section>
      )}

      {showAssignments && <section className="card account-area-card space-y-4 p-4 sm:p-5" aria-labelledby="mesas-por-arbitro">
        <div>
          <h3 id="mesas-por-arbitro" className="font-semibold text-gray-900 dark:text-gray-100">
            {isOrganizer ? 'Mesas por árbitro' : 'Escolha as suas mesas'}
          </h3>
          <p className="mt-1 text-sm text-gray-600 dark:text-gray-400">
            {isOrganizer
              ? 'Escolha um árbitro, toque nas mesas ou arraste sobre várias de uma vez e confirme. '
              : 'Toque nas mesas livres ou arraste sobre várias de uma vez e confirme. Você só solta as suas próprias mesas. '}
            Vale para todas as rodadas.
          </p>
          {/* Atribuir é opcional: deixa claro antes da grade quem pode lançar cada mesa. */}
          <div className="area-notice mt-3 text-sm">
            <p className="font-semibold">Atribuir mesas não é obrigatório.</p>
            <ul className="mt-1 list-disc space-y-0.5 pl-5">
              <li><strong>Mesa livre</strong> (sem árbitro): qualquer árbitro da equipe ou organizador lança o resultado.</li>
              <li><strong>Mesa com árbitro</strong>: só o árbitro dela ou um organizador lança o resultado.</li>
            </ul>
          </div>
        </div>

        <div role="radiogroup" aria-label="O que cada toque faz" className="flex flex-wrap gap-2">
          {brushChips.map((chip) => {
            const on = effectiveBrush === chip.id;
            return (
              <button
                key={chip.id} type="button" role="radio" aria-checked={on}
                onClick={() => setBrush(chip.id)}
                className={`inline-flex min-h-11 items-center gap-2 rounded-full border px-3 text-sm ${on
                  ? 'border-brand-600 bg-brand-50 font-semibold text-brand-700 dark:bg-brand-950/50 dark:text-brand-300'
                  : 'border-gray-300 text-gray-700 dark:border-gray-700 dark:text-gray-300'}`}
              >
                {chip.initials && (
                  <span className={`inline-flex h-6 min-w-6 items-center justify-center rounded px-1 text-xs font-bold ${chip.color}`}>{chip.initials}</span>
                )}
                <span className="break-words text-left">{chip.label}</span>
              </button>
            );
          })}
        </div>

        {maxBoards > 0 ? (
          <div className="overflow-x-auto">
            <table className="w-full select-none text-center text-xs" aria-label="Mesas por grupo">
              <thead>
                <tr className="text-gray-500 dark:text-gray-400">
                  <th className="px-2 py-1 text-left font-medium">Grupo</th>
                  {Array.from({ length: maxBoards }, (_, i) => (
                    <th key={i} className="px-1 py-1 font-medium tabular-nums">{i + 1}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {groups.map((g, r) => (
                  <tr key={g.id} className="border-t border-gray-100 dark:border-gray-800">
                    <td className="px-2 py-1.5 text-left font-medium text-gray-700 dark:text-gray-300">
                      <span className="break-words">{g.name}</span>
                      <span className="block text-[11px] font-normal text-gray-500 dark:text-gray-400">{boardSpanLabel(g.board_offset, boardsOf(g.id))}</span>
                    </td>
                    {Array.from({ length: maxBoards }, (_, c) => {
                      if (c >= boardsOf(g.id)) return <td key={c} />;
                      const number = g.board_offset + c + 1;
                      const k = key(g.id, number);
                      const who = plan.has(k) ? plan.get(k) : current.get(k);
                      const changed = plan.has(k) && (current.get(k) ?? null) !== plan.get(k);
                      const allowed = canPaint(k);
                      const preview = inDrag(r, c);
                      return (
                        <td key={c} className="px-0.5 py-0.5">
                          <button
                            type="button"
                            data-cell data-r={r} data-c={c}
                            disabled={busy}
                            aria-label={`Mesa ${number}, ${g.name}: ${who ? nameOf(who) : 'livre'}${changed ? ' (vai mudar)' : ''}`}
                            title={who ? `Mesa ${number}: ${nameOf(who)}` : `Mesa ${number}: livre`}
                            onPointerDown={(e) => {
                              if (e.button !== 0) return;
                              (e.target as Element).releasePointerCapture?.(e.pointerId);
                              setDrag({ r0: r, c0: c, r1: r, c1: c });
                            }}
                            onClick={(e) => { if (e.detail === 0) paint([[r, c]]); }}
                            style={{ touchAction: 'none' }}
                            className={`inline-flex h-9 min-w-9 items-center justify-center rounded px-1 font-bold tabular-nums ${
                              conflicts.has(k) ? 'bg-red-100 text-red-700 ring-2 ring-red-500 dark:bg-red-950/50 dark:text-red-300'
                                : who ? colorOf(who) : 'bg-gray-100 text-gray-500 dark:bg-gray-800 dark:text-gray-400'
                            } ${changed ? 'ring-2 ring-brand-500' : ''} ${preview ? 'outline outline-2 outline-brand-500' : ''} ${allowed ? 'cursor-pointer' : 'cursor-not-allowed opacity-60'}`}
                          >
                            {who ? initials(who) : number}
                          </button>
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
            <p className="mt-1 text-xs text-gray-500 dark:text-gray-400">
              Mesas calculadas pelos inscritos de cada grupo (8 enxadristas = 4 mesas). Contorno colorido = vai mudar.
              {!isOrganizer && ' Mesas esmaecidas são de outro árbitro.'}
            </p>
          </div>
        ) : (
          <p className="text-xs text-gray-500 dark:text-gray-400">As mesas aparecem aqui quando os grupos tiverem inscritos.</p>
        )}

        {isOrganizer && (
          <details className="text-sm">
            <summary className="min-h-11 cursor-pointer py-2 font-medium text-gray-700 dark:text-gray-300">Digitar as mesas de cada árbitro</summary>
            <p className="mb-2 text-xs text-gray-500 dark:text-gray-400">
              Use os números das mesas (ex.: <code>1-2</code> ou <code>1, 3, 5-8</code>). Ajuda quando um árbitro fica com muitas mesas seguidas.
            </p>
            <div className="space-y-2">
              {parsed.map(({ arbiter, error: parseError }) => (
                <div key={arbiter.userId} className="grid gap-2 sm:grid-cols-[1fr_10rem] sm:items-center">
                  <p className="flex items-center gap-2 text-sm font-medium text-gray-900 dark:text-gray-100">
                    <span className={`inline-flex h-6 min-w-6 items-center justify-center rounded px-1 text-xs font-bold ${colorOf(arbiter.userId)}`}>{initials(arbiter.userId)}</span>
                    <span className="break-words">{arbiter.name}</span>
                  </p>
                  <Input
                    aria-label={`Mesas de ${arbiter.name}`} placeholder="Mesas, ex.: 1-2" inputMode="numeric"
                    value={ranges[arbiter.userId] ?? ''}
                    onChange={(e) => setRanges((r) => ({ ...r, [arbiter.userId]: e.target.value }))}
                  />
                  {parseError && <p className="text-xs text-red-600 dark:text-red-400 sm:col-span-2">{parseError}</p>}
                </div>
              ))}
            </div>
          </details>
        )}

        {conflicts.size > 0 && (
          <p className="text-xs text-red-600 dark:text-red-400">Duas pessoas na mesma mesa (em vermelho). Ajuste as faixas: vale a última da lista.</p>
        )}
        {error && <p role="alert" className="text-xs text-red-600 dark:text-red-400">{error}</p>}
        {progress && <p aria-live="polite" className="text-xs text-green-700 dark:text-green-400">{progress}</p>}

        <div className="flex flex-wrap gap-2">
          <Button
            type="button" className="min-h-11" onClick={apply} loading={busy}
            disabled={busy || changes.length === 0 || parseErrors.length > 0 || conflicts.size > 0}
          >
            {changes.length > 0 ? `Confirmar ${changes.length} ${changes.length === 1 ? 'mesa' : 'mesas'}` : 'Confirmar mesas'}
          </Button>
          {(painted.size > 0 || Object.values(ranges).some((v) => v.trim())) && (
            <Button type="button" variant="ghost" className="min-h-11" onClick={() => { setPainted(new Map()); setRanges({}); }}>
              Desfazer seleção
            </Button>
          )}
          {isOrganizer && (existing?.length ?? 0) > 0 && (
            confirmClear ? (
              <>
                <Button type="button" variant="danger" className="min-h-11" onClick={clearAll} disabled={busy}>Liberar as {existing!.length} mesas</Button>
                <Button type="button" variant="ghost" className="min-h-11" onClick={() => setConfirmClear(false)}>Cancelar</Button>
              </>
            ) : (
              <Button type="button" variant="ghost" className="min-h-11" onClick={() => setConfirmClear(true)} disabled={busy}>Liberar todas</Button>
            )
          )}
        </div>
      </section>}
    </div>
  );
}
