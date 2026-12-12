import { revalidateTag } from 'next/cache';
import { invalidateByTag } from '@vercel/functions';
import { tournamentCacheTag } from '@/lib/data/finished-cache';

/**
 * Renova tudo o que guarda dados de um torneio em cache:
 * - o Data Cache do servidor (`unstable_cache` de lib/data/finished-cache.ts);
 * - a cópia na CDN da Vercel das respostas marcadas com `Vercel-Cache-Tag`
 *   (classificação de torneio encerrado, /api/public/tournaments/[id]/standings).
 *
 * `invalidateByTag` marca a cópia como velha: a próxima visita ainda pode receber a
 * antiga enquanto a CDN busca a nova em segundo plano. Fora da Vercel não faz nada.
 */
export async function purgeTournamentCache(tournamentId: string): Promise<void> {
  const tag = tournamentCacheTag(tournamentId);
  revalidateTag(tag);
  try {
    await invalidateByTag(tag);
  } catch (error) {
    console.error('[purge-tournament-cache] invalidateByTag falhou', tournamentId, error);
  }
}
