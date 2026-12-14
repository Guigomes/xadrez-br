import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  GUIDE_VIDEO_SLUGS,
  PROMO_PLAY_URL,
  isAppleMobile,
  isExcludedPromoPath,
  isPromoDismissed,
  isPromoSuppressed,
  parsePromoSetting,
  pickPromoVariant,
  promoCooldownUntil,
  promoHiddenUntil,
} from '../promo/banner';

describe('banner do jogo', () => {
  it('fica fora do painel de TV e da inscrição, com ou sem locale', () => {
    expect(isExcludedPromoPath('/torneios/x/painel')).toBe(true);
    expect(isExcludedPromoPath('/en/torneios/x/painel')).toBe(true);
    expect(isExcludedPromoPath('/torneios/x/inscricao')).toBe(true);
    expect(isExcludedPromoPath('/torneios/x/rodadas/3')).toBe(false);
    expect(isExcludedPromoPath('/torneios/x/classificacao')).toBe(false);
    expect(isExcludedPromoPath(null)).toBe(false);
  });

  it('não aparece em iPhone/iPad (jogo só para Android)', () => {
    expect(isAppleMobile('Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)')).toBe(true);
    expect(isAppleMobile('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)', 5)).toBe(true);
    expect(isAppleMobile('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)', 0)).toBe(false);
    expect(isAppleMobile('Mozilla/5.0 (Linux; Android 14; Pixel 8)')).toBe(false);
    expect(isAppleMobile(undefined)).toBe(false);
  });

  it('fechar esconde por 2 dias e volta depois', () => {
    const now = Date.UTC(2026, 10, 5);
    const stored = promoHiddenUntil(now);
    expect(isPromoDismissed(stored, now + 2 * 86_400_000 - 1)).toBe(true);
    expect(isPromoDismissed(stored, now + 2 * 86_400_000 + 1)).toBe(false);
    expect(isPromoDismissed(null, now)).toBe(false);
    expect(isPromoDismissed('lixo', now)).toBe(false);
  });

  it('pausa de 2 horas e mantém o fechamento de dois dias', () => {
    const now = Date.UTC(2026, 10, 5);
    const seen = promoCooldownUntil(now);
    const twoHours = 2 * 60 * 60 * 1000;
    expect(isPromoSuppressed(null, null, now)).toBe(false);
    expect(isPromoSuppressed(null, seen, now + twoHours - 1)).toBe(true);
    expect(isPromoSuppressed(null, seen, now + twoHours)).toBe(false);
    expect(isPromoSuppressed(promoHiddenUntil(now), seen, now + twoHours)).toBe(true);
    expect(isPromoSuppressed(promoHiddenUntil(now), seen, now + 2 * 86_400_000)).toBe(false);
    expect(isPromoSuppressed('lixo', 'lixo', now)).toBe(false);
  });

  it('interruptor só liga com true', () => {
    expect(parsePromoSetting(true)).toBe(true);
    expect(parsePromoSetting('true')).toBe(true);
    expect(parsePromoSetting(false)).toBe(false);
    expect(parsePromoSetting(null)).toBe(false);
    expect(parsePromoSetting({ enabled: true })).toBe(false);
  });

  it('link leva origem para o Play Console', () => {
    const url = new URL(PROMO_PLAY_URL);
    expect(url.searchParams.get('id')).toBe('app.miguelxadrez.game');
    expect(url.searchParams.get('referrer')).toBe(
      'utm_source=gambito_torneios&utm_medium=banner&utm_campaign=reino_xadrez&utm_content=home_v1',
    );
  });

  it('alterna jogo e vídeo, cada um com sua pausa de 2 horas; iPhone só vídeo', () => {
    const now = Date.UTC(2026, 11, 4);
    const none = { game: null, video: null };
    const gameSeen = { game: promoCooldownUntil(now), video: null };
    const bothSeen = { game: promoCooldownUntil(now), video: promoCooldownUntil(now) };
    expect(pickPromoVariant(false, null, null, none, now)).toBe('game');
    expect(pickPromoVariant(false, 'game', null, none, now)).toBe('video');
    expect(pickPromoVariant(false, 'video', null, none, now)).toBe('game');
    // Acabou de ver o jogo: o vídeo pode aparecer logo em seguida.
    expect(pickPromoVariant(false, 'game', null, gameSeen, now + 1)).toBe('video');
    // Os dois vistos: nada até a pausa de um deles acabar.
    expect(pickPromoVariant(false, 'video', null, bothSeen, now + 1)).toBeNull();
    expect(pickPromoVariant(false, 'video', null, bothSeen, now + 2 * 3_600_000)).toBe('game');
    // Fechado: nenhum dos dois por 2 dias.
    expect(pickPromoVariant(false, null, promoHiddenUntil(now), none, now + 47 * 3_600_000)).toBeNull();
    expect(pickPromoVariant(false, null, promoHiddenUntil(now), none, now + 48 * 3_600_000 + 1)).toBe('game');
    // iPhone/iPad: só o vídeo.
    expect(pickPromoVariant(true, null, null, none, now)).toBe('video');
    expect(pickPromoVariant(true, 'video', null, { game: null, video: promoCooldownUntil(now) }, now + 1)).toBeNull();
  });
});

describe('vídeo nos guias', () => {
  it('só aponta para guias que existem', () => {
    for (const slug of GUIDE_VIDEO_SLUGS) {
      expect(existsSync(join(process.cwd(), 'content', 'guia', `${slug}.md`)), slug).toBe(true);
    }
  });
});
