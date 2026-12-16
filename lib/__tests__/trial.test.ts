import { afterEach, describe, expect, it } from 'vitest';
import { isTrialActive, reminderKindForNow, trialDaysLeft, trialReminderMessage } from '../billing/trial';
import { unsubscribeToken, unsubscribeUrl, verifyUnsubscribeToken } from '../email/unsubscribe';
import { renderReminderEmail } from '../email/resend';

const DAY = 86_400_000;
const start = new Date('2026-12-01T12:00:00Z');
const endsAt = new Date(start.getTime() + 30 * DAY);
const at = (days: number) => new Date(start.getTime() + days * DAY);

describe('teste gratuito: prazo e lembrete', () => {
  it('conta os dias que faltam e a vigência', () => {
    expect(trialDaysLeft(endsAt, start)).toBe(30);
    expect(trialDaysLeft(endsAt, at(29.5))).toBe(1);
    expect(trialDaysLeft(endsAt, at(31))).toBe(0);
    expect(isTrialActive(endsAt, at(29.9))).toBe(true);
    expect(isTrialActive(endsAt, at(30))).toBe(false);
  });

  it('em 30 dias: nada até o dia 23, depois d7, d3, d1 e ended', () => {
    expect(reminderKindForNow(endsAt, at(10))).toBeNull();
    expect(reminderKindForNow(endsAt, at(22.9))).toBeNull();
    expect(reminderKindForNow(endsAt, at(23))).toBe('d7');
    expect(reminderKindForNow(endsAt, at(26.9))).toBe('d7');
    expect(reminderKindForNow(endsAt, at(27))).toBe('d3');
    expect(reminderKindForNow(endsAt, at(29))).toBe('d1');
    expect(reminderKindForNow(endsAt, at(30))).toBe('ended');
    expect(reminderKindForNow(endsAt, at(32.9))).toBe('ended');
    expect(reminderKindForNow(endsAt, at(33.1))).toBeNull();
  });

  it('job atrasado manda só o lembrete mais urgente, nunca vários', () => {
    expect(reminderKindForNow(endsAt, at(29.5))).toBe('d1');
  });

  it('mensagens citam o plano e a data e dizem que o Premium continua', () => {
    for (const kind of ['d7', 'd3', 'd1', 'ended'] as const) {
      const message = trialReminderMessage(kind, 'Organizador', endsAt);
      expect(message.subject).toContain('Organizador');
      expect(message.paragraphs.join(' ')).toContain('continuam Premium');
      expect(message.paragraphs.join(' ')).toMatch(/\d{2}\/\d{2}\/\d{4}/);
    }
  });

  it('e-mail em HTML escapa o conteúdo e traz o descadastro', () => {
    const { html, text } = renderReminderEmail({
      paragraphs: ['Plano <b>X</b> & cia'], ctaLabel: 'Assinar', ctaUrl: 'https://x.test/planos', unsubscribeUrl: 'https://x.test/u?u=1&t=2',
    });
    expect(html).toContain('Plano &lt;b&gt;X&lt;/b&gt; &amp; cia');
    expect(html).toContain('Deixar de receber lembretes por e-mail');
    expect(text).toContain('https://x.test/planos');
  });
});

describe('descadastro dos lembretes por e-mail', () => {
  const old = process.env.CRON_PUSH_SECRET;
  const oldUnsub = process.env.EMAIL_UNSUBSCRIBE_SECRET;
  afterEach(() => {
    if (old === undefined) delete process.env.CRON_PUSH_SECRET; else process.env.CRON_PUSH_SECRET = old;
    if (oldUnsub === undefined) delete process.env.EMAIL_UNSUBSCRIBE_SECRET; else process.env.EMAIL_UNSUBSCRIBE_SECRET = oldUnsub;
  });

  it('o token é da conta e do segredo', () => {
    delete process.env.EMAIL_UNSUBSCRIBE_SECRET;
    process.env.CRON_PUSH_SECRET = 'segredo-a';
    const token = unsubscribeToken('11111111-1111-1111-1111-111111111111')!;
    expect(verifyUnsubscribeToken('11111111-1111-1111-1111-111111111111', token)).toBe(true);
    expect(verifyUnsubscribeToken('22222222-2222-2222-2222-222222222222', token)).toBe(false);
    expect(verifyUnsubscribeToken('11111111-1111-1111-1111-111111111111', 'x')).toBe(false);
    process.env.CRON_PUSH_SECRET = 'segredo-b';
    expect(verifyUnsubscribeToken('11111111-1111-1111-1111-111111111111', token)).toBe(false);
  });

  it('sem segredo configurado não gera link', () => {
    delete process.env.EMAIL_UNSUBSCRIBE_SECRET;
    delete process.env.CRON_PUSH_SECRET;
    expect(unsubscribeUrl('11111111-1111-1111-1111-111111111111', 'https://x.test')).toBeNull();
  });
});
