'use client';

import { useState } from 'react';
import { useDialogs } from '@/components/ui/dialog-provider';
import { Link, useRouter } from '@/i18n/navigation';
import { FichaAvatar } from '@/components/player-hub/account-player-photo';
import { AccountPlayerForm } from '@/components/player-hub/account-player-form';
import { filterStudents, type StudentListItem } from '@/lib/teacher/student-list';
import { IconButton, ActionIcon, iconButtonClass } from '@/components/ui/action-icon';
import { Button } from '@/components/ui/button';
import { Modal } from '@/components/ui/modal';
import { Select } from '@/components/ui/select';
import { GroupDialogButton, type SchoolOption } from '@/components/groups/group-actions';

async function send(url: string, method: string, body?: object) {
  const response = await fetch(url, {
    method, headers: { 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined,
  });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(payload.error ?? 'Falha na operação.');
  return payload;
}

const field = 'h-10 rounded-lg border border-gray-300 dark:border-gray-700 bg-white dark:bg-gray-900 px-3 text-sm text-gray-900 dark:text-gray-100';

/** Lista "Meus alunos" (/grupos/alunos): busca, grupos de cada aluno, editar e remover. */
export function StudentsManager({ students, groups, schools, isTeacher }: {
  students: StudentListItem[]; groups: { id: string; name: string }[]; schools: SchoolOption[]; isTeacher: boolean;
}) {
  const router = useRouter();
  const [query, setQuery] = useState('');
  const [groupFilter, setGroupFilter] = useState('');
  const [editing, setEditing] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState('');
  const withoutGroup = students.filter((s) => s.groups.length === 0).length;
  const activeGroupFilter = (groupFilter === 'none' && withoutGroup > 0) || groups.some((group) => group.id === groupFilter)
    ? groupFilter : '';
  const visible = filterStudents(students, query, activeGroupFilter);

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

  const { confirmAction } = useDialogs();
  const leaveGroup = async (item: StudentListItem, groupId: string, memberId: string, groupName: string) => {
    if (!await confirmAction({ title: 'Tirar aluno do grupo?', description: `${item.name} sairá de ${groupName}. A anotação deste grupo também será apagada.`, action: 'Tirar do grupo', tone: 'danger' })) return;
    void run(`${item.key}:${memberId}`, () => send(`/api/groups/${groupId}/members`, 'DELETE', { memberId }));
  };

  const removeStudent = async (item: StudentListItem) => {
    if (item.ficha?.relation === 'student') {
      if (!await confirmAction({ title: 'Remover dos meus alunos?', description: `${item.name} sairá de todos os seus grupos e as anotações serão apagadas. As inscrições e o histórico no Gambito continuam.`, action: 'Remover aluno', tone: 'danger' })) return;
      void run(`${item.key}:remove`, () => send(`/api/me/account-players/${item.ficha!.id}`, 'DELETE'));
      return;
    }
    if (!await confirmAction({ title: 'Tirar aluno de todos os grupos?', description: `${item.name} sairá de todos os seus grupos. As anotações serão apagadas.`, action: 'Tirar dos grupos', tone: 'danger' })) return;
    void run(`${item.key}:remove`, async () => {
      for (const g of item.groups) await send(`/api/groups/${g.groupId}/members`, 'DELETE', { memberId: g.memberId });
    });
  };

  return (
    <div className="space-y-4">
      {/* O botão "Cadastrar aluno" fica no cabeçalho da página (NewStudentButton). */}
      {groups.length === 0 && (
        <section className="card account-area-card space-y-3 p-4 sm:p-5" aria-labelledby="students-first-group">
          <div>
            <h2 id="students-first-group" className="font-semibold text-gray-900 dark:text-gray-100">Reúna seus alunos em um grupo</h2>
            <p className="mt-1 text-sm text-gray-600 dark:text-gray-300">
              {isTeacher ? 'Crie uma turma ou um grupo de particulares. Depois, é só adicionar os alunos.' : 'Ative a área do professor para criar turmas e grupos de particulares.'}
            </p>
          </div>
          {isTeacher ? <GroupDialogButton label="Criar um grupo" schools={schools} className="w-full sm:w-auto" /> : (
            <Link href="/grupos" className="inline-flex min-h-11 w-full items-center justify-center rounded-lg bg-brand-600 px-3 text-sm font-medium text-white hover:bg-brand-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 sm:w-auto">
              Ir para a área do professor
            </Link>
          )}
        </section>
      )}
      {students.length > 0 && (
        <div className="flex flex-wrap gap-2">
          <input type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder={groups.length ? 'Nome, CBX ou grupo' : 'Nome ou CBX'}
            aria-label="Buscar aluno" className={`${field} min-w-0 flex-1`} />
          {groups.length > 0 && (
            <select value={activeGroupFilter} onChange={(e) => setGroupFilter(e.target.value)} aria-label="Filtrar por grupo" className={`${field} max-w-full`}>
              <option value="">Todos os alunos</option>
              {groups.map((g) => <option key={g.id} value={g.id}>{g.name}</option>)}
              {withoutGroup > 0 && <option value="none">Sem grupo ({withoutGroup})</option>}
            </select>
          )}
        </div>
      )}
      {students.length > 0 && (
        <p className="text-sm text-gray-500 dark:text-gray-400" role="status">
          {visible.length === students.length ? students.length : `${visible.length} de ${students.length}`} {students.length === 1 ? 'aluno' : 'alunos'}
        </p>
      )}
      {error && <p className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-600 dark:bg-red-950/30 dark:text-red-400">{error}</p>}

      {visible.length === 0 && (groups.length > 0 || students.length > 0) && (
        <section className="card account-area-card p-4 sm:p-5">
          <p className="font-semibold text-gray-900 dark:text-gray-100">
            {students.length ? 'Nenhum aluno com esses filtros' : 'Nenhum aluno cadastrado ainda'}
          </p>
          <p className="mt-1 text-sm text-gray-600 dark:text-gray-400">
            {students.length ? 'Limpe a busca ou escolha outro grupo.' : 'Toque em Cadastrar aluno, no alto da página, para começar.'}
          </p>
        </section>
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
            <li key={item.key} className="card account-area-card p-4 sm:p-5" aria-label={item.name}>
              {editing === item.key && ficha ? (
                <AccountPlayerForm player={ficha} onSaved={() => { setEditing(null); router.refresh(); }} onCancel={() => setEditing(null)} />
              ) : (
                <div className="space-y-3">
                  <div className="flex items-start justify-between gap-2">
                    {ficha && <FichaAvatar fichaId={ficha.id} version={ficha.photo_updated_at} playerId={ficha.player_id} name={item.name} />}
                    <div className="min-w-0 flex-1">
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
                        <IconButton icon="edit" label={`Editar ${item.name}`} onClick={() => setEditing(item.key)} />
                      )}
                      {ficha && ficha.relation !== 'student' && (
                        <Link href="/minha-area/jogadores" aria-label={`Editar ${item.name} em Meus enxadristas`} title={`Editar ${item.name} em Meus enxadristas`} className={iconButtonClass()}>
                          <ActionIcon name="edit" />
                        </Link>
                      )}
                      <IconButton icon="delete" tone="danger" label={`Remover ${item.name}`} loading={busy === `${item.key}:remove`}
                        onClick={() => removeStudent(item)} />
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    {item.groups.length === 0 && <span className="text-sm text-amber-700 dark:text-amber-300">Sem grupo</span>}
                    {item.groups.map((g) => (
                      <span key={g.groupId} className="inline-flex items-center gap-1 rounded-full bg-gray-100 py-1 pl-3 pr-1 text-sm text-gray-800 dark:bg-gray-800 dark:text-gray-200">
                        <Link href={`/grupos/${g.groupId}`} className="hover:underline">{g.groupName}</Link>
                        <IconButton icon="close" size="sm" tone="danger" className="rounded-full" label={`Tirar ${item.name} do grupo ${g.groupName}`}
                          loading={busy === `${item.key}:${g.memberId}`} onClick={() => leaveGroup(item, g.groupId, g.memberId, g.groupName)} />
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

/** Cadastrar aluno direto em "Meus alunos": escolhe a turma (ou Particulares) e preenche a ficha. */
export function NewStudentButton({ groups }: { groups: { id: string; name: string }[] }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [groupId, setGroupId] = useState(groups[0]?.id ?? '');
  const [done, setDone] = useState('');
  const [key, setKey] = useState(0);
  const close = () => { setOpen(false); setDone(''); };
  return (
    <>
      <Button size="sm" className="min-h-11" onClick={() => setOpen(true)}><ActionIcon name="add" className="h-4 w-4" />Cadastrar aluno</Button>
      {open && (
        <Modal title="Cadastrar aluno" onClose={close}>
          <div className="space-y-4">
            {done && <p className="text-sm text-green-700 dark:text-green-400" aria-live="polite">✓ {done} cadastrado(a). Pode cadastrar o próximo.</p>}
            <Select label="Grupo *" value={groupId} onChange={(e) => setGroupId(e.target.value)}>
              {groups.map((g) => <option key={g.id} value={g.id}>{g.name}</option>)}
            </Select>
            <AccountPlayerForm key={`${groupId}:${key}`} defaultRelation="student" endpoint={`/api/groups/${groupId}/members`}
              onCancel={close}
              onSaved={(player) => { setDone(player.full_name); setKey((k) => k + 1); router.refresh(); }} />
          </div>
        </Modal>
      )}
    </>
  );
}
