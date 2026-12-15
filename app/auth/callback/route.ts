import { NextRequest, NextResponse } from 'next/server';
import { createClient } from '@/lib/supabase/server';
import { loginContinuationPath } from '@/lib/auth/login-destination';

// Volta do OAuth (Google): troca o `code` da URL pela sessão (grava cookie
// via createClient — mesmo client cookie-based usado no resto do app) e
// passa pelo mesmo destino pós-login dos outros métodos. handle_new_user
// (migration 001) já cuida de criar a linha em user_profiles pra conta nova,
// igual faz pra cadastro por e-mail/senha — mesmo trigger, não importa a
// origem do auth.users.
export async function GET(request: NextRequest) {
  const { searchParams, origin } = new URL(request.url);
  const code = searchParams.get('code');

  // Login do app Gambito Lite (PKCE feito no próprio app): não troca o código aqui — o
  // verificador está no celular. Só devolve o `code` para o app pelo link dele. Passar por
  // esta rota evita cadastrar um endereço novo de retorno no Supabase.
  if (searchParams.get('lite') === '1') {
    const app = new URL('br.com.gambitotorneios.lite://login-callback');
    for (const key of ['code', 'error', 'error_description']) {
      const v = searchParams.get(key);
      if (v) app.searchParams.set(key, v);
    }
    return NextResponse.redirect(app.toString());
  }

  if (code) {
    const supabase = await createClient();
    const { error } = await supabase.auth.exchangeCodeForSession(code);
    if (!error) {
      return NextResponse.redirect(new URL(loginContinuationPath({
        next: searchParams.get('next'),
        locale: searchParams.get('locale'),
      }), origin));
    }
    console.error('[auth/callback] exchangeCodeForSession falhou:', error.message);
  }

  return NextResponse.redirect(`${origin}/entrar?error=oauth`);
}
