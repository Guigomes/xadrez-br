/** Situação de uma inscrição vista por quem a fez (Minha área e página de inscrição do torneio). */
export function registrationStatusLabel(r: { status: string; is_waitlisted: boolean; payment_status: string }): string {
  if (r.is_waitlisted) return 'Lista de espera';
  if (r.status === 'approved') return 'Aprovada';
  if (r.status === 'rejected') return 'Rejeitada';
  if (r.payment_status === 'pending') return 'Vaga liberada';
  return 'Em análise';
}

export function registrationStatusClass(r: { status: string; is_waitlisted: boolean }): string {
  if (r.is_waitlisted) return 'bg-amber-100 text-amber-700 dark:bg-amber-900/30 dark:text-amber-300';
  if (r.status === 'approved') return 'bg-green-100 text-green-700 dark:bg-green-900/30 dark:text-green-300';
  if (r.status === 'rejected') return 'bg-red-100 text-red-700 dark:bg-red-900/30 dark:text-red-300';
  return 'bg-gray-100 text-gray-700 dark:bg-gray-800 dark:text-gray-300';
}
