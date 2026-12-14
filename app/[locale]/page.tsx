import { getSessionUser, getSessionProfile } from '@/lib/data/session';
import { hasAccountInterest } from '@/lib/account-interests';
import { MarketingHome } from '@/components/home/marketing-home';
import { OrganizerDashboard } from '@/components/home/organizer-dashboard';
import { getPreferredState } from '@/lib/data/preferred-state';

/** A lista pública é compartilhada; o dashboard acompanha a preferência da conta. */
export default async function HomePage() {
  // getSessionUser já foi chamado pelo layout raiz neste mesmo request
  // (lib/data/session.ts) — aqui volta do cache, sem ida à rede.
  const [user, uf] = await Promise.all([getSessionUser(), getPreferredState()]);

  if (user) {
    const profile = await getSessionProfile();
    if (!hasAccountInterest(profile, 'organizer')) return <MarketingHome uf={uf} />;
    return (
      <MarketingHome
        ctaHref="/admin/torneios/novo"
        uf={uf}
        dashboard={<OrganizerDashboard userId={user.id} userName={profile?.full_name ?? null} uf={uf} />}
      />
    );
  }

  return <MarketingHome ctaHref="/entrar" uf={uf} />;
}
