/** Decisões puras do teste gratuito. O banco é a fonte da verdade; aqui só se calcula prazo e lembrete. */
export const TRIAL_REMINDER_KINDS = ['d7', 'd3', 'd1', 'ended'] as const;
export type TrialReminderKind = (typeof TRIAL_REMINDER_KINDS)[number];

const DAY_MS = 24 * 60 * 60 * 1000;
/** Depois do fim, o aviso "terminou" ainda vale por este tempo (rodadas atrasadas do job). */
export const ENDED_GRACE_DAYS = 3;

/** Dias inteiros que faltam (arredonda para cima; 0 quando já acabou). */
export function trialDaysLeft(endsAt: string | Date, now: Date = new Date()): number {
  const diff = new Date(endsAt).getTime() - now.getTime();
  return diff <= 0 ? 0 : Math.ceil(diff / DAY_MS);
}

export function isTrialActive(endsAt: string | Date, now: Date = new Date()): boolean {
  return new Date(endsAt).getTime() > now.getTime();
}

/**
 * Qual lembrete cabe AGORA: só o mais urgente, para que um job atrasado não dispare
 * 7, 3 e 1 dia de uma vez. Aos 30 dias: dia 23 → d7, 27 → d3, 29 → d1, 30+ → ended.
 */
export function reminderKindForNow(endsAt: string | Date, now: Date = new Date()): TrialReminderKind | null {
  const diff = new Date(endsAt).getTime() - now.getTime();
  if (diff <= 0) return -diff <= ENDED_GRACE_DAYS * DAY_MS ? 'ended' : null;
  if (diff <= 1 * DAY_MS) return 'd1';
  if (diff <= 3 * DAY_MS) return 'd3';
  if (diff <= 7 * DAY_MS) return 'd7';
  return null;
}

export interface TrialReminderMessage {
  subject: string;
  /** Linha curta, usada como corpo do push. */
  summary: string;
  /** Parágrafos do e-mail, sem HTML. */
  paragraphs: string[];
  ctaLabel: string;
}

/** O que continua e o que o plano libera, por plano (o texto padrão é o do Organizador). */
const TRIAL_COPY: Record<string, { keep: string; d7: string; d3: string; ended: string; endedSummary: string }> = {
  organizer: {
    keep: 'Os torneios que você já tornou Premium continuam Premium, e nenhum dado é apagado.',
    d7: 'Para seguir criando torneios Premium depois dessa data, assine o plano.',
    d3: 'Assine antes do fim para não interromper novos torneios Premium.',
    ended: 'Para criar ou promover novos torneios Premium, assine o plano quando quiser.',
    endedSummary: 'Assine para criar novos torneios Premium.',
  },
  player: {
    keep: 'Nenhum dado da sua conta é apagado.',
    d7: 'Para seguir vendo o histórico completo dos enxadristas depois dessa data, assine o plano.',
    d3: 'Assine antes do fim para não perder o histórico completo dos enxadristas.',
    ended: 'O histórico completo dos enxadristas volta quando você assinar.',
    endedSummary: 'Assine para voltar a ver o histórico completo.',
  },
  teacher: {
    keep: 'Seus alunos, grupos e anotações continuam salvos. Sem o plano, a área volta ao limite gratuito de 5 alunos para novos cadastros nos grupos.',
    d7: 'Para seguir com alunos sem limite, inscrição em lote e seus alunos em cada torneio, assine o plano.',
    d3: 'Assine antes do fim para não perder a inscrição em lote e o acompanhamento dos alunos nos torneios.',
    ended: 'A inscrição em lote e o acompanhamento dos alunos nos torneios voltam quando você assinar.',
    endedSummary: 'Assine para voltar a inscrever os alunos em lote.',
  },
};

export function trialReminderMessage(kind: TrialReminderKind, planName: string, endsAt: string | Date, planCode = 'organizer'): TrialReminderMessage {
  const date = new Date(endsAt).toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit', year: 'numeric', timeZone: 'America/Campo_Grande' });
  const copy = TRIAL_COPY[planCode] ?? TRIAL_COPY.organizer;
  switch (kind) {
    case 'd7':
      return {
        subject: `Seu teste do plano ${planName} termina em 7 dias`,
        summary: `Seu teste grátis do ${planName} termina em ${date}.`,
        paragraphs: [`Seu teste gratuito do plano ${planName} termina em ${date}.`, copy.keep, copy.d7],
        ctaLabel: 'Ver planos',
      };
    case 'd3':
      return {
        subject: `Faltam 3 dias para o fim do seu teste do plano ${planName}`,
        summary: `Faltam 3 dias: o teste do ${planName} termina em ${date}.`,
        paragraphs: [`Faltam 3 dias para o fim do seu teste do plano ${planName} (${date}).`, copy.keep, copy.d3],
        ctaLabel: 'Assinar',
      };
    case 'd1':
      return {
        subject: `Último dia: seu teste do plano ${planName} termina amanhã`,
        summary: `Último dia do teste do ${planName}.`,
        paragraphs: [`Seu teste do plano ${planName} termina amanhã (${date}).`, copy.keep, 'Assine hoje para continuar sem interrupção.'],
        ctaLabel: 'Assinar agora',
      };
    case 'ended':
      return {
        subject: `Seu teste do plano ${planName} terminou`,
        summary: `O teste do ${planName} terminou. ${copy.endedSummary}`,
        paragraphs: [`Seu teste gratuito do plano ${planName} terminou em ${date}.`, copy.keep, copy.ended],
        ctaLabel: 'Assinar',
      };
  }
}
