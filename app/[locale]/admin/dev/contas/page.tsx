import { Link } from '@/i18n/navigation';
import { AccountDeletionPanel } from '@/components/admin/account-deletion-panel';
import { EmptyState } from '@/components/ui/empty-state';
import { getSessionProfile } from '@/lib/data/session';

export default async function DevAccountsPage() {
  if ((await getSessionProfile())?.role !== 'admin') {
    return <EmptyState icon="🔒" title="Acesso restrito" description="Esta página é exclusiva do painel Dev." />;
  }

  return (
    <div className="max-w-xl space-y-4">
      <Link href="/admin/dev" className="text-sm text-brand-600 hover:underline dark:text-brand-400">← Painel Dev</Link>
      <h1 className="text-xl font-bold text-gray-900 dark:text-gray-100">Excluir conta</h1>
      <p className="text-sm text-gray-600 dark:text-gray-400">
        Busque pelo e-mail exato para revisar a conta antes de apagar. A conta Google da pessoa não será afetada.
      </p>
      <AccountDeletionPanel />
    </div>
  );
}
