'use client';

import { useState } from 'react';
import { useRouter } from '@/i18n/navigation';
import { Button } from '@/components/ui/button';
import { ActionIcon, IconButton } from '@/components/ui/action-icon';
import { Modal } from '@/components/ui/modal';
import { Input } from '@/components/ui/input';
import { Select } from '@/components/ui/select';
import { BR_STATES } from '@/lib/utils/chess';
import { AccountPlayerForm } from '@/components/player-hub/account-player-form';
import { GROUP_KIND_LABEL, type GroupKind } from '@/lib/groups/overview';
import type { AccountPlayer } from '@/lib/account-players';

export interface SchoolOption { id: string; name: string }

async function send(url: string, method: string, body: object) {
  const response = await fetch(url, { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(payload.error ?? 'Falha na operação.');
  return payload;
}


export interface GroupDraft { id?: string; name: string; kind: GroupKind; parent_id: string | null; city: string | null; state: string | null }

const KIND_HELP: Record<GroupKind, string> = {
  school: 'Reúne as turmas de uma escola',
  club: 'Alunos que treinam juntos',
  coach: 'Seus alunos particulares',
};

/**
 * Criar ou editar um grupo da área do professor: Escola (reúne turmas, com cidade/UF),
 * Turma (solta ou dentro de uma escola) ou Particulares. Abre num modal.
 */
export function GroupDialogButton({ group, schools, label, variant = 'primary', iconOnly, lockKind, hasMembers, hasClasses, className }: {
  group?: GroupDraft;
  schools: SchoolOption[];
  label: string;
  variant?: 'primary' | 'secondary';
  iconOnly?: boolean;
  /** Novo grupo com tipo (e escola) já definidos, ex.: "Nova turma" dentro de uma escola. */
  lockKind?: boolean;
  /** Grupo com alunos não vira escola; escola com turmas não muda de tipo. */
  hasMembers?: boolean;
  hasClasses?: boolean;
  className?: string;
}) {
  const [open, setOpen] = useState(false);
  return (
    <>
      {iconOnly
        ? <IconButton icon="edit" label={label} className={className} onClick={() => setOpen(true)} />
        : <Button size="sm" className={`min-h-11 ${className ?? ''}`} variant={variant} onClick={() => setOpen(true)}><ActionIcon name="add" className="h-4 w-4" />{label}</Button>}
      {open && (
        <Modal title={label} onClose={() => setOpen(false)}>
          <GroupForm group={group} schools={schools} lockKind={lockKind} hasMembers={hasMembers} hasClasses={hasClasses} onDone={() => setOpen(false)} />
        </Modal>
      )}
    </>
  );
}

function GroupForm({ group, schools, lockKind, hasMembers, hasClasses, onDone }: {
  group?: GroupDraft; schools: SchoolOption[]; lockKind?: boolean; hasMembers?: boolean; hasClasses?: boolean; onDone: () => void;
}) {
  const router = useRouter();
  const editing = !!group?.id;
  const [draft, setDraft] = useState<GroupDraft>(group ?? { name: '', kind: 'club', parent_id: null, city: null, state: null });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const set = <K extends keyof GroupDraft>(key: K, value: GroupDraft[K]) => setDraft((d) => ({ ...d, [key]: value }));
  const kindDisabled = (k: GroupKind) =>
    (k === 'school' && editing && hasMembers) || (k !== 'school' && editing && hasClasses && draft.kind === 'school');

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError('');
    try {
      const body = { name: draft.name, kind: draft.kind, parentId: draft.parent_id, city: draft.city, state: draft.state };
      if (editing) {
        await send('/api/groups', 'PATCH', { id: group!.id, ...body });
        onDone();
        router.refresh();
      } else {
        const { id } = await send('/api/groups', 'POST', body);
        router.push(`/grupos/${id}`);
      }
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Falha ao salvar o grupo.');
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} className="space-y-4">
      {error && <p className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-600 dark:bg-red-950/30 dark:text-red-400">{error}</p>}
      {!lockKind && (
        <fieldset>
          <legend className="mb-2 text-sm font-medium text-gray-700 dark:text-gray-300">Tipo</legend>
          <div className="grid gap-2 sm:grid-cols-3">
            {(['school', 'club', 'coach'] as GroupKind[]).map((k) => (
              <label key={k}
                className={'flex min-h-11 cursor-pointer flex-col rounded-lg border px-3 py-2 text-sm '
                  + (draft.kind === k ? 'border-brand-500 bg-brand-50 text-brand-800 dark:bg-brand-950/40 dark:text-brand-200' : 'border-gray-300 dark:border-gray-700')
                  + (kindDisabled(k) ? ' cursor-not-allowed opacity-50' : '')}>
                <span className="flex items-center gap-2 font-semibold">
                  <input type="radio" name="kind" value={k} checked={draft.kind === k} disabled={kindDisabled(k)}
                    onChange={() => setDraft((d) => ({ ...d, kind: k, parent_id: k === 'club' ? d.parent_id : null }))} className="h-4 w-4" />
                  {GROUP_KIND_LABEL[k]}
                </span>
                <span className="mt-0.5 text-xs text-gray-500 dark:text-gray-400">{KIND_HELP[k]}</span>
              </label>
            ))}
          </div>
          {editing && hasMembers && draft.kind !== 'school' && <p className="mt-1 text-xs text-gray-500 dark:text-gray-400">Grupo com alunos não vira escola: a escola reúne turmas.</p>}
          {editing && hasClasses && <p className="mt-1 text-xs text-gray-500 dark:text-gray-400">Para mudar o tipo, tire antes as turmas desta escola.</p>}
        </fieldset>
      )}
      <Input label={draft.kind === 'school' ? 'Nome da escola *' : 'Nome *'} value={draft.name} required maxLength={80}
        placeholder={draft.kind === 'school' ? 'Ex.: Escola Estadual Rui Barbosa' : draft.kind === 'club' ? 'Ex.: 5º ano A, Turma de sábado' : 'Ex.: Particulares'}
        onChange={(e) => set('name', e.target.value)} />
      {draft.kind === 'school' && (
        <div className="grid gap-4 sm:grid-cols-[1fr_8rem]">
          <Input label="Cidade" value={draft.city ?? ''} maxLength={80} onChange={(e) => set('city', e.target.value || null)} />
          <Select label="UF" value={draft.state ?? ''} onChange={(e) => set('state', e.target.value || null)}>
            <option value="">—</option>
            {BR_STATES.map((s) => <option key={s.uf} value={s.uf}>{s.uf}</option>)}
          </Select>
        </div>
      )}
      {draft.kind === 'club' && !lockKind && schools.length > 0 && (
        <Select label="Escola" value={draft.parent_id ?? ''} onChange={(e) => set('parent_id', e.target.value || null)}>
          <option value="">Nenhuma (turma solta)</option>
          {schools.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
        </Select>
      )}
      <div className="flex flex-wrap gap-2">
        <Button type="submit" loading={busy}>{editing ? 'Salvar' : 'Criar'}</Button>
        <Button type="button" variant="secondary" onClick={onDone}>Cancelar</Button>
      </div>
    </form>
  );
}

/** Abre a ficha só quando a pessoa quer incluir alguém na turma. */
export function AddMember({ groupId, memberIds, memberAccountIds, students }: {
  groupId: string; memberIds: string[]; memberAccountIds: string[]; students: AccountPlayer[];
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [done, setDone] = useState('');
  return (
    <>
      <Button type="button" size="sm" className="min-h-11" onClick={() => { setDone(''); setOpen(true); }}>
        <ActionIcon name="add" className="size-4" /> Incluir aluno
      </Button>
      <span className="sr-only" role="status">{done}</span>
      {open && (
        <Modal title="Incluir aluno" onClose={() => setOpen(false)}>
          <AccountPlayerForm defaultRelation="student" endpoint={`/api/groups/${groupId}/members`}
            groupStudents={{ students, memberIds, memberAccountIds }}
            onCancel={() => setOpen(false)}
            onSaved={(player) => {
              setOpen(false);
              setDone(`${player.full_name} entrou no grupo.`);
              router.refresh();
            }} />
        </Modal>
      )}
    </>
  );
}

export function MemberNote({ groupId, memberId, note }: { groupId: string; memberId: string; note: string | null }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [text, setText] = useState(note ?? '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  async function save() {
    setBusy(true);
    setError('');
    try {
      await send(`/api/groups/${groupId}/members`, 'PATCH', { memberId, note: text });
      setOpen(false);
      router.refresh();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Falha ao salvar.');
    } finally {
      setBusy(false);
    }
  }
  if (!open) {
    return (
      <button type="button" onClick={() => setOpen(true)} aria-label={note ? 'Editar anotação' : 'Adicionar anotação'}
        className="mt-1 inline-flex min-h-8 items-start gap-1.5 rounded-lg py-1 text-left text-xs text-gray-500 hover:text-brand-600 dark:text-gray-400 dark:hover:text-brand-400">
        <ActionIcon name="note" className="h-4 w-4" />
        {note ? <span className="whitespace-pre-line">{note}</span> : <span>Anotação</span>}
      </button>
    );
  }
  return (
    <div className="space-y-1">
      <textarea className="w-full rounded-lg border border-gray-300 dark:border-gray-700 bg-white dark:bg-gray-900 p-2 text-sm" rows={3}
        value={text} onChange={(e) => setText(e.target.value)} maxLength={2000} aria-label="Anotação privada sobre o enxadrista" />
      <div className="flex gap-2">
        <Button size="sm" loading={busy} onClick={save}>Salvar</Button>
        <Button size="sm" variant="ghost" onClick={() => { setOpen(false); setText(note ?? ''); }}>Cancelar</Button>
      </div>
      {error && <p className="text-xs text-red-600 dark:text-red-400">{error}</p>}
    </div>
  );
}

export function RemoveMember({ groupId, memberId, name }: { groupId: string; memberId: string; name: string }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  async function remove() {
    if (!window.confirm(`Tirar ${name} do grupo? A anotação sobre o aluno neste grupo também será apagada.`)) return;
    setBusy(true);
    try {
      await send(`/api/groups/${groupId}/members`, 'DELETE', { memberId });
      router.refresh();
    } catch (cause) {
      window.alert(cause instanceof Error ? cause.message : 'Falha ao remover.');
      setBusy(false);
    }
  }
  return (
    <IconButton icon="remove-member" tone="danger" size="sm" label={`Tirar ${name} do grupo`} loading={busy} onClick={remove} />
  );
}

/** Fim da página do grupo: exclui com confirmação. Turmas de uma escola excluída ficam soltas. */
export function DeleteGroup({ groupId, name, kind, classes = 0 }: { groupId: string; name: string; kind: GroupKind; classes?: number }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const school = kind === 'school';
  async function remove() {
    const detail = school
      ? (classes ? ` As ${classes} turma(s) dela continuam, sem escola.` : '')
      : ' Os alunos continuam cadastrados na sua conta; só o grupo e as anotações dele somem.';
    if (!window.confirm(`Excluir ${school ? 'a escola' : 'o grupo'} "${name}"?${detail}`)) return;
    setBusy(true);
    try {
      await send('/api/groups', 'DELETE', { id: groupId });
      router.push('/grupos');
    } catch (cause) {
      window.alert(cause instanceof Error ? cause.message : 'Falha ao excluir.');
      setBusy(false);
    }
  }
  return (
    <Button size="sm" variant="ghost" loading={busy} onClick={remove}
      className="text-red-600 hover:bg-red-50 dark:text-red-400 dark:hover:bg-red-950/40">
      <ActionIcon name="delete" className="h-4 w-4" />{school ? 'Excluir escola' : 'Excluir grupo'}
    </Button>
  );
}
