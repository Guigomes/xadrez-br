/** @type {import('next').NextConfig} */

// createNextIntlPlugin aponta pro i18n/request.ts e só afeta rotas dentro do
// segmento app/[locale] — DORMENTE enquanto esse segmento não existir (Fase 0
// do docs/plano-i18n.md ainda não moveu a árvore). Wired agora pra fechar o
// scaffolding; não muda nenhuma rota atual. Ver docs/pendencias-i18n.md.
const createNextIntlPlugin = require('next-intl/plugin');
const withNextIntl = createNextIntlPlugin('./i18n/request.ts');

// next-pwa is intentionally disabled: the app uses push-sw.js as its sole
// service worker. Having next-pwa generate and register a Workbox sw.js in
// production created a competing registration that caused stale manifest/icon
// caching (showing "T" fallback) and broke the PWA install prompt on Android.
// Slugs dos artigos do Guia (nomes de arquivo em content/guia), embutidos no build para o
// middleware responder 404 de verdade a /guia/<slug-que-não-existe>: o loading.tsx do layout
// já envia a página com status 200 antes de a página chamar notFound() (soft 404).
const guiaSlugs = require('node:fs')
  .readdirSync('./content/guia')
  .filter((f) => f.endsWith('.md'))
  .map((f) => f.slice(0, -3))
  .join(',');

const nextConfig = {
  env: { GUIA_SLUGS: guiaSlugs },
  typescript: {
    ignoreBuildErrors: true,
  },

  // Importador do robô (repo cron-import, instalado do GitHub) usado pelo botão
  // "Dev: sincronizar agora". Fica fora do bundle: roda como módulo Node normal
  // (ESM com imports relativos .js e xlsx/cheerio próprios).
  serverExternalPackages: ['chess-viewer-cron-import', 'xlsx'],

  // A rota de pareamento carrega o glue/wasm do bbpPairings do filesystem em
  // runtime (import dinâmico com webpackIgnore) — o tracing precisa incluí-los.
  outputFileTracingIncludes: {
    '/api/admin/tournaments/[slug]/groups/[groupId]/rounds/generate': [
      './lib/pairing/wasm/**',
    ],
    // Artigos do Guia (lib/guia.ts lê do disco): o layout raiz decide o link do
    // rodapé, então toda rota precisa dos arquivos (são poucos KB).
    '/**': ['./content/guia/**/*'],
  },

  // A rota pública era /tournaments; virou /torneios. Redirect permanente pra
  // quem tem o link antigo (PWA instalado, push já enviado, favorito). Roda
  // antes do middleware, então cobre pt-BR (sem prefixo) e /es, /en.
  // /admin/tournaments NÃO muda — a origem só casa caminho que começa em
  // /tournaments.
  //
  // Domínio antigo (torneios-xadrez-br.com.br, com ou sem www) -> domínio novo.
  // Por host, no app, porque o domínio antigo continua atribuído a este mesmo
  // projeto da Vercel. Pra desfazer, é só remover esta regra.
  // Subpáginas do torneio (participantes, rodadas, classificação, jogador…) são tabelas e,
  // nos importados, cópia do chess-results. O canonical delas já aponta pra visão geral;
  // o noindex tira do índice do Google o que o AdSense lê como "conteúdo de baixo valor".
  // follow mantém os links (perfis, visão geral) rastreáveis.
  async headers() {
    const noindex = [{ key: 'X-Robots-Tag', value: 'noindex, follow' }];
    return [
      { source: '/torneios/:slug/:rest+', headers: noindex },
      { source: '/:locale(es|en)/torneios/:slug/:rest+', headers: noindex },
    ];
  },

  async redirects() {
    return [
      {
        source: '/:path*',
        has: [{ type: 'host', value: '(?:www\\.)?torneios-xadrez-br\\.com\\.br' }],
        destination: 'https://www.gambitotorneios.com.br/:path*',
        permanent: true,
      },
      { source: '/tournaments', destination: '/torneios', permanent: true },
      { source: '/tournaments/:path*', destination: '/torneios/:path*', permanent: true },
      { source: '/:locale(es|en)/tournaments', destination: '/:locale/torneios', permanent: true },
      { source: '/:locale(es|en)/tournaments/:path*', destination: '/:locale/torneios/:path*', permanent: true },
    ];
  },

  images: {
    remotePatterns: [
      {
        protocol: 'https',
        hostname: '*.supabase.co',
      },
    ],
  },

  webpack(config) {
    config.resolve.symlinks = false;
    return config;
  },
};

module.exports = withNextIntl(nextConfig);
