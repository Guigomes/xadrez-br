import { NextRequest, NextResponse } from 'next/server';
import { getPathname } from '@/i18n/navigation';
import { getAccountLoginDestination } from '@/lib/account-interests';
import { getInternalLoginNext, getLoginLocale } from '@/lib/auth/login-destination';
import { createClient } from '@/lib/supabase/server';

/** Todos os métodos entram aqui com o cookie de sessão já gravado. */
export async function GET(request: NextRequest) {
  const { origin, searchParams } = request.nextUrl;
  const locale = getLoginLocale(searchParams.get('locale') ?? request.cookies.get('NEXT_LOCALE')?.value);
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  const requested = user ? getInternalLoginNext(searchParams.get('next'), origin) : undefined;
  const { data: preferences } = user && !requested
    ? await supabase.from('user_profiles').select('account_interests, welcome_seen_at').eq('id', user.id).maybeSingle()
    : { data: null };
  const href = user ? getAccountLoginDestination(preferences) : '/entrar';
  const destination = requested ?? new URL(getPathname({ locale, href }), origin);

  return NextResponse.redirect(destination, { headers: { 'Cache-Control': 'no-store' } });
}
