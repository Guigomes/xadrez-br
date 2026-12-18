import { getLocale } from 'next-intl/server';
import { redirect } from '@/i18n/navigation';
import { createClient } from '@/lib/supabase/server';
import { getSessionUser } from '@/lib/data/session';
import { isPublicViewOn } from '@/lib/tournament/public-view';

/**
 * Quem gerencia o torneio (dono, equipe aceita, inclusive árbitro, e Dev — mesma regra de
 * is_tournament_manager, que libera o painel) não precisa da página pública: vai direto
 * para a tela equivalente do painel, que tem as mesmas informações e mais as opções.
 * Visitante sem login não paga nenhuma consulta a mais (getSessionUser já é memoizado
 * por request e o layout raiz já o chamou).
 */
export async function redirectManagerToAdmin(slug: string, tournamentId: string, adminPath = ''): Promise<void> {
  const user = await getSessionUser();
  if (!user) return;
  if (await isPublicViewOn(slug)) return;
  const supabase = await createClient();
  const { data: isManager } = await supabase.rpc('is_tournament_manager', { p_tournament_id: tournamentId });
  if (!isManager) return;
  const locale = await getLocale();
  redirect({ href: `/admin/torneios/${slug}${adminPath}`, locale });
}
