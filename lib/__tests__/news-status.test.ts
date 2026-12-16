import { beforeEach, describe, expect, it, vi } from 'vitest';
import { hasPublishedNewsSlug } from '../routing/news-status';

const test = vi.hoisted(() => ({
  from: vi.fn(), select: vi.fn(), eq: vi.fn(), limit: vi.fn(), abortSignal: vi.fn(),
}));

vi.mock('@supabase/supabase-js', () => ({
  createClient: () => ({ from: test.from }),
}));

beforeEach(() => {
  vi.clearAllMocks();
  test.from.mockReturnValue({ select: test.select });
  test.select.mockReturnValue({ eq: test.eq });
  test.eq.mockReturnValue({ eq: test.eq, limit: test.limit });
  test.limit.mockReturnValue({ abortSignal: test.abortSignal });
});

describe('existência pública de uma notícia', () => {
  it('faz uma consulta de existência que só aceita o slug publicado', async () => {
    test.abortSignal.mockResolvedValue({ data: [{ id: 'news-1' }], error: null });
    await expect(hasPublishedNewsSlug('noticia%2Dpublicada')).resolves.toBe(true);
    expect(test.from).toHaveBeenCalledWith('news');
    expect(test.select).toHaveBeenCalledWith('id');
    expect(test.eq.mock.calls).toEqual([['slug', 'noticia-publicada'], ['status', 'published']]);
    expect(test.limit).toHaveBeenCalledWith(1);
  });

  it('confirma a ausência quando a consulta não retorna registro', async () => {
    test.abortSignal.mockResolvedValue({ data: [], error: null });
    await expect(hasPublishedNewsSlug('inexistente')).resolves.toBe(false);
  });

  it('não confunde indisponibilidade com notícia inexistente', async () => {
    test.abortSignal.mockResolvedValueOnce({ data: null, error: { message: 'indisponível' } });
    test.abortSignal.mockRejectedValueOnce(new Error('timeout'));
    await expect(hasPublishedNewsSlug('noticia-publicada')).resolves.toBeNull();
    await expect(hasPublishedNewsSlug('noticia-publicada')).resolves.toBeNull();
  });
});
