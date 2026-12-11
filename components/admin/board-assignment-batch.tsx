'use client';

// Atribuição de mesas em lote, na aba Árbitros. Antes só dava para escolher o
// árbitro mesa a mesa, na tela de resultados, com a rodada já publicada (24
// seletores num torneio de 6 categorias com 4 mesas). A atribuição é por grupo
// e número da mesa (board_arbiters) e vale para todas as rodadas, então pode
// ficar pronta antes da rodada 1. Grava com a mesma RPC da tela de resultados
// (assign_board_arbiter), mesa a mesa.
import { useMemo, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { createClient } from '@/lib/supabase/client';
import { useGroups } from '@/lib/hooks/use-native-rounds';
import type { StaffRow } from '@/lib/hooks/use-staff';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { compareGroupNames } from '@/lib/utils/chess';
import { parseBoardRanges } from '@/lib/utils/board-ranges';

interface Arbiter { userId: string; name: string }
interface Assignment { pairing_group_id: string; board_number: number; user_id: string }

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
  tournamentId, ownerId, currentUserId, staff,
}: {
  tournamentId: string;
  ownerId: string;
  currentUserId?: string;
  staff: StaffRow[];
}) {
  const qc = useQueryClient();
  const { data: groupsRaw } = useGroups(tournamentId);
  const groups = useMemo(
    () => [...(groupsRaw ?? [])].sort((a, b) => compareGroupNames(a.name, b.name)),
    [groupsRaw],
  );

  // Mesas por grupo = metade dos enxadristas ativos (o bye não ocupa mesa).
  const { data: playersByGroup } = useQuery({
    queryKey: ['tournament-players-by-group', tournamentId],
    enabled: !!tournamentId,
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
    enabled: !!tournamentId,
    queryFn: async (): Promise<Assignment[]> => {
      const { data, error } = await createClient()
        .from('board_arbiters').select('pairing_group_id, board_number, user_id')
        .eq('tournament_id', tournamentId);
      if (error) throw error;
      return data ?? [];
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
  // Categorias escolhidas por árbitro; vazio = todas.
  const [groupPick, setGroupPick] = useState<Record<string, string[]>>({});
  const [progress, setProgress] = useState<string>('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [confirmClear, setConfirmClear] = useState(false);

  const boardsOf = (groupId: string) => Math.floor((playersByGroup?.get(groupId) ?? 0) / 2);
  const maxBoards = Math.max(0, ...groups.map((g) => boardsOf(g.id)));

  const parsed = arbiters.map((a) => ({ arbiter: a, ...parseBoardRanges(ranges[a.userId] ?? '') }));
  const parseErrors = parsed.filter((p) => p.error);

  // Plano: o que os campos pedem. Conflito = duas pessoas na mesma mesa.
  const plan = new Map<string, string>();
  const conflicts = new Set<string>();
  {
    for (const { arbiter, boards, error: parseError } of parsed) {
      if (parseError) continue;
      const picked = groupPick[arbiter.userId] ?? [];
      for (const g of groups) {
        if (picked.length > 0 && !picked.includes(g.id)) continue;
        for (const b of boards) {
          if (b > boardsOf(g.id)) continue;
          const k = key(g.id, b);
          if (plan.has(k) && plan.get(k) !== arbiter.userId) conflicts.add(k);
          plan.set(k, arbiter.userId);
        }
      }
    }
  }

  const current = useMemo(
    () => new Map((existing ?? []).map((e) => [key(e.pairing_group_id, e.board_number), e.user_id])),
    [existing],
  );
  const changes = [...plan].filter(([k, userId]) => current.get(k) !== userId);
  const colorOf = (userId: string) => COLORS[Math.max(0, arbiters.findIndex((a) => a.userId === userId)) % COLORS.length];
  // Iniciais da primeira e da última palavra com letra ("Maria da Silva" = MS, "Árbitro B" = ÁB).
  // Se duas pessoas ainda empatarem, ganham número (MS1, MS2).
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

  async function apply() {
    setBusy(true);
    setError('');
    const supabase = createClient();
    try {
      let n = 0;
      for (const [k, userId] of changes) {
        const [groupId, board] = k.split(':');
        setProgress(`Gravando ${++n} de ${changes.length}…`);
        const { error: rpcError } = await supabase.rpc('assign_board_arbiter', {
          p_group_id: groupId, p_board_number: Number(board), p_user_id: userId,
        });
        if (rpcError) throw rpcError;
      }
      setProgress(`${changes.length} ${changes.length === 1 ? 'mesa atribuída' : 'mesas atribuídas'}.`);
      setRanges({});
      setGroupPick({});
    } catch (e) {
      setError(`Parou no meio: ${e instanceof Error ? e.message : 'erro ao gravar'}. As mesas já gravadas ficaram.`);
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
    const supabase = createClient();
    try {
      let n = 0;
      for (const e of existing ?? []) {
        setProgress(`Liberando ${++n} de ${existing!.length}…`);
        const { error: rpcError } = await supabase.rpc('unassign_board_arbiter', {
          p_group_id: e.pairing_group_id, p_board_number: e.board_number,
        });
        if (rpcError) throw rpcError;
      }
      setProgress('Todas as mesas estão livres.');
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Erro ao liberar mesas');
      setProgress('');
    } finally {
      setBusy(false);
      qc.invalidateQueries({ queryKey: ['board-arbiters'] });
    }
  }

  if (groups.length === 0) return null;

  return (
    <section className="card mb-6 space-y-4 p-4" aria-labelledby="mesas-por-arbitro">
      <div>
        <h2 id="mesas-por-arbitro" className="text-sm font-semibold text-gray-900 dark:text-gray-100">Mesas por árbitro</h2>
        <p className="mt-1 text-xs text-gray-500 dark:text-gray-400">
          Digite as mesas de cada árbitro (ex.: <code>1-2</code> ou <code>1, 3, 5-8</code>). Vale para todas as
          rodadas e pode ser feito antes da rodada 1, depois de encerrar as inscrições. Mesa atribuída só pode ser lançada pelo árbitro dela ou por um
          organizador. Quem não estiver aqui continua podendo lançar mesas livres.
        </p>
      </div>

      <div className="space-y-3">
        {parsed.map(({ arbiter, error: parseError }) => {
          const picked = groupPick[arbiter.userId] ?? [];
          return (
            <div key={arbiter.userId} className="rounded-lg border border-gray-200 p-3 dark:border-gray-800">
              <div className="grid gap-2 sm:grid-cols-[1fr_10rem] sm:items-center">
                <p className="flex items-center gap-2 text-sm font-medium text-gray-900 dark:text-gray-100">
                  <span className={`inline-flex h-6 min-w-6 items-center justify-center rounded px-1 text-xs font-bold ${colorOf(arbiter.userId)}`}>
                    {initials(arbiter.userId)}
                  </span>
                  {arbiter.name}
                </p>
                <Input
                  aria-label={`Mesas de ${arbiter.name}`}
                  placeholder="Mesas, ex.: 1-2"
                  inputMode="numeric"
                  value={ranges[arbiter.userId] ?? ''}
                  onChange={(e) => setRanges((r) => ({ ...r, [arbiter.userId]: e.target.value }))}
                />
              </div>
              {parseError && <p className="mt-1 text-xs text-red-600 dark:text-red-400">{parseError}</p>}
              {groups.length > 1 && (ranges[arbiter.userId] ?? '').trim() && (
                <div role="group" aria-label={`Categorias de ${arbiter.name}`} className="mt-2 flex flex-wrap gap-1.5">
                  <button
                    type="button"
                    aria-pressed={picked.length === 0}
                    onClick={() => setGroupPick((p) => ({ ...p, [arbiter.userId]: [] }))}
                    className={`min-h-8 rounded-full border px-3 text-xs ${picked.length === 0
                      ? 'border-brand-600 bg-brand-600 text-white'
                      : 'border-gray-300 text-gray-600 dark:border-gray-700 dark:text-gray-300'}`}
                  >
                    Todas as categorias
                  </button>
                  {groups.map((g) => {
                    const on = picked.includes(g.id);
                    return (
                      <button
                        key={g.id}
                        type="button"
                        aria-pressed={on}
                        onClick={() => setGroupPick((p) => {
                          const list = p[arbiter.userId] ?? [];
                          return { ...p, [arbiter.userId]: on ? list.filter((id) => id !== g.id) : [...list, g.id] };
                        })}
                        className={`min-h-8 rounded-full border px-3 text-xs ${on
                          ? 'border-brand-600 bg-brand-50 text-brand-700 dark:bg-brand-950/50 dark:text-brand-300'
                          : 'border-gray-300 text-gray-600 dark:border-gray-700 dark:text-gray-300'}`}
                      >
                        {g.name}
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          );
        })}
      </div>

      {maxBoards > 0 ? (
        <div className="overflow-x-auto">
          <table className="w-full text-center text-xs" aria-label="Mesas por categoria">
            <thead>
              <tr className="text-gray-500 dark:text-gray-400">
                <th className="px-2 py-1 text-left font-medium">Categoria</th>
                {Array.from({ length: maxBoards }, (_, i) => (
                  <th key={i} className="px-1 py-1 font-medium tabular-nums">{i + 1}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {groups.map((g) => (
                <tr key={g.id} className="border-t border-gray-100 dark:border-gray-800">
                  <td className="whitespace-nowrap px-2 py-1.5 text-left font-medium text-gray-700 dark:text-gray-300">{g.name}</td>
                  {Array.from({ length: maxBoards }, (_, i) => {
                    const board = i + 1;
                    if (board > boardsOf(g.id)) return <td key={board} />;
                    const k = key(g.id, board);
                    const who = plan.get(k) ?? current.get(k);
                    const changed = plan.has(k) && current.get(k) !== plan.get(k);
                    return (
                      <td key={board} className="px-0.5 py-1">
                        <span
                          title={who ? arbiters.find((a) => a.userId === who)?.name : 'Livre'}
                          className={`inline-flex h-7 min-w-7 items-center justify-center rounded px-1 font-bold ${
                            conflicts.has(k) ? 'bg-red-100 text-red-700 ring-2 ring-red-500 dark:bg-red-950/50 dark:text-red-300'
                              : who ? colorOf(who) : 'bg-gray-100 text-gray-400 dark:bg-gray-800 dark:text-gray-500'
                          } ${changed ? 'ring-2 ring-brand-500' : ''}`}
                        >
                          {who ? initials(who) : '·'}
                        </span>
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
          <p className="mt-1 text-xs text-gray-500 dark:text-gray-400">
            Mesas calculadas pelos inscritos de cada categoria (8 enxadristas = 4 mesas). Contorno verde = vai mudar.
          </p>
        </div>
      ) : (
        <p className="text-xs text-gray-500 dark:text-gray-400">As mesas aparecem aqui quando as categorias tiverem inscritos.</p>
      )}

      {conflicts.size > 0 && (
        <p className="text-xs text-red-600 dark:text-red-400">
          Duas pessoas na mesma mesa (em vermelho). Ajuste as faixas: vale a última da lista.
        </p>
      )}
      {error && <p role="alert" className="text-xs text-red-600 dark:text-red-400">{error}</p>}
      {progress && <p aria-live="polite" className="text-xs text-green-700 dark:text-green-400">{progress}</p>}

      <div className="flex flex-wrap gap-2">
        <Button
          type="button"
          onClick={apply}
          loading={busy}
          disabled={busy || changes.length === 0 || parseErrors.length > 0 || conflicts.size > 0}
        >
          {changes.length > 0 ? `Atribuir ${changes.length} ${changes.length === 1 ? 'mesa' : 'mesas'}` : 'Atribuir mesas'}
        </Button>
        {(existing?.length ?? 0) > 0 && (
          confirmClear ? (
            <>
              <Button type="button" variant="danger" onClick={clearAll} disabled={busy}>
                Liberar as {existing!.length} mesas
              </Button>
              <Button type="button" variant="ghost" onClick={() => setConfirmClear(false)}>Cancelar</Button>
            </>
          ) : (
            <Button type="button" variant="ghost" onClick={() => setConfirmClear(true)} disabled={busy}>
              Liberar todas
            </Button>
          )
        )}
      </div>
    </section>
  );
}
