'use client';

import { useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { playerPhotoFileError, type MyPlayerPhotoStatus, type PlayerPhotoPermissions } from '@/lib/player-photos/config';
import { Button } from '@/components/ui/button';

/**
 * Foto no cadastro da ficha (Meus enxadristas, Meus alunos), rota
 * /api/me/account-players/[id]/photo. O responsável sempre vê a foto aqui; pódio e
 * perfil público só mostram o que ele marcar.
 */

const photoUrl = (fichaId: string) => `/api/me/account-players/${fichaId}/photo`;
export const fichaPhotoImageUrl = (fichaId: string, version?: string | null) =>
  `${photoUrl(fichaId)}?imagem=1${version ? `&v=${encodeURIComponent(version)}` : ''}`;

/** Foto pequena no cartão da ficha; some quando não há foto. */
export function FichaAvatar({ fichaId, version, name }: { fichaId: string; version?: string | null; name: string }) {
  const [failed, setFailed] = useState(false);
  if (failed) return null;
  return (
    // eslint-disable-next-line @next/next/no-img-element -- bytes privados da rota, sem otimizador
    <img src={fichaPhotoImageUrl(fichaId, version)} alt={`Foto de ${name}`} width={48} height={48}
      onError={() => setFailed(true)}
      className="h-12 w-12 shrink-0 rounded-full border border-gray-200 object-cover dark:border-gray-700" />
  );
}

function PermissionFields({ value, onChange, disabled }: {
  value: PlayerPhotoPermissions; onChange: (change: Partial<PlayerPhotoPermissions>) => void; disabled?: boolean;
}) {
  return (
    <fieldset className="space-y-2" disabled={disabled}>
      <legend className="mb-1 text-sm font-medium text-gray-900 dark:text-gray-100">Onde a foto pode aparecer</legend>
      <label className="flex min-h-11 items-start gap-2 text-sm text-gray-700 dark:text-gray-300">
        <input type="checkbox" checked={value.showOnPodium} onChange={(e) => onChange({ showOnPodium: e.target.checked })} className="mt-0.5 h-4 w-4 accent-brand-600" />
        No pódio dos torneios
      </label>
      <label className="flex min-h-11 items-start gap-2 text-sm text-gray-700 dark:text-gray-300">
        <input type="checkbox" checked={value.showOnProfile} onChange={(e) => onChange({ showOnProfile: e.target.checked })} className="mt-0.5 h-4 w-4 accent-brand-600" />
        No perfil público do enxadrista
      </label>
      <p className="text-xs text-gray-500 dark:text-gray-400">Você sempre vê a foto aqui. Sem marcar, ela não aparece para mais ninguém.</p>
    </fieldset>
  );
}

const CONSENT_TEXT = 'Sou o enxadrista ou o responsável por ele e autorizo o Gambito a usar esta foto onde marquei.';
const FILE_HINT = 'JPG, PNG ou WebP, até 3 MB. A imagem é otimizada e os dados de localização são removidos.';

export async function uploadFichaPhoto(fichaId: string, file: File, permissions: PlayerPhotoPermissions): Promise<MyPlayerPhotoStatus> {
  const form = new FormData();
  form.set('photo', file);
  form.set('consent', '1');
  if (permissions.showOnPodium) form.set('show_on_podium', '1');
  if (permissions.showOnProfile) form.set('show_on_profile', '1');
  const response = await fetch(photoUrl(fichaId), { method: 'PUT', body: form });
  const body = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(body.error ?? 'Não foi possível salvar a foto.');
  return body;
}

export interface PhotoDraft {
  file: File | null;
  consent: boolean;
  permissions: PlayerPhotoPermissions;
}
export const EMPTY_PHOTO_DRAFT: PhotoDraft = { file: null, consent: false, permissions: { showOnPodium: false, showOnProfile: false } };

/** Ficha nova: a foto vai junto com o cadastro (enviada logo depois de salvar). */
export function PhotoDraftFields({ value, onChange, disabled }: { value: PhotoDraft; onChange: (next: PhotoDraft) => void; disabled?: boolean }) {
  const preview = useObjectUrl(value.file);
  return (
    <fieldset className="space-y-3 rounded-lg border border-gray-200 p-3 dark:border-gray-700" disabled={disabled}>
      <legend className="px-1 text-sm font-medium text-gray-700 dark:text-gray-300">Foto (opcional)</legend>
      <div className="flex items-center gap-3">
        {preview && (
          // eslint-disable-next-line @next/next/no-img-element -- prévia local do arquivo escolhido
          <img src={preview} alt="Prévia da foto" className="h-16 w-16 shrink-0 rounded-full border border-gray-200 object-cover dark:border-gray-700" />
        )}
        <input type="file" accept="image/jpeg,image/png,image/webp" aria-label="Foto do enxadrista"
          onChange={(e) => onChange({ ...value, file: e.target.files?.[0] ?? null })}
          className="min-w-0 flex-1 text-sm file:mr-3 file:min-h-11 file:rounded-lg file:border-0 file:bg-brand-50 file:px-3 file:text-sm file:font-medium file:text-brand-800 dark:file:bg-brand-900/40 dark:file:text-brand-200" />
      </div>
      <p className="text-xs text-gray-500 dark:text-gray-400">{FILE_HINT}</p>
      {value.file && (
        <>
          <PermissionFields value={value.permissions} onChange={(c) => onChange({ ...value, permissions: { ...value.permissions, ...c } })} />
          <label className="flex min-h-11 items-start gap-2 text-sm text-gray-700 dark:text-gray-300">
            <input type="checkbox" checked={value.consent} onChange={(e) => onChange({ ...value, consent: e.target.checked })} className="mt-0.5 h-4 w-4 accent-brand-600" />
            {CONSENT_TEXT}
          </label>
        </>
      )}
    </fieldset>
  );
}

function useObjectUrl(file: File | null) {
  const [state, setState] = useState<{ file: File | null; url: string | null }>({ file: null, url: null });
  if (state.file !== file) {
    if (state.url) URL.revokeObjectURL(state.url);
    setState({ file, url: file ? URL.createObjectURL(file) : null });
  }
  return state.url;
}

/** Ficha existente: mostra a foto atual e troca na hora. */
export function AccountPlayerPhoto({ fichaId, name }: { fichaId: string; name: string }) {
  const [file, setFile] = useState<File | null>(null);
  const [consent, setConsent] = useState(false);
  const [draft, setDraft] = useState<PlayerPhotoPermissions | null>(null);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const input = useRef<HTMLInputElement>(null);
  const cache = useQueryClient();
  const key = ['account-player-photo', fichaId] as const;
  const preview = useObjectUrl(file);

  const status = useQuery({
    queryKey: key,
    queryFn: async ({ signal }): Promise<MyPlayerPhotoStatus> => {
      const response = await fetch(photoUrl(fichaId), { signal, cache: 'no-store' });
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
  const saved = (data: Partial<MyPlayerPhotoStatus>, text: string) => {
    cache.setQueryData<MyPlayerPhotoStatus>(key, (old) => ({ ...(old ?? { hasPhoto: false, updatedAt: null, showOnPodium: false, showOnProfile: false }), ...data }));
    setDraft(null);
    setMessage(text);
  };
  const upload = useMutation({
    mutationFn: (photo: File) => uploadFichaPhoto(fichaId, photo, permissions),
    onSuccess: (data) => {
      setFile(null);
      setConsent(false);
      if (input.current) input.current.value = '';
      saved(data, 'Foto salva.');
    },
    onError: (failure) => setError(failure instanceof Error ? failure.message : 'Não foi possível salvar a foto.'),
  });
  const update = useMutation({
    mutationFn: async (next: PlayerPhotoPermissions): Promise<PlayerPhotoPermissions> => {
      const response = await fetch(photoUrl(fichaId), { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(next) });
      const body = await response.json();
      if (!response.ok) throw new Error(body.error ?? 'Não foi possível salvar.');
      return body;
    },
    onSuccess: (data) => saved(data, 'Preferência salva.'),
    onError: (failure) => { setDraft(null); setError(failure instanceof Error ? failure.message : 'Não foi possível salvar.'); },
  });

  function choose(change: Partial<PlayerPhotoPermissions>) {
    const next = { ...permissions, ...change };
    setDraft(next);
    setError(''); setMessage('');
    if (status.data?.hasPhoto && !file) update.mutate(next);
  }

  const busy = upload.isPending || update.isPending;
  const current = status.data?.hasPhoto ? fichaPhotoImageUrl(fichaId, status.data.updatedAt) : null;
  return (
    <section className="space-y-3 rounded-lg border border-gray-200 p-3 dark:border-gray-700" aria-label={`Foto de ${name}`}>
      <p className="text-sm font-medium text-gray-700 dark:text-gray-300">Foto</p>
      <div className="flex items-center gap-3">
        {(preview ?? current) ? (
          // eslint-disable-next-line @next/next/no-img-element -- bytes privados da rota ou prévia local
          <img src={preview ?? current!} alt={`Foto de ${name}`} className="h-16 w-16 shrink-0 rounded-full border border-gray-200 object-cover dark:border-gray-700" />
        ) : (
          <span className="flex h-16 w-16 shrink-0 items-center justify-center rounded-full bg-gray-100 text-2xl dark:bg-gray-800" aria-hidden="true">♟</span>
        )}
        <div className="min-w-0 flex-1 space-y-1">
          {status.isPending ? <p role="status" className="text-sm text-gray-500">Consultando foto…</p>
            : status.isError ? <p role="alert" className="text-sm text-red-600">{status.error.message}</p>
            : <p className="text-sm text-gray-600 dark:text-gray-300">{status.data.hasPhoto ? 'Escolha outra para trocar.' : 'Ainda sem foto.'}</p>}
          <input ref={input} type="file" accept="image/jpeg,image/png,image/webp" aria-label="Escolher foto" disabled={busy || !status.isSuccess}
            onChange={(e) => { setFile(e.target.files?.[0] ?? null); setError(''); setMessage(''); }}
            className="w-full text-sm file:mr-3 file:min-h-11 file:rounded-lg file:border-0 file:bg-brand-50 file:px-3 file:text-sm file:font-medium file:text-brand-800 dark:file:bg-brand-900/40 dark:file:text-brand-200" />
        </div>
      </div>
      <p className="text-xs text-gray-500 dark:text-gray-400">{FILE_HINT}</p>
      <PermissionFields value={permissions} onChange={choose} disabled={busy || !status.isSuccess} />
      {file && (
        <>
          <label className="flex min-h-11 items-start gap-2 text-sm text-gray-700 dark:text-gray-300">
            <input type="checkbox" checked={consent} onChange={(e) => setConsent(e.target.checked)} disabled={busy} className="mt-0.5 h-4 w-4 accent-brand-600" />
            {CONSENT_TEXT}
          </label>
          <Button type="button" className="min-h-11" loading={upload.isPending} disabled={!consent || update.isPending}
            onClick={() => {
              setError(''); setMessage('');
              const problem = playerPhotoFileError(file);
              if (problem) { setError(problem); return; }
              upload.mutate(file);
            }}>
            {status.data?.hasPhoto ? 'Trocar foto' : 'Enviar foto'}
          </Button>
        </>
      )}
      {error && <p role="alert" className="text-sm text-red-600 dark:text-red-400">{error}</p>}
      {message && <p role="status" className="text-sm text-green-700 dark:text-green-400">{message}</p>}
    </section>
  );
}
