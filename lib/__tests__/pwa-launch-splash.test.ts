import { runInNewContext } from 'node:vm';
import { describe, expect, it } from 'vitest';
import { launchSplashScript } from '@/lib/pwa/launch-splash';

function open({
  pathname = '/',
  displayMode = true,
  iosStandalone = false,
  stored = '',
  storageBlocked = false,
} = {}) {
  const document = Object.assign(new EventTarget(), {
    documentElement: { dataset: {} as { pwaSplash?: string } },
  });
  let saved = stored;
  const window = {
    location: { pathname },
    navigator: { standalone: iosStandalone },
    matchMedia: () => ({ matches: displayMode }),
    localStorage: {
      getItem() {
        if (storageBlocked) throw new Error('Storage indisponível');
        return saved;
      },
      setItem(_key: string, variant: string) { saved = variant; },
    },
  };
  runInNewContext(launchSplashScript, { document, window });
  return { dataset: document.documentElement.dataset, saved, finish: () => document.dispatchEvent(new Event('DOMContentLoaded')) };
}

describe('abertura do Gambito instalado', () => {
  it('alterna a arte a cada abertura e mantém a seleção durante a abertura', () => {
    const first = open();
    expect(first.dataset.pwaSplash).toBe('welcome');
    const second = open({ stored: first.saved });
    expect(second.dataset.pwaSplash).toBe('tournament');
    expect(open({ stored: second.saved }).dataset.pwaSplash).toBe('welcome');
    expect(first.dataset.pwaSplash).toBe('welcome');
  });

  it('devolve os carregamentos seguintes ao spinner comum', () => {
    const opening = open();
    opening.finish();
    expect(opening.dataset.pwaSplash).toBeUndefined();
  });

  it('não altera a navegação no navegador nem a entrada por link profundo', () => {
    expect(open({ displayMode: false }).dataset.pwaSplash).toBeUndefined();
    expect(open({ pathname: '/torneios/torneio-teste' }).dataset.pwaSplash).toBeUndefined();
  });

  it('funciona no modo instalado do iOS mesmo sem acesso ao armazenamento', () => {
    const opening = open({ pathname: '/es/', displayMode: false, iosStandalone: true, storageBlocked: true });
    expect(opening.dataset.pwaSplash).toBe('welcome');
    opening.finish();
    expect(opening.dataset.pwaSplash).toBeUndefined();
  });
});
