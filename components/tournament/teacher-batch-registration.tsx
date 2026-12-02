'use client';

import { useState } from 'react';
import { Link, useRouter } from '@/i18n/navigation';
import { createClient } from '@/lib/supabase/client';
import { useMyStudentsForTournament } from '@/lib/hooks/use-teacher';
import { deriveCategory } from '@/lib/utils/classification-match';
import {
  OUTCOME_LABEL, SITUATION_LABEL, filterStudentsByGroup, studentGroupNames, studentKey,
  type BatchRegistrationResult, type TournamentStudent,
} from '@/lib/teacher/batch-registration';
import type { RegistrationClassification } from '@/components/tournament/registration-form';
import { Input } from '@/components/ui/input';
import { Select } from '@/components/ui/select';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';

const MAX_RECEIPT_BYTES = 5 * 1024 * 1024;
const RECEIPT_TYPES = ['image/jpeg', 'image/png', 'image/webp', 'application/pdf'];

const OUTCOME_CLASS: Record<BatchRegistrationResult['outcome'], string> = {
  registered: 'bg-green-100 text-green-700 dark:bg-green-900/30 dark:text-green-300',
  waitlisted: 'bg-amber-100 text-amber-700 dark:bg-amber-900/30 dark:text-amber-300',
  skipped: 'bg-gray-100 text-gray-700 dark:bg-gray-800 dark:text-gray-300',
  error: 'bg-red-100 text-red-700 dark:bg-red-900/30 dark:text-red-300',
};

interface Props {
  tournamentId: string;
  classifications: RegistrationClassification[];
  tournamentStartYear: number | null;
  requirePaymentReceipt: boolean;
  isFree: boolean;
  payOnline: boolean;
  requireCbxId: boolean;
  accountEmail: string | null;
  accountPhone: string | null;
}

/**
 * "Inscrever alunos" na página de inscrição (perfil de professor, etapa 5): o professor marca
 * um grupo inteiro ou nomes soltos e envia uma inscrição por aluno, com um comprovante para
 * cada um quando o torneio pede. Quem já participa ou já tem inscrição aparece marcado.
 */
export function TeacherBatchRegistration({
  tournamentId, classifications, tournamentStartYear, requirePaymentReceipt, isFree, payOnline,
  requireCbxId, accountEmail, accountPhone,
}: Props) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const { data, isLoading, error: loadError, refetch } = useMyStudentsForTournament(tournamentId, open);
  const [group, setGroup] = useState('');
  const [selected, setSelected] = useState<Record<string, { categoryId: string; receipt: File | null }>>({});
  const [email, setEmail] = useState(accountEmail ?? '');
  const [phone, setPhone] = useState(accountPhone ?? '');
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [results, setResults] = useState<BatchRegistrationResult[] | null>(null);
  const needsReceipt = !isFree && !payOnline;

  const students = data?.students ?? [];
  const visible = filterStudentsByGroup(students, group);
  const groups = studentGroupNames(students);
  const blockedReason = (s: TournamentStudent) =>
    s.situation ? SITUATION_LABEL[s.situation] ?? 'Já inscrito'
      : requireCbxId && !s.cbx_id ? 'Sem ID CBX (obrigatório)'
      : null;
  const available = visible.filter((s) => !blockedReason(s));
  const chosen = students.filter((s) => selected[studentKey(s)]);

  function derivedCategory(s: TournamentStudent) {
    if (!classifications.length) return '';
    return deriveCategory(classifications, { sex: (s.sex || null) as 'm' | 'w' | null, birthYear: s.birth_year, ratingStd: null }, tournamentStartYear)?.id ?? '';
  }
  function toggle(s: TournamentStudent, on: boolean) {
    setSelected((prev) => {
      const next = { ...prev };
      if (on) next[studentKey(s)] = { categoryId: derivedCategory(s), receipt: null };
      else delete next[studentKey(s)];
      return next;
    });
  }
  function update(s: TournamentStudent, patch: Partial<{ categoryId: string; receipt: File | null }>) {
    setSelected((prev) => ({ ...prev, [studentKey(s)]: { ...prev[studentKey(s)], ...patch } }));
  }
  const allMarked = available.length > 0 && available.every((s) => selected[studentKey(s)]);

  async function submit() {
    setError('');
    if (!chosen.length) { setError('Marque pelo menos um aluno.'); return; }
    for (const s of chosen) {
      const pick = selected[studentKey(s)];
      if (classifications.length && !pick.categoryId) { setError(`Escolha a classificação de ${s.full_name}.`); return; }
      if (needsReceipt && requirePaymentReceipt && !pick.receipt) { setError(`Falta o comprovante de ${s.full_name}.`); return; }
      if (pick.receipt && (pick.receipt.size > MAX_RECEIPT_BYTES || !RECEIPT_TYPES.includes(pick.receipt.type))) {
        setError(`Comprovante de ${s.full_name}: use JPG, PNG, WebP ou PDF de até 5 MB.`); return;
      }
    }
    setSubmitting(true);
    try {
      const supabase = createClient();
      const payload = [];
      for (const s of chosen) {
        const pick = selected[studentKey(s)];
        let receiptPath: string | null = null;
        if (pick.receipt) {
          const ext = pick.receipt.name.split('.').pop()?.toLowerCase() ?? 'bin';
          const { data: up, error: upErr } = await supabase.storage.from('payment-receipts')
            .upload(`${tournamentId}/${crypto.randomUUID()}.${ext}`, pick.receipt, { contentType: pick.receipt.type });
          if (upErr) throw new Error(`Falha ao enviar o comprovante de ${s.full_name}.`);
          receiptPath = up.path;
        }
        payload.push({
          account_player_id: s.account_player_id,
          player_id: s.account_player_id ? null : s.player_id,
          category_id: pick.categoryId || null,
          payment_receipt_path: receiptPath,
        });
      }
      const response = await fetch('/api/registrations/batch', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ tournament_id: tournamentId, email: email.trim() || null, phone: phone.trim() || null, students: payload }),
      });
      const body = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(body.error ?? 'Não foi possível inscrever os alunos.');
      setResults(body.results as BatchRegistrationResult[]);
      setSelected({});
      void refetch();
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Não foi possível inscrever os alunos.');
    } finally {
      setSubmitting(false);
    }
  }

  if (!open) {
    return (
      <section className="card mb-5 flex flex-wrap items-center justify-between gap-3 p-5">
        <div className="min-w-0">
          <h2 className="font-semibold text-gray-900 dark:text-gray-100">Inscrever alunos</h2>
          <p className="text-sm text-gray-600 dark:text-gray-400">Escolha um grupo inteiro ou marque os nomes: uma inscrição para cada aluno.</p>
        </div>
        <Button type="button" variant="secondary" onClick={() => setOpen(true)}>Inscrever alunos</Button>
      </section>
    );
  }

  return (
    <section className="card mb-5 space-y-4 p-5">
      <div className="flex items-start justify-between gap-3">
        <h2 className="font-semibold text-gray-900 dark:text-gray-100">Inscrever alunos</h2>
        <button type="button" onClick={() => { setOpen(false); setResults(null); setError(''); }} className="text-sm text-gray-500 hover:underline dark:text-gray-400">Fechar</button>
      </div>

      {results ? (
        <div className="space-y-3">
          <ul className="divide-y divide-gray-100 dark:divide-gray-800">
            {results.map((r, i) => (
              <li key={i} className="flex items-center justify-between gap-3 py-2 text-sm">
                <span className="min-w-0">
                  <span className="font-medium text-gray-900 dark:text-gray-100">{r.full_name || 'Aluno'}</span>
                  {r.message && <span className="block text-xs text-gray-500 dark:text-gray-400">{r.message}</span>}
                </span>
                <Badge className={OUTCOME_CLASS[r.outcome]}>{OUTCOME_LABEL[r.outcome]}</Badge>
              </li>
            ))}
          </ul>
          <p className="text-xs text-gray-500 dark:text-gray-400">As inscrições aguardam a confirmação da organização, como as individuais.</p>
          <Button type="button" variant="secondary" onClick={() => setResults(null)}>Inscrever mais alunos</Button>
        </div>
      ) : isLoading ? (
        <p className="text-sm text-gray-500 dark:text-gray-400">Carregando seus alunos…</p>
      ) : loadError ? (
        <p className="text-sm text-red-600 dark:text-red-400">Não foi possível carregar seus alunos. Tente de novo.</p>
      ) : data?.planRequired ? (
        <div className="text-sm text-gray-600 dark:text-gray-400">
          A inscrição em lote é do plano Professor. Você ainda pode inscrever cada aluno pelo formulário abaixo.{' '}
          <Link href="/planos" className="font-medium text-brand-600 hover:underline dark:text-brand-400">Conhecer o plano</Link>
        </div>
      ) : payOnline ? (
        <p className="text-sm text-gray-600 dark:text-gray-400">
          Este torneio cobra a inscrição online, com um pagamento para cada inscrição. Inscreva um aluno por vez no formulário abaixo.
        </p>
      ) : !students.length ? (
        <p className="text-sm text-gray-600 dark:text-gray-400">
          Você ainda não tem alunos. Cadastre-os na <Link href="/grupos" className="font-medium text-brand-600 hover:underline dark:text-brand-400">Área do professor</Link>.
        </p>
      ) : (
        <>
          <div className="flex flex-wrap items-end gap-3">
            {groups.length > 0 && (
              <div className="min-w-[12rem] flex-1">
                <Select label="Grupo" value={group} onChange={(e) => setGroup(e.target.value)}>
                  <option value="">Todos os alunos</option>
                  {groups.map((g) => <option key={g} value={g}>{g}</option>)}
                  {students.some((s) => !s.group_names?.length) && <option value="__none">Sem grupo</option>}
                </Select>
              </div>
            )}
            <Button type="button" variant="secondary" disabled={!available.length}
              onClick={() => available.forEach((s) => toggle(s, !allMarked))}>
              {allMarked ? 'Desmarcar todos' : group ? 'Marcar todos do grupo' : 'Marcar todos'}
            </Button>
          </div>

          <ul className="divide-y divide-gray-100 dark:divide-gray-800">
            {visible.map((s) => {
              const key = studentKey(s);
              const blocked = blockedReason(s);
              const pick = selected[key];
              return (
                <li key={key} className="py-3">
                  <label className="flex items-start gap-3">
                    <input type="checkbox" className="mt-1 h-4 w-4" disabled={!!blocked} checked={!!pick}
                      onChange={(e) => toggle(s, e.target.checked)} />
                    <span className="min-w-0 flex-1">
                      <span className="block font-medium text-gray-900 dark:text-gray-100">{s.full_name}</span>
                      <span className="block text-xs text-gray-500 dark:text-gray-400">
                        {[s.birth_year, ...(s.group_names ?? [])].filter(Boolean).join(' · ')}
                      </span>
                    </span>
                    {blocked && <Badge className="bg-gray-100 text-gray-600 dark:bg-gray-800 dark:text-gray-300">{blocked}</Badge>}
                  </label>
                  {pick && (classifications.length > 0 || needsReceipt) && (
                    <div className="mt-2 grid gap-2 pl-7 sm:grid-cols-2">
                      {classifications.length > 0 && (
                        <Select aria-label={`Classificação de ${s.full_name}`} value={pick.categoryId}
                          onChange={(e) => update(s, { categoryId: e.target.value })}>
                          <option value="" disabled>Classificação…</option>
                          {classifications.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                        </Select>
                      )}
                      {needsReceipt && (
                        <label className="text-xs text-gray-600 dark:text-gray-400">
                          Comprovante{requirePaymentReceipt ? ' *' : ''}
                          <input type="file" accept={RECEIPT_TYPES.join(',')} className="mt-1 block w-full text-xs"
                            onChange={(e) => update(s, { receipt: e.target.files?.[0] ?? null })} />
                        </label>
                      )}
                    </div>
                  )}
                </li>
              );
            })}
          </ul>

          <div className="grid gap-4 sm:grid-cols-2">
            <Input label="E-mail de contato" type="email" value={email} onChange={(e) => setEmail(e.target.value)} />
            <Input label="Telefone / WhatsApp" type="tel" value={phone} onChange={(e) => setPhone(e.target.value)}
              hint="Contato da organização com você, para todos os alunos." />
          </div>

          {error && <p role="alert" className="rounded-lg bg-red-50 px-4 py-3 text-sm text-red-600 dark:bg-red-950/30 dark:text-red-400">{error}</p>}
          <Button type="button" className="w-full" loading={submitting} disabled={!chosen.length} onClick={submit}>
            {chosen.length ? `Inscrever ${chosen.length} aluno${chosen.length > 1 ? 's' : ''}` : 'Inscrever alunos'}
          </Button>
        </>
      )}
    </section>
  );
}
