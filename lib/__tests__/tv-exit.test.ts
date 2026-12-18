import { describe, expect, it, vi } from 'vitest';

vi.mock('@/i18n/navigation', () => ({ useRouter: () => ({ push: () => {} }) }));
vi.mock('@/lib/supabase/client', () => ({ createClient: () => ({}) }));
vi.mock('@/lib/tournament/tv-live', () => ({ subscribeToTvUpdates: () => ({ stop() {}, requestRefresh() {} }) }));

import { exitTv } from '@/components/tournament/tv-controls';

function deps(length: number, closes: boolean) {
  let closed = false;
  return {
    history: { length },
    close: vi.fn(() => { if (closes) closed = true; }),
    isClosed: () => closed,
    go: vi.fn(),
    exitFullscreen: vi.fn(() => Promise.resolve()),
    wait: () => Promise.resolve(),
  };
}

describe('sair do painel da TV', () => {
  it('fecha a aba aberta só para o painel', async () => {
    const d = deps(1, true);
    await exitTv('/torneios/x', d);
    expect(d.exitFullscreen).toHaveBeenCalled();
    expect(d.close).toHaveBeenCalled();
    expect(d.go).not.toHaveBeenCalled();
  });

  it('vai para a página do torneio quando o navegador não fecha a aba', async () => {
    const d = deps(1, false);
    await exitTv('/torneios/x', d);
    expect(d.go).toHaveBeenCalledWith('/torneios/x');
  });

  it('com histórico, vai direto para a página do torneio sem tentar fechar', async () => {
    const d = deps(3, true);
    await exitTv('/torneios/x', d);
    expect(d.close).not.toHaveBeenCalled();
    expect(d.go).toHaveBeenCalledWith('/torneios/x');
  });

  it('sai mesmo se a tela cheia recusar', async () => {
    const d = { ...deps(2, false), exitFullscreen: vi.fn(() => Promise.reject(new Error('x'))) };
    await exitTv('/torneios/x', d);
    expect(d.go).toHaveBeenCalledWith('/torneios/x');
  });
});
