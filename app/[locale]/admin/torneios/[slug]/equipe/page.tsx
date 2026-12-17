'use client';

import { use, useState } from 'react';
import { useTournament } from '@/lib/hooks/use-tournament';
import { useStaff, useInviteStaff, useRemoveStaff, useMyTournamentRole, useStaffCandidates, useSetStaffRoundPermissions } from '@/lib/hooks/use-staff';
import { PageSpinner } from '@/components/ui/spinner';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Select } from '@/components/ui/select';
import { Badge } from '@/components/ui/badge';
import { AdminSectionHeader } from '@/components/admin/admin-section-header';
import { ActionIcon } from '@/components/ui/action-icon';
import { useDialogs } from '@/components/ui/dialog-provider';
import { BoardAssignmentBatch } from '@/components/admin/board-assignment-batch';
import { useUser } from '@/lib/hooks/use-auth';
import type { StaffRole, TournamentStatus } from '@/types/database';

/** Status em que a atribuição de mesas fica liberada (inscrições já encerradas). */
const BOARD_ASSIGNMENT_STATUSES: TournamentStatus[] = ['registration_closed', 'ongoing'];

export default function AdminStaffPage({ params }: { params: Promise<{ slug: string }> }) {
  const { confirmAction } = useDialogs();
  const { slug } = use(params);
  const { data: tournament, isLoading } = useTournament(slug);
  const { data: staff, isLoading: loadingStaff } = useStaff(tournament?.id ?? '');
  const { data: myRole } = useMyTournamentRole(tournament?.id ?? '');
  const inviteStaff = useInviteStaff(tournament?.id ?? '', slug);
  const removeStaff = useRemoveStaff(tournament?.id ?? '');
  const setPermissions = useSetStaffRoundPermissions(tournament?.id ?? '');
  const { user } = useUser();

  const [email, setEmail] = useState('');
  const [role, setRole] = useState<StaffRole>('arbiter');
  const [canPublish, setCanPublish] = useState(false);
  const [canFinish, setCanFinish] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [inviting, setInviting] = useState(false);
  // Busca de candidato por nome/e-mail. `picked` trava a lista depois de
  // escolher, pra ela não reabrir enquanto o e-mail selecionado fica no campo.
  const [picked, setPicked] = useState(false);
  const { data: candidates } = useStaffCandidates(tournament?.id ?? '', picked ? '' : email);

  if (isLoading) return <PageSpinner />;
  if (!tournament) return <p>Torneio não encontrado.</p>;

  const isOrganizer = myRole === 'organizer';
  const canConfigureBoardNumbering = tournament.mode === 'native' && isOrganizer;
  // Mesas por árbitro só fazem sentido com alguém da equipe (aceito) além do dono do torneio.
  const hasOtherArbiter = (staff ?? []).some((s) => s.status === 'accepted' && s.user_id !== tournament.created_by);
  // Organizador divide as mesas quando há alguém além dele; árbitro aceito escolhe as próprias.
  const canAssignBoards = tournament.mode === 'native' && ((isOrganizer && hasOtherArbiter) || myRole === 'arbiter');
  const showSuggestions = !picked && (candidates?.length ?? 0) > 0;

  async function handleAdd(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    setNotice('');
    try {
      const result = await inviteStaff.mutateAsync({
        email: email.trim(), role,
        canPublishRounds: role === 'arbiter' && canPublish, canFinishRounds: role === 'arbiter' && canFinish,
      });
      setNotice(result.invited
        ? 'Convite enviado. A pessoa recebe um aviso no celular (se ativou as notificações) e vê o convite no Painel. Ela só entra na equipe depois de aceitar.'
        : 'Papel atualizado.');
      setEmail('');
      setPicked(false);
      setInviting(false);
      setCanPublish(false);
      setCanFinish(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao enviar convite');
    }
  }

  const boardsLocked = canAssignBoards && !BOARD_ASSIGNMENT_STATUSES.includes(tournament.status) && tournament.status !== 'finished';
  const showAssignments = canAssignBoards && BOARD_ASSIGNMENT_STATUSES.includes(tournament.status);

  return (
    <div className="max-w-3xl space-y-5">
      <AdminSectionHeader
        title="Arbitragem"
        description="A equipe do torneio e a divisão das mesas. Quem você convidar só entra na equipe depois de aceitar."
      >
        {isOrganizer && !inviting && (
          <Button className="min-h-11" onClick={() => { setInviting(true); setNotice(''); }}>
            <ActionIcon name="add" className="h-4 w-4" />Convidar
          </Button>
        )}
      </AdminSectionHeader>

      {error && <p className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-600 dark:bg-red-950/30 dark:text-red-400">{error}</p>}
      {notice && <p className="area-notice" aria-live="polite">{notice}</p>}

      {isOrganizer && inviting && (
        <form onSubmit={handleAdd} className="card account-area-card space-y-3 p-4 sm:p-5">
          <h3 className="font-semibold text-gray-900 dark:text-gray-100">Convidar para a equipe</h3>
          <div className="grid gap-3 sm:grid-cols-[1fr_auto]">
            <div className="relative">
              <Input
                required placeholder="Nome ou e-mail" aria-label="Nome ou e-mail"
                value={email}
                onChange={(e) => { setEmail(e.target.value); setPicked(false); }}
                autoComplete="off" autoFocus
              />
              {showSuggestions && (
                <ul className="absolute z-10 mt-1 max-h-60 w-full overflow-auto rounded-lg border border-gray-200 bg-white py-1 shadow-lg dark:border-gray-700 dark:bg-gray-900">
                  {candidates!.map((c) => (
                    <li key={c.id}>
                      <button
                        type="button"
                        onClick={() => { setEmail(c.email ?? ''); setPicked(true); }}
                        className="block min-h-11 w-full px-3 py-2 text-left text-sm hover:bg-gray-50 dark:hover:bg-gray-800"
                      >
                        <span className="block break-words font-medium text-gray-900 dark:text-gray-100">{c.full_name || c.email}</span>
                        {c.full_name && c.email && (
                          <span className="block break-words text-xs text-gray-500 dark:text-gray-400">{c.email}</span>
                        )}
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </div>
            <Select value={role} onChange={(e) => setRole(e.target.value as StaffRole)} aria-label="Papel na equipe">
              <option value="arbiter">Árbitro</option>
              <option value="organizer">Organizador</option>
            </Select>
          </div>
          <p className="text-xs text-gray-500 dark:text-gray-400">
            Digite pelo menos 3 letras do nome ou do e-mail para achar a conta. Organizadores
            gerenciam tudo; árbitros geram rodadas e lançam resultados (só nas mesas atribuídas a
            eles, quando houver atribuição).
          </p>
          {role === 'arbiter' && (
            <fieldset className="space-y-2 rounded-lg border border-gray-200 p-3 dark:border-gray-700">
              <legend className="px-1 text-sm font-medium text-gray-900 dark:text-gray-100">O que este árbitro pode fazer nas rodadas</legend>
              <label className="flex min-h-11 items-start gap-3 text-sm text-gray-700 dark:text-gray-300">
                <input type="checkbox" className="mt-1 h-4 w-4" checked={canPublish} onChange={(e) => setCanPublish(e.target.checked)} />
                <span><span className="font-medium">Gerar e publicar rodada nova</span><span className="block text-xs text-gray-500 dark:text-gray-400">Também ajusta o emparceiramento e volta a rodada para rascunho.</span></span>
              </label>
              <label className="flex min-h-11 items-start gap-3 text-sm text-gray-700 dark:text-gray-300">
                <input type="checkbox" className="mt-1 h-4 w-4" checked={canFinish} onChange={(e) => setCanFinish(e.target.checked)} />
                <span><span className="font-medium">Encerrar rodada</span><span className="block text-xs text-gray-500 dark:text-gray-400">Também reabre uma rodada encerrada. Lançar resultado não depende disto.</span></span>
              </label>
            </fieldset>
          )}
          <div className="flex flex-wrap gap-2">
            <Button type="submit" className="min-h-11" loading={inviteStaff.isPending}>Enviar convite</Button>
            <Button type="button" variant="ghost" className="min-h-11" onClick={() => { setInviting(false); setEmail(''); setError(''); }}>Cancelar</Button>
          </div>
        </form>
      )}

      {loadingStaff ? (
        <PageSpinner />
      ) : !staff?.length ? (
        <section className="card account-area-card p-4 sm:p-5">
          <h3 className="font-semibold text-gray-900 dark:text-gray-100">Só você na equipe por enquanto</h3>
          <p className="mt-1 text-sm text-gray-600 dark:text-gray-400">
            {isOrganizer
              ? 'Toque em Convidar para chamar um árbitro ou outro organizador.'
              : 'Quando o organizador convidar mais pessoas, elas aparecem aqui.'}
          </p>
        </section>
      ) : (
        <ul className="space-y-3">
          {staff.map((s) => (
            <li key={s.id} className="card account-area-card flex flex-col gap-3 p-4 sm:flex-row sm:items-start sm:justify-between sm:p-5">
              <div className="min-w-0">
                <p className="break-words font-semibold text-gray-900 dark:text-gray-100">{s.full_name || s.email}</p>
                {s.full_name && <p className="break-words text-sm text-gray-500 dark:text-gray-400">{s.email}</p>}
                <div className="mt-2 flex flex-wrap gap-2">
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
                </div>
                {s.role === 'arbiter' && (
                  isOrganizer ? (
                    <div className="mt-3 flex flex-wrap gap-x-5 gap-y-1">
                      {([['publish', 'Publica rodada nova', s.can_publish_rounds], ['finish', 'Encerra rodada', s.can_finish_rounds]] as const).map(([k, label, on]) => (
                        <label key={k} className="flex min-h-11 items-center gap-2 text-sm text-gray-700 dark:text-gray-300">
                          <input
                            type="checkbox" className="h-4 w-4" checked={on}
                            disabled={setPermissions.isPending && setPermissions.variables?.staffId === s.id}
                            onChange={(e) => setPermissions.mutate({
                              staffId: s.id,
                              canPublish: k === 'publish' ? e.target.checked : s.can_publish_rounds,
                              canFinish: k === 'finish' ? e.target.checked : s.can_finish_rounds,
                            })}
                          />
                          {label}
                        </label>
                      ))}
                    </div>
                  ) : (
                    <p className="mt-2 text-xs text-gray-500 dark:text-gray-400">
                      {[s.can_publish_rounds && 'publica rodada nova', s.can_finish_rounds && 'encerra rodada'].filter(Boolean).join(' · ') || 'lança resultados'}
                    </p>
                  )
                )}
                {setPermissions.isError && setPermissions.variables?.staffId === s.id && (
                  <p role="alert" className="mt-1 text-xs text-red-600 dark:text-red-400">{setPermissions.error.message}</p>
                )}
              </div>
              {isOrganizer && (
                <Button
                  type="button" variant="ghost"
                  className="min-h-11 self-end text-red-700 hover:bg-red-50 dark:text-red-300 dark:hover:bg-red-950/40 sm:self-start"
                  aria-label={s.status === 'pending' ? `Cancelar convite de ${s.full_name || s.email}` : `Remover ${s.full_name || s.email} da equipe`}
                  loading={removeStaff.isPending && removeStaff.variables === s.id}
                  disabled={removeStaff.isPending}
                  onClick={async () => {
                    const who = s.full_name || s.email;
                    const pending = s.status === 'pending';
                    if (!await confirmAction({
                      title: pending ? 'Cancelar convite?' : 'Remover da equipe?',
                      description: pending ? `${who} não poderá mais aceitar este convite.` : `${who} perderá o acesso a este torneio como membro da equipe.`,
                      action: pending ? 'Cancelar convite' : 'Remover da equipe',
                      cancelLabel: pending ? 'Manter convite' : 'Manter na equipe',
                      tone: 'danger',
                    })) return;
                    setError('');
                    setNotice('');
                    try {
                      await removeStaff.mutateAsync(s.id);
                      setNotice(pending ? 'Convite cancelado.' : 'Pessoa removida da equipe.');
                    } catch (err) {
                      setError(err instanceof Error ? err.message : 'Não foi possível concluir. Tente novamente.');
                    }
                  }}
                >
                  {s.status === 'pending' ? 'Cancelar convite' : 'Remover da equipe'}
                </Button>
              )}
            </li>
          ))}
        </ul>
      )}

      {/* Atribuição de mesas só com alguém da equipe além do dono (senão não há a quem dividir as
          mesas) e só depois de encerradas as inscrições: antes disso a lista de
          participantes (e o número de mesas de cada grupo) ainda muda. */}
      {boardsLocked && (
        <p className="area-notice">
          <strong className="font-semibold text-gray-900 dark:text-gray-100">Mesas por árbitro: </strong>
          a divisão das mesas entre os árbitros fica disponível depois de encerrar as inscrições.
        </p>
      )}
      {(canConfigureBoardNumbering || showAssignments) && (
        <BoardAssignmentBatch
          tournament={tournament}
          currentUserId={user?.id}
          staff={staff ?? []}
          isOrganizer={isOrganizer}
          showAssignments={showAssignments}
        />
      )}
    </div>
  );
}
