'use client';

// Montagem das duplas (aba Participantes de um torneio de duplas).
// Plano: docs/plano-torneio-duplas.md.
import { useMemo, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Select } from '@/components/ui/select';
import { IconButton } from '@/components/ui/action-icon';
import { useDialogs } from '@/components/ui/dialog-provider';
import { useTournamentTeams, useCreateTeam, useRenameTeam, useDeleteTeam } from '@/lib/hooks/use-teams';

interface PlayerOption {
  id: string;
  name: string;
}

export function TeamsManager({ tournamentId, players, locked }: {
  tournamentId: string;
  players: PlayerOption[];
  /** Com rodada publicada as duplas não mudam (só o nome). */
  locked: boolean;
}) {
  const { data: teams = [], isLoading } = useTournamentTeams(tournamentId);
  const createTeam = useCreateTeam(tournamentId);
  const renameTeam = useRenameTeam(tournamentId);
  const deleteTeam = useDeleteTeam(tournamentId);
  const { confirmAction, askText } = useDialogs();

  const [open, setOpen] = useState(false);
  const [name, setName] = useState('');
  const [first, setFirst] = useState('');
  const [second, setSecond] = useState('');
  const [error, setError] = useState('');

  const inTeam = useMemo(() => new Set(teams.flatMap((t) => t.members.map((m) => m.tpId))), [teams]);
  const free = useMemo(
    () => players.filter((p) => !inTeam.has(p.id)).sort((a, b) => a.name.localeCompare(b.name, 'pt-BR')),
    [players, inTeam],
  );

  function resetForm() {
    setName(''); setFirst(''); setSecond(''); setError('');
  }

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    if (!first || !second) { setError('Escolha os 2 enxadristas da dupla.'); return; }
    if (first === second) { setError('Escolha 2 enxadristas diferentes.'); return; }
    const fallback = [first, second].map((id) => players.find((p) => p.id === id)?.name.split(' ')[0] ?? '').join(' e ');
    try {
      await createTeam.mutateAsync({ name: name.trim() || fallback, members: [first, second] });
      resetForm();
      setOpen(false);
    } catch (err: any) {
      setError(err.message);
    }
  }

  async function handleRename(teamId: string, current: string) {
    const next = await askText({ title: 'Renomear dupla', label: 'Nome da dupla', initialValue: current, action: 'Salvar nome', required: true });
    if (!next || next.trim() === current) return;
    try { await renameTeam.mutateAsync({ teamId, name: next }); } catch (err: any) { setError(err.message); }
  }

  async function handleDelete(teamId: string, teamName: string) {
    const ok = await confirmAction({
      title: 'Desfazer a dupla?',
      description: `${teamName} deixa de existir. Os 2 enxadristas continuam inscritos e podem formar outra dupla.`,
      action: 'Desfazer dupla',
      tone: 'danger',
    });
    if (!ok) return;
    try { await deleteTeam.mutateAsync(teamId); } catch (err: any) { setError(err.message); }
  }

  return (
    <section className="card account-area-card p-4 space-y-3" aria-labelledby="duplas-titulo">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 id="duplas-titulo" className="text-base font-bold text-gray-900 dark:text-gray-100">
            Duplas {teams.length > 0 && <span className="text-sm font-normal text-gray-500">({teams.length})</span>}
          </h2>
          <p className="text-sm text-gray-500 dark:text-gray-400">
            Cada dupla joga 2 partidas por confronto: o enxadrista 1 sempre enfrenta o enxadrista 1 da outra dupla, e o 2 enfrenta o 2.
          </p>
        </div>
        {!locked && !open && (
          <Button size="sm" onClick={() => setOpen(true)} disabled={free.length < 2}>Nova dupla</Button>
        )}
      </div>

      {locked && (
        <p className="area-notice text-sm">A 1ª rodada já foi publicada: as duplas não mudam mais. Dá para trocar só o nome.</p>
      )}
      {!locked && free.length > 0 && (
        <p className="text-sm text-amber-700 dark:text-amber-300">
          {free.length} enxadrista{free.length === 1 ? '' : 's'} sem dupla. Todos precisam estar numa dupla para gerar a rodada.
        </p>
      )}
      {error && <p role="alert" className="text-sm text-red-600 dark:text-red-400">{error}</p>}

      {open && !locked && (
        <form onSubmit={handleCreate} className="rounded-lg border border-gray-200 dark:border-gray-700 p-3 space-y-3">
          <Input label="Nome da dupla" placeholder="Opcional: sem nome, usa os primeiros nomes" value={name}
            onChange={(e) => setName(e.target.value)} maxLength={80} />
          <div className="grid gap-3 sm:grid-cols-2">
            <Select label="Enxadrista 1" value={first} onChange={(e) => setFirst(e.target.value)}>
              <option value="">Escolha…</option>
              {free.filter((p) => p.id !== second).map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
            </Select>
            <Select label="Enxadrista 2" value={second} onChange={(e) => setSecond(e.target.value)}>
              <option value="">Escolha…</option>
              {free.filter((p) => p.id !== first).map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
            </Select>
          </div>
          <div className="flex flex-wrap justify-end gap-2">
            <Button type="button" variant="secondary" onClick={() => { resetForm(); setOpen(false); }}>Cancelar</Button>
            <Button type="submit" loading={createTeam.isPending}>Criar dupla</Button>
          </div>
        </form>
      )}

      {isLoading ? null : teams.length === 0 ? (
        <p className="text-sm text-gray-500 dark:text-gray-400">
          {players.length < 4 ? 'Inscreva pelo menos 4 enxadristas para montar 2 duplas.' : 'Nenhuma dupla ainda. Use "Nova dupla" para juntar 2 inscritos.'}
        </p>
      ) : (
        <ul className="divide-y divide-gray-100 dark:divide-gray-800">
          {teams.map((team, i) => (
            <li key={team.id} className="flex items-start justify-between gap-2 py-2">
              <div className="min-w-0">
                <p className="font-semibold text-gray-900 dark:text-gray-100 break-words">
                  <span className="mr-1 text-gray-400">{team.initialRanking ?? i + 1}.</span>{team.name}
                </p>
                <p className="text-sm text-gray-600 dark:text-gray-400 break-words">
                  {team.members.map((m, k) => `${k + 1}. ${m.name}`).join(' · ')}
                  {team.members.length < 2 && <span className="ml-1 text-amber-700 dark:text-amber-300">(falta 1 enxadrista)</span>}
                </p>
              </div>
              <div className="flex shrink-0 gap-1">
                <IconButton icon="edit" label={`Renomear ${team.name}`} onClick={() => handleRename(team.id, team.name)} />
                {!locked && (
                  <IconButton icon="delete" tone="danger" label={`Desfazer ${team.name}`}
                    loading={deleteTeam.isPending && deleteTeam.variables === team.id}
                    onClick={() => handleDelete(team.id, team.name)} />
                )}
              </div>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
