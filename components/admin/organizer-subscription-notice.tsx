'use client';

import { Link } from '@/i18n/navigation';
import type { OrganizerSubscriptionStatus } from '@/lib/billing/organizer';
import { BILLING_UI_VISIBLE } from '@/lib/billing/visibility';

export function OrganizerSubscriptionNotice({ status, error, refresh, onUpgrade, upgrading = false, upgradeError }: {
  status?: OrganizerSubscriptionStatus; error?: Error | null; refresh: () => void;
  /** Torna o torneio Premium (upgrade; nunca volta ao padrão). */
  onUpgrade?: () => void; upgrading?: boolean; upgradeError?: string;
}) {
  if (!BILLING_UI_VISIBLE) return null;
  if (error) return (
    <div role="alert" className="mb-4 rounded-lg bg-amber-50 p-4 text-sm text-amber-800 dark:bg-amber-950/30 dark:text-amber-300">
      Não foi possível verificar a assinatura. Novos participantes ficam bloqueados até a consulta ser concluída.
      {' '}<button type="button" onClick={refresh} className="underline">Tentar novamente</button>
    </div>
  );
  // Premium, Dev e assinante (vira Premium sozinho no 21º) não precisam do aviso.
  if (!status?.enforced || status.exempt || status.isPremium || status.subscribed) return null;
  return (
    <div className="mb-4 rounded-lg border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900 dark:border-amber-800 dark:bg-amber-950/30 dark:text-amber-200">
      <p className="font-semibold">{status.playerCount} participantes · até {status.playerLimit} sem Premium</p>
      <p className="mt-1">
        {status.canAddPlayer ? 'Para adicionar o 21º enxadrista, o torneio precisa ser Premium.' : 'Para adicionar ou aprovar mais enxadristas, o torneio precisa ser Premium.'}
        {' '}O limite vale para o torneio inteiro, somando todos os grupos. Inscrições pendentes não entram na contagem.
        {' '}Um torneio Premium não volta ao padrão.
      </p>
      {!status.isOwner && !status.canUpgrade && <p className="mt-1">A assinatura deve ser da conta responsável por este torneio. Peça ao responsável para assinar.</p>}
      {upgradeError && <p role="alert" className="mt-2 text-red-700 dark:text-red-300">{upgradeError}</p>}
      <div className="mt-2 flex flex-wrap items-center gap-4">
        {status.canUpgrade && onUpgrade && (
          <button type="button" onClick={onUpgrade} disabled={upgrading}
            className="rounded-lg bg-brand-600 px-3 py-2 font-semibold text-white hover:bg-brand-700 disabled:opacity-60">
            {upgrading ? 'Tornando Premium…' : 'Tornar este torneio Premium'}
          </button>
        )}
        {!status.canUpgrade && status.isOwner && (
          <Link href="/planos" className="font-semibold underline">
            {status.trialAvailable ? 'Testar grátis' : 'Ver assinatura de Organizador'}
          </Link>
        )}
        <button type="button" onClick={refresh} className="underline">Já paguei · atualizar</button>
      </div>
    </div>
  );
}
