'use client';

import { useState, type FormEvent } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { deletionBlockerLabels, type AccountDeletionPreview } from '@/lib/admin/account-deletion';

type RequestBody = { action: 'preview'; email: string }
  | { action: 'delete'; email: string; targetId: string; confirmation: string };

async function sendRequest(body: RequestBody) {
  const response = await fetch('/api/admin/dev/contas/exclusao', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
    cache: 'no-store',
  });
  const data = await response.json() as { preview?: AccountDeletionPreview; deleted?: true; error?: string };
  return { ...data, ok: response.ok };
}

export function AccountDeletionPanel() {
  const [email, setEmail] = useState('');
  const [preview, setPreview] = useState<AccountDeletionPreview | null>(null);
  const [confirmation, setConfirmation] = useState('');
  const [pending, setPending] = useState<'preview' | 'delete' | null>(null);
  const [error, setError] = useState('');
  const [deleted, setDeleted] = useState(false);
  const busy = pending !== null;

  async function lookup(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    setPending('preview');
    setPreview(null);
    setConfirmation('');
    setDeleted(false);
    setError('');
    try {
      const result = await sendRequest({ action: 'preview', email });
      if (result.ok && result.preview) setPreview(result.preview);
      else setError(result.error ?? 'Não deu pra encontrar a conta agora.');
    } catch {
      setError('Não deu pra buscar a conta agora. Tente de novo.');
    } finally {
      setPending(null);
    }
  }

  async function remove(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy || !preview || preview.status !== 'ready' || confirmation.trim().toLowerCase() !== preview.email) return;
    setPending('delete');
    setError('');
    try {
      const result = await sendRequest({ action: 'delete', email: preview.email, targetId: preview.id, confirmation });
      setConfirmation('');
      setPreview(result.preview ?? null);
      if (result.ok && result.deleted) {
        setEmail('');
        setDeleted(true);
      } else {
        setError(result.error ?? 'Busque a conta novamente para conferir o que aconteceu.');
      }
    } catch {
      setConfirmation('');
      setPreview(null);
      setError('Não foi possível confirmar o resultado. Busque a conta novamente antes de tentar outra exclusão.');
    } finally {
      setPending(null);
    }
  }

  return (
    <div className="space-y-4">
      <form onSubmit={lookup} className="card space-y-3 p-4 sm:p-5">
        <Input
          label="E-mail da conta"
          type="email"
          autoComplete="off"
          maxLength={254}
          value={email}
          required
          disabled={busy}
          onChange={(event) => {
            setEmail(event.target.value);
            setPreview(null);
            setConfirmation('');
            setDeleted(false);
            setError('');
          }}
        />
        <Button type="submit" loading={pending === 'preview'} disabled={busy || !email.trim()}>Buscar conta</Button>
      </form>

      {error && <p role="alert" className="text-sm text-red-700 dark:text-red-400">{error}</p>}
      {deleted && <p role="status" className="text-sm font-medium text-green-700 dark:text-green-400">Conta excluída permanentemente do Gambito.</p>}

      {preview && (
        <section aria-labelledby="dev-account-preview" className="card space-y-4 p-4 sm:p-5">
          <div>
            <h2 id="dev-account-preview" className="font-semibold text-gray-900 dark:text-gray-100">{preview.name || 'Conta sem nome'}</h2>
            <p className="break-all text-sm text-gray-600 dark:text-gray-400">{preview.email}</p>
          </div>
          <dl className="grid grid-cols-2 gap-3 text-sm text-gray-700 dark:text-gray-300">
            <div><dt>Fichas de enxadristas</dt><dd className="font-semibold">{preview.counts.players}</dd></div>
            <div><dt>Grupos</dt><dd className="font-semibold">{preview.counts.groups}</dd></div>
            <div><dt>Conversas de suporte</dt><dd className="font-semibold">{preview.counts.conversations}</dd></div>
            <div><dt>Vínculos de notificação</dt><dd className="font-semibold">{preview.counts.notifications}</dd></div>
          </dl>

          {preview.status === 'blocked' ? (
            <div className="space-y-2 rounded-lg bg-amber-50 p-3 text-sm text-amber-900 dark:bg-amber-950/30 dark:text-amber-200">
              <h3 className="font-semibold">A exclusão está bloqueada</h3>
              <ul className="list-disc space-y-1 pl-5">
                {preview.blockers.map((reason) => <li key={reason}>{deletionBlockerLabels[reason]}</li>)}
              </ul>
            </div>
          ) : (
            <form onSubmit={remove} className="space-y-3 border-t border-gray-200 pt-4 dark:border-gray-700">
              <p id="account-deletion-warning" className="text-sm text-red-700 dark:text-red-400">
                Isso apaga o acesso, o perfil e os dados privados da conta no Gambito. Não dá pra desfazer pelo painel.
              </p>
              <Input
                label="Digite novamente o e-mail da conta"
                type="email"
                autoComplete="off"
                maxLength={254}
                value={confirmation}
                aria-describedby="account-deletion-warning"
                required
                disabled={busy}
                onChange={(event) => setConfirmation(event.target.value)}
              />
              <Button type="submit" variant="danger" loading={pending === 'delete'} disabled={busy || confirmation.trim().toLowerCase() !== preview.email}>
                Excluir conta permanentemente
              </Button>
            </form>
          )}
        </section>
      )}
    </div>
  );
}
