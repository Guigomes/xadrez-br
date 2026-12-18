import { describe, expect, it } from 'vitest';
import { NextRequest } from 'next/server';
import { GET } from '@/app/api/tournaments/[slug]/visao-publica/route';
import { PUBLIC_VIEW_COOKIE } from '@/lib/tournament/public-view';

const call = (url: string, slug: string) => GET(new NextRequest(url), { params: Promise.resolve({ slug }) });

describe('GET /api/tournaments/[slug]/visao-publica', () => {
  it('liga a visão pública só para o torneio e abre a visão geral', async () => {
    const res = await call('https://x.test/api/tournaments/copa-1/visao-publica', 'copa-1');
    expect(res.headers.get('location')).toBe('https://x.test/torneios/copa-1?visao=geral');
    const cookie = res.cookies.get(PUBLIC_VIEW_COOKIE);
    expect(cookie?.value).toBe('copa-1');
    expect(cookie?.maxAge).toBe(7200);
    expect(cookie?.httpOnly).toBe(true);
  });

  it('?voltar=1 apaga o cookie e volta ao painel', async () => {
    const res = await call('https://x.test/api/tournaments/copa-1/visao-publica?voltar=1', 'copa-1');
    expect(res.headers.get('location')).toBe('https://x.test/admin/torneios/copa-1');
    expect(res.cookies.get(PUBLIC_VIEW_COOKIE)?.value).toBe('');
  });

  it('não deixa o slug sair do caminho do torneio', async () => {
    const res = await call('https://x.test/api/tournaments/x/visao-publica', '../../evil');
    expect(res.headers.get('location')).toBe('https://x.test/torneios/..%2F..%2Fevil?visao=geral');
  });
});
