'use client';

import { useState } from 'react';
import { Link } from '@/i18n/navigation';
import { Button } from '@/components/ui/button';
import { AccountPlayerForm } from '@/components/player-hub/account-player-form';
import { relationLabel, sortAccountPlayers, type AccountPlayer, type AccountPlayerRelation } from '@/lib/account-players';

interface Props {
  initialPlayers: AccountPlayer[];
  /** Vindo das boas-vindas (?novo=eu|outro): abre o formulário já com essa escolha. */
  startWith?: AccountPlayerRelation | null;
}

/** Lista, cadastro, edição e remoção dos enxadristas da conta (/minha-area/jogadores). */
export function AccountPlayersManager({ initialPlayers, startWith = null }: Props) {
  const [players, setPlayers] = useState(() => sortAccountPlayers(initialPlayers));
  const [editing, setEditing] = useState<string | 'new' | null>(startWith ? 'new' : null);
  const [newRelation, setNewRelation] = useState<AccountPlayerRelation>(startWith ?? (initialPlayers.some((p) => p.relation === 'self') ? 'other' : 'self'));
  const [removing, setRemoving] = useState<string | null>(null);
  const [error, setError] = useState('');
  const hasSelf = (exceptId?: string) => players.some((p) => p.relation === 'self' && p.id !== exceptId);

  function saved(player: AccountPlayer) {
    setPlayers((list) => sortAccountPlayers([...list.filter((p) => p.id !== player.id), player]));
    setEditing(null);
  }

  async function remove(player: AccountPlayer) {
    if (!window.confirm(`Tirar ${player.full_name} da sua conta? As inscrições e o histórico dele continuam no site.`)) return;
    setRemoving(player.id);
    setError('');
    try {
      const res = await fetch(`/api/me/account-players/${player.id}`, { method: 'DELETE' });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error ?? 'Não foi possível remover o enxadrista.');
      setPlayers((list) => list.filter((p) => p.id !== player.id));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Não foi possível remover o enxadrista.');
    } finally {
      setRemoving(null);
    }
  }

  return (
    <div className="space-y-4">
      {error && <p className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-600 dark:bg-red-950/30 dark:text-red-400">{error}</p>}

      {players.length === 0 && editing !== 'new' && (
        <p className="card p-5 text-sm text-gray-500 dark:text-gray-400">Nenhum enxadrista cadastrado ainda.</p>
      )}

      {players.map((p) => (
        <article key={p.id} className="card p-4 sm:p-5">
          {editing === p.id ? (
            <AccountPlayerForm player={p} selfTaken={hasSelf(p.id)} onSaved={saved} onCancel={() => setEditing(null)} />
          ) : (
            <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <h3 className="break-words font-semibold text-gray-900 dark:text-gray-100">{p.full_name}</h3>
                  <span className={'rounded-full px-2 py-0.5 text-xs font-medium ' + (p.relation === 'self'
                    ? 'bg-brand-100 text-brand-800 dark:bg-brand-900/50 dark:text-brand-200'
                    : 'bg-gray-100 text-gray-700 dark:bg-gray-800 dark:text-gray-300')}>{relationLabel(p.relation)}</span>
                </div>
                <p className="mt-1 text-sm text-gray-500 dark:text-gray-400">
                  {[p.birth_year && `Nascido(a) em ${p.birth_year}`, [p.city, p.state].filter(Boolean).join('/'), p.club_or_school,
                    p.cbx_id && `CBX ${p.cbx_id}`, p.fide_id && `FIDE ${p.fide_id}`].filter(Boolean).join(' · ') || 'Sem outros dados'}
                </p>
                {p.player_id && (
                  <Link href={`/jogadores/${p.player_id}`} className="mt-1 inline-block text-sm font-medium text-brand-600 hover:underline dark:text-brand-400">
                    Ver histórico →
                  </Link>
                )}
              </div>
              <div className="flex shrink-0 gap-2">
                <Button size="sm" variant="secondary" onClick={() => setEditing(p.id)}>Editar</Button>
                <Button size="sm" variant="ghost" loading={removing === p.id} onClick={() => remove(p)}>Remover</Button>
              </div>
            </div>
          )}
        </article>
      ))}

      {editing === 'new' ? (
        <div className="card p-4 sm:p-5">
          <h3 className="mb-3 font-semibold text-gray-900 dark:text-gray-100">Novo enxadrista</h3>
          <AccountPlayerForm
            key={newRelation}
            defaultRelation={newRelation}
            selfTaken={hasSelf()}
            onSaved={saved}
            onCancel={() => setEditing(null)}
          />
        </div>
      ) : (
        <div>
          {/* Um botão só: no formulário escolhe-se "Eu mesmo" ou "Sob minha responsabilidade". */}
          <Button onClick={() => { setNewRelation(hasSelf() ? 'other' : 'self'); setEditing('new'); }}>+ Cadastrar enxadrista</Button>
        </div>
      )}
    </div>
  );
}
