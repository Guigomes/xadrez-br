import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { requireAdmin } from '@/lib/api/guards';
import { createAdminClient } from '@/lib/supabase/server';

export const dynamic = 'force-dynamic';
const headers = { 'Cache-Control': 'private, no-store' };

/** Painel do Dev: testes gratuitos (lista), parâmetros por plano e extensão de prazo/cota. */
export async function GET() {
  const gate = await requireAdmin();
  if (!gate.ok) return gate.response;
  const admin = createAdminClient();
  const [trials, plans, setting] = await Promise.all([
    admin.from('subscription_trials')
      .select('id, user_id, plan_id, started_at, ends_at, premium_quota, premium_used, converted_at, plans(name, code)')
      .order('ends_at', { ascending: true }).limit(300),
    admin.from('plans').select('id, code, name, trial_days, trial_premium_quota').order('sort_order'),
    admin.from('app_settings').select('value').eq('key', 'trials_enabled').maybeSingle(),
  ]);
  if (trials.error || plans.error || setting.error) {
    return NextResponse.json({ error: 'Não foi possível carregar os testes.' }, { status: 500, headers });
  }
  const ids = [...new Set((trials.data ?? []).map((t) => t.user_id))];
  const { data: profiles } = ids.length
    ? await admin.from('user_profiles').select('id, full_name, email').in('id', ids)
    : { data: [] as { id: string; full_name: string | null; email: string | null }[] };
  const byId = new Map((profiles ?? []).map((p) => [p.id, p]));
  return NextResponse.json({
    trialsEnabled: setting.data?.value === true,
    plans: plans.data ?? [],
    trials: (trials.data ?? []).map((t) => ({
      id: t.id, plan: (t.plans as { name: string } | null)?.name ?? '?', started_at: t.started_at, ends_at: t.ends_at,
      premium_quota: t.premium_quota, premium_used: t.premium_used, converted_at: t.converted_at,
      name: byId.get(t.user_id)?.full_name ?? null, email: byId.get(t.user_id)?.email ?? null,
    })),
  }, { headers });
}

const schema = z.discriminatedUnion('action', [
  z.object({ action: z.literal('extend'), trialId: z.string().uuid(), addDays: z.number().int().min(0).max(365), addQuota: z.number().int().min(0).max(50) }),
  z.object({ action: z.literal('plan'), planId: z.string().uuid(), trialDays: z.number().int().min(1).max(365).nullable(), quota: z.number().int().min(0).max(50) }),
  z.object({ action: z.literal('enabled'), enabled: z.boolean() }),
]);

export async function POST(request: NextRequest) {
  const gate = await requireAdmin();
  if (!gate.ok) return gate.response;
  const parsed = schema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: 'Dados inválidos.' }, { status: 400, headers });
  const admin = createAdminClient();
  const body = parsed.data;

  if (body.action === 'extend') {
    const { data: trial, error } = await admin.from('subscription_trials')
      .select('ends_at, premium_quota').eq('id', body.trialId).maybeSingle();
    if (error || !trial) return NextResponse.json({ error: 'Teste não encontrado.' }, { status: 404, headers });
    // Estende a partir do fim atual ou de agora, o que for mais tarde (reabre um teste vencido).
    const base = Math.max(new Date(trial.ends_at).getTime(), Date.now());
    const { error: updateError } = await admin.from('subscription_trials').update({
      ends_at: new Date(base + body.addDays * 86_400_000).toISOString(),
      premium_quota: trial.premium_quota + body.addQuota,
    }).eq('id', body.trialId);
    if (updateError) return NextResponse.json({ error: 'Não foi possível estender o teste.' }, { status: 500, headers });
  } else if (body.action === 'plan') {
    const { error } = await admin.from('plans').update({ trial_days: body.trialDays, trial_premium_quota: body.quota }).eq('id', body.planId);
    if (error) return NextResponse.json({ error: 'Não foi possível salvar o plano.' }, { status: 500, headers });
  } else {
    const { error } = await admin.from('app_settings').upsert({ key: 'trials_enabled', value: body.enabled }, { onConflict: 'key' });
    if (error) return NextResponse.json({ error: 'Não foi possível salvar o interruptor.' }, { status: 500, headers });
  }
  return NextResponse.json({ ok: true }, { headers });
}
