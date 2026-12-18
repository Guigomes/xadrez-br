export interface TvPlaybackTiming {
  /** Tempo da tela quando a lista cabe inteira (ou está vazia). */
  fitMs: number;
  /** Parada no topo antes de rolar. */
  topHoldMs: number;
  /** Parada no fim antes de trocar de tela. */
  bottomHoldMs: number;
  /** Velocidade em linhas por minuto; null usa a velocidade fixa em pixels. */
  rowsPerMinute: number | null;
}

/** Padrão histórico do painel, usado sem configuração (e nos testes antigos). */
export const TV_PLAYBACK_DEFAULT: TvPlaybackTiming = { fitMs: 15_000, topHoldMs: 4_000, bottomHoldMs: 5_000, rowsPerMinute: null };
const DEFAULT_PIXELS_PER_SECOND = 26;
const FALLBACK_ROW_HEIGHT = 56;

type Viewport = Pick<HTMLElement, 'scrollTop' | 'scrollHeight' | 'clientHeight'> & { querySelector?: HTMLElement['querySelector'] };

/** Altura da primeira linha visível (mesa ou classificação), para converter linhas/min em pixels. */
function rowHeight(viewport: Viewport): number {
  const row = viewport.querySelector?.('section:not([hidden]) [role="listitem"], section:not([hidden]) [role="row"]');
  const height = row?.getBoundingClientRect?.().height ?? 0;
  return height >= 20 ? height : FALLBACK_ROW_HEIGHT;
}

/** A reading cycle: hold the top, scroll slowly, hold the bottom, then repeat/switch. */
export function startTvPlayback(viewport: Viewport, onCycle: () => void, timing: TvPlaybackTiming = TV_PLAYBACK_DEFAULT) {
  let frame: number;
  let active = true;
  let previous: number | null = null;
  let elapsed = 0;
  let bottomTime = 0;
  let position = viewport.scrollTop;
  // Medida uma vez por ciclo: a linha não muda de altura no meio da rolagem.
  let pixelsPerSecond: number | null = null;
  const speed = () => {
    if (timing.rowsPerMinute === null) return DEFAULT_PIXELS_PER_SECOND;
    pixelsPerSecond ??= (timing.rowsPerMinute / 60) * rowHeight(viewport);
    return pixelsPerSecond;
  };
  const tick = (time: number) => {
    if (!active) return;
    // Background tabs must not jump ahead or cycle when their RAF resumes.
    if (document.visibilityState === 'hidden') {
      previous = null;
    } else {
      const delta = previous === null ? 0 : Math.min(time - previous, 100);
      previous = time;
      elapsed += delta;
      const max = Math.max(0, viewport.scrollHeight - viewport.clientHeight);
      if (max <= 1) {
        if (elapsed >= timing.fitMs) complete();
      } else if (elapsed > timing.topHoldMs) {
        // Keep fractional pixels here: scrollTop can be rounded on some TVs.
        const wasAtBottom = position >= max - 1;
        position = Math.min(max, position + Math.min(delta, elapsed - timing.topHoldMs) * speed() / 1000);
        viewport.scrollTop = position;
        bottomTime = wasAtBottom ? bottomTime + delta : 0;
        if (bottomTime >= timing.bottomHoldMs) complete();
      }
    }
    if (active) frame = requestAnimationFrame(tick);
  };
  const complete = () => {
    elapsed = 0;
    bottomTime = 0;
    position = 0;
    pixelsPerSecond = null;
    viewport.scrollTop = 0;
    onCycle();
  };
  frame = requestAnimationFrame(tick);
  return () => { active = false; cancelAnimationFrame(frame); };
}

/** Converte a configuração do organizador nos tempos da apresentação. */
export function tvPlaybackTiming(settings: { screenSeconds: number; rowsPerMinute: number; edgePauseSeconds: number }): TvPlaybackTiming {
  return {
    fitMs: settings.screenSeconds * 1000,
    topHoldMs: settings.edgePauseSeconds * 1000,
    bottomHoldMs: settings.edgePauseSeconds * 1000,
    rowsPerMinute: settings.rowsPerMinute,
  };
}
