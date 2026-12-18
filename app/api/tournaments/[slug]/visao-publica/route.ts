import { NextResponse, type NextRequest } from 'next/server';
import { PUBLIC_VIEW_COOKIE } from '@/lib/tournament/public-view';

/**
 * Liga e desliga o "ver como o público" de um torneio.
 * GET .../visao-publica          liga (cookie com o slug) e abre a página pública.
 * GET .../visao-publica?voltar=1 desliga e volta para o painel.
 * Só muda um cookie do próprio navegador: não dá acesso a nada; o painel continua
 * protegido por is_tournament_manager.
 */
export async function GET(req: NextRequest, { params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const safe = encodeURIComponent(slug);
  const voltar = req.nextUrl.searchParams.get('voltar') === '1';
  const res = NextResponse.redirect(new URL(voltar ? `/admin/torneios/${safe}` : `/torneios/${safe}?visao=geral`, req.url));
  if (voltar) res.cookies.delete(PUBLIC_VIEW_COOKIE);
  else res.cookies.set(PUBLIC_VIEW_COOKIE, slug, { path: '/', maxAge: 2 * 60 * 60, httpOnly: true, sameSite: 'lax' });
  return res;
}
