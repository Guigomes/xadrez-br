'use client';

import { useState } from 'react';
import { Button } from '@/components/ui/button';

/** Lê o nome do arquivo do cabeçalho Content-Disposition (cai no padrão se não vier). */
export function trfFilename(disposition: string | null, fallback: string): string {
  const match = disposition?.match(/filename="?([^";]+)"?/i);
  return match?.[1] ?? fallback;
}

/**
 * TRF para homologação (CBX/FIDE), um arquivo por grupo de emparceiramento. Baixa por fetch para
 * mostrar o carregamento (gerar o arquivo leva alguns segundos) e explicar o erro sem trocar de página.
 */
export function TrfExportCard({ slug, groups }: { slug: string; groups: Array<{ id: string; name: string }> }) {
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState('');

  async function download(group: { id: string; name: string }) {
    setError('');
    setBusyId(group.id);
    try {
      const res = await fetch(`/api/admin/tournaments/${encodeURIComponent(slug)}/groups/${group.id}/export/trf`);
      if (!res.ok) {
        const body = await res.json().catch(() => ({}));
        throw new Error(body.error ?? 'Não foi possível gerar o TRF.');
      }
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = trfFilename(res.headers.get('Content-Disposition'), `${slug}.trf`);
      document.body.appendChild(link);
      link.click();
      link.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Não foi possível gerar o TRF.');
    } finally {
      setBusyId(null);
    }
  }

  return (
    <section className="card account-area-card mt-6 p-4 sm:p-5 print:hidden" aria-labelledby="trf-heading">
      <h2 id="trf-heading" className="font-semibold text-gray-900 dark:text-gray-100">Arquivo TRF para homologação</h2>
      <p className="mt-1 text-sm text-gray-600 dark:text-gray-400">
        Envie o TRF à CBX para homologar o torneio. Confira os dados antes de enviar.
        {groups.length > 1 && ' É um arquivo por grupo de emparceiramento.'}
      </p>
      <div className="mt-3 flex flex-wrap gap-2">
        {groups.map((group) => (
          <Button key={group.id} type="button" variant="secondary" className="min-h-11"
            loading={busyId === group.id} disabled={busyId !== null} onClick={() => void download(group)}>
            {busyId === group.id ? 'Gerando TRF…' : groups.length > 1 ? `Baixar TRF · ${group.name}` : 'Baixar TRF'}
          </Button>
        ))}
      </div>
      {error && <p role="alert" className="mt-2 text-sm text-red-600 dark:text-red-400">{error}</p>}
    </section>
  );
}
