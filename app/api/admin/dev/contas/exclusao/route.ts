import { NextResponse } from 'next/server';
import { requireAdmin } from '@/lib/api/guards';
import { accountDeletionPreview, accountDeletionRequest } from '@/lib/admin/account-deletion';

function reply(data: object, status = 200) {
  return NextResponse.json(data, { status, headers: { 'Cache-Control': 'no-store' } });
}

export async function POST(request: Request) {
  const gate = await requireAdmin();
  if (!gate.ok) return gate.response;

  if (request.headers.get('content-type')?.split(';')[0].trim().toLowerCase() !== 'application/json') {
    return reply({ error: 'Use o formulário do painel Dev.' }, 415);
  }
  const parsed = accountDeletionRequest.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return reply({ error: 'Confira o e-mail e faça a busca novamente.' }, 400);
  const input = parsed.data;
  if (input.action === 'delete' && input.email !== input.confirmation) {
    return reply({ error: 'O e-mail digitado não corresponde à conta selecionada.' }, 400);
  }

  const { data, error } = await gate.supabase.rpc('dev_delete_account', {
    p_email: input.email,
    ...(input.action === 'delete' ? { p_target_id: input.targetId, p_confirmation: input.confirmation } : {}),
  });
  if (error) {
    if (error.code === '42501') return reply({ error: 'Restrito a administradores com sessão ativa.' }, 403);
    if (error.code === '23503' || error.hint === 'FINANCIAL_HISTORY' || error.message === 'ACCOUNT_CHANGED') {
      return reply({ error: 'A conta mudou ou ganhou um vínculo protegido. Nada foi apagado. Busque a conta de novo.' }, 409);
    }
    return reply({ error: 'Não deu pra concluir agora. Confira o estado da conta com uma nova busca.' }, 503);
  }

  const preview = accountDeletionPreview.safeParse(data);
  if (preview.success) {
    if (input.action === 'preview') return reply({ preview: preview.data });
    if (preview.data.status === 'blocked') {
      return reply({ preview: preview.data, error: 'Há vínculos protegidos. Nada foi apagado.' }, 409);
    }
  }

  const status = !Array.isArray(data) && typeof data === 'object' && data !== null ? data.status : null;
  if (status === 'deleted' && input.action === 'delete') return reply({ deleted: true });
  if (status === 'not_found') return reply({ error: 'Nenhuma conta ativa no Gambito com esse e-mail.' }, 404);
  if (status === 'ambiguous') return reply({ error: 'Mais de uma conta usa esse e-mail. A exclusão foi bloqueada.' }, 409);
  if (status === 'stale') return reply({ error: 'A conta associada a esse e-mail mudou. Busque novamente.' }, 409);
  if (status === 'invalid_email' || status === 'confirmation_required') {
    return reply({ error: 'Confira o e-mail de confirmação e tente novamente.' }, 400);
  }
  return reply({ error: 'Resposta inesperada. Busque a conta de novo para conferir o estado.' }, 503);
}
