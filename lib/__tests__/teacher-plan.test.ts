import { describe, expect, it, vi } from 'vitest';

vi.mock('@/lib/supabase/client', () => ({ createClient: () => ({}) }));

import { formatPlanPrice, resolveBillingAvailability, subscriptionSalesAllowed } from '../billing/organizer';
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
});
