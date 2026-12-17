'use client';

import { useState } from 'react';
import { useDialogs } from '@/components/ui/dialog-provider';
import { useQueryClient } from '@tanstack/react-query';
import { ACCOUNT_PLAYER_COUNT_KEY } from '@/lib/hooks/use-auth';
import { Link } from '@/i18n/navigation';
import { Button } from '@/components/ui/button';
import { AccountAreaHeader } from '@/components/player-hub/account-area-header';
import { FichaAvatar } from '@/components/player-hub/account-player-photo';
import { AccountPlayerForm } from '@/components/player-hub/account-player-form';
import { relationLabel, sortAccountPlayers, type AccountPlayer } from '@/lib/account-players';

interface Props {
  initialPlayers: AccountPlayer[];
  /** Vindo de um link com ?novo=: abre já o formulário de cadastro. */
  startOpen?: boolean;
}

/** Lista, cadastro, edição e remoção dos enxadristas da conta (/minha-area/jogadores). */
export function AccountPlayersManager({ initialPlayers, startOpen = false }: Props) {
  const { confirmAction } = useDialogs();
  const [players, setPlayers] = useState(() => sortAccountPlayers(initialPlayers));
  const [editing, setEditing] = useState<string | 'new' | null>(startOpen ? 'new' : null);
  const [removing, setRemoving] = useState<string | null>(null);
  const [error, setError] = useState('');
  const qc = useQueryClient();
  // O atalho do menu principal depende de haver ficha: recontar após cadastrar ou remover.
  const recount = () => qc.invalidateQueries({ queryKey: [ACCOUNT_PLAYER_COUNT_KEY] });

  function saved(player: AccountPlayer) {
    setPlayers((list) => sortAccountPlayers([...list.filter((p) => p.id !== player.id), player]));
    setEditing(null);
    recount();
  }

  async function remove(player: AccountPlayer) {
    if (!await confirmAction({ title: 'Tirar enxadrista da sua conta?', description: `Você deixará de gerenciar a ficha de ${player.full_name}. As inscrições e o histórico no Gambito continuam.`, action: 'Tirar da minha conta', tone: 'danger' })) return;
    setRemoving(player.id);
    setError('');
    try {
      const res = await fetch(`/api/me/account-players/${player.id}`, { method: 'DELETE' });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error ?? 'Não foi possível remover o enxadrista.');
      setPlayers((list) => list.filter((p) => p.id !== player.id));
      recount();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Não foi possível remover o enxadrista.');
    } finally {
      setRemoving(null);
    }
  }

  return (
    <div className="space-y-5">
      <AccountAreaHeader
        title="Meus enxadristas"
        description="Deixe suas fichas à mão. Na próxima inscrição, é só escolher quem vai jogar."
      >
        {editing !== 'new' && (
          <Button className="min-h-11" onClick={() => setEditing('new')}>+ Cadastrar enxadrista</Button>
        )}
      </AccountAreaHeader>

      {error && <p className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-600 dark:bg-red-950/30 dark:text-red-400">{error}</p>}

      {editing === 'new' && (
        <div className="card account-area-card p-4 sm:p-5">
          <h2 className="mb-3 font-semibold text-gray-900 dark:text-gray-100">Novo enxadrista</h2>
          <AccountPlayerForm onSaved={saved} onCancel={() => setEditing(null)} />
        </div>
      )}

      {players.length === 0 && editing !== 'new' && (
        <section className="card account-area-card p-4 sm:p-5">
          <h2 className="font-semibold text-gray-900 dark:text-gray-100">Quem vai jogar?</h2>
          <p className="mt-1 text-sm text-gray-600 dark:text-gray-400">Comece cadastrando você ou alguém que você inscreve em torneios.</p>
        </section>
      )}

      {players.map((p) => (
        <article key={p.id} className="card account-area-card p-4 sm:p-5">
          {editing === p.id ? (
            <AccountPlayerForm player={p} onSaved={saved} onCancel={() => setEditing(null)} />
          ) : (
            <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
              <div className="flex min-w-0 items-start gap-3">
              <FichaAvatar fichaId={p.id} version={p.photo_updated_at} playerId={p.player_id} name={p.full_name} />
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <h2 className="break-words font-semibold text-gray-900 dark:text-gray-100">{p.full_name}</h2>
                  {/* Só fichas antigas marcadas como "eu" levam selo; o cadastro não pergunta mais. */}
                  {p.relation === 'self' && (
                    <span className="rounded-full bg-brand-100 px-2 py-0.5 text-xs font-medium text-brand-800 dark:bg-brand-900/50 dark:text-brand-200">{relationLabel(p.relation)}</span>
                  )}
                </div>
                <p className="mt-1 text-sm text-gray-500 dark:text-gray-400">
                  {[p.birth_year && `Nascido(a) em ${p.birth_year}`, [p.city, p.state].filter(Boolean).join('/'), p.club_or_school,
                    p.cbx_id && `CBX ${p.cbx_id}`, p.fide_id && `FIDE ${p.fide_id}`].filter(Boolean).join(' · ') || 'Sem outros dados'}
                </p>
                {p.player_id && (
                  <Link href={`/jogadores/${p.player_id}`} aria-label={`Ver perfil de ${p.full_name}`} className="inline-flex min-h-11 items-center gap-1.5 text-sm font-semibold text-brand-700 hover:underline dark:text-brand-400">
                    Ver perfil <span aria-hidden="true">→</span>
                  </Link>
                )}
                {!p.player_id && (
                  <p className="mt-2 text-xs text-gray-500 dark:text-gray-400">O perfil aparece aqui quando a ficha é vinculada a um cadastro do Gambito.</p>
                )}
              </div>
              </div>
              <div className="flex flex-wrap gap-2 sm:shrink-0">
                <Button size="sm" className="max-sm:min-h-11" variant="secondary" onClick={() => setEditing(p.id)}>Editar</Button>
                <Button size="sm" className="max-sm:min-h-11" variant="ghost" loading={removing === p.id} onClick={() => remove(p)}>Remover</Button>
              </div>
            </div>
          )}
        </article>
      ))}

    </div>
  );
}
