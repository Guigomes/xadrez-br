'use client';

import { useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { playerPhotoFileError, type MyPlayerPhotoStatus, type PlayerPhotoPermissions } from '@/lib/player-photos/config';
import { Input } from '@/components/ui/input';
import { Button } from '@/components/ui/button';

/**
 * Envio da foto pelo próprio enxadrista (ou responsável) na Minha área, com a
 * escolha de onde ela pode aparecer: pódio e perfil público.
 * Só aparece para enxadristas com vínculo verificado; a rota confere de novo.
 * Não mostra a imagem aqui.
 */
export function MyPlayerPhoto({ playerId, playerName }: { playerId: string; playerName: string }) {
  const [file, setFile] = useState<File | null>(null);
  const [consent, setConsent] = useState(false);
  const [draft, setDraft] = useState<PlayerPhotoPermissions | null>(null);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const input = useRef<HTMLInputElement>(null);
  const cache = useQueryClient();
  const key = ['my-player-photo', playerId] as const;
  const url = `/api/me/players/${playerId}/photo`;

  const status = useQuery({
    queryKey: key,
    queryFn: async ({ signal }): Promise<MyPlayerPhotoStatus> => {
      const response = await fetch(url, { signal, cache: 'no-store' });
      const body = await response.json();
      if (!response.ok) throw new Error(body.error ?? 'Não foi possível consultar a foto.');
      return body;
    },
    retry: false,
  });
  const permissions: PlayerPhotoPermissions = draft ?? {
    showOnPodium: status.data?.showOnPodium ?? false,
    showOnProfile: status.data?.showOnProfile ?? false,
  };
  const saved = async (data: Partial<MyPlayerPhotoStatus>, text: string) => {
    await cache.cancelQueries({ queryKey: key });
    cache.setQueryData<MyPlayerPhotoStatus>(key, (old) => ({ ...(old ?? { hasPhoto: false, updatedAt: null, showOnPodium: false, showOnProfile: false }), ...data }));
    setDraft(null);
    setMessage(text);
  };
  const upload = useMutation({
    mutationFn: async (photo: File): Promise<MyPlayerPhotoStatus> => {
      const form = new FormData();
      form.set('photo', photo);
      form.set('consent', '1');
      if (permissions.showOnPodium) form.set('show_on_podium', '1');
      if (permissions.showOnProfile) form.set('show_on_profile', '1');
      const response = await fetch(url, { method: 'PUT', body: form });
      const body = await response.json();
      if (!response.ok) throw new Error(body.error ?? 'Não foi possível salvar a foto.');
      return body;
    },
    onSuccess: async (data) => {
      setFile(null);
      if (input.current) input.current.value = '';
      await saved(data, 'Foto salva.');
    },
    onError: (failure) => setError(failure instanceof Error ? failure.message : 'Não foi possível salvar a foto.'),
  });
  const update = useMutation({
    mutationFn: async (next: PlayerPhotoPermissions): Promise<PlayerPhotoPermissions> => {
      const response = await fetch(url, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(next) });
      const body = await response.json();
      if (!response.ok) throw new Error(body.error ?? 'Não foi possível salvar.');
      return body;
    },
    onSuccess: (data) => saved(data, 'Preferência salva.'),
    onError: (failure) => { setDraft(null); setError(failure instanceof Error ? failure.message : 'Não foi possível salvar.'); },
  });

  /** Com foto já enviada, cada opção é salva na hora; sem foto, vai junto com o envio. */
  function choose(change: Partial<PlayerPhotoPermissions>) {
    const next = { ...permissions, ...change };
    setDraft(next);
    setError(''); setMessage('');
    if (status.data?.hasPhoto) update.mutate(next);
  }

  const busy = upload.isPending || update.isPending;
  return (
    <form
      className="card space-y-3 p-5"
      onSubmit={(event) => {
        event.preventDefault();
        setError(''); setMessage('');
        if (!file) { setError('Selecione uma foto.'); return; }
        const problem = playerPhotoFileError(file);
        if (problem) { setError(problem); return; }
        if (!consent) { setError('Confirme a autorização de uso da foto.'); return; }
        upload.mutate(file);
      }}
    >
      <div>
        <h3 className="break-words font-semibold text-gray-900 dark:text-gray-100">{playerName}</h3>
        {status.isPending ? <p role="status" className="mt-1 text-sm text-gray-500">Consultando foto…</p>
          : status.isError ? <p role="alert" className="mt-1 text-sm text-red-600">{status.error.message}</p>
          : <p className="mt-1 text-sm text-gray-600 dark:text-gray-300">{status.data.hasPhoto ? 'Você já enviou uma foto. Um novo envio substitui a atual.' : 'Ainda sem foto.'}</p>}
      </div>
      <Input
        ref={input}
        label="Foto do enxadrista"
        type="file"
        accept="image/jpeg,image/png,image/webp"
        disabled={busy || !status.isSuccess}
        hint="JPG, PNG ou WebP, até 3 MB. A imagem é otimizada e os dados de localização são removidos. A foto só aparece onde você permitir abaixo."
        onChange={(event) => { setFile(event.target.files?.[0] ?? null); setError(''); setMessage(''); }}
      />
      <fieldset className="space-y-2" disabled={busy || !status.isSuccess}>
        <legend className="mb-1 text-sm font-medium text-gray-900 dark:text-gray-100">Onde a foto pode aparecer</legend>
        <label className="flex items-start gap-2 text-sm text-gray-700 dark:text-gray-300">
          <input type="checkbox" checked={permissions.showOnPodium} onChange={(event) => choose({ showOnPodium: event.target.checked })} className="mt-0.5 h-4 w-4 accent-brand-600" />
          Pode mostrar no pódio
        </label>
        <label className="flex items-start gap-2 text-sm text-gray-700 dark:text-gray-300">
          <input type="checkbox" checked={permissions.showOnProfile} onChange={(event) => choose({ showOnProfile: event.target.checked })} className="mt-0.5 h-4 w-4 accent-brand-600" />
          Pode mostrar no perfil público do enxadrista
        </label>
      </fieldset>
      <label className="flex items-start gap-2 text-sm text-gray-700 dark:text-gray-300">
        <input
          type="checkbox"
          checked={consent}
          onChange={(event) => setConsent(event.target.checked)}
          disabled={busy}
          className="mt-0.5 h-4 w-4 accent-brand-600"
        />
        Sou o enxadrista ou o responsável por ele e autorizo o Gambito a usar esta foto onde marquei acima.
      </label>
      {error && <p role="alert" className="text-sm text-red-600">{error}</p>}
      {message && <p role="status" className="text-sm text-green-700 dark:text-green-400">{message}</p>}
      <Button type="submit" loading={upload.isPending} disabled={!file || !consent || !status.isSuccess || update.isPending}>
        {status.data?.hasPhoto ? 'Trocar foto' : 'Enviar foto'}
      </Button>
    </form>
  );
}
