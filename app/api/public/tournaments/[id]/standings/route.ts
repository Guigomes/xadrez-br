import { NextResponse } from 'next/server';
import { FINISHED_CACHE_SECONDS, getFinishedStandings, isTournamentFinished, tournamentCacheTag } from '@/lib/data/finished-cache';

/**
 * Classificação de torneio ENCERRADO para as telas client (aba Classificação, ficha
 * do enxadrista). Sai do cache do servidor e também da CDN, em vez de cada navegador
 * baixar a classificação inteira direto do Supabase (ver lib/data/finished-cache.ts).
 *
 * Torneio não encerrado (ou não visível sem login) responde 404 sem cache: o
 * navegador cai na leitura normal, ao vivo, pela própria sessão.
 *
 * A resposta leva `Vercel-Cache-Tag` com a etiqueta do torneio: sem ela, limpar o
 * cache do torneio (lib/data/purge-tournament-cache.ts) não alcançava a cópia da
 * CDN, que seguia servindo a classificação velha por até 6 h (Brasileiro, 2026-12-12).
 */
export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const notCached = { headers: { 'Cache-Control': 'no-store' } };

  if (!(await isTournamentFinished(id))) {
    return NextResponse.json({ error: 'not_finished' }, { status: 404, ...notCached });
  }
  const rows = await getFinishedStandings(id);
  if (!rows) return NextResponse.json({ error: 'unavailable' }, { status: 503, ...notCached });

  return NextResponse.json(rows, {
    headers: {
      'Cache-Control': `public, max-age=300, s-maxage=${FINISHED_CACHE_SECONDS}, stale-while-revalidate=86400`,
      'Vercel-Cache-Tag': tournamentCacheTag(id),
    },
  });
}
