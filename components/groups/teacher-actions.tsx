'use client';

import { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { Link, useRouter } from '@/i18n/navigation';
import { Button } from '@/components/ui/button';
import { createClient } from '@/lib/supabase/client';
import { useAvailablePlans } from '@/lib/hooks/use-plans';
import { formatPlanPrice, TEACHER_PLAN_CODE } from '@/lib/billing/organizer';
import { BILLING_UI_VISIBLE } from '@/lib/billing/visibility';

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
        <Button size="sm" className="min-h-11" loading={busy} onClick={accept}>Concordo</Button>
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
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [accepted, setAccepted] = useState(false);
  const { data: catalog } = useAvailablePlans();
  const plan = BILLING_UI_VISIBLE ? catalog?.plans.find((p) => p.code === TEACHER_PLAN_CODE && p.onSale) : undefined;

  async function toggle() {
    if (!isTeacher && !accepted) { setError('Marque a declaração para ligar a área do professor.'); return; }
    setBusy(true);
    setError('');
    const { error: rpcError } = await createClient().rpc('set_i_am_teacher', { p_on: !isTeacher, p_accept_terms: !isTeacher && accepted });
    if (rpcError) setError('Não foi possível salvar. Tente de novo.');
    await qc.invalidateQueries({ queryKey: ['profile'] });
    if (!rpcError) router.refresh();
    setBusy(false);
  }

  return (
    <div className="card p-5">
      <h3 className="font-semibold text-gray-900 dark:text-gray-100">Professor de xadrez</h3>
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
        {isTeacher && <Link href="/grupos" className="inline-flex min-h-11 items-center text-sm font-semibold text-brand-600 hover:underline dark:text-brand-400">Abrir área do professor →</Link>}
        <Button size="sm" className="min-h-11" variant={isTeacher ? 'ghost' : 'primary'} loading={busy} onClick={toggle}>
          {isTeacher ? 'Não sou professor' : 'Sou professor'}
        </Button>
      </div>
      {error && <p className="mt-2 text-sm text-red-600 dark:text-red-400">{error}</p>}
    </div>
  );
}
