'use client';

import { useEffect, useRef, useState } from 'react';
import { usePathname } from 'next/navigation';
import {
  PROMO_ALWAYS_VISIBLE,
  PROMO_CAMPAIGN,
  PROMO_COOLDOWN_KEYS,
  PROMO_DISMISS_KEY,
  PROMO_LAST_VARIANT_KEY,
  PROMO_PLAY_URL,
  PROMO_VIDEO_CAMPAIGN,
  PROMO_VIDEO_TITLE,
  PROMO_VIDEO_URL,
  isAppleMobile,
  isExcludedPromoPath,
  isPromoSuppressed,
  pickPromoVariant,
  type PromoVariant,
  promoCooldownUntil,
  promoHiddenUntil,
} from '@/lib/promo/banner';

function readStorage(key: string): string | null {
  return window.localStorage.getItem(key);
}

/** Cartão que pode aparecer agora, ou nenhum. Sem armazenamento, não há como respeitar as pausas. */
function chooseVariant(now: number): PromoVariant | null {
  try {
    return pickPromoVariant(
      isAppleMobile(navigator.userAgent, navigator.maxTouchPoints),
      readStorage(PROMO_LAST_VARIANT_KEY),
      PROMO_ALWAYS_VISIBLE ? null : readStorage(PROMO_DISMISS_KEY),
      PROMO_ALWAYS_VISIBLE
        ? { game: null, video: null }
        : { game: readStorage(PROMO_COOLDOWN_KEYS.game), video: readStorage(PROMO_COOLDOWN_KEYS.video) },
      now,
    );
  } catch {
    return PROMO_ALWAYS_VISIBLE ? pickPromoVariant(isAppleMobile(navigator.userAgent, navigator.maxTouchPoints), null, null, { game: null, video: null }, now) : null;
  }
}

/** O cartão já escolhido continua podendo aparecer (nada o fechou ou contou em outra aba)? */
function isStillEligible(variant: PromoVariant, now: number): boolean {
  if (PROMO_ALWAYS_VISIBLE) return true;
  try {
    return !isPromoSuppressed(readStorage(PROMO_DISMISS_KEY), readStorage(PROMO_COOLDOWN_KEYS[variant]), now);
  } catch {
    return false;
  }
}

/**
 * Banner compartilhado pela home e pelas abas do torneio. Mostra um cartão por vez:
 * o jogo ou o vídeo (alternando, cada um com sua pausa; no iPhone/iPad só o vídeo). Conta apenas quando
 * o cartão entra na tela; permanece na página atual depois de contado.
 */
export function PromoBanner() {
  const pathname = usePathname();
  const [eligiblePath, setEligiblePath] = useState<string | null>(null);
  const [variant, setVariant] = useState<PromoVariant>('game');
  const cardRef = useRef<HTMLAnchorElement>(null);
  const showBanner = !!pathname && eligiblePath === pathname;

  useEffect(() => {
    const chosen = pathname && !isExcludedPromoPath(pathname) && typeof IntersectionObserver !== 'undefined'
      ? chooseVariant(Date.now())
      : null;
    if (chosen) setVariant(chosen);
    setEligiblePath(chosen ? pathname : null);
  }, [pathname]);

  useEffect(() => {
    const card = cardRef.current;
    if (!showBanner || !card) return;

    let inView = false;
    let recorded = false;
    const minimumVisibleRatio = 0.01;

    function recordImpression() {
      if (!inView || recorded || document.visibilityState !== 'visible') return;
      const now = Date.now();
      if (!isStillEligible(variant, now)) {
        setEligiblePath(null);
        return;
      }
      try {
        if (!PROMO_ALWAYS_VISIBLE) window.localStorage.setItem(PROMO_COOLDOWN_KEYS[variant], promoCooldownUntil(now));
        window.localStorage.setItem(PROMO_LAST_VARIANT_KEY, variant);
        recorded = true;
        observer.disconnect();
      } catch {
        setEligiblePath(null);
      }
    }

    const observer = new IntersectionObserver((entries) => {
      const entry = entries[entries.length - 1];
      inView = !!entry?.isIntersecting && entry.intersectionRatio >= minimumVisibleRatio;
      recordImpression();
    }, { threshold: minimumVisibleRatio });
    observer.observe(card);

    function onStorage(event: StorageEvent) {
      if ((event.key === PROMO_DISMISS_KEY || (!recorded && event.key === PROMO_COOLDOWN_KEYS[variant]))
        && !isStillEligible(variant, Date.now())) {
        setEligiblePath(null);
      }
    }

    window.addEventListener('storage', onStorage);
    document.addEventListener('visibilitychange', recordImpression);
    return () => {
      observer.disconnect();
      window.removeEventListener('storage', onStorage);
      document.removeEventListener('visibilitychange', recordImpression);
    };
  }, [showBanner, pathname, variant]);

  if (!showBanner) return null;

  // sendBeacon sobrevive à abertura da loja em outra aba e leva o cookie de
  // sessão (a rota grava quem clicou quando há conta). Falha nunca bloqueia o link.
  function recordClick(campaign: string = PROMO_CAMPAIGN) {
    try {
      const body = new Blob([JSON.stringify({ campaign, path: pathname })], { type: 'application/json' });
      if (!navigator.sendBeacon?.('/api/promo/click', body)) {
        void fetch('/api/promo/click', { method: 'POST', body, keepalive: true, headers: { 'Content-Type': 'application/json' } }).catch(() => {});
      }
    } catch {
      // Contagem é melhor esforço.
    }
  }

  function dismiss() {
    setEligiblePath(null);
    if (PROMO_ALWAYS_VISIBLE) return;
    try {
      window.localStorage.setItem(PROMO_DISMISS_KEY, promoHiddenUntil(Date.now()));
    } catch {
      // Sem armazenamento: esconde só até recarregar.
    }
  }

  return (
    <aside aria-label="Publicidade" className="mx-auto mt-6 max-w-sm sm:mt-8 sm:max-w-[600px]">
      <p className="mb-1 text-[11px] font-medium uppercase tracking-wide text-gray-400 dark:text-gray-500">
        Publicidade
      </p>
      <div className="relative">
        {variant === 'game' ? (
          <a
            ref={cardRef}
            href={PROMO_PLAY_URL}
            onClick={() => recordClick()}
            onAuxClick={(event) => { if (event.button === 1) recordClick(); }}
            target="_blank"
            rel="noopener noreferrer"
            aria-label="Conhecer Miguel no Reino do Xadrez, disponível para Android"
            className="flex min-h-24 items-center gap-3 overflow-hidden rounded-xl border border-gray-200 bg-white py-3 pl-3 pr-12 shadow-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 focus-visible:ring-offset-2 dark:border-gray-800 dark:bg-gray-900 sm:block sm:min-h-0 sm:border-0 sm:p-0"
          >
            <picture className="relative block size-16 shrink-0 overflow-hidden rounded-lg sm:h-auto sm:w-full sm:rounded-none">
              <source
                media="(min-width: 640px)"
                srcSet="/promo/reino/desktop-1200w.webp 1200w, /promo/reino/desktop-2000w.webp 2000w"
                sizes="(min-width: 648px) 600px, calc(100vw - 48px)"
                width={2000}
                height={667}
              />
              {/* No celular, o recorte destaca Miguel; título e chamada ficam em texto. */}
              <img
                src="/promo/reino/mobile-600w.webp"
                width={600}
                height={500}
                alt=""
                loading="lazy"
                decoding="async"
                className="absolute left-[-35%] top-0 block h-auto w-[230%] max-w-none sm:static sm:w-full"
              />
            </picture>
            <div className="min-w-0 sm:hidden">
              <p className="text-sm font-semibold leading-tight text-gray-900 dark:text-gray-100">Miguel no Reino do Xadrez</p>
              <span className="mt-1 inline-block text-xs font-semibold text-brand-700 dark:text-brand-300">
                Conhecer o jogo <span aria-hidden="true">→</span>
              </span>
            </div>
          </a>
        ) : (
          <a
            ref={cardRef}
            href={PROMO_VIDEO_URL}
            onClick={() => recordClick(PROMO_VIDEO_CAMPAIGN)}
            onAuxClick={(event) => { if (event.button === 1) recordClick(PROMO_VIDEO_CAMPAIGN); }}
            target="_blank"
            rel="noopener noreferrer"
            aria-label={`Assistir no YouTube: ${PROMO_VIDEO_TITLE}`}
            className="flex min-h-24 items-center gap-3 rounded-xl border border-gray-200 bg-white py-3 pl-3 pr-12 shadow-sm hover:bg-gray-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 focus-visible:ring-offset-2 dark:border-gray-800 dark:bg-gray-900 dark:hover:bg-gray-800"
          >
            <span className="relative block h-[63px] w-28 shrink-0 overflow-hidden rounded-md">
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
                <span className="flex h-6 w-6 items-center justify-center rounded-full bg-red-600 pl-0.5 text-[10px] text-white">▶</span>
              </span>
            </span>
            <span className="min-w-0">
              <span className="block text-xs font-semibold uppercase tracking-wide text-red-600 dark:text-red-400">Vídeo no YouTube</span>
              <span className="block text-sm font-medium leading-tight text-gray-900 dark:text-gray-100">{PROMO_VIDEO_TITLE}</span>
            </span>
          </a>
        )}
        <button
          type="button"
          onClick={dismiss}
          aria-label="Fechar anúncio"
          className="absolute right-1 top-1 flex h-11 w-11 items-center justify-center rounded-full text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white"
        >
          <span aria-hidden="true" className="flex h-7 w-7 items-center justify-center rounded-full bg-black/55 text-base leading-none">
            ×
          </span>
        </button>
      </div>
    </aside>
  );
}
