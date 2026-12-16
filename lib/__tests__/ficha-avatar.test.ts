import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { load } from 'cheerio';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { FichaAvatar } from '@/components/player-hub/account-player-photo';

const photo = 'img[src^="/api/me/account-players/"]';
const pawn = 'img[src*="pawn-white-v1.png"]';
function render({ version, playerId, uploadedAt }: {
  version?: string | null; playerId?: string | null; uploadedAt?: string;
} = {}) {
  const client = new QueryClient();
  if (uploadedAt) client.setQueryData(['account-player-photo', 'ficha'], { hasPhoto: true, updatedAt: uploadedAt });
  return load(renderToStaticMarkup(React.createElement(QueryClientProvider, { client },
    React.createElement(FichaAvatar, { fichaId: 'ficha', name: 'Enxadrista', version, playerId }))));
}

describe('avatar da ficha', () => {
  beforeEach(() => vi.stubGlobal('React', React));
  afterEach(() => vi.unstubAllGlobals());

  it('mostra o peão sem pedir foto quando a ficha não tem imagem nem vínculo', () => {
    const $ = render({ version: null, playerId: null });
    expect($(photo)).toHaveLength(0);
    expect($(pawn)).toHaveLength(1);
    expect($(pawn).parent().hasClass('h-12')).toBe(true);
    expect($(pawn).parent().hasClass('w-12')).toBe(true);
  });

  it('mantém o peão visível enquanto carrega uma foto da ficha', () => {
    const version = '2026-12-16T14:00:00.000Z';
    const $ = render({ version, playerId: null });
    expect($(photo).attr('src')).toBe(`/api/me/account-players/ficha/photo?imagem=1&v=${encodeURIComponent(version)}`);
    expect($(photo).hasClass('opacity-0')).toBe(true);
    expect($(pawn)).toHaveLength(1);
  });

  it('não perde a foto do cadastro vinculado quando a ficha não tem versão própria', () => {
    const $ = render({ version: null, playerId: 'vinculado' });
    expect($(photo)).toHaveLength(1);
    expect($(pawn)).toHaveLength(1);
  });

  it('usa a foto recém-enviada ao fechar o editor sem salvar de novo a ficha', () => {
    const uploadedAt = '2026-12-16T14:00:00.000Z';
    const $ = render({ version: null, playerId: null, uploadedAt });
    expect($(photo).attr('src')).toContain(`&v=${encodeURIComponent(uploadedAt)}`);
  });
});
