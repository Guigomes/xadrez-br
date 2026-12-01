import { NextRequest, NextResponse } from 'next/server';
import { createAdminClient } from '@/lib/supabase/server';
import { verifyUnsubscribeToken } from '@/lib/email/unsubscribe';

// Descadastro dos lembretes por e-mail do teste gratuito, sem login (link do próprio e-mail).
const page = (title: string, text: string, status = 200) =>
  new NextResponse(
    `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${title}</title></head>` +
    `<body style="font-family:Arial,sans-serif;max-width:480px;margin:48px auto;padding:0 16px;color:#1f2937"><h1 style="font-size:20px">${title}</h1><p>${text}</p></body></html>`,
    { status, headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' } },
  );

export async function GET(request: NextRequest) {
  const userId = request.nextUrl.searchParams.get('u') ?? '';
  const token = request.nextUrl.searchParams.get('t') ?? '';
  if (!/^[0-9a-f-]{36}$/i.test(userId) || !verifyUnsubscribeToken(userId, token)) {
    return page('Link inválido', 'Não foi possível confirmar este link de descadastro.', 400);
  }
  const { error } = await createAdminClient().from('user_profiles').update({ trial_email_opt_out: true }).eq('id', userId);
  if (error) return page('Não foi possível concluir', 'Tente novamente em instantes.', 500);
  return page('Pronto', 'Você não receberá mais lembretes do teste gratuito por e-mail. Os avisos no aplicativo continuam.');
}
