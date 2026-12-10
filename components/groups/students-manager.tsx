'use client';

import { useState } from 'react';
import { Link, useRouter } from '@/i18n/navigation';
import { AccountPlayerForm } from '@/components/player-hub/account-player-form';
import { filterStudents, type StudentListItem } from '@/lib/teacher/student-list';

async function send(url: string, method: string, body?: object) {
  const response = await fetch(url, {
    method, headers: { 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined,
  });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(payload.error ?? 'Falha na operação.');
  return payload;
}

const iconButton = 'grid h-10 w-10 place-items-center rounded-lg text-gray-500 hover:bg-gray-100 hover:text-gray-900 disabled:opacity-50 dark:text-gray-400 dark:hover:bg-gray-800 dark:hover:text-gray-100';

function PencilIcon() {
  return (
    <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" className="h-5 w-5">
      <path d="M16.86 3.49a2.1 2.1 0 0 1 2.97 2.97L8.5 17.79 4 19l1.21-4.5L16.86 3.49Z" />
      <path d="m15 5.5 3.5 3.5" />
    </svg>
  );
}

function TrashIcon() {
  return (
    <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" className="h-5 w-5">
      <path d="M4 7h16" /><path d="M9 7V4.5h6V7" /><path d="M6.5 7l1 12.5h9l1-12.5" /><path d="M10 11v5.5M14 11v5.5" />
    </svg>
  );
}

const field = 'h-10 rounded-lg border border-gray-300 dark:border-gray-700 bg-white dark:bg-gray-900 px-3 text-sm text-gray-900 dark:text-gray-100';

/** Lista "Meus alunos" (/grupos/alunos): busca, grupos de cada aluno, editar e remover. */
export function StudentsManager({ students, groups }: { students: StudentListItem[]; groups: { id: string; name: string }[] }) {
  const router = useRouter();
  const [query, setQuery] = useState('');
  const [groupFilter, setGroupFilter] = useState('');
  const [editing, setEditing] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState('');
  const visible = filterStudents(students, query, groupFilter);
  const withoutGroup = students.filter((s) => s.groups.length === 0).length;

  async function run(key: string, action: () => Promise<unknown>) {
    setBusy(key);
    setError('');
    try {
      await action();
      router.refresh();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Falha na operação.');
    } finally {
      setBusy(null);
    }
  }

  const addToGroup = (item: StudentListItem, groupId: string) => run(`${item.key}:add`, () =>
    send(`/api/groups/${groupId}/members`, 'POST', item.ficha ? { accountPlayerId: item.ficha.id } : { playerId: item.playerId }));

  const leaveGroup = (item: StudentListItem, groupId: string, memberId: string, groupName: string) => {
    if (!window.confirm(`Tirar ${item.name} do grupo ${groupName}? A anotação sobre o aluno neste grupo também será apagada.`)) return;
    void run(`${item.key}:${memberId}`, () => send(`/api/groups/${groupId}/members`, 'DELETE', { memberId }));
  };

  const removeStudent = (item: StudentListItem) => {
    if (item.ficha?.relation === 'student') {
      if (!window.confirm(`Remover ${item.name} dos seus alunos? Sai de todos os grupos e as anotações somem. As inscrições e o histórico dele no site continuam.`)) return;
      void run(`${item.key}:remove`, () => send(`/api/me/account-players/${item.ficha!.id}`, 'DELETE'));
      return;
    }
    if (!window.confirm(`Tirar ${item.name} de todos os seus grupos? As anotações somem.`)) return;
    void run(`${item.key}:remove`, async () => {
      for (const g of item.groups) await send(`/api/groups/${g.groupId}/members`, 'DELETE', { memberId: g.memberId });
    });
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap gap-2">
        <input type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Nome, CBX ou grupo"
          aria-label="Buscar aluno" className={`${field} min-w-0 flex-1`} />
        <select value={groupFilter} onChange={(e) => setGroupFilter(e.target.value)} aria-label="Filtrar por grupo" className={field}>
          <option value="">Todos os grupos</option>
          {groups.map((g) => <option key={g.id} value={g.id}>{g.name}</option>)}
          {withoutGroup > 0 && <option value="none">Sem grupo ({withoutGroup})</option>}
        </select>
      </div>
      <p className="text-sm text-gray-500 dark:text-gray-400" role="status">
        {visible.length === students.length ? `${students.length} aluno(s)` : `${visible.length} de ${students.length} aluno(s)`}
      </p>
      {error && <p className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-600 dark:bg-red-950/30 dark:text-red-400">{error}</p>}

      {students.length === 0 && (
        <p className="text-sm text-gray-500 dark:text-gray-400">Nenhum aluno ainda. Abra um grupo e use “Novo aluno” ou “Buscar no cadastro”.</p>
      )}

      <ul className="space-y-3">
        {visible.map((item) => {
          const ficha = item.ficha;
          const details = ficha
            ? [ficha.birth_year && `Nascido(a) em ${ficha.birth_year}`, [ficha.city, ficha.state].filter(Boolean).join('/'), ficha.club_or_school,
              ficha.cbx_id && `CBX ${ficha.cbx_id}`, ficha.fide_id && `FIDE ${ficha.fide_id}`]
            : [item.player?.birth_year && `Nascido(a) em ${item.player.birth_year}`, item.player?.state, item.player?.cbx_id && `CBX ${item.player.cbx_id}`];
          const otherGroups = groups.filter((g) => !item.groups.some((m) => m.groupId === g.id));
          return (
            <li key={item.key} className="card p-4 sm:p-5" aria-label={item.name}>
              {editing === item.key && ficha ? (
                <AccountPlayerForm player={ficha} selfTaken onSaved={() => { setEditing(null); router.refresh(); }} onCancel={() => setEditing(null)} />
              ) : (
                <div className="space-y-3">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <h3 className="break-words font-semibold text-gray-900 dark:text-gray-100">{item.name}</h3>
                      <p className="mt-1 text-sm text-gray-500 dark:text-gray-400">
                        {details.filter(Boolean).join(' · ') || 'Sem outros dados'}
                        {!ficha && ' · do cadastro do site'}
                        {ficha && ficha.relation !== 'student' && ' · enxadrista da sua conta'}
                      </p>
                      {item.playerId && (
                        <Link href={`/jogadores/${item.playerId}`} className="mt-1 inline-block text-sm font-medium text-brand-600 hover:underline dark:text-brand-400">
                          Ver histórico →
                        </Link>
                      )}
                    </div>
                    <div className="flex shrink-0 gap-1">
                      {ficha?.relation === 'student' && (
                        <button type="button" onClick={() => setEditing(item.key)} aria-label={`Editar ${item.name}`} title="Editar" className={iconButton}>
                          <PencilIcon />
                        </button>
                      )}
                      {ficha && ficha.relation !== 'student' && (
                        <Link href="/minha-area/jogadores" aria-label={`Editar ${item.name} em Enxadristas`} title="Editar em Enxadristas" className={iconButton}>
                          <PencilIcon />
                        </Link>
                      )}
                      <button type="button" disabled={busy === `${item.key}:remove`} onClick={() => removeStudent(item)}
                        aria-label={`Remover ${item.name}`} title="Remover" className={`${iconButton} hover:text-red-600 dark:hover:text-red-400`}>
                        <TrashIcon />
                      </button>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    {item.groups.length === 0 && <span className="text-sm text-amber-700 dark:text-amber-300">Sem grupo</span>}
                    {item.groups.map((g) => (
                      <span key={g.groupId} className="inline-flex items-center gap-1 rounded-full bg-gray-100 py-1 pl-3 pr-1 text-sm text-gray-800 dark:bg-gray-800 dark:text-gray-200">
                        <Link href={`/grupos/${g.groupId}`} className="hover:underline">{g.groupName}</Link>
                        <button type="button" disabled={busy === `${item.key}:${g.memberId}`} onClick={() => leaveGroup(item, g.groupId, g.memberId, g.groupName)}
                          aria-label={`Tirar ${item.name} do grupo ${g.groupName}`}
                          className="grid h-7 w-7 place-items-center rounded-full text-gray-500 hover:bg-gray-200 hover:text-red-600 disabled:opacity-50 dark:hover:bg-gray-700">×</button>
                      </span>
                    ))}
                    {otherGroups.length > 0 && (
                      <select value="" disabled={busy === `${item.key}:add`} aria-label={`Incluir ${item.name} em um grupo`}
                        onChange={(e) => { if (e.target.value) void addToGroup(item, e.target.value); }}
                        className={`${field} h-9`}>
                        <option value="">+ Incluir em grupo</option>
                        {otherGroups.map((g) => <option key={g.id} value={g.id}>{g.name}</option>)}
                      </select>
                    )}
                  </div>
                </div>
              )}
            </li>
          );
        })}
      </ul>
    </div>
  );
}
