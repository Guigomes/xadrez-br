'use client';

import { useEffect, useState } from 'react';
import { useRouter } from '@/i18n/navigation';
import { createClient } from '@/lib/supabase/client';
import { subscribeToTvUpdates, type TvConnection } from '@/lib/tournament/tv-live';

/**
 * Sair do painel. O painel costuma abrir numa aba nova (botão "Mostrar o painel"), sem página
 * anterior no histórico, então `history.back()` não fazia nada. Agora: sai da tela cheia, tenta
 * fechar a aba aberta só para o painel e, se o navegador não deixar, vai para a página do torneio
 * (quem gerencia cai no painel do organizador pelo redirecionamento da página pública).
 */
export function exitTv(tournamentHref: string, deps: {
  history: Pick<History, 'length'>;
  close: () => void;
  isClosed: () => boolean;
  go: (href: string) => void;
  exitFullscreen: () => Promise<void>;
  wait: (ms: number) => Promise<void>;
}) {
  return (async () => {
    await deps.exitFullscreen().catch(() => undefined);
    if (deps.history.length <= 1) {
      deps.close();
      await deps.wait(150);
      if (deps.isClosed()) return;
    }
    deps.go(tournamentHref);
  })();
}

export function TvControls({ tournamentId, tournamentSlug }: { tournamentId: string; tournamentSlug: string }) {
  const router = useRouter();
  const [connection, setConnection] = useState<TvConnection>('connecting');
  useEffect(() => {
    const updates = subscribeToTvUpdates(createClient(), tournamentId, () => router.refresh(), setConnection);
    const resume = () => {
      if (document.visibilityState !== 'hidden') updates.requestRefresh();
    };
    const offline = () => setConnection('fallback');
    window.addEventListener('online', resume);
    window.addEventListener('offline', offline);
    document.addEventListener('visibilitychange', resume);
    return () => {
      updates.stop();
      window.removeEventListener('online', resume);
      window.removeEventListener('offline', offline);
      document.removeEventListener('visibilitychange', resume);
    };
  }, [router, tournamentId]);

  return (
    <div className="flex items-center gap-3 text-xs text-brand-200">
      <span role="status" className="inline-flex items-center gap-1.5">
        <span aria-hidden="true" className={`h-2 w-2 rounded-full ${connection === 'live' ? 'animate-pulse bg-brand-300' : 'bg-amber-300'}`} />
        {connection === 'live' ? 'Ao vivo' : connection === 'connecting' ? 'Conectando…' : 'Reconectando · consulta a cada 20s'}
      </span>
      <button className="rounded-lg border border-white/30 px-3 py-2 font-semibold text-white hover:bg-white/10" onClick={() => document.documentElement.requestFullscreen?.()}>
        Tela cheia
      </button>
      <button className="rounded-lg border border-white/30 px-3 py-2 font-semibold text-white hover:bg-white/10" onClick={() => void exitTv(`/torneios/${tournamentSlug}`, {
        history: window.history,
        close: () => window.close(),
        isClosed: () => window.closed,
        go: (href) => router.push(href),
        exitFullscreen: () => (document.fullscreenElement ? document.exitFullscreen() : Promise.resolve()),
        wait: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
      })}>
        Sair
      </button>
    </div>
  );
}
