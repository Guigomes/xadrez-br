import { describe, expect, it, vi } from 'vitest';

vi.mock('@/lib/supabase/client', () => ({ createClient: () => ({}) }));

import { formatPlanPrice, resolveBillingAvailability, subscriptionSalesAllowed } from '../billing/organizer';
import { trialReminderMessage } from '../billing/trial';
import { formatEntitlementLine } from '../hooks/use-plans';

describe('plano Professor', () => {
  it('só é vendido com teacher_billing_enabled, independente dos outros planos', () => {
    const flags = resolveBillingAvailability([
      { key: 'billing_enabled', value: false }, { key: 'organizer_billing_enabled', value: true },
      { key: 'player_history_billing_enabled', value: true }, { key: 'teacher_billing_enabled', value: true },
    ]);
    expect(flags.teacherBilling).toBe(true);
    expect(subscriptionSalesAllowed('teacher', false, true, true, true)).toBe(true);
    expect(subscriptionSalesAllowed('teacher', false, true, true, false)).toBe(false);
    expect(subscriptionSalesAllowed('organizer', false, false, false, true)).toBe(false);
    expect(resolveBillingAvailability([{ key: 'teacher_billing_enabled', value: 'true' }]).teacherBilling).toBe(false);
  });

  it('mostra preço e benefícios', () => {
    expect(formatPlanPrice({ code: 'teacher', price_cents: 999, currency: 'BRL', billing_interval: 'month' })).toBe('R$ 9,99/mês');
    expect(formatEntitlementLine('teacher.students', null)).toBe('Alunos na área do professor — sem limite');
    expect(formatEntitlementLine('teacher.batch_registration', null)).toBe('Inscrição dos alunos em lote');
  });

  it('lembretes do teste falam dos alunos, não de torneios Premium', () => {
    const endsAt = new Date('2027-01-01T12:00:00Z');
    for (const kind of ['d7', 'd3', 'd1', 'ended'] as const) {
      const message = trialReminderMessage(kind, 'Professor', endsAt, 'teacher');
      const text = [message.subject, message.summary, ...message.paragraphs].join(' ');
      expect(text).toContain('Professor');
      expect(text).toContain('alunos');
      expect(text).not.toContain('Premium');
    }
    expect(trialReminderMessage('d7', 'Enxadrista+', endsAt, 'player').paragraphs.join(' ')).not.toContain('Premium');
    expect(trialReminderMessage('d7', 'Organizador', endsAt).paragraphs.join(' ')).toContain('continuam Premium');
  });
});
