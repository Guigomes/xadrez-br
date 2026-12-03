import type { Database } from '@/types/database.generated';

/** Aluno do professor com a situação no torneio (get_my_students_for_tournament, migration 20261202150000). */
export type TournamentStudent = Database['public']['Functions']['get_my_students_for_tournament']['Returns'][number];

export type BatchOutcome = 'registered' | 'waitlisted' | 'skipped' | 'error';

export interface BatchRegistrationResult {
  account_player_id: string | null;
  player_id: string | null;
  full_name: string;
  outcome: BatchOutcome;
  message?: string;
}

/** Chave estável do aluno na tela: a ficha quando existe, senão o enxadrista do cadastro. */
export const studentKey = (s: Pick<TournamentStudent, 'account_player_id' | 'player_id'>) =>
  s.account_player_id ?? `p:${s.player_id}`;

export const SITUATION_LABEL: Record<string, string> = {
  participant: 'Já participa',
  registered: 'Já inscrito',
  waitlisted: 'Na lista de espera',
};

export const OUTCOME_LABEL: Record<BatchOutcome, string> = {
  registered: 'Inscrito',
  waitlisted: 'Lista de espera',
  skipped: 'Pulado',
  error: 'Não inscrito',
};

/** Nomes dos grupos do professor presentes na lista, em ordem alfabética. */
export function studentGroupNames(students: Pick<TournamentStudent, 'group_names'>[]): string[] {
  return [...new Set(students.flatMap((s) => s.group_names ?? []))].sort((a, b) => a.localeCompare(b, 'pt-BR'));
}

/** Filtro por grupo: '' = todos; '__none' = alunos fora de grupo. */
export function filterStudentsByGroup<T extends Pick<TournamentStudent, 'group_names'>>(students: T[], group: string): T[] {
  if (!group) return students;
  if (group === '__none') return students.filter((s) => !s.group_names?.length);
  return students.filter((s) => s.group_names?.includes(group));
}

/** Mensagem do banco (gatilhos da inscrição) em texto para o professor. */
export function registrationErrorMessage(message: string): string {
  if (message.includes('row-level security')) return 'As inscrições não estão abertas para este torneio.';
  if (message.includes('PAYMENT_RECEIPT_REQUIRED')) return 'Falta o comprovante de pagamento.';
  if (message.includes('CBX_ID_REQUIRED')) return 'Este torneio exige o ID CBX.';
  if (message.includes('TOURNAMENT_FULL')) return 'As vagas do torneio acabaram.';
  if (message.includes('ACCOUNT_PLAYER_NOT_OWNED')) return 'Aluno não encontrado na sua conta.';
  return 'Não foi possível inscrever.';
}
