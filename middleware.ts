import { type NextRequest, NextResponse } from 'next/server';
import createIntlMiddleware from 'next-intl/middleware';
import { routing, stripLocale, getLocalePrefix } from '@/i18n/routing';
import { resolveLocale } from '@/i18n/detect';
import { updateSession } from '@/lib/supabase/middleware';
import { toPortuguesePath } from '@/lib/routing/legacy-paths';
import { hasPublishedNewsSlug } from '@/lib/routing/news-status';
import { isLoginAllowed, loginAllowlist, LOGIN_BLOCKED_MESSAGE } from '@/lib/auth/login-allowlist';

const intlMiddleware = createIntlMiddleware(routing);
const intlNewsMiddleware = createIntlMiddleware({ ...routing, alternateLinks: false, localeCookie: false });
const GUIA_SLUGS = new Set((process.env.GUIA_SLUGS ?? '').split(',').filter(Boolean));
const LOCALE_COOKIE = 'NEXT_LOCALE';
const LOCALE_COOKIE_MAX_AGE = 60 * 60 * 24 * 365;

export async function middleware(request: NextRequest) {
  const { pathname } = request.nextUrl;

  // APIs só passam por aqui para a lista de acesso da homologação
  // (LOGIN_ALLOWLIST). Sem a lista (produção, dev) saem na hora, sem custo.
  // Sem sessão passa (rotas públicas, webhooks); sessão fora da lista = 403.
  if (pathname.startsWith('/api/')) {
    if (!loginAllowlist()) return NextResponse.next();
    const { response, user } = await updateSession(request, NextResponse.next());
    if (user && !isLoginAllowed(user.email)) {
      return NextResponse.json({ error: LOGIN_BLOCKED_MESSAGE }, { status: 403 });
    }
    return response;
  }

  // /guia/<slug> que não existe: 404 de verdade (ver GUIA_SLUGS em next.config.js).
  const guiaMatch = /^(?:\/(?:pt-BR|es|en))?\/guia\/([^/]+)\/?$/.exec(pathname);
  if (guiaMatch && !GUIA_SLUGS.has(guiaMatch[1])) {
    return NextResponse.rewrite(new URL('/pt-BR/guia-inexistente', request.url));
  }

  // O loading do layout pode mandar 200 antes do notFound() de uma notícia dinâmica.
  const newsMatch = /^\/noticias\/([^/]+)\/?$/.exec(stripLocale(pathname));
  if (newsMatch && (request.method === 'GET' || request.method === 'HEAD')
    && await hasPublishedNewsSlug(newsMatch[1]) === false) {
    const locale = getLocalePrefix(pathname) || '/pt-BR';
    return NextResponse.rewrite(new URL(`${locale}/noticia-inexistente`, request.url), {
      status: 404,
      headers: { 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex, follow' },
    });
  }

  // 0. URLs antigas em inglês (/torneios/x/rounds, /admin/tournaments/...) viraram
  // português — redireciona para a nova mantendo idioma e query, para link
  // compartilhado, QR code e notificação já enviada não quebrarem.
  const bareForLegacy = stripLocale(pathname);
  const portuguese = toPortuguesePath(bareForLegacy);
  if (portuguese !== bareForLegacy) {
    const url = request.nextUrl.clone();
    url.pathname = `${getLocalePrefix(pathname)}${portuguese}`;
    return NextResponse.redirect(url, 308);
  }
  const hasLocalePrefix = routing.locales.some(
    (l) => pathname === `/${l}` || pathname.startsWith(`/${l}/`)
  );
  const isNewsPage = /^\/noticias(?:\/|$)/.test(bareForLegacy);

  // 1. Decide o locale-alvo pra quem chegou SEM prefixo na URL. Cookie
  // (escolha explícita, já feita antes) tem prioridade sobre geo/Accept-
  // Language (resolveLocale, primeira visita) — docs/plano-i18n.md §1.4.
  // routing.ts tem localeDetection:false de propósito: isso desliga a
  // detecção EMBUTIDA do next-intl (cookie e Accept-Language, as duas —
  // conferido no source da lib), então sem este bloco um cookie NEXT_LOCALE
  // já gravado seria ignorado pela lib e a pessoa veria pt-BR de novo.
  let localeCookieToConfirm: string | null = null;
  // A URL canônica de Notícias precisa abrir em português mesmo com cookie ou geo de outro idioma.
  if (!hasLocalePrefix && !isNewsPage) {
    const cookieValue = request.cookies.get(LOCALE_COOKIE)?.value;
    const validCookie =
      cookieValue && (routing.locales as readonly string[]).includes(cookieValue)
        ? cookieValue
        : null;
    const target =
      validCookie ??
      resolveLocale(
        request.headers.get('x-vercel-ip-country'),
        request.headers.get('accept-language')
      );

    if (target !== routing.defaultLocale) {
      const url = request.nextUrl.clone();
      url.pathname = `/${target}${pathname}`;
      const redirectResponse = NextResponse.redirect(url);
      redirectResponse.cookies.set(LOCALE_COOKIE, target, {
        path: '/',
        maxAge: LOCALE_COOKIE_MAX_AGE,
      });
      return redirectResponse;
    }
    // Alvo é o default (pt-BR): a URL sem prefixo já está certa, não
    // redireciona — mas grava/confirma o cookie pra não reavaliar geo de
    // novo na próxima visita (regra: geo só decide uma vez).
    localeCookieToConfirm = validCookie ?? routing.defaultLocale;
  }

  // 2. next-intl: rewrite interno (sem prefixo -> pt-BR) ou passthrough
  // (prefixo /es|/en explícito, já bate um locale suportado).
  // Notícias ainda são em português em todas as URLs; não anuncie traduções via Link.
  const intlResponse = (isNewsPage ? intlNewsMiddleware : intlMiddleware)(request);
  if (localeCookieToConfirm) {
    intlResponse.cookies.set(LOCALE_COOKIE, localeCookieToConfirm, {
      path: '/',
      maxAge: LOCALE_COOKIE_MAX_AGE,
    });
  }

  // 3. Supabase — usa intlResponse como CARRIER (updateSession não recria a
  // resposta), senão o rewrite/redirect de locale acima seria descartado.
  const { response, user } = await updateSession(request, intlResponse);

  // 3b. Homologação: só as contas de LOGIN_ALLOWLIST usam o site logadas
  // (lib/auth/login-allowlist.ts). A tela de entrar encerra a sessão e avisa.
  if (user && !isLoginAllowed(user.email) && stripLocale(pathname) !== '/entrar') {
    return NextResponse.redirect(new URL(`${getLocalePrefix(pathname)}/entrar?bloqueado=1`, request.url));
  }

  // 4. Redirect "voltar pro último torneio" pra anônimo em '/' — comparado
  // sem o prefixo de locale, preservando o prefixo (se houver) no redirect.
  const bare = stripLocale(pathname);
  if (bare === '/') {
    const bypass = request.nextUrl.searchParams.get('home');
    if (bypass) {
      // Pediu a home explicitamente (logo/atalho): apaga o cookie pra que o
      // próximo `/` limpo — URL digitada, atalho da PWA, "voltar ao início" —
      // também caia na home em vez de voltar pro último torneio.
      response.cookies.set('last_tournament', '', { maxAge: 0, path: '/' });
    } else if (!user) {
      // Só sequestra pro último torneio quem NÃO está logado. Organizador tem
      // a própria home (lista de torneios) e nunca deve ser redirecionado.
      const lastTournament = request.cookies.get('last_tournament')?.value;
      if (lastTournament) {
        // getLocalePrefix, não `pathname.slice(0, pathname.length -
        // bare.length)`: essa subtração quebra pra pathname === `/${locale}`
        // (ex. '/en'), onde stripLocale devolve '/' — a diferença de
        // comprimento sobra 1 char e corta o prefixo errado ('/en' virava
        // '/e'). Ver i18n/routing.ts.
        const localePrefix = getLocalePrefix(pathname);
        return NextResponse.redirect(
          new URL(`${localePrefix}/torneios/${lastTournament}`, request.url)
        );
      }
    }
  }

  return response;
}

export const config = {
  // Roda em toda página navegável — o next-intl precisa ver todas pra
  // decidir/rewritar o locale. As APIs entram só para a lista de acesso da
  // homologação e saem no início da função, sem locale (docs/plano-i18n.md
  // §1.2). Fora do matcher: auth (callback OAuth — alvo fixo cadastrado no
  // Google/Supabase, não pode ganhar prefixo de locale), _next e qualquer
  // arquivo estático (com extensão).
  matcher: ['/((?!auth|_next|.*\\..*).*)'],
};
