import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { load } from 'cheerio';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { Button } from '@/components/ui/button';

const title = 'Publicar rodada de todos os grupos';
let Modal: typeof import('@/components/ui/modal').Modal;
const preview = (branded: boolean) => (
  <Modal title={title} onClose={() => {}} brandHeader={branded ? { label: 'Rodadas', icon: '📣' } : undefined}>
    <div className="space-y-4">
      <div className="area-notice">Publicar a rodada 1 em 12 grupos.</div>
      <Button type="button" className="min-h-11">Publicar rodada 1</Button>
    </div>
  </Modal>
);

describe('visual dos modais de rodadas', () => {
  beforeAll(async () => {
    vi.stubGlobal('React', React);
    ({ Modal } = await import('@/components/ui/modal'));
  });
  afterAll(() => vi.unstubAllGlobals());

  it('aplica a marca em todos os modais e dá a cada um um título identificado', () => {
    const $ = load(renderToStaticMarkup(React.createElement(React.Fragment, null, preview(true), preview(false))));
    const dialogs = $('[role="dialog"]');
    expect(dialogs).toHaveLength(2);
    expect(dialogs.eq(0).find('.area-banner').text()).toContain(title);
    expect(dialogs.eq(1).find('.area-banner').text()).toContain(title);
    const titleIds = dialogs.map((_, d) => $(d).attr('aria-labelledby')).get();
    expect(new Set(titleIds).size).toBe(2);
    dialogs.each((i, d) => expect($(d).find('h2').attr('id')).toBe(titleIds[i]));
  });
});
