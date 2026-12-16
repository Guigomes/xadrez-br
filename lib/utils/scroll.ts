/**
 * Leva a página até um bloco que acabou de abrir, para a pessoa ver onde a informação
 * apareceu. Espera o React pintar o bloco (dois quadros), anima a rolagem só quando o
 * aparelho não pede menos movimento e põe o foco no bloco sem rolar de novo, para quem
 * usa leitor de tela. `nearest` só rola se o bloco não estiver todo à vista.
 */
export function revealSection(id: string, opts: { block?: ScrollLogicalPosition; focus?: boolean } = {}) {
  if (typeof window === 'undefined') return;
  const { block = 'start', focus = true } = opts;
  requestAnimationFrame(() => requestAnimationFrame(() => {
    const el = document.getElementById(id);
    if (!el) return;
    const reduce = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    el.scrollIntoView({ behavior: reduce ? 'auto' : 'smooth', block });
    if (focus) {
      if (!el.hasAttribute('tabindex')) el.setAttribute('tabindex', '-1');
      el.focus({ preventScroll: true });
    }
  }));
}
