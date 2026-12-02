import { NextRequest, NextResponse } from 'next/server';
import { createAdminClient } from '@/lib/supabase/server';
import { requireCronSecret } from '@/lib/api/guards';
import { sendUserNotification } from '@/lib/push';
import { emailConfigured, renderReminderEmail, sendEmail } from '@/lib/email/resend';
import { unsubscribeUrl } from '@/lib/email/unsubscribe';
import { reminderKindForNow, trialReminderMessage, type TrialReminderKind } from '@/lib/billing/trial';

// Lembretes do teste gratuito (push e e-mail), uma vez por tipo e canal. Chamada pelo worker
// cron-import com o segredo de cron, como os alertas de torneio. Só o lembrete mais urgente cabe
// em cada rodada, e trial_notifications (trial, tipo, canal) garante que ninguém recebe duas vezes.
export const maxDuration = 60;

const MIN_HOURS = 6;
const LAST_RUN_KEY = 'trial_reminders_last_run';

type Channel = 'push' | 'email';

export async function POST(request: NextRequest) {
  const denied = requireCronSecret(request);
  if (denied) return denied;

  const admin = createAdminClient();
  const { data: flag } = await admin.from('app_settings').select('value').eq('key', 'trials_enabled').maybeSingle();
  if (flag?.value !== true) return NextResponse.json({ skipped: 'trials_disabled' });

  // O worker chama a cada poucos minutos; aqui só roda de MIN_HOURS em MIN_HOURS (?force=1 ignora).
  const now = Date.now();
  if (request.nextUrl.searchParams.get('force') !== '1') {
    const { data: last } = await admin.from('app_settings').select('value').eq('key', LAST_RUN_KEY).maybeSingle();
    const lastRun = typeof last?.value === 'string' ? Date.parse(last.value) : NaN;
    if (Number.isFinite(lastRun) && now - lastRun < MIN_HOURS * 3_600_000) return NextResponse.json({ skipped: 'recent_run' });
  }
  await admin.from('app_settings').upsert({ key: LAST_RUN_KEY, value: new Date(now).toISOString() }, { onConflict: 'key' });

  const { data: trials, error } = await admin.from('subscription_trials')
    .select('id, user_id, plan_id, ends_at, plans(name, code)')
    .gte('ends_at', new Date(now - 4 * 86_400_000).toISOString())
    .lte('ends_at', new Date(now + 8 * 86_400_000).toISOString())
    .is('converted_at', null);
  if (error) return NextResponse.json({ error: 'Não foi possível consultar os testes.' }, { status: 500 });

  const appUrl = process.env.NEXT_PUBLIC_APP_URL ?? 'https://www.gambitotorneios.com.br';
  const result = { checked: trials?.length ?? 0, push: 0, email: 0, failed: 0 };

  // Reserva (trial, tipo, canal) antes de enviar; se o envio falhar, devolve a reserva para tentar na próxima.
  async function claim(trialId: string, kind: TrialReminderKind, channel: Channel): Promise<boolean> {
    const { error: claimError } = await admin.from('trial_notifications').insert({ trial_id: trialId, kind, channel });
    if (!claimError) return true;
    if ((claimError as { code?: string }).code === '23505') return false;
    throw claimError;
  }
  const release = (trialId: string, kind: TrialReminderKind, channel: Channel) =>
    admin.from('trial_notifications').delete().eq('trial_id', trialId).eq('kind', kind).eq('channel', channel);

  for (const trial of trials ?? []) {
    const kind = reminderKindForNow(trial.ends_at);
    if (!kind) continue;
    try {
      const { data: subscribed } = await admin.from('subscriptions').select('id')
        .eq('user_id', trial.user_id).eq('plan_id', trial.plan_id).eq('status', 'active').limit(1).maybeSingle();
      if (subscribed) continue;
      const { data: profile } = await admin.from('user_profiles')
        .select('email, trial_email_opt_out').eq('id', trial.user_id).maybeSingle();
      const plan = trial.plans as { name: string; code: string } | null;
      const message = trialReminderMessage(kind, plan?.name ?? 'Gambito', trial.ends_at, plan?.code);

      if (await claim(trial.id, kind, 'push')) {
        try {
          await sendUserNotification(trial.user_id, { title: message.subject, body: message.summary, url: '/planos' });
          result.push += 1;
        } catch (err) {
          await release(trial.id, kind, 'push');
          result.failed += 1;
          console.error('[trial-reminders] push', (err as Error).message);
        }
      }

      if (profile?.email && !profile.trial_email_opt_out && emailConfigured()) {
        const optOut = unsubscribeUrl(trial.user_id, appUrl);
        if (optOut && await claim(trial.id, kind, 'email')) {
          const { html, text } = renderReminderEmail({
            paragraphs: message.paragraphs, ctaLabel: message.ctaLabel, ctaUrl: `${appUrl}/planos`, unsubscribeUrl: optOut,
          });
          const sent = await sendEmail({ to: profile.email, subject: message.subject, html, text, unsubscribeUrl: optOut });
          if (sent.ok) result.email += 1;
          else {
            await release(trial.id, kind, 'email');
            result.failed += 1;
            console.error('[trial-reminders] email', sent.error);
          }
        }
      }
    } catch (err) {
      result.failed += 1;
      console.error('[trial-reminders]', trial.id, (err as Error).message);
    }
  }
  return NextResponse.json(result);
}
