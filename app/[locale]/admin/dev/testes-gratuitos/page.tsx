'use client';

import { useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { useProfile } from '@/lib/hooks/use-auth';
import { PageSpinner } from '@/components/ui/spinner';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { EmptyState } from '@/components/ui/empty-state';
import { isTrialActive, trialDaysLeft } from '@/lib/billing/trial';

interface TrialRow {
  id: string; plan: string; started_at: string; ends_at: string;
  premium_quota: number; premium_used: number; converted_at: string | null;
  name: string | null; email: string | null;
}
interface PlanRow { id: string; code: string; name: string; trial_days: number | null; trial_premium_quota: number }
interface Payload { trialsEnabled: boolean; plans: PlanRow[]; trials: TrialRow[] }

async function call(body?: unknown): Promise<Payload | { ok: true }> {
  const res = await fetch('/api/admin/dev/trials', body
    ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }
    : { cache: 'no-store' });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error ?? 'Erro.');
  return data;
}

export default function TrialsDevPage() {
  const { data: profile, isLoading } = useProfile();
  if (isLoading) return <PageSpinner />;
  if (profile?.role !== 'admin') {
    return <EmptyState icon="🔒" title="Acesso restrito" description="Este painel é exclusivo para administradores do sistema." />;
  }
  return <TrialsPanel />;
}

function TrialsPanel() {
  const qc = useQueryClient();
  const { data, isLoading, error } = useQuery({ queryKey: ['dev-trials'], queryFn: () => call() as Promise<Payload> });
  const save = useMutation({
    mutationFn: (body: unknown) => call(body),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['dev-trials'] }),
  });
  if (isLoading) return <PageSpinner />;
  if (error || !data) return <p role="alert" className="text-sm text-red-600">Não foi possível carregar os testes.</p>;

  return (
    <div className="max-w-4xl space-y-6">
      <div>
        <h1 className="text-xl font-bold text-gray-900 dark:text-gray-100">Testes gratuitos</h1>
        <p className="mt-1 text-sm text-gray-500 dark:text-gray-400">
          Teste sem cartão por plano, com cota de torneios Premium. Um teste por conta e por plano.
        </p>
      </div>

      <div className="card flex flex-wrap items-center justify-between gap-3 p-4">
        <p className="text-sm text-gray-700 dark:text-gray-300">
          Interruptor geral: <strong>{data.trialsEnabled ? 'ligado' : 'desligado'}</strong>
          {' '}— desligado, ninguém inicia teste e os lembretes não saem (testes em andamento continuam até o fim).
        </p>
        <Button variant={data.trialsEnabled ? 'secondary' : 'primary'} loading={save.isPending}
          onClick={() => save.mutate({ action: 'enabled', enabled: !data.trialsEnabled })}>
          {data.trialsEnabled ? 'Desligar' : 'Ligar'}
        </Button>
      </div>
      {save.error && <p role="alert" className="text-sm text-red-600 dark:text-red-400">{save.error.message}</p>}

      <section className="card p-4">
        <h2 className="mb-3 font-semibold text-gray-900 dark:text-gray-100">Parâmetros por plano</h2>
        <div className="space-y-3">
          {data.plans.map((plan) => <PlanForm key={plan.id} plan={plan} onSave={(body) => save.mutate(body)} />)}
        </div>
        <p className="mt-3 text-xs text-gray-500 dark:text-gray-400">
          Dias vazios = o plano não tem teste. Mudar aqui vale para novos testes; os já iniciados mantêm a cota que tinham.
        </p>
      </section>

      <section className="card p-4">
        <h2 className="mb-3 font-semibold text-gray-900 dark:text-gray-100">Testes ({data.trials.length})</h2>
        {data.trials.length === 0 ? <p className="text-sm text-gray-500">Nenhum teste iniciado ainda.</p> : (
          <ul className="divide-y divide-gray-100 dark:divide-gray-800">
            {data.trials.map((trial) => <TrialItem key={trial.id} trial={trial} onExtend={(body) => save.mutate(body)} />)}
          </ul>
        )}
      </section>
    </div>
  );
}

function PlanForm({ plan, onSave }: { plan: PlanRow; onSave: (body: unknown) => void }) {
  const [days, setDays] = useState(plan.trial_days?.toString() ?? '');
  const [quota, setQuota] = useState(plan.trial_premium_quota.toString());
  return (
    <div className="flex flex-wrap items-end gap-2">
      <p className="w-32 text-sm font-medium text-gray-900 dark:text-gray-100">{plan.name}</p>
      <Input label="Dias de teste" className="w-28" inputMode="numeric" value={days} onChange={(e) => setDays(e.target.value.replace(/\D/g, ''))} />
      <Input label="Cota Premium" className="w-28" inputMode="numeric" value={quota} onChange={(e) => setQuota(e.target.value.replace(/\D/g, ''))} />
      <Button variant="secondary" onClick={() => onSave({ action: 'plan', planId: plan.id, trialDays: days ? Number(days) : null, quota: Number(quota || 0) })}>
        Salvar
      </Button>
    </div>
  );
}

function TrialItem({ trial, onExtend }: { trial: TrialRow; onExtend: (body: unknown) => void }) {
  const active = isTrialActive(trial.ends_at);
  const state = trial.converted_at ? 'assinou' : active ? `faltam ${trialDaysLeft(trial.ends_at)} dia(s)` : 'vencido';
  return (
    <li className="flex flex-wrap items-center justify-between gap-2 py-3 text-sm">
      <div className="min-w-0">
        <p className="truncate font-medium text-gray-900 dark:text-gray-100">{trial.name ?? trial.email ?? 'Conta sem nome'}</p>
        <p className="text-xs text-gray-500 dark:text-gray-400">
          {trial.plan} · {state} · Premium {trial.premium_used}/{trial.premium_quota}
          {' '}· fim {new Date(trial.ends_at).toLocaleDateString('pt-BR')}
        </p>
      </div>
      {!trial.converted_at && (
        <div className="flex gap-2">
          <Button size="sm" variant="secondary" onClick={() => onExtend({ action: 'extend', trialId: trial.id, addDays: 7, addQuota: 0 })}>+7 dias</Button>
          <Button size="sm" variant="secondary" onClick={() => onExtend({ action: 'extend', trialId: trial.id, addDays: 0, addQuota: 1 })}>+1 cota</Button>
        </div>
      )}
    </li>
  );
}
