'use client';

import { useState } from 'react';
import { Link, useRouter } from '@/i18n/navigation';
import { useUser } from '@/lib/hooks/use-auth';
import {
  useAvailablePlans, useCreateSubscription, usePlanEntitlements, formatEntitlementLine, useMyTrials, useStartTrial,
  ENTITLEMENT_ORDER, type PlanOption, type MyTrial,
} from '@/lib/hooks/use-plans';
import { isTrialActive, trialDaysLeft } from '@/lib/billing/trial';
import { PageSpinner } from '@/components/ui/spinner';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { formatPlanPrice } from '@/lib/billing/organizer';

/** Sem a cobrança geral, cada plano mostra só o que ele vende. */
const SOLD_ENTITLEMENTS = ['tournament.players', 'player.full_history', 'teacher.students', 'teacher.batch_registration', 'teacher.tournament_view'];

export default function PlanosPage() {
  const { user } = useUser();
  const { data: catalog, isLoading, error } = useAvailablePlans();
  const { data: entitlements } = usePlanEntitlements();
  const [openPlan, setOpenPlan] = useState<string | null>(null);
  const { data: trials } = useMyTrials(!!user);

  if (isLoading) return <PageSpinner />;
  if (error) return <p role="alert" className="container-app py-8">Não foi possível carregar os planos. Tente novamente.</p>;

  const plans = catalog?.plans ?? [];
  const paid = plans.filter((p) => p.code !== 'free');
  const organizerOnSale = plans.some((p) => p.code === 'organizer' && p.onSale);

  return (
    <div className="container-app py-8 max-w-4xl">
      <h1 className="text-xl font-bold text-gray-900 dark:text-gray-100 mb-1">Planos</h1>
      <p className="text-sm text-gray-500 dark:text-gray-400 mb-6">
        Escolha entre organizar torneios, consultar o histórico completo dos enxadristas
        {plans.some((p) => p.code === 'teacher') ? ' ou acompanhar seus alunos' : ''}.
        {organizerOnSale && ' Até 20 enxadristas sem assinatura; acima disso, a conta responsável pelo torneio precisa de uma assinatura ativa de Organizador.'}
      </p>
      {paid.some((p) => !p.onSale) && (
        <p role="status" className="mb-6 rounded-lg bg-amber-50 px-4 py-3 text-sm text-amber-900 dark:bg-amber-950/30 dark:text-amber-200">
          {paid.every((p) => !p.onSale)
            ? 'Os planos ainda não estão disponíveis para contratação. Por enquanto, todas as funcionalidades estão liberadas, sem custo.'
            : 'Os planos marcados como ainda não disponíveis não podem ser contratados por enquanto. As funcionalidades deles estão liberadas, sem custo.'}
        </p>
      )}

      <div className="grid gap-4 sm:grid-cols-2">
        {plans.map((plan) => (
          <div key={plan.id} className="card p-5 flex flex-col gap-3">
            <div>
              <h2 className="font-semibold text-gray-900 dark:text-gray-100">{plan.name}</h2>
              {plan.description && (
                <p className="text-xs text-gray-500 dark:text-gray-400 mt-1">{!catalog?.globalBilling && plan.code === 'free' ? 'Organize torneios com até 20 enxadristas, sem assinatura.' : plan.description}</p>
              )}
            </div>
            <p className="text-lg font-bold text-gray-900 dark:text-gray-100">{formatPlanPrice(plan)}</p>

            <ul className="space-y-1.5 flex-1">
              {(entitlements ?? [])
                .filter((e) => e.plan_id === plan.id && e.enabled && (catalog?.globalBilling || SOLD_ENTITLEMENTS.includes(e.key)))
                .sort((a, b) => ENTITLEMENT_ORDER.indexOf(a.key) - ENTITLEMENT_ORDER.indexOf(b.key))
                .map((e) => (
                  <li key={e.key} className="flex items-start gap-1.5 text-xs text-gray-600 dark:text-gray-400">
                    <span className="text-green-600 dark:text-green-400 mt-0.5">✓</span>
                    <span>{formatEntitlementLine(e.key, e.limit_int)}</span>
                  </li>
                ))}
            </ul>

            {catalog?.trialsEnabled && plan.onSale && !!plan.trial_days && (
              <TrialBlock plan={plan} isLoggedIn={!!user} trial={trials?.find((t) => t.plan_id === plan.id)} />
            )}

            {plan.code !== 'free' && !plan.onSale ? (
              <Button variant="secondary" disabled>Ainda não disponível</Button>
            ) : plan.price_cents && plan.price_cents > 0 && plan.billing_interval ? (
              openPlan === plan.code ? (
                <SubscribeForm
                  plan={plan}
                  isLoggedIn={!!user}
                  onCancel={() => setOpenPlan(null)}
                />
              ) : (
                <Button variant="secondary" onClick={() => setOpenPlan(plan.code)}>
                  Assinar
                </Button>
              )
            ) : (
              <span className="text-xs text-gray-500">{plan.code === 'free' ? 'Sem cobrança até 20 enxadristas por torneio.' : 'Contratação disponível assim que o preço for definido.'}</span>
            )}
            {plan.code === 'teacher' && plan.onSale && (
              <p className="text-xs text-gray-500 dark:text-gray-400">
                Sem o plano, a área do professor acompanha até 5 alunos. Ao assinar, você declara ter autorização dos
                responsáveis pelos alunos que cadastrar (<Link href="/termos" className="underline">Termos de Uso</Link>).
              </p>
            )}
          </div>
        ))}
      </div>
    </div>
  );
}

function SubscribeForm({
  plan, isLoggedIn, onCancel,
}: { plan: PlanOption; isLoggedIn: boolean; onCancel: () => void }) {
  const router = useRouter();
  const createSubscription = useCreateSubscription();
  const [cpfCnpj, setCpfCnpj] = useState('');
  const [error, setError] = useState('');

  if (!isLoggedIn) {
    return (
      <Button variant="secondary" onClick={() => router.push('/entrar')}>
        Entrar para assinar
      </Button>
    );
  }

  async function handleSubscribe() {
    setError('');
    if (!cpfCnpj.trim()) {
      setError('Informe seu CPF ou CNPJ.');
      return;
    }
    try {
      const result = await createSubscription.mutateAsync({ planCode: plan.code, cpfCnpj: cpfCnpj.trim() });
      if (result.invoiceUrl) {
        window.location.href = result.invoiceUrl;
      } else {
        setError('A cobrança foi criada, mas o link ainda não está disponível. Tente continuar novamente para recuperar a mesma cobrança.');
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao criar assinatura.');
    }
  }

  return (
    <div className="flex flex-col gap-2">
      <Input
        label="CPF ou CNPJ"
        placeholder="Só números"
        value={cpfCnpj}
        onChange={(e) => setCpfCnpj(e.target.value)}
      />
      {error && <p className="text-xs text-red-600 dark:text-red-400">{error}</p>}
      <div className="flex items-center gap-2">
        <Button onClick={handleSubscribe} loading={createSubscription.isPending}>
          Continuar
        </Button>
        <Button variant="ghost" onClick={onCancel}>Cancelar</Button>
      </div>
    </div>
  );
}

/** Teste gratuito sem cartão: botão para iniciar, ou o estado do teste da conta. */
function TrialBlock({ plan, isLoggedIn, trial }: { plan: PlanOption; isLoggedIn: boolean; trial?: MyTrial }) {
  const router = useRouter();
  const start = useStartTrial();
  const quotaLeft = trial ? Math.max(trial.premium_quota - trial.premium_used, 0) : 0;
  if (trial?.converted_at) return null;
  if (trial && isTrialActive(trial.ends_at)) {
    const left = trialDaysLeft(trial.ends_at);
    return (
      <p role="status" className="rounded-lg bg-green-50 px-3 py-2 text-xs text-green-800 dark:bg-green-950/30 dark:text-green-300">
        Teste ativo: {left === 1 ? 'falta 1 dia' : `faltam ${left} dias`}.
        {plan.code === 'organizer' && ` Torneios Premium restantes no teste: ${quotaLeft}.`}
      </p>
    );
  }
  if (trial) {
    return <p className="text-xs text-gray-500 dark:text-gray-400">Seu teste gratuito deste plano já foi usado.</p>;
  }
  return (
    <div className="flex flex-col gap-1">
      <Button
        variant="primary"
        loading={start.isPending}
        onClick={() => (isLoggedIn ? start.mutate(plan.code) : router.push('/entrar'))}
      >
        {isLoggedIn ? `Testar grátis por ${plan.trial_days} dias` : 'Entrar para testar grátis'}
      </Button>
      <p className="text-xs text-gray-500 dark:text-gray-400">Sem cartão. Depois do teste, a cobrança só começa se você assinar.</p>
      {start.error && <p role="alert" className="text-xs text-red-600 dark:text-red-400">{start.error.message}</p>}
    </div>
  );
}
