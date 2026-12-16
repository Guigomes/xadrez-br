'use client';

import { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { Link } from '@/i18n/navigation';
import { createClient } from '@/lib/supabase/client';
import { invalidateTournamentPlayerLists, tournamentKeys, useAddTournamentPlayer } from '@/lib/hooks/use-tournament';
import { useSyncCbxRating } from '@/lib/hooks/use-player';
import { useMyStudentsForTournament } from '@/lib/hooks/use-teacher';
import { deriveCategory, type CategoryCandidate } from '@/lib/utils/classification-match';
import {
  OUTCOME_LABEL, SITUATION_LABEL, filterStudentsByGroup, studentGroupNames, studentKey,
  type BatchRegistrationResult, type TournamentStudent,
} from '@/lib/teacher/batch-registration';
import { Modal } from '@/components/ui/modal';
import { Select } from '@/components/ui/select';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import type { PairingGroup, TournamentCategory } from '@/types/database';

/**
 * "Dos meus alunos" na aba Inscrições (perfil de professor, etapa 5): o organizador que também é
 * professor inclui alunos direto como participantes, com classificação e grupo de
 * emparceiramento derivados como no "Inscrever participante". Ficha sem cadastro global ganha
 * o cadastro nesse momento (ensure_student_player).
 */
export function StudentsEnrollModal({
  tournamentId, groups, categories, hasClassifications, tournamentStartYear, requireCbxId = false, onClose,
}: {
  tournamentId: string;
  groups: PairingGroup[] | undefined;
  categories: TournamentCategory[] | undefined;
  hasClassifications: boolean;
  tournamentStartYear: number | null;
  requireCbxId?: boolean;
  onClose: () => void;
}) {
  const qc = useQueryClient();
  const { data, isLoading, error: loadError } = useMyStudentsForTournament(tournamentId);
  const addPlayer = useAddTournamentPlayer(tournamentId, { refetchOnSettled: false });
  const syncCbxRating = useSyncCbxRating(tournamentId, { refetchOnSuccess: false });
  const [group, setGroup] = useState('');
  const [selected, setSelected] = useState<Record<string, string>>({});
  const [progress, setProgress] = useState<{ processed: number; total: number } | null>(null);
  const busy = progress !== null;
  const [error, setError] = useState('');
  const [results, setResults] = useState<BatchRegistrationResult[] | null>(null);

  const students = data?.students ?? [];
  const visible = filterStudentsByGroup(students, group);
  const groupNames = studentGroupNames(students);
  const showCategories = hasClassifications && (categories?.length ?? 0) > 0;
  const blockedReason = (s: TournamentStudent) =>
    s.situation === 'participant' ? SITUATION_LABEL.participant
      : requireCbxId && !s.cbx_id ? 'Sem ID CBX (obrigatório)'
      : null;
  const available = visible.filter((s) => !blockedReason(s));
  const allMarked = available.length > 0 && available.every((s) => studentKey(s) in selected);
  const chosen = students.filter((s) => studentKey(s) in selected);

  const candidates: CategoryCandidate[] = (categories ?? []).map((c) => ({
    id: c.id, sortOrder: c.sort_order, sex: c.sex,
    minAge: c.min_age, maxAge: c.max_age, minRating: c.min_rating, maxRating: c.max_rating,
  }));
  const derivedCategory = (s: TournamentStudent) => candidates.length
    ? deriveCategory(candidates, { sex: (s.sex || null) as 'm' | 'w' | null, birthYear: s.birth_year, ratingStd: null }, tournamentStartYear)?.id ?? ''
    : '';
  // Mesma regra do "Inscrever participante": o grupo vem da classificação; sem ela, o grupo único.
  function resolveGroupId(categoryId: string): string | undefined {
    const cat = categoryId ? categories?.find((c) => c.id === categoryId) : undefined;
    if (cat?.pairing_group_id) return cat.pairing_group_id;
    return groups?.length === 1 ? groups[0].id : undefined;
  }
  function toggle(s: TournamentStudent, on: boolean) {
    setSelected((prev) => {
      const next = { ...prev };
      if (on) next[studentKey(s)] = derivedCategory(s);
      else delete next[studentKey(s)];
      return next;
    });
  }

  async function submit() {
    if (busy) return;
    setError('');
    if (!chosen.length) { setError('Marque pelo menos um aluno.'); return; }
    const missingGroup = chosen.find((s) => !resolveGroupId(selected[studentKey(s)]));
    if (missingGroup) { setError(`Escolha a classificação de ${missingGroup.full_name} para definir o grupo de emparceiramento.`); return; }
    setProgress({ processed: 0, total: chosen.length });
    const supabase = createClient();
    const out: BatchRegistrationResult[] = [];
    const ratingUpdates: Promise<boolean>[] = [];
    // Um por vez: cada inclusão confere vagas e o limite do plano do organizador.
    for (const s of chosen) {
      const base = { account_player_id: s.account_player_id, player_id: s.player_id, full_name: s.full_name };
      try {
        let playerId = s.player_id;
        if (!playerId) {
          const { data: created, error: rpcError } = await supabase.rpc('ensure_student_player', { p_account_player_id: s.account_player_id! });
          if (rpcError || !created) throw new Error('Não foi possível criar o cadastro do aluno.');
          playerId = created;
        }
        const categoryId = selected[studentKey(s)] || undefined;
        await addPlayer.mutateAsync({
          player_id: playerId, category_id: categoryId, pairing_group_id: resolveGroupId(categoryId ?? ''),
          account_player_id: s.account_player_id ?? undefined,
        });
        if (s.cbx_id) {
          ratingUpdates.push(syncCbxRating.mutateAsync(playerId).then((rating) => !rating.fromCache, () => false));
        }
        out.push({ ...base, outcome: 'registered' });
      } catch (err) {
        const message = err instanceof Error ? err.message : '';
        out.push({
          ...base, outcome: 'error',
          message: message.includes('duplicate') || message.includes('23505') ? 'Já participa do torneio.' : message || 'Não foi possível incluir.',
        });
      }
      setProgress({ processed: out.length, total: chosen.length });
    }
    setResults(out);
    setSelected({});
    setProgress(null);
    const refreshLists = invalidateTournamentPlayerLists(qc, tournamentId);
    void qc.invalidateQueries({ queryKey: ['my-students-for-tournament'] });
    // Mostra o resultado sem esperar pela CBX. Só ratings novos justificam
    // uma atualização adicional da lista de participantes, não das inscrições.
    if (ratingUpdates.length > 0) {
      void Promise.all([refreshLists, Promise.all(ratingUpdates)]).then(([, changes]) => {
        if (changes.some(Boolean)) return qc.invalidateQueries({ queryKey: tournamentKeys.players(tournamentId) });
      });
    }
  }

  const close = () => { if (!busy) onClose(); };

  return (
    <Modal title="Inscrever dos meus alunos" onClose={close}>
      <div className="space-y-4">
        {results ? (
          <>
            <ul className="divide-y divide-gray-100 dark:divide-gray-800">
              {results.map((r, i) => (
                <li key={i} className="flex items-center justify-between gap-3 py-2 text-sm">
                  <span className="min-w-0">
                    <span className="font-medium text-gray-900 dark:text-gray-100">{r.full_name}</span>
                    {r.message && <span className="block text-xs text-gray-500 dark:text-gray-400">{r.message}</span>}
                  </span>
                  <Badge className={r.outcome === 'registered'
                    ? 'bg-green-100 text-green-700 dark:bg-green-900/30 dark:text-green-300'
                    : 'bg-red-100 text-red-700 dark:bg-red-900/30 dark:text-red-300'}>
                    {r.outcome === 'registered' ? 'Incluído' : OUTCOME_LABEL[r.outcome]}
                  </Badge>
                </li>
              ))}
            </ul>
            <div className="flex gap-2">
              <Button type="button" variant="secondary" onClick={() => setResults(null)}>Incluir mais</Button>
              <Button type="button" onClick={onClose}>Concluir</Button>
            </div>
          </>
        ) : isLoading ? (
          <p className="text-sm text-gray-500 dark:text-gray-400">Carregando seus alunos…</p>
        ) : loadError ? (
          <p className="text-sm text-red-600 dark:text-red-400">Não foi possível carregar seus alunos.</p>
        ) : data?.planRequired ? (
          <p className="text-sm text-gray-600 dark:text-gray-400">
            Incluir alunos em lote é do plano Professor.{' '}
            <Link href="/planos" className="font-medium text-brand-600 hover:underline dark:text-brand-400">Conhecer o plano</Link>
          </p>
        ) : !students.length ? (
          <p className="text-sm text-gray-600 dark:text-gray-400">
            Você ainda não tem alunos. Cadastre-os na <Link href="/grupos" className="font-medium text-brand-600 hover:underline dark:text-brand-400">Área do professor</Link>.
          </p>
        ) : (
          <>
            <p className="text-sm text-gray-600 dark:text-gray-400">Os alunos marcados entram direto como participantes, sem passar pelas inscrições pendentes.</p>
            <div className="flex flex-wrap items-end gap-3">
              {groupNames.length > 0 && (
                <div className="min-w-[12rem] flex-1">
                  <Select label="Grupo" value={group} disabled={busy} onChange={(e) => setGroup(e.target.value)}>
                    <option value="">Todos os alunos</option>
                    {groupNames.map((g) => <option key={g} value={g}>{g}</option>)}
                    {students.some((s) => !s.group_names?.length) && <option value="__none">Sem grupo</option>}
                  </Select>
                </div>
              )}
              <Button type="button" variant="secondary" disabled={busy || !available.length}
                onClick={() => available.forEach((s) => toggle(s, !allMarked))}>
                {allMarked ? 'Desmarcar todos' : group ? 'Marcar todos do grupo' : 'Marcar todos'}
              </Button>
            </div>
            <ul className="max-h-[50vh] divide-y divide-gray-100 overflow-y-auto dark:divide-gray-800">
              {visible.map((s) => {
                const key = studentKey(s);
                const blocked = blockedReason(s);
                const marked = key in selected;
                return (
                  <li key={key} className="py-2">
                    <label className="flex items-start gap-3">
                      <input type="checkbox" className="mt-1 h-4 w-4" disabled={!!blocked || busy} checked={marked}
                        onChange={(e) => toggle(s, e.target.checked)} />
                      <span className="min-w-0 flex-1">
                        <span className="block text-sm font-medium text-gray-900 dark:text-gray-100">{s.full_name}</span>
                        <span className="block text-xs text-gray-500 dark:text-gray-400">
                          {[s.birth_year, ...(s.group_names ?? [])].filter(Boolean).join(' · ')}
                          {s.situation && s.situation !== 'participant' && ` · ${SITUATION_LABEL[s.situation]}`}
                        </span>
                      </span>
                      {blocked && <Badge className="bg-gray-100 text-gray-600 dark:bg-gray-800 dark:text-gray-300">{blocked}</Badge>}
                    </label>
                    {marked && showCategories && (
                      <div className="mt-2 pl-7">
                        <Select aria-label={`Classificação de ${s.full_name}`} value={selected[key]} disabled={busy}
                          onChange={(e) => setSelected((prev) => ({ ...prev, [key]: e.target.value }))}>
                          <option value="">Absoluto (sem faixa)</option>
                          {categories!.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                        </Select>
                      </div>
                    )}
                  </li>
                );
              })}
            </ul>
            {error && <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-xs text-red-600 dark:bg-red-950/30 dark:text-red-400">{error}</p>}
            <p role="status" className="empty:hidden text-sm font-medium text-gray-600 dark:text-gray-300">
              {progress ? `${progress.processed} de ${progress.total} alunos processados.` : null}
            </p>
            <div className="flex gap-2">
              <Button type="button" loading={busy} disabled={!chosen.length} onClick={submit}>
                {chosen.length ? `Incluir ${chosen.length} aluno${chosen.length > 1 ? 's' : ''}` : 'Incluir alunos'}
              </Button>
              <Button type="button" variant="secondary" disabled={busy} onClick={close}>Cancelar</Button>
            </div>
          </>
        )}
      </div>
    </Modal>
  );
}
