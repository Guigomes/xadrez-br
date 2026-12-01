import { createHmac, timingSafeEqual } from 'node:crypto';

/** Link de descadastro sem login: HMAC do id da conta. Não revela nada e não expira (descadastro é seguro). */
function secret(): string | null {
  return process.env.EMAIL_UNSUBSCRIBE_SECRET || process.env.CRON_PUSH_SECRET || null;
}

export function unsubscribeToken(userId: string): string | null {
  const key = secret();
  return key ? createHmac('sha256', key).update(`unsubscribe:${userId}`).digest('base64url') : null;
}

export function verifyUnsubscribeToken(userId: string, token: string): boolean {
  const expected = unsubscribeToken(userId);
  if (!expected || !token) return false;
  const a = Buffer.from(expected);
  const b = Buffer.from(token);
  return a.length === b.length && timingSafeEqual(a, b);
}

export function unsubscribeUrl(userId: string, appUrl: string): string | null {
  const token = unsubscribeToken(userId);
  return token ? `${appUrl}/api/email/unsubscribe?u=${encodeURIComponent(userId)}&t=${encodeURIComponent(token)}` : null;
}
