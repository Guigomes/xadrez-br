'use client';

import { useEffect, useRef, useState } from 'react';
import { isCbxId, type CbxLookupResult } from '@/lib/cbx/lookup';

export type CbxLookupState =
  | { state: 'idle' | 'loading' | 'not_found' | 'error' }
  | { state: 'found'; source: CbxLookupResult['source']; name: string };

/**
 * Busca o enxadrista pelo ID CBX enquanto a pessoa digita (600 ms depois de parar):
 * primeiro no nosso cadastro, depois na CBX (/api/players/cbx-lookup), e entrega o
 * resultado a `onFound` para preencher o formulário. Usado na inscrição pública e no
 * cadastro manual de participante pelo organizador.
 *
 * `initialId` (ID que já veio preenchido, ex.: do perfil) não é consultado, para não
 * sobrescrever o que já está no formulário. Com `fallbackOnly`, a CBX só é
 * consultada se o ID não existir no Gambito.
 */
export function useCbxLookup(
  cbxId: string | undefined,
  onFound: (result: CbxLookupResult) => void,
  { initialId = '', enabled = true, fallbackOnly = false }: { initialId?: string; enabled?: boolean; fallbackOnly?: boolean } = {}
): CbxLookupState {
  const id = (cbxId ?? '').trim();
  const valid = isCbxId(id) && (fallbackOnly || id.length >= 3);
  const url = enabled && valid && id !== initialId
    ? `/api/players/cbx-lookup?id=${encodeURIComponent(id)}${fallbackOnly ? '&fallbackOnly=1' : ''}`
    : '';
  const [request, setRequest] = useState<{ url: string; lookup: CbxLookupState }>({ url: '', lookup: { state: 'idle' } });
  // Descarte o estado do ID anterior inclusive durante o debounce (A → B → A).
  if (request.url !== url) setRequest({ url, lookup: { state: url ? 'loading' : 'idle' } });
  const onFoundRef = useRef(onFound);
  onFoundRef.current = onFound;

  useEffect(() => {
    if (!url) return;
    const controller = new AbortController();
    const report = (lookup: CbxLookupState) => setRequest((current) => current.url === url ? { url, lookup } : current);
    const timer = setTimeout(async () => {
      try {
        const res = await fetch(url, { signal: controller.signal });
        if (controller.signal.aborted) return;
        if (res.status === 404) { report({ state: 'not_found' }); return; }
        if (!res.ok) throw new Error();
        const found = await res.json() as CbxLookupResult;
        if (controller.signal.aborted) return;
        const name = found.full_name.trim();
        onFoundRef.current({ ...found, full_name: name });
        report({ state: 'found', source: found.source, name });
      } catch {
        if (!controller.signal.aborted) report({ state: 'error' });
      }
    }, 600);
    return () => { controller.abort(); clearTimeout(timer); };
  }, [url]);

  return request.lookup;
}
