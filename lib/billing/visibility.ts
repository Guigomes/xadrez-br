/**
 * Interruptor único das telas de assinatura (Planos, Premium, ofertas e avisos de plano).
 *
 * Desligado a pedido do dono em 2026-12-11: até a cobrança voltar a ser trabalhada, a plataforma
 * é toda gratuita e aberta, sem nenhuma menção a planos ou assinaturas. Com as flags de cobrança
 * do banco também desligadas (billing_enabled e afins), todos os recursos ficam liberados. Para
 * religar as telas, troque para true (e ligue as flags quando a cobrança voltar).
 */
export const BILLING_UI_VISIBLE = false;
