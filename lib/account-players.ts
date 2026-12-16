import { z } from 'zod';

/**
 * Enxadristas da conta (migration 20261130120000): a conta cadastra ela mesma ("self",
 * no máximo um) e outras pessoas, filhos ou alunos ("other"). A ficha é privada da conta
 * e preenche a inscrição. `player_id` aponta para o cadastro global quando o CBX/FIDE já
 * existe nele (histórico) ou depois da primeira inscrição aprovada.
 *
 * "student" (migration 20261201230000) é aluno do professor: fica na área do professor
 * (/grupos) e a inscrição aprovada não cria vínculo da conta com o enxadrista.
 */

export type AccountPlayerRelation = 'self' | 'other' | 'student';

export interface AccountPlayer {
  id: string;
  relation: AccountPlayerRelation;
  full_name: string;
  birth_year: number | null;
  sex: 'm' | 'w' | null;
  city: string | null;
  state: string | null;
  club_or_school: string | null;
  federation: string | null;
  cbx_id: string | null;
  fide_id: string | null;
  player_id: string | null;
  /** Foto guardada na ficha (migration 20261216180000); muda a URL da miniatura. */
  photo_updated_at?: string | null;
}

export const ACCOUNT_PLAYER_COLUMNS =
  'id, relation, full_name, birth_year, sex, city, state, club_or_school, federation, cbx_id, fide_id, player_id, photo_updated_at';

const CURRENT_YEAR = new Date().getFullYear();

const optionalText = (max: number) =>
  z.string().trim().max(max).nullable().optional().transform((v) => (v ? v : null));
const optionalDigits = z
  .string().trim().regex(/^\d*$/, 'Apenas números').max(15).nullable().optional()
  .transform((v) => (v ? v : null));

export const accountPlayerFields = {
  relation: z.enum(['self', 'other', 'student']),
  full_name: z.string().trim().min(2, 'Informe o nome').max(160),
  birth_year: z.number().int().min(1900).max(CURRENT_YEAR).nullable().optional().transform((v) => v ?? null),
  sex: z.enum(['m', 'w']).nullable().optional().transform((v) => v ?? null),
  city: optionalText(80),
  state: z.string().trim().regex(/^[A-Za-z]{2}$/).nullable().optional().or(z.literal(''))
    .transform((v) => (v ? v.toUpperCase() : null)),
  club_or_school: optionalText(160),
  federation: z.string().trim().regex(/^[A-Za-z]{3}$/).nullable().optional().or(z.literal(''))
    .transform((v) => (v ? v.toUpperCase() : null)),
  cbx_id: optionalDigits,
  fide_id: optionalDigits,
};

export const accountPlayerSchema = z.object(accountPlayerFields).strict();
export const accountPlayerPatchSchema = z.object(accountPlayerFields).partial().strict();

export type AccountPlayerInput = z.infer<typeof accountPlayerSchema>;

/** Mensagem para o usuário a partir do erro do banco (índices únicos da tabela). */
export function accountPlayerErrorMessage(error: { code?: string; message?: string } | null): string {
  const msg = error?.message ?? '';
  if (error?.code === '23505' && msg.includes('one_self')) return 'Você já tem um enxadrista marcado como "eu". Marque este como outra pessoa.';
  if (error?.code === '23505' && msg.includes('user_player')) return 'Esse enxadrista já está cadastrado na sua conta.';
  return 'Não foi possível salvar o enxadrista. Tente de novo.';
}

export const relationLabel = (r: AccountPlayerRelation) => (r === 'self' ? 'Eu' : r === 'student' ? 'Aluno' : 'Outra pessoa');

/** "Eu" no topo, depois as outras pessoas por nome. */
export function sortAccountPlayers<T extends Pick<AccountPlayer, 'relation' | 'full_name'>>(list: T[]): T[] {
  return [...list].sort((a, b) =>
    Number(b.relation === 'self') - Number(a.relation === 'self') || a.full_name.localeCompare(b.full_name, 'pt-BR'));
}
