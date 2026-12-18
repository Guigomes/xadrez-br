import { cookies } from 'next/headers';

/**
 * Cookie de "ver como o público": quem gerencia o torneio e quer conferir a página
 * pública liga isto pelo painel (rota /api/tournaments/[slug]/visao-publica). O valor
 * é o slug, então vale só para aquele torneio. Dura 2 horas.
 */
export const PUBLIC_VIEW_COOKIE = 'gambito_visao_publica';

export async function isPublicViewOn(slug: string): Promise<boolean> {
  return (await cookies()).get(PUBLIC_VIEW_COOKIE)?.value === slug;
}
