// Script constante no head: escolhe a arte antes do primeiro paint, sem
// dependência da hidratação nem entrada no bundle dos componentes clientes.
export const launchSplashScript = `(() => {
  if (!/^\\/(?:pt-BR|en|es)?\\/?$/.test(window.location.pathname)) return;
  const installed = window.matchMedia('(display-mode: standalone), (display-mode: minimal-ui)').matches
    || window.navigator.standalone === true;
  if (!installed) return;

  const root = document.documentElement;
  const key = 'gambito:pwa-splash:v1';
  let variant = 'welcome';
  try {
    variant = window.localStorage.getItem(key) === 'welcome' ? 'tournament' : 'welcome';
    window.localStorage.setItem(key, variant);
  } catch {
    // Armazenamento bloqueado não impede a abertura do app.
  }

  root.dataset.pwaSplash = variant;
  // O fallback do Next desaparece quando o conteúdo chega. A seleção só vale
  // durante a abertura do documento, não nos próximos carregamentos de rota.
  document.addEventListener('DOMContentLoaded', () => {
    delete root.dataset.pwaSplash;
  }, { once: true });
})();`;
