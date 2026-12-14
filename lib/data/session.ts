import { cache } from 'react';
import { getLocale } from 'next-intl/server';
import { redirect } from '@/i18n/navigation';
import { createClient } from '@/lib/supabase/server';
import type { UserRole } from '@/types/database';

export interface SessionUser {
  id: string;
  email: string | null;
}

export interface SessionProfile {
  role: UserRole;
  full_name: string | null;
  is_participant: boolean;
  is_teacher: boolean | null;
  account_interests?: string[] | null;
  welcome_seen_at?: string | null;
}

/**
 * Usuário autenticado do request atual.
 *
 * `supabase.auth.getUser()` vai à REDE a cada chamada (valida o token no
 * servidor de auth — não é leitura de cookie), e o caminho de render de uma
 * rota do painel chamava isso 3-4 vezes: layout raiz, layout do admin, e a
 * própria página. `cache()` do React memoiza por request, então só a primeira
 * paga o round-trip; as seguintes voltam do cache dentro do mesmo render.
 *
 * O middleware (`lib/supabase/middleware.ts`) tem o seu próprio getUser e fica
 * de fora — roda em outro contexto de execução, antes do render, e é ele que
 * revalida/renova o cookie da sessão.
 */
export const getSessionUser = cache(async (): Promise<SessionUser | null> => {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return null;
  return { id: user.id, email: user.email ?? null };
});

/**
 * Perfil (`user_profiles`) do usuário autenticado, ou null se não há sessão.
 *
 * Mesmo motivo do `getSessionUser`: `user_profiles` era consultada de novo em
 * cada camada que precisava saber `role`. Depende de
 * `getSessionUser`, então as duas juntas custam no máximo 2 round-trips por
 * request em vez de crescerem com o número de camadas.
 */
export const getSessionProfile = cache(async (): Promise<SessionProfile | null> => {
  const user = await getSessionUser();
  if (!user) return null;

  const supabase = await createClient();
  const baseFields = 'role, full_name, is_participant, is_teacher';
  const { data, error } = await supabase
    .from('user_profiles')
    .select('role, full_name, is_participant, is_teacher, account_interests, welcome_seen_at')
    .eq('id', user.id)
    .single();

  if (error?.code === '42703') {
    // O código também pode rodar antes da migration em ambientes locais.
    const { data: legacy } = await supabase.from('user_profiles').select(baseFields).eq('id', user.id).single();
    return legacy;
  }
  return data;
});

/**
 * Manda para a página pública de um torneio — destino de quem abre uma tela de admin do
 * torneio sem poder (não logado ou sem permissão). Mesmo cuidado do `redirectToLogin`:
 * `redirect` do next-intl exige `{ href, locale }`.
 */
export async function redirectToTournamentPage(slug: string): Promise<never> {
  const locale = await getLocale();
  return redirect({ href: `/torneios/${slug}`, locale });
}

/**
 * Manda para o login e volta para `next` depois (a tela de login lê ?next=).
 *
 * Use ESTA função, não `redirect('/login…')` direto: o redirect do next-intl
 * (`@/i18n/navigation`) exige `{ href, locale }`. Com uma string ele não dá erro
 * em tempo de execução — emite NEXT_REDIRECT para "/undefinedundefined" e a
 * pessoa deslogada cai numa página 404 em vez do login (aconteceu em /minha-area,
 * /grupos/[id] e /admin/estatisticas até 2026-10-24). O tsc acusava, mas o erro estava
 * escondido entre centenas de outros.
 */
export async function redirectToLogin(next?: string): Promise<never> {
  const locale = await getLocale();
  return redirect({ href: next ? `/entrar?next=${next}` : '/entrar', locale });
}
