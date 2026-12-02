'use client';

import { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { Link, useRouter } from '@/i18n/navigation';
import { Button } from '@/components/ui/button';
import { createClient } from '@/lib/supabase/client';
import { BR_STATES } from '@/lib/utils/chess';
import { useAvailablePlans } from '@/lib/hooks/use-plans';
import { formatPlanPrice, TEACHER_PLAN_CODE } from '@/lib/billing/organizer';

const field = 'h-10 rounded-lg border border-gray-300 dark:border-gray-700 bg-white dark:bg-gray-900 px-3 text-sm';

export interface TeacherSchool { id: string; name: string; city: string | null; state: string | null; archived_at: string | null }

async function send(url: string, method: string, body: object) {
  const response = await fetch(url, { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(payload.error ?? 'Falha na operação.');
  return payload;
}

/** Escolas onde o professor dá aula: cadastrar e arquivar. Privadas da conta. */
export function SchoolsManager({ schools }: { schools: TeacherSchool[] }) {
  const router = useRouter();
  const [name, setName] = useState('');
  const [city, setCity] = useState('');
  const [state, setState] = useState('');
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState('');
  const active = schools.filter((s) => !s.archived_at);
  const archived = schools.filter((s) => s.archived_at);

  async function create(event: React.FormEvent) {
    event.preventDefault();
    setBusy('new');
    setError('');
    try {
      await send('/api/teacher/schools', 'POST', { name, city: city || null, state: state || null });
      setName('');
      setCity('');
      setState('');
      router.refresh();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Falha ao salvar a escola.');
    } finally {
      setBusy(null);
    }
  }

  async function archive(school: TeacherSchool, value: boolean) {
    setBusy(school.id);
    setError('');
    try {
      await send('/api/teacher/schools', 'PATCH', { id: school.id, archived: value });
      router.refresh();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Falha ao salvar a escola.');
    } finally {
      setBusy(null);
    }
  }

  return (
    <div className="space-y-3">
      {active.length > 0 && (
        <ul className="divide-y divide-gray-100 dark:divide-gray-800 rounded-lg border border-gray-200 dark:border-gray-800">
          {active.map((s) => (
            <li key={s.id} className="flex items-center justify-between gap-2 px-3 py-2 text-sm">
              <span className="text-gray-900 dark:text-gray-100">
                {s.name}
                {(s.city || s.state) && <span className="ml-1 text-xs text-gray-500">{[s.city, s.state].filter(Boolean).join('/')}</span>}
              </span>
              <Button size="sm" variant="ghost" loading={busy === s.id} onClick={() => archive(s, true)}>Arquivar</Button>
            </li>
          ))}
        </ul>
      )}
      <form onSubmit={create} className="flex flex-wrap items-end gap-2">
        <input className={`${field} flex-1 min-w-[12rem]`} value={name} onChange={(e) => setName(e.target.value)}
          placeholder="Nome da escola" aria-label="Nome da escola" required maxLength={120} />
        <input className={`${field} w-40`} value={city} onChange={(e) => setCity(e.target.value)} placeholder="Cidade" aria-label="Cidade" maxLength={80} />
        <select className={field} value={state} onChange={(e) => setState(e.target.value)} aria-label="UF">
          <option value="">UF</option>
          {BR_STATES.map((s) => <option key={s.uf} value={s.uf}>{s.uf}</option>)}
        </select>
        <Button type="submit" variant="secondary" loading={busy === 'new'}>Cadastrar escola</Button>
      </form>
      {error && <p className="text-sm text-red-600 dark:text-red-400">{error}</p>}
      {archived.length > 0 && (
        <details className="text-sm text-gray-500 dark:text-gray-400">
          <summary className="cursor-pointer">Arquivadas ({archived.length})</summary>
          <ul className="mt-2 space-y-1">
            {archived.map((s) => (
              <li key={s.id} className="flex items-center justify-between gap-2">
                <span>{s.name}</span>
                <Button size="sm" variant="ghost" loading={busy === s.id} onClick={() => archive(s, false)}>Reativar</Button>
              </li>
            ))}
          </ul>
        </details>
      )}
    </div>
  );
}

/** Declaração exigida ao ligar a área do professor (LGPD; gravada em teacher_terms_accepted_at). */
export const TEACHER_TERMS_DECLARATION =
  'Declaro que tenho autorização dos pais ou responsáveis para cadastrar os dados dos meus alunos e que vou usá-los só para organizar minhas turmas e inscrevê-los em torneios.';

/** Quem ligou a área antes da declaração confirma aqui (uma vez). */
export function TeacherTermsNotice() {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function accept() {
    setBusy(true);
    setError('');
    const { error: rpcError } = await createClient().rpc('set_i_am_teacher', { p_on: true, p_accept_terms: true });
    if (rpcError) { setError('Não foi possível salvar. Tente de novo.'); setBusy(false); return; }
    router.refresh();
  }

  return (
    <div role="note" className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900 dark:border-amber-900 dark:bg-amber-950/30 dark:text-amber-200">
      <p>
        {TEACHER_TERMS_DECLARATION}{' '}
        <Link href="/termos" className="underline">Termos de Uso</Link>
      </p>
      <div className="mt-3 flex flex-wrap items-center gap-3">
        <Button size="sm" loading={busy} onClick={accept}>Concordo</Button>
        {error && <span className="text-red-600 dark:text-red-400">{error}</span>}
      </div>
    </div>
  );
}

/**
 * "Você é professor de xadrez?" em Minha conta. Liga a área do professor em /grupos, com a
 * declaração dos termos. Com o plano Professor à venda, mostra a oferta.
 */
export function TeacherToggle({ isTeacher }: { isTeacher: boolean }) {
  const qc = useQueryClient();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [accepted, setAccepted] = useState(false);
  const { data: catalog } = useAvailablePlans();
  const plan = catalog?.plans.find((p) => p.code === TEACHER_PLAN_CODE && p.onSale);

  async function toggle() {
    if (!isTeacher && !accepted) { setError('Marque a declaração para ligar a área do professor.'); return; }
    setBusy(true);
    setError('');
    const { error: rpcError } = await createClient().rpc('set_i_am_teacher', { p_on: !isTeacher, p_accept_terms: !isTeacher && accepted });
    if (rpcError) setError('Não foi possível salvar. Tente de novo.');
    await qc.invalidateQueries({ queryKey: ['profile'] });
    setBusy(false);
  }

  return (
    <div className="card p-5">
      <h2 className="font-semibold text-gray-900 dark:text-gray-100">Professor de xadrez</h2>
      <p className="mt-1 text-sm text-gray-500 dark:text-gray-400">
        {isTeacher
          ? 'Sua área do professor está ligada: escolas, turmas e alunos particulares, com o painel de cada grupo.'
          : 'Dá aula de xadrez? Ligue a área do professor para organizar escolas, turmas e alunos particulares e acompanhar todos juntos.'}
      </p>
      {!isTeacher && (
        <label className="mt-3 flex items-start gap-2 text-sm text-gray-600 dark:text-gray-400">
          <input type="checkbox" className="mt-0.5 h-4 w-4 shrink-0" checked={accepted} onChange={(e) => setAccepted(e.target.checked)} />
          <span>
            {TEACHER_TERMS_DECLARATION}{' '}
            <Link href="/termos" className="underline">Termos de Uso</Link>
          </span>
        </label>
      )}
      {plan && (
        <p className="mt-3 rounded-lg bg-brand-50 px-3 py-2 text-sm text-gray-700 dark:bg-brand-950/30 dark:text-gray-300">
          <strong>Plano Professor</strong> ({formatPlanPrice(plan)}
          {catalog?.trialsEnabled && plan.trial_days ? `, ${plan.trial_days} dias grátis` : ''}): alunos sem limite, inscrição em lote
          e seus alunos em cada torneio.{' '}
          <Link href="/planos" className="font-semibold text-brand-600 hover:underline dark:text-brand-400">Ver o plano</Link>
        </p>
      )}
      <div className="mt-3 flex flex-wrap items-center gap-3">
        {isTeacher && <Link href="/grupos" className="text-sm font-semibold text-brand-600 hover:underline dark:text-brand-400">Abrir área do professor →</Link>}
        <Button size="sm" variant={isTeacher ? 'ghost' : 'primary'} loading={busy} onClick={toggle}>
          {isTeacher ? 'Não sou professor' : 'Sou professor'}
        </Button>
      </div>
      {error && <p className="mt-2 text-sm text-red-600 dark:text-red-400">{error}</p>}
    </div>
  );
}
