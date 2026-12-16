import { z } from 'zod';

const emailSchema = z.string().trim().max(254).email().transform((email) => email.toLowerCase());

export const accountDeletionRequest = z.discriminatedUnion('action', [
  z.object({ action: z.literal('preview'), email: emailSchema }).strict(),
  z.object({
    action: z.literal('delete'),
    email: emailSchema,
    targetId: z.string().uuid(),
    confirmation: emailSchema,
  }).strict(),
]);

export const deletionBlockerLabels = {
  protected_account: 'A própria conta e as contas Dev são protegidas.',
  tournaments: 'A conta é responsável por torneios, séries ou backups. Resolva a responsabilidade por eles antes.',
  registrations: 'Há inscrições vinculadas à conta ou ao e-mail. Elas precisam ser tratadas sem perder o histórico dos torneios.',
  financial: 'Há registros financeiros. Eles precisam ser preservados.',
  shared_records: 'Há registros esportivos compartilhados ou vínculos no Gambito Lite que precisam ser tratados antes.',
  files: 'Há arquivos, fotos ou relatórios vinculados. Eles precisam ser avaliados antes.',
} as const;

const count = z.number().int().nonnegative();
type DeletionBlocker = keyof typeof deletionBlockerLabels;
export const accountDeletionPreview = z.object({
  status: z.enum(['ready', 'blocked']),
  id: z.string().uuid(),
  email: emailSchema,
  name: z.string().nullable(),
  blockers: z.array(z.enum(Object.keys(deletionBlockerLabels) as [DeletionBlocker, ...DeletionBlocker[]])),
  counts: z.object({ players: count, groups: count, conversations: count, notifications: count }),
});

export type AccountDeletionPreview = z.infer<typeof accountDeletionPreview>;
