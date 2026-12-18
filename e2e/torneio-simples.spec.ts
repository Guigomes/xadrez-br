import { test, expect, type Page } from '@playwright/test';
import { randomUUID } from 'node:crypto';
import { mkdirSync } from 'node:fs';
import { adminClient } from './utils/admin';

/**
 * Criação simplificada do torneio: só nome, ritmo e cobrança. Cidade, UF, organizador,
 * árbitro e data de início ficam vazios e não aparecem nas telas; a data vira o dia em que o
 * torneio é iniciado. Confere também que o aviso do WhatsApp saiu da criação e que as opções
 * finais (ID CBX, internacional, por cidade, público) ficam depois da Classificação.
 *
 * Escreve no banco do ambiente (uma conta e um torneio) e apaga no fim. Só roda com
 * SIM_SIMPLES=1:
 *   SIM_SIMPLES=1 E2E_BROWSER_CHANNEL=msedge npx playwright test e2e/torneio-simples.spec.ts
 */
test.skip(!process.env.SIM_SIMPLES, 'Defina SIM_SIMPLES=1 para rodar.');
test.setTimeout(1_800_000);

const PASSWORD = 'TesteJoyride2026!';
const SHOTS = 'test-results/torneio-simples';
const tag = new Date().toISOString().slice(5, 16).replace(/[-T:]/g, '');
const NAME = `Torneio Simples ${tag}`;

function todayBrt() {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
}

async function shot(page: Page, name: string) {
  await page.screenshot({ path: `${SHOTS}/${tag}-${name}.png`, fullPage: true });
}

test('torneio só com nome, ritmo e cobrança', async ({ browser }) => {
  mkdirSync(SHOTS, { recursive: true });
  const admin = adminClient();
  const email = `xbr.e2e.simples.${tag}.${randomUUID().slice(0, 6)}@gmail.com`;
  const { data: created, error } = await admin.auth.admin.createUser({
    email, password: PASSWORD, email_confirm: true, user_metadata: { full_name: `Org ${tag}`, is_organizer: true },
  });
  if (error || !created.user) throw new Error(`conta: ${error?.message}`);
  const userId = created.user.id;

  try {
    const context = await browser.newContext({ viewport: { width: 1280, height: 900 }, locale: 'pt-BR' });
    await context.addCookies([{ name: 'NEXT_LOCALE', value: 'pt-BR', url: test.info().project.use.baseURL! }]);
    const page = await context.newPage();
    await page.goto('/entrar?metodo=email', { timeout: 600_000 });
    await page.evaluate(() => localStorage.setItem('xbr_tour_criar_torneio_dispensado', '1'));
    // Login com espera longa: no servidor local a primeira abertura de /admin compila a tela.
    await page.getByLabel('Email').fill(email);
    await page.getByLabel('Senha').fill(PASSWORD);
    await page.getByRole('button', { name: 'Entrar', exact: true }).click();
    await page.waitForURL('**/admin', { timeout: 600_000 });

    await page.goto('/admin/torneios/novo', { timeout: 600_000 });
    await expect(page.getByLabel('Nome do torneio *')).toBeVisible({ timeout: 600_000 });
    await expect(page.getByText(/WhatsApp/i)).toHaveCount(0);
    // Opções finais depois da Classificação.
    const classY = (await page.locator('[data-tour="secao-classificacao"]').boundingBox())!.y;
    const finalY = (await page.locator('[data-tour="visibilidade"]').boundingBox())!.y;
    expect(finalY).toBeGreaterThan(classY);
    for (const label of [/ID CBX obrigatório/, /Torneio internacional/, /Desempenho por cidade/, /Torneio público/]) {
      await expect(page.locator('[data-tour="visibilidade"]').getByRole('checkbox', { name: label })).toBeVisible();
    }
    // Idade sem faixa: aviso.
    const age = page.locator('[data-tour="pergunta-idade"]');
    await age.getByRole('button', { name: 'Sim', exact: true }).click();
    await expect(age.getByText('Escolha ao menos uma faixa de idade.')).toBeVisible();
    await age.getByRole('button', { name: 'Não', exact: true }).click();

    await page.getByLabel('Nome do torneio *').fill(NAME);
    await page.getByLabel('Ritmo de jogo *').selectOption('G/15+10');
    await page.locator('[data-tour="pergunta-gratuita"]').getByRole('button', { name: 'Sim', exact: true }).click();
    await page.getByRole('checkbox', { name: /Torneio público/ }).uncheck();
    // Encerramento sem início: recusado.
    await page.getByLabel('Data de encerramento').fill('2026-12-30');
    await page.getByRole('button', { name: 'Criar torneio' }).click();
    await expect(page.getByText('Informe a data de início para usar a data de encerramento')).toBeVisible();
    await page.getByLabel('Data de encerramento').fill('');
    await shot(page, '01-formulario');
    await page.getByRole('button', { name: 'Criar torneio' }).click();
    await page.waitForURL(/\/admin\/torneios\/[^/]+\/emparceiramento/, { waitUntil: 'commit', timeout: 600_000 });

    const { data: t } = await admin.from('tournaments')
      .select('id, slug, city, state, organizer_name, chief_arbiter, start_date, start_date_pending, end_date, status')
      .eq('created_by', userId).single();
    expect(t).toMatchObject({ city: null, state: null, organizer_name: null, start_date_pending: true, end_date: null, status: 'draft' });

    await page.goto(`/admin/torneios/${t!.slug}`, { timeout: 600_000 });
    await expect(page.getByText('A definir: vira o dia em que o torneio for iniciado')).toBeVisible({ timeout: 600_000 });
    await expect(page.getByText('Organização', { exact: true })).toHaveCount(0);
    await shot(page, '02-visao-geral');

    // Página pública (não listada, acessível pelo link depois de publicada).
    await admin.from('tournaments').update({ status: 'published' }).eq('id', t!.id);
    // Organizador é levado ao painel; "Ver como o público" abre a página pública.
    await page.goto(`/api/tournaments/${t!.slug}/visao-publica`, { timeout: 600_000 });
    await expect(page.getByRole('heading', { name: NAME })).toBeVisible({ timeout: 600_000 });
    await expect(page.getByText(/📅/)).toHaveCount(0);
    await expect(page.getByText(/📍/)).toHaveCount(0);
    await expect(page.getByText('Organização', { exact: true })).toHaveCount(0);
    await shot(page, '03-pagina-publica');

    // Editar: o campo de data aparece vazio e salvar mantém "a definir".
    await page.goto(`/admin/torneios/${t!.slug}/editar`, { timeout: 600_000 });
    await expect(page.getByLabel('Data de início', { exact: true })).toHaveValue('', { timeout: 600_000 });

    // Iniciar torneio: a data vira o dia de hoje.
    await admin.from('tournaments').update({ status: 'ongoing' }).eq('id', t!.id);
    const { data: started } = await admin.from('tournaments').select('start_date, start_date_pending').eq('id', t!.id).single();
    expect(started).toEqual({ start_date: todayBrt(), start_date_pending: false });
  } finally {
    if (!process.env.SIM_MANTER) {
      await admin.from('tournaments').delete().eq('created_by', userId);
      await admin.auth.admin.deleteUser(userId);
    }
  }
});
