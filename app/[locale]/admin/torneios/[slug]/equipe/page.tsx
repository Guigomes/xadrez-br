'use client';

import { use, useState } from 'react';
import { useTournament } from '@/lib/hooks/use-tournament';
import { useStaff, useInviteStaff, useRemoveStaff, useMyTournamentRole, useStaffCandidates } from '@/lib/hooks/use-staff';
import { PageSpinner } from '@/components/ui/spinner';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Select } from '@/components/ui/select';
import { Badge } from '@/components/ui/badge';
import { EmptyState } from '@/components/ui/empty-state';
import { BoardAssignmentBatch } from '@/components/admin/board-assignment-batch';
import { useUser } from '@/lib/hooks/use-auth';
import type { StaffRole, TournamentStatus } from '@/types/database';

/** Status em que a atribuição de mesas fica liberada (inscrições já encerradas). */
const BOARD_ASSIGNMENT_STATUSES: TournamentStatus[] = ['registration_closed', 'ongoing'];

export default function AdminStaffPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = use(params);
  const { data: tournament, isLoading } = useTournament(slug);
  const { data: staff, isLoading: loadingStaff } = useStaff(tournament?.id ?? '');
  const { data: myRole } = useMyTournamentRole(tournament?.id ?? '');
  const inviteStaff = useInviteStaff(tournament?.id ?? '', slug);
  const removeStaff = useRemoveStaff(tournament?.id ?? '');
  const { user } = useUser();

  const [email, setEmail] = useState('');
  const [role, setRole] = useState<StaffRole>('arbiter');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  // Busca de candidato por nome/e-mail. `picked` trava a lista depois de
  // escolher, pra ela não reabrir enquanto o e-mail selecionado fica no campo.
  const [picked, setPicked] = useState(false);
  const { data: candidates } = useStaffCandidates(tournament?.id ?? '', picked ? '' : email);

  if (isLoading) return <PageSpinner />;
  if (!tournament) return <p>Torneio não encontrado.</p>;

  const isOrganizer = myRole === 'organizer';
  // Mesas por árbitro só fazem sentido com alguém da equipe (aceito) além do dono do torneio.
  const canAssignBoards = isOrganizer && tournament.mode === 'native'
    && (staff ?? []).some((s) => s.status === 'accepted' && s.user_id !== tournament.created_by);
  const showSuggestions = !picked && (candidates?.length ?? 0) > 0;

  async function handleAdd(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    setNotice('');
    try {
      const result = await inviteStaff.mutateAsync({ email: email.trim(), role });
      setNotice(result.invited
        ? 'Convite enviado. A pessoa recebe um aviso no celular (se ativou as notificações) e vê o convite no Painel. Ela só entra na equipe depois de aceitar.'
        : 'Papel atualizado.');
      setEmail('');
      setPicked(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao enviar convite');
    }
  }

  return (
    <div className="max-w-2xl">
      <p className="text-sm text-gray-500 dark:text-gray-400 mb-4">Equipe do torneio</p>

      {isOrganizer && (
        <form onSubmit={handleAdd} className="card p-4 mb-6 space-y-3">
          <p className="text-sm font-semibold text-gray-900 dark:text-gray-100">Convidar para a equipe</p>
          <div className="grid gap-3 sm:grid-cols-[1fr_auto_auto]">
            <div className="relative">
              <Input
                required placeholder="Nome ou e-mail"
                value={email}
                onChange={(e) => { setEmail(e.target.value); setPicked(false); }}
                autoComplete="off"
              />
              {showSuggestions && (
                <ul className="absolute z-10 mt-1 max-h-60 w-full overflow-auto rounded-lg border border-gray-200 bg-white py-1 shadow-lg dark:border-gray-700 dark:bg-gray-900">
                  {candidates!.map((c) => (
                    <li key={c.id}>
                      <button
                        type="button"
                        onClick={() => { setEmail(c.email ?? ''); setPicked(true); }}
                        className="block w-full px-3 py-2 text-left text-sm hover:bg-gray-50 dark:hover:bg-gray-800"
                      >
                        <span className="block font-medium text-gray-900 dark:text-gray-100">{c.full_name || c.email}</span>
                        {c.full_name && c.email && (
                          <span className="block text-xs text-gray-500 dark:text-gray-400">{c.email}</span>
                        )}
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </div>
            <Select value={role} onChange={(e) => setRole(e.target.value as StaffRole)}>
              <option value="arbiter">Árbitro</option>
              <option value="organizer">Organizador</option>
            </Select>
            <Button type="submit" loading={inviteStaff.isPending}>Convidar</Button>
          </div>
          {error && <p className="text-xs text-red-600 dark:text-red-400">{error}</p>}
          {notice && <p className="text-xs text-green-700 dark:text-green-400" aria-live="polite">{notice}</p>}
          <p className="text-xs text-gray-500 dark:text-gray-400">
            Digite nome ou e-mail (a partir de 3 letras) para buscar contas já cadastradas.
            A pessoa recebe um convite e só ganha acesso ao torneio quando aceitar.
            Organizadores gerenciam tudo; árbitros pareiam rodadas e lançam resultados
            (nas mesas atribuídas a eles, quando houver atribuição).
          </p>
        </form>
      )}

      {/* Atribuição de mesas só com alguém da equipe além do dono (senão não há a quem dividir as
          mesas) e só depois de encerradas as inscrições: antes disso a lista de
          participantes (e o número de mesas de cada grupo) ainda muda. */}
      {canAssignBoards && !BOARD_ASSIGNMENT_STATUSES.includes(tournament.status) && tournament.status !== 'finished' && (
        <section className="card mb-6 p-4" aria-labelledby="mesas-por-arbitro">
          <h2 id="mesas-por-arbitro" className="text-sm font-semibold text-gray-900 dark:text-gray-100">Mesas por árbitro</h2>
          <p className="mt-1 text-xs text-gray-500 dark:text-gray-400">
            A atribuição de mesas aos árbitros fica disponível depois de encerrar as inscrições.
          </p>
        </section>
      )}
      {canAssignBoards && BOARD_ASSIGNMENT_STATUSES.includes(tournament.status) && (
        <BoardAssignmentBatch
          tournamentId={tournament.id}
          ownerId={tournament.created_by}
          currentUserId={user?.id}
          staff={staff ?? []}
        />
      )}

      {loadingStaff ? (
        <PageSpinner />
      ) : !staff?.length ? (
        <EmptyState icon="👥" title="Nenhum membro além do dono"
          description={isOrganizer ? 'Convide organizadores e árbitros acima.' : undefined} />
      ) : (
        <div className="space-y-2">
          {staff.map((s) => (
            <div key={s.id} className="card px-4 py-3 flex items-center justify-between gap-3 flex-wrap">
              <div>
                <p className="font-medium text-gray-900 dark:text-gray-100 text-sm">
                  {s.full_name || s.email}
                </p>
                <p className="text-xs text-gray-500 dark:text-gray-400">{s.email}</p>
              </div>
              <div className="flex items-center gap-2">
                <Badge className={s.role === 'organizer'
                  ? 'bg-brand-50 text-brand-700 dark:bg-brand-950/50 dark:text-brand-300'
                  : 'bg-gray-100 text-gray-600 dark:bg-gray-800 dark:text-gray-400'}>
                  {s.role === 'organizer' ? 'Organizador' : 'Árbitro'}
                </Badge>
                {s.status !== 'accepted' && (
                  <Badge className={s.status === 'pending'
                    ? 'bg-amber-50 text-amber-700 dark:bg-amber-950/40 dark:text-amber-300'
                    : 'bg-red-50 text-red-700 dark:bg-red-950/40 dark:text-red-300'}>
                    {s.status === 'pending' ? 'Convite pendente' : 'Recusou'}
                  </Badge>
                )}
                {isOrganizer && (
                  <Button variant="ghost" size="sm" loading={removeStaff.isPending}
                    onClick={() => removeStaff.mutate(s.id)}>
                    {s.status === 'pending' ? 'Cancelar convite' : 'Remover'}
                  </Button>
                )}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
