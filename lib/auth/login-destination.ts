import { routing, stripLocale } from '@/i18n/routing';

export function loginContinuationPath({ next, locale }: { next?: string | null; locale?: string | null }): string {
  const query = new URLSearchParams();
  if (next) query.set('next', next);
  if (locale) query.set('locale', locale);
  return query.size ? `/auth/continuar?${query}` : '/auth/continuar';
}

/** O parâmetro de retorno nunca troca a origem nem reentra no fluxo de login. */
export function getInternalLoginNext(next: string | null, origin: string): URL | undefined {
  if (!next?.startsWith('/') || next.startsWith('//')) return;
  try {
    const target = new URL(next, origin);
    if (target.origin !== origin) return;
    if (/^\/(?:entrar|auth)(?:\/|$)/.test(stripLocale(target.pathname))) return;
    return target;
  } catch {
    return undefined;
  }
}

export function getLoginLocale(requested: string | null | undefined) {
  return routing.locales.find((locale) => locale === requested) ?? routing.defaultLocale;
}
