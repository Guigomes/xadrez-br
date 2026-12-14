'use client';

import { usePathname } from 'next/navigation';
import { PROMO_VIDEO_GUIDE_CAMPAIGN, PROMO_VIDEO_TITLE, PROMO_VIDEO_URL } from '@/lib/promo/banner';

/**
 * Cartão do vídeo "Como funciona um torneio de xadrez" (canal Miguel no Reino do Xadrez)
 * no fim dos guias que explicam o torneio, como jeito de contar o torneio a uma criança.
 * Quem decide se aparece é o servidor (guia certo e promo_banner_enabled ligado).
 */
export function GuideVideoCard() {
  const pathname = usePathname();

  // sendBeacon sobrevive à abertura do YouTube em outra aba e leva o cookie de sessão.
  // Falha nunca bloqueia o link.
  function recordClick() {
    try {
      const body = new Blob([JSON.stringify({ campaign: PROMO_VIDEO_GUIDE_CAMPAIGN, path: pathname })], { type: 'application/json' });
      if (!navigator.sendBeacon?.('/api/promo/click', body)) {
        void fetch('/api/promo/click', { method: 'POST', body, keepalive: true, headers: { 'Content-Type': 'application/json' } }).catch(() => {});
      }
    } catch {
      // Contagem é melhor esforço.
    }
  }

  return (
    <aside aria-label="Publicidade" className="mt-10">
      <p className="mb-1 text-[11px] font-medium uppercase tracking-wide text-gray-400 dark:text-gray-500">
        Publicidade
      </p>
      <a
        href={PROMO_VIDEO_URL}
        onClick={recordClick}
        onAuxClick={(event) => { if (event.button === 1) recordClick(); }}
        target="_blank"
        rel="noopener noreferrer"
        aria-label={`Assistir no YouTube: ${PROMO_VIDEO_TITLE}`}
        className="flex items-center gap-4 rounded-xl border border-gray-200 bg-white p-3 shadow-sm transition-colors hover:bg-gray-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 dark:border-gray-800 dark:bg-gray-900 dark:hover:bg-gray-800"
      >
        <span className="relative block h-[70px] w-[124px] shrink-0 overflow-hidden rounded-md">
          <img
            src="/promo/reino/video-320w.webp"
            width={320}
            height={180}
            alt=""
            loading="lazy"
            decoding="async"
            className="h-full w-full object-cover"
          />
          <span aria-hidden="true" className="absolute inset-0 flex items-center justify-center">
            <span className="flex h-7 w-7 items-center justify-center rounded-full bg-red-600 pl-0.5 text-[11px] text-white">▶</span>
          </span>
        </span>
        <span className="min-w-0">
          <span className="block text-xs font-semibold uppercase tracking-wide text-red-600 dark:text-red-400">
            Vídeo no YouTube
          </span>
          <span className="block text-sm font-semibold leading-snug text-gray-900 dark:text-gray-100">
            Quer explicar o torneio para uma criança?
          </span>
          <span className="mt-0.5 block text-sm leading-snug text-gray-600 dark:text-gray-400">
            O Miguel e o Pingo mostram, em um vídeo curto, como funciona um torneio de xadrez.
          </span>
        </span>
      </a>
    </aside>
  );
}
