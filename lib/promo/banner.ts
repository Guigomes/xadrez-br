/**
 * Banner do jogo "Miguel no Reino do Xadrez" (app Android do mesmo dono do Gambito).
 * Regras puras: o componente (`components/promo/promo-banner.tsx`) só decide o que
 * mostrar a partir destas funções; o interruptor fica em `app_settings.promo_banner_enabled`.
 */

// Link de campanha criado pelo dono (install referrer da Play Store: a origem aparece
// no Play Console, sem rastreador no site). Usar exatamente como veio.
export const PROMO_PLAY_URL =
  'https://play.google.com/store/apps/details?id=app.miguelxadrez.game&referrer=utm_source%3Dgambito_torneios%26utm_medium%3Dbanner%26utm_campaign%3Dreino_xadrez%26utm_content%3Dhome_v1';

/** Identificação da campanha nos cliques gravados (promo_clicks.campaign) — mesma do link acima. */
export const PROMO_CAMPAIGN = 'reino_xadrez:home_v1';

/**
 * Vídeo do canal "Miguel no Reino do Xadrez", mostrado junto com o banner do jogo.
 * O assunto (como funciona um torneio) combina com as páginas de torneio.
 */
export const PROMO_VIDEO_URL = 'https://www.youtube.com/watch?v=0Jh8LoguseE';
export const PROMO_VIDEO_TITLE = 'Como funciona um torneio de xadrez — Miguel e Pingo';
/** Cliques no vídeo, separados dos da loja em promo_clicks.campaign. */
export const PROMO_VIDEO_CAMPAIGN = 'reino_xadrez:video_torneio_v1';

/** Cliques no vídeo quando o cartão está num guia (separados dos do banner). */
export const PROMO_VIDEO_GUIDE_CAMPAIGN = 'reino_xadrez:video_torneio_guia_v1';

/** Guias que explicam o torneio e por isso levam o cartão do vídeo no fim do artigo. */
export const GUIDE_VIDEO_SLUGS: readonly string[] = [
  'primeiro-torneio-do-seu-filho',
  'como-funciona-o-sistema-suico',
  'todos-contra-todos-ou-suico',
  'como-organizar-um-torneio-escolar',
  'regras-de-conduta-na-mesa',
  'como-acompanhar-um-torneio-no-gambito',
];

/**
 * TEMPORÁRIO (teste): ignora as pausas de 2 h, o fechamento de 2 dias e o limite de
 * armazenamento, e o banner aparece sempre (ainda alternando jogo e vídeo a cada página;
 * no iPhone/iPad, o vídeo). Voltar para `false` ao terminar de testar.
 */
export const PROMO_ALWAYS_VISIBLE = true;

/** Qual cartão o banner mostra: o jogo (Play Store) ou o vídeo do YouTube. */
export type PromoVariant = 'game' | 'video';
/** Chave do localStorage com o último cartão exibido (para alternar). */
export const PROMO_LAST_VARIANT_KEY = 'gambito_promo_reino_last_variant';

/** Chave do localStorage com o instante (ms) até quando o banner fica escondido. */
export const PROMO_DISMISS_KEY = 'gambito_promo_reino_hidden_until';
export const PROMO_DISMISS_DAYS = 2;
/** Pausa de cada cartão depois de visto (o jogo mantém a chave antiga). */
export const PROMO_COOLDOWN_KEYS: Record<PromoVariant, string> = {
  game: 'gambito_promo_reino_seen_until',
  video: 'gambito_promo_reino_seen_until:video',
};
export const PROMO_COOLDOWN_HOURS = 2;

/** Abas do torneio onde o banner nunca aparece: TV (tela cheia) e formulário de inscrição. */
const EXCLUDED_SEGMENTS = ['/painel', '/inscricao'];

export function isExcludedPromoPath(pathname: string | null | undefined): boolean {
  if (!pathname) return false;
  return EXCLUDED_SEGMENTS.some((segment) => pathname.endsWith(segment) || pathname.includes(`${segment}/`));
}

/** O jogo só existe para Android: no iPhone/iPad o link cairia numa loja que não instala (lá vai só o vídeo). */
export function isAppleMobile(userAgent: string | null | undefined, maxTouchPoints = 0): boolean {
  if (!userAgent) return false;
  if (/iPhone|iPad|iPod/i.test(userAgent)) return true;
  // iPadOS se apresenta como Mac; o que denuncia é a tela de toque.
  return /Macintosh/i.test(userAgent) && maxTouchPoints > 1;
}

export function isPromoDismissed(storedValue: string | null | undefined, now: number): boolean {
  const until = Number(storedValue);
  return Number.isFinite(until) && until > now;
}

export function promoHiddenUntil(now: number): string {
  return String(now + PROMO_DISMISS_DAYS * 24 * 60 * 60 * 1000);
}

export function promoCooldownUntil(now: number): string {
  return String(now + PROMO_COOLDOWN_HOURS * 60 * 60 * 1000);
}

export function isPromoSuppressed(dismissedUntil: string | null, seenUntil: string | null, now: number): boolean {
  return isPromoDismissed(dismissedUntil, now) || isPromoDismissed(seenUntil, now);
}

/** Valor jsonb de `app_settings`: só `true` liga. Ausente, inválido ou erro = desligado. */
export function parsePromoSetting(value: unknown): boolean {
  return value === true || value === 'true';
}

/**
 * Escolhe o cartão a mostrar, ou nenhum. Fechar esconde os dois; a pausa de 2 h é
 * de cada cartão, então depois de ver um o outro pode aparecer logo em seguida.
 * No iPhone/iPad só o vídeo (o jogo não instala lá). Nos demais, prefere o cartão
 * diferente do último visto; primeira vez: o jogo.
 */
export function pickPromoVariant(
  appleMobile: boolean,
  lastShown: string | null | undefined,
  dismissedUntil: string | null,
  seenUntil: Record<PromoVariant, string | null>,
  now: number,
): PromoVariant | null {
  const order: PromoVariant[] = appleMobile ? ['video'] : lastShown === 'game' ? ['video', 'game'] : ['game', 'video'];
  return order.find((variant) => !isPromoSuppressed(dismissedUntil, seenUntil[variant], now)) ?? null;
}
