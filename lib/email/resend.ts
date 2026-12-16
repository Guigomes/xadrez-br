/**
 * Envio de e-mail pelo Resend (API HTTP, sem SDK). A chave fica em RESEND_API_KEY e o remetente
 * usa o domínio verificado email.gambitotorneios.com.br. Sem chave, não envia (o chamador decide).
 */
const DEFAULT_FROM = 'Gambito Torneios <avisos@email.gambitotorneios.com.br>';

export interface SendEmailInput {
  to: string;
  subject: string;
  html: string;
  text: string;
  /** Cabeçalho List-Unsubscribe (URL https) para provedores que oferecem o botão de descadastro. */
  unsubscribeUrl?: string;
}

export type SendEmailResult = { ok: true; id: string | null } | { ok: false; error: string; skipped?: boolean };

export function emailConfigured(): boolean {
  return !!process.env.RESEND_API_KEY;
}

export async function sendEmail(input: SendEmailInput): Promise<SendEmailResult> {
  const key = process.env.RESEND_API_KEY;
  if (!key) return { ok: false, skipped: true, error: 'RESEND_API_KEY não configurada' };
  try {
    const res = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        from: process.env.EMAIL_FROM ?? DEFAULT_FROM,
        to: [input.to],
        subject: input.subject,
        html: input.html,
        text: input.text,
        ...(input.unsubscribeUrl ? { headers: { 'List-Unsubscribe': `<${input.unsubscribeUrl}>` } } : {}),
      }),
      signal: AbortSignal.timeout(10_000),
    });
    const body = await res.json().catch(() => ({}));
    if (!res.ok) return { ok: false, error: `Resend HTTP ${res.status}: ${body?.message ?? 'erro'}` };
    return { ok: true, id: body?.id ?? null };
  } catch (err) {
    return { ok: false, error: (err as Error).message };
  }
}

const escapeHtml = (value: string) =>
  value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/** E-mail de lembrete: texto simples e um botão, sem imagens nem anexos. */
export function renderReminderEmail(input: {
  paragraphs: string[]; ctaLabel: string; ctaUrl: string; unsubscribeUrl: string;
}): { html: string; text: string } {
  const body = input.paragraphs.map((p) => `<p style="margin:0 0 14px;line-height:1.5">${escapeHtml(p)}</p>`).join('');
  const html = `<!doctype html><html lang="pt-BR"><body style="margin:0;padding:24px;background:#f6f7f9;font-family:Arial,Helvetica,sans-serif;color:#1f2937">
<div style="max-width:520px;margin:0 auto;background:#ffffff;border-radius:12px;padding:24px">
<p style="margin:0 0 18px;font-weight:bold;color:#166534">Gambito Torneios</p>${body}
<p style="margin:22px 0"><a href="${escapeHtml(input.ctaUrl)}" style="background:#166534;color:#ffffff;text-decoration:none;padding:12px 20px;border-radius:8px;display:inline-block">${escapeHtml(input.ctaLabel)}</a></p>
<p style="margin:0;font-size:12px;color:#6b7280">Você recebeu este aviso por ter um teste gratuito ativo. <a href="${escapeHtml(input.unsubscribeUrl)}" style="color:#6b7280">Deixar de receber lembretes por e-mail</a>.</p>
</div></body></html>`;
  const text = `${input.paragraphs.join('\n\n')}\n\n${input.ctaLabel}: ${input.ctaUrl}\n\nDeixar de receber lembretes por e-mail: ${input.unsubscribeUrl}`;
  return { html, text };
}
