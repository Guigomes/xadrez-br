import { test, expect, type Browser, type BrowserContext, type Locator, type Page } from '@playwright/test';
import { randomUUID } from 'node:crypto';
import { mkdirSync } from 'node:fs';
import { adminClient } from './utils/admin';
import { loginByEmail } from './utils/auth';

/**
 * Simulação completa de um torneio escolar pela interface, com três pessoas ao mesmo tempo
 * (organizador e dois árbitros, cada um no seu navegador). Roteiro manual equivalente em
 * docs/qa/simulacao-torneio-escolar.md.
 *
 * - categorias Sub-7, Sub-9, Sub-11, Sub-13, Sub-15 e Sub-17, emparceiramento por idade
 *   (um grupo por categoria), suíço de 5 rodadas;
 * - 8 enxadristas por categoria cadastrados um a um em "+ Inscrever participante";
 * - dois árbitros convidados na aba Árbitros, que aceitam o convite no Painel;
 * - com as inscrições encerradas e antes de iniciar, o organizador atribui em lote (aba Árbitros, "Mesas por árbitro") as
 *   mesas 1 e 2 de todas as categorias ao árbitro A e as mesas 3 e 4 ao árbitro B;
 * - a cada rodada o organizador gera e publica cada categoria; cada árbitro, num celular
 *   (375 px), entra pelo Painel, cai em "Mesas" e lança as suas mesas de todas as categorias
 *   numa tela só; as mesas do colega não aparecem em "Só minhas mesas" e aparecem travadas
 *   em "Todas as mesas";
 * - o árbitro B encerra as rodadas 1 a 4 pela aba Rodadas; a rodada 5 o organizador encerra
 *   pela tela de resultados de cada categoria, o que encerra o torneio.
 *
 * Fica fora da suíte normal: só roda com SIM_TORNEIO=1. Escreve no banco do ambiente
 * apontado no .env.local (hoje o mesmo da produção) e NÃO apaga nada no fim: o torneio
 * fica não listado (só por link) para conferência. Para apagar depois, rode com
 * SIM_APAGAR=<tag> (a tag sai no log e no nome do torneio).
 *
 *   SIM_TORNEIO=1 E2E_BROWSER_CHANNEL=msedge npx playwright test e2e/simulacao-torneio.spec.ts
 */

const CATEGORIES = ['Sub-7', 'Sub-9', 'Sub-11', 'Sub-13', 'Sub-15', 'Sub-17'] as const;
const PLAYERS_PER_CATEGORY = 8;
const ROUNDS = 5;
const PASSWORD = 'TesteJoyride2026!';
// Ano do torneio define a idade (convenção CBX: ano do torneio − ano de nascimento).
const START_DATE = process.env.SIM_DATA ?? '2026-12-20';
const TOURNAMENT_YEAR = Number(START_DATE.slice(0, 4));
const SHOTS = 'test-results/simulacao';

type Category = (typeof CATEGORIES)[number];
type Account = { id: string; email: string; name: string };
type Result = 'Brancas' | 'Empate' | 'Pretas';

const tag = process.env.SIM_TAG ?? new Date().toISOString().slice(5, 16).replace(/[-T:]/g, '');

test.skip(!process.env.SIM_TORNEIO && !process.env.SIM_APAGAR, 'simulação manual: rode com SIM_TORNEIO=1');
// next dev compila cada tela na primeira visita: pode passar de 1 minuto.
test.use({ navigationTimeout: 240_000, actionTimeout: 60_000 });

test('apagar simulação anterior', async () => {
  test.skip(!process.env.SIM_APAGAR, 'só com SIM_APAGAR=<tag>');
  const admin = adminClient();
  const old = process.env.SIM_APAGAR!;
  const { data: users } = await admin.auth.admin.listUsers({ page: 1, perPage: 1000 });
  const mine = (users?.users ?? []).filter((u) => u.email?.startsWith(`xbr.sim.${old}.`));
  for (const u of mine) await admin.from('tournaments').delete().eq('created_by', u.id);
  await admin.from('players').delete().like('full_name', `Sim ${old} %`);
  for (const u of mine) await admin.auth.admin.deleteUser(u.id);
  console.log(`apagado: ${mine.length} contas da simulação ${old}`);
});

test('torneio escolar Sub-7 a Sub-17: 48 enxadristas, 2 árbitros, 5 rodadas', async ({ browser }) => {
  test.skip(!process.env.SIM_TORNEIO, 'só com SIM_TORNEIO=1');
  test.setTimeout(150 * 60_000);
  mkdirSync(SHOTS, { recursive: true });
  const admin = adminClient();
  console.log(`simulação ${tag}${process.env.SIM_TAG ? ' (retomando o que já existir)' : ''}`);

  // Contas de teste confirmadas pela Admin API (o cadastro pela tela manda e-mail e esbarra
  // no limite de envios). Com SIM_TAG de uma simulação anterior, reaproveita as contas.
  const organizer = await account('org', `Organizador Simulação ${tag}`);
  const arbiterA = await account('arbitro-a', `Árbitro A ${tag}`);
  const arbiterB = await account('arbitro-b', `Árbitro B ${tag}`);
  console.log(`contas: ${organizer.email}, ${arbiterA.email}, ${arbiterB.email} (senha de teste do e2e)`);

  const org = await openAs(browser, organizer);
  // Árbitro usa o celular no salão: tela de 375 px com toque.
  const a = await openAs(browser, arbiterA, true);
  const b = await openAs(browser, arbiterB, true);

  // 1. Criar o torneio com as classificações por idade, não listado.
  let tournament = await findTournament(organizer.id);
  if (!tournament) await step('1. criar torneio', async () => {
    const page = org.page;
    await page.goto('/admin/torneios/novo');
    const age = page.locator('[data-tour="pergunta-idade"]');
    await age.getByRole('button', { name: 'Sim', exact: true }).click();
    for (const c of CATEGORIES) await age.getByRole('button', { name: c, exact: true }).click();
    await expect(page.getByText(new RegExp(`Prévia — ${CATEGORIES.length} classificações`))).toBeVisible();
    await page.getByLabel('Nome do torneio *').fill(`Simulação Escolar ${tag}`);
    await page.getByLabel('Número de rodadas *').fill(String(ROUNDS));
    await page.getByLabel('Cidade', { exact: true }).fill('Campo Grande');
    await page.getByLabel('Estado', { exact: true }).selectOption('MS');
    await page.getByLabel('Organizador', { exact: true }).fill(organizer.name);
    await page.getByLabel('Ritmo de jogo *').selectOption('G/15+10');
    await page.getByLabel('Data de início', { exact: true }).fill(START_DATE);
    await page.locator('[data-tour="pergunta-gratuita"]').getByRole('button', { name: 'Sim', exact: true }).click();
    const listed = page.getByRole('checkbox', { name: /Torneio público/ });
    if (await listed.isChecked()) await listed.uncheck();
    await page.getByRole('button', { name: 'Criar torneio' }).click();
    await page.waitForURL(/\/admin\/torneios\/[^/]+\/emparceiramento/, { waitUntil: 'commit', timeout: 90_000 });
    // Aviso "Torneio criado!" por cima do formulário.
    await page.getByRole('dialog').getByRole('button', { name: /Entendi|Fechar/ }).first().click();
    tournament = await findTournament(organizer.id);
  });
  const { id: tournamentId, slug } = tournament!;
  expect(tournament!.is_public).toBe(false);
  console.log(`torneio: /torneios/${slug}`);

  // 2. Emparceiramento por idade: um grupo por categoria.
  const groupCount = async () => (await admin.from('pairing_groups').select('name').eq('tournament_id', tournamentId)).data
    ?.filter((g) => (CATEGORIES as readonly string[]).includes(g.name)).length;
  if ((await groupCount()) !== CATEGORIES.length) await step('2. emparceiramento por idade', async () => {
    const page = org.page;
    await page.goto(`/admin/torneios/${slug}/emparceiramento`);
    await page.getByText('Por idade', { exact: true }).click();
    await page.getByRole('button', { name: 'Salvar emparceiramento' }).click();
    await expect(page.getByText('✓ Salvo')).toBeVisible({ timeout: 60_000 });
    await expect.poll(groupCount, { timeout: 30_000 }).toBe(CATEGORIES.length);
    await shot(page, '02-emparceiramento');
  });
  const groups = await groupsByCategory(tournamentId);

  // 3. Inscrever 8 enxadristas por categoria pela tela (só os que faltam).
  await step('3. inscrever 48 enxadristas', async () => {
    const page = org.page;
    const { data: existing } = await admin.from('tournament_players').select('players(full_name)').eq('tournament_id', tournamentId);
    const have = new Set((existing ?? []).map((r) => (r.players as unknown as { full_name: string }).full_name));
    await page.goto(`/admin/torneios/${slug}/inscricoes`);
    for (const category of CATEGORIES) {
      for (let i = 1; i <= PLAYERS_PER_CATEGORY; i++) {
        const name = `Sim ${tag} ${category} Enxadrista ${String(i).padStart(2, '0')}`;
        if (!have.has(name)) await addPlayer(page, name, birthYear(category, i), category);
      }
    }
    await shot(page, '03-inscricoes');
  });
  for (const category of CATEGORIES) {
    const { count } = await admin.from('tournament_players').select('id', { count: 'exact', head: true })
      .eq('tournament_id', tournamentId).eq('pairing_group_id', groups.get(category)!);
    expect(count, `${category} com ${PLAYERS_PER_CATEGORY} no grupo`).toBe(PLAYERS_PER_CATEGORY);
  }

  // 4. Convidar os dois árbitros; cada um aceita no próprio Painel.
  await step('4. equipe: convidar e aceitar', async () => {
    const page = org.page;
    const staffOf = async (userId: string) => (await admin.from('tournament_staff').select('status')
      .eq('tournament_id', tournamentId).eq('user_id', userId).maybeSingle()).data?.status;
    for (const [arbiter, ctx] of [[arbiterA, a], [arbiterB, b]] as const) {
      if (!(await staffOf(arbiter.id))) {
        await page.goto(`/admin/torneios/${slug}/equipe`);
        await page.getByPlaceholder('Nome ou e-mail').fill(arbiter.email);
        await page.getByRole('button', { name: 'Convidar' }).click();
        // A rota do convite (push) compila na primeira chamada: confere no banco, com folga.
        await expect.poll(() => staffOf(arbiter.id), { timeout: 180_000 }).toBeTruthy();
        await expect(page.getByRole('button', { name: 'Convidar' })).toBeEnabled({ timeout: 180_000 });
      }
      if ((await staffOf(arbiter.id)) !== 'accepted') {
        await ctx.page.goto('/admin/arbitro');
        const invites = ctx.page.getByRole('region', { name: 'Convites para equipe' });
        await invites.getByRole('button', { name: 'Aceitar' }).click();
        await expect.poll(() => staffOf(arbiter.id), { timeout: 30_000 }).toBe('accepted');
      }
    }
    await page.goto(`/admin/torneios/${slug}/equipe`);
    await shot(page, '04-equipe');
  });

  // 5. Publicar → abrir inscrições → encerrar inscrições (a atribuição de mesas só abre depois disso).
  const status = async () => (await admin.from('tournaments').select('status').eq('id', tournamentId).single()).data!.status as string;
  if (!['registration_closed', 'ongoing'].includes(await status())) await step('5. fases até encerrar inscrições', async () => {
    const page = org.page;
    // Antes de encerrar as inscrições, a aba Árbitros só avisa que a atribuição vem depois.
    await page.goto(`/admin/torneios/${slug}/equipe`);
    await expect(page.getByText('A atribuição de mesas aos árbitros fica disponível depois de encerrar as inscrições.')).toBeVisible({ timeout: 60_000 });
    await page.goto(`/admin/torneios/${slug}`);
    const phases: [string, string, string][] = [
      ['draft', 'Publicar', 'published'],
      ['published', 'Abrir inscrições', 'registration'],
      ['registration', 'Encerrar inscrições', 'registration_closed'],
    ];
    for (const [from, click, to] of phases) {
      if (await status() !== from) continue;
      await page.getByRole('button', { name: click, exact: true }).click();
      if (click === 'Encerrar inscrições') {
        await page.getByRole('dialog').getByRole('button', { name: click, exact: true }).click();
      }
      await expect.poll(status, { timeout: 30_000 }).toBe(to);
    }
  });

  // 5b. Mesas por árbitro, em lote, com inscrições encerradas e antes da rodada 1: A fica com 1-2 e B com 3-4 em todas.
  const assignedCount = async () => (await admin.from('board_arbiters').select('id', { count: 'exact', head: true })
    .eq('tournament_id', tournamentId)).count ?? 0;
  const totalBoards = CATEGORIES.length * PLAYERS_PER_CATEGORY / 2;
  if ((await assignedCount()) !== totalBoards) await step('5b. mesas por árbitro em lote', async () => {
    const page = org.page;
    await page.goto(`/admin/torneios/${slug}/equipe`);
    const batch = page.getByRole('region', { name: 'Mesas por árbitro' });
    await batch.getByLabel(`Mesas de ${arbiterA.name}`).fill('1-2');
    await batch.getByLabel(`Mesas de ${arbiterB.name}`).fill('3-4');
    await shot(page, '04b-mesas-por-arbitro-previa');
    await batch.getByRole('button', { name: /^Atribuir \d+ mesas$/ }).click();
    await expect.poll(assignedCount, { timeout: 180_000 }).toBe(totalBoards);
    await expect(batch.getByText(/mesas atribuídas/)).toBeVisible({ timeout: 60_000 });
    await shot(page, '04b-mesas-por-arbitro');
  });
  const { data: byArbiter } = await admin.from('board_arbiters').select('board_number, user_id').eq('tournament_id', tournamentId);
  for (const row of byArbiter ?? []) {
    expect(row.user_id, `mesa ${row.board_number}`).toBe(row.board_number <= 2 ? arbiterA.id : arbiterB.id);
  }

  // 5c. Iniciar torneio.
  if (await status() !== 'ongoing') await step('5c. iniciar torneio', async () => {
    const page = org.page;
    await page.goto(`/admin/torneios/${slug}`);
    await page.getByRole('button', { name: 'Iniciar torneio', exact: true }).click();
    await page.getByRole('dialog').getByRole('button', { name: 'Iniciar torneio', exact: true }).click();
    await expect.poll(status, { timeout: 30_000 }).toBe('ongoing');
  });

  // 6. Rodadas: organizador gera e publica todas as categorias; cada árbitro lança as suas
  //    mesas de todas as categorias na aba Rodadas (celular); quem encerra varia (ver topo).
  for (let round = 1; round <= ROUNDS; round++) {
    const pending: Category[] = [];
    for (const category of CATEGORIES) {
      if ((await roundOf(tournamentId, groups.get(category)!, round))?.status !== 'finished') pending.push(category);
    }
    if (pending.length === 0) continue;
    await step(`6. rodada ${round} (${pending.join(', ')})`, async () => {
      for (const category of pending) await generateAndPublish(org.page, slug, tournamentId, groups.get(category)!, round);
      const seed = (category: Category) => `${tag}-${category}-${round}`;

      await enterOnBoardsPage(a.page, slug, round, pending, [1, 2], [3, 4], seed, round === 1 ? 'a' : null);
      await enterOnBoardsPage(b.page, slug, round, pending, [3, 4], [1, 2], seed, round === 1 ? 'b' : null);
      if (round === 1) {
        // Tela de resultados de uma categoria, no celular: abre no filtro "Minhas".
        const roundId = (await roundOf(tournamentId, groups.get(pending[0])!, round))!.id;
        await a.page.goto(`/admin/torneios/${slug}/rodadas/${roundId}/resultados`);
        await expect(a.page.getByRole('button', { name: /^Minhas/ })).toHaveAttribute('aria-pressed', 'true', { timeout: 60_000 });
        await expect(a.page.getByRole('heading', { name: 'Mesa 3', exact: true })).toHaveCount(0);
        await shot(a.page, '06-resultados-categoria-celular');
      }

      if (round < ROUNDS) {
        await finishOnBoardsPage(b.page, slug, round, pending);
      } else {
        for (const category of pending) {
          const roundId = (await roundOf(tournamentId, groups.get(category)!, round))!.id;
          await finishRound(org.page, `/admin/torneios/${slug}/rodadas/${roundId}/resultados`);
        }
      }
      for (const category of pending) {
        await expect.poll(async () => (await roundOf(tournamentId, groups.get(category)!, round))?.status,
          { timeout: 60_000, message: `${category} rodada ${round} encerrada` }).toBe('finished');
      }
    });
  }

  // 7. Conferência no banco e na página pública.
  await step('7. conferência', async () => {
    await expect.poll(async () => (await admin.from('tournaments').select('status').eq('id', tournamentId).single()).data?.status,
      { timeout: 60_000 }).toBe('finished');
    const { data: rounds } = await admin.from('rounds').select('status').eq('tournament_id', tournamentId);
    expect(rounds).toHaveLength(ROUNDS * CATEGORIES.length);
    expect(rounds!.every((r) => r.status === 'finished')).toBe(true);
    const { data: pairings } = await admin.from('pairings').select('result, board_number, is_bye').eq('tournament_id', tournamentId);
    const games = pairings!.filter((p) => !p.is_bye);
    expect(games).toHaveLength(ROUNDS * CATEGORIES.length * PLAYERS_PER_CATEGORY / 2);
    expect(games.every((p) => p.result !== '*')).toBe(true);
    for (const category of CATEGORIES) {
      const { data: st } = await admin.from('standings').select('points, tournament_players!inner(pairing_group_id)')
        .eq('tournament_id', tournamentId).eq('tournament_players.pairing_group_id', groups.get(category)!);
      expect(st, `${category}: 1 linha de classificação por enxadrista`).toHaveLength(PLAYERS_PER_CATEGORY);
      const total = (st ?? []).reduce((sum, s) => sum + Number(s.points), 0);
      expect(total, `${category}: soma de pontos = partidas jogadas`).toBe(ROUNDS * PLAYERS_PER_CATEGORY / 2);
    }
    await org.page.goto(`/torneios/${slug}/classificacao`);
    await expect(org.page.locator('table tbody tr').first()).toBeVisible({ timeout: 60_000 });
    await shot(org.page, '07-classificacao-publica');
  });

  console.log(`pronto: /torneios/${slug} (simulação ${tag}; apagar com SIM_APAGAR=${tag})`);
  for (const ctx of [org, a, b]) await ctx.context.close();
});

// ---------------------------------------------------------------------------

async function step(name: string, body: () => Promise<void>) {
  const started = Date.now();
  await test.step(name, body);
  console.log(`✓ ${name} (${Math.round((Date.now() - started) / 1000)}s)`);
}

async function shot(page: Page, name: string) {
  await page.screenshot({ path: `${SHOTS}/${tag}-${name}.png`, fullPage: true });
}

/** Conta da simulação: reaproveita a da mesma tag (retomada) ou cria uma nova. */
async function account(role: string, name: string): Promise<Account> {
  const { data } = await adminClient().auth.admin.listUsers({ page: 1, perPage: 1000 });
  const found = data?.users.find((u) => u.email?.startsWith(`xbr.sim.${tag}.${role}.`));
  if (found) return { id: found.id, email: found.email!, name };
  return createAccount(role, name);
}

async function findTournament(organizerId: string) {
  const { data } = await adminClient().from('tournaments').select('id, slug, is_public')
    .eq('created_by', organizerId).order('created_at', { ascending: false }).limit(1);
  return data?.[0] ?? null;
}

async function roundOf(tournamentId: string, groupId: string, round: number) {
  return (await adminClient().from('rounds').select('id, status')
    .eq('tournament_id', tournamentId).eq('pairing_group_id', groupId).eq('round_number', round).maybeSingle()).data;
}

async function createAccount(role: string, name: string): Promise<Account> {
  const email = `xbr.sim.${tag}.${role}.${randomUUID().slice(0, 6)}@gmail.com`;
  const { data, error } = await adminClient().auth.admin.createUser({
    email, password: PASSWORD, email_confirm: true, user_metadata: { full_name: name, is_organizer: true },
  });
  if (error || !data.user) throw new Error(`conta ${role}: ${error?.message}`);
  await adminClient().from('user_profiles').update({ full_name: name }).eq('id', data.user.id);
  return { id: data.user.id, email, name };
}

async function openAs(browser: Browser, account: Account, phone = false): Promise<{ context: BrowserContext; page: Page }> {
  const context = await browser.newContext({
    storageState: 'e2e/.auth/vercel.json',
    viewport: phone ? { width: 375, height: 812 } : { width: 1280, height: 900 },
    hasTouch: phone,
    locale: 'pt-BR',
  });
  // Sem isso o site local escolhe o idioma pelo navegador e pode abrir em /en.
  await context.addCookies([{ name: 'NEXT_LOCALE', value: 'pt-BR', url: test.info().project.use.baseURL! }]);
  const page = await context.newPage();
  await page.goto('/entrar?metodo=email');
  await page.evaluate(() => localStorage.setItem('xbr_tour_criar_torneio_dispensado', '1'));
  await loginByEmail(page, account.email, PASSWORD);
  return { context, page };
}

/** Ano de nascimento dentro da faixa: Sub-9 alterna 8 e 9 anos, Sub-7 fica em 6 e 7 anos. */
function birthYear(category: Category, i: number): number {
  const max = Number(category.slice(4));
  return TOURNAMENT_YEAR - (max - (i % 2));
}

async function addPlayer(page: Page, name: string, year: number, category: Category) {
  await page.getByRole('button', { name: '+ Inscrever participante' }).click();
  const modal = page.getByRole('dialog');
  await modal.getByLabel('Nome completo *').fill(name);
  await modal.getByLabel('Ano de nascimento').fill(String(year));
  await modal.getByLabel('Classificação').selectOption({ label: category });
  await modal.getByRole('button', { name: 'Adicionar', exact: true }).click();
  await expect(modal).toBeHidden({ timeout: 30_000 });
}

async function groupsByCategory(tournamentId: string): Promise<Map<Category, string>> {
  const { data } = await adminClient().from('pairing_groups').select('id, name').eq('tournament_id', tournamentId);
  const map = new Map<Category, string>();
  for (const c of CATEGORIES) {
    const g = data!.find((x) => x.name === c);
    if (!g) throw new Error(`grupo ${c} não criado (grupos: ${data!.map((x) => x.name).join(', ')})`);
    map.set(c, g.id);
  }
  return map;
}

async function generateAndPublish(page: Page, slug: string, tournamentId: string, groupId: string, round: number): Promise<string> {
  const current = () => roundOf(tournamentId, groupId, round);
  if ((await current())?.status === 'ongoing') return (await current())!.id;
  await page.goto(`/admin/torneios/${slug}/rodadas?group=${groupId}`);
  if (!(await current())) {
    await page.getByRole('button', { name: new RegExp(`Gerar rodada ${round} de ${ROUNDS}`) }).click();
    await expect.poll(async () => (await current())?.status, { timeout: 60_000 }).toBe('draft');
  }
  const publish = page.getByRole('button', { name: 'Publicar rodada' });
  await expect(publish).toBeEnabled({ timeout: 60_000 });
  await publish.click();
  await expect.poll(async () => (await current())?.status, { timeout: 60_000 }).toBe('ongoing');
  return (await current())!.id;
}

function boardCard(scope: Locator, board: number, category: Category, round: number) {
  return scope.locator(`[data-board="${board}"]`).filter({ hasText: category }).filter({ hasText: `Rodada ${round}` });
}

const section = (page: Page, category: Category, round: number) =>
  page.getByRole('region', { name: `${category}, rodada ${round}` });

/**
 * Árbitro no celular: Painel → cartão do torneio (leva direto a Rodadas) → lança as mesas dele
 * em todas as categorias. Em "Só minhas mesas" (padrão) as do colega não aparecem; em
 * "Todas as mesas" aparecem sem botões de resultado (travadas).
 */
async function enterOnBoardsPage(
  page: Page, slug: string, round: number, categories: Category[],
  mine: number[], others: number[], seed: (c: Category) => string, shotAs: string | null,
) {
  await page.goto('/admin');
  if (shotAs) await shot(page, `06-painel-arbitro-${shotAs}`);
  await page.getByRole('link', { name: new RegExp(`Simulação Escolar ${tag}`) }).first().click();
  await page.waitForURL(new RegExp(`/admin/torneios/${slug}/rodadas$`), { waitUntil: 'commit', timeout: 90_000 });
  await expect(page.getByRole('button', { name: 'Só minhas mesas' })).toHaveAttribute('aria-pressed', 'true', { timeout: 60_000 });
  const boards = page.getByRole('region', { name: 'Mesas em andamento' });
  const myBoards = boards.locator('[data-board]');
  await expect(myBoards).toHaveCount(categories.length * mine.length, { timeout: 60_000 });
  const order = await myBoards.evaluateAll((cards) => cards.map((card) => Number(card.getAttribute('data-board'))));
  expect(order).toEqual([...order].sort((a, b) => a - b));
  for (const category of categories) {
    for (const board of mine) {
      const card = boardCard(boards, board, category, round);
      await expect(card.getByText('⚖️ Sua mesa')).toBeVisible({ timeout: 30_000 });
      const label = pickResult(`${seed(category)}-${board}`);
      const group = card.getByRole('group', { name: `Resultado da mesa ${board}` });
      await group.getByRole('button', { name: new RegExp(`^${label}`) }).click();
      await expect(group.getByRole('button', { name: new RegExp(`^${label}`) })).toHaveAttribute('aria-pressed', 'true', { timeout: 30_000 });
    }
    for (const board of others) {
      await expect(boardCard(boards, board, category, round)).toHaveCount(0);
    }
  }
  // Sair da página com lançamento em andamento cancela o envio: espera todos gravarem.
  await expect(page.getByText('Salvando…')).toHaveCount(0, { timeout: 120_000 });
  if (shotAs) {
    await page.evaluate(() => window.scrollTo(0, 0));
    await shot(page, `06-mesas-arbitro-${shotAs}-minhas`);
    await page.getByRole('button', { name: 'Todas as mesas' }).click();
    const groupFilter = page.getByLabel('Grupo', { exact: true });
    await groupFilter.selectOption({ label: categories[0] });
    await expect(boards.locator('[data-board]')).toHaveCount(mine.length + others.length, { timeout: 30_000 });
    for (const board of others) {
      const card = boardCard(boards, board, categories[0], round);
      await expect(card).toBeVisible({ timeout: 30_000 });
      await expect(card.getByRole('group', { name: `Resultado da mesa ${board}` })).toHaveCount(0);
    }
    await shot(page, `06-mesas-arbitro-${shotAs}-todas`);
    await groupFilter.selectOption({ label: 'Todos os grupos' });
    await page.getByRole('button', { name: 'Só minhas mesas' }).click();
  }
}

/** Árbitro encerra a rodada de cada categoria em Rodadas; a seção some ao encerrar. */
async function finishOnBoardsPage(page: Page, slug: string, round: number, categories: Category[]) {
  await page.goto(`/admin/torneios/${slug}/rodadas`);
  for (const category of categories) {
    const scope = section(page, category, round);
    const finish = scope.getByRole('button', { name: `Encerrar rodada ${round} do ${category}` });
    await expect(finish).toBeEnabled({ timeout: 60_000 });
    await finish.click();
    await expect(scope).toHaveCount(0, { timeout: 60_000 });
  }
}

async function finishRound(page: Page, resultsUrl: string) {
  await page.goto(resultsUrl);
  const finish = page.getByRole('button', { name: 'Encerrar rodada' });
  await expect(finish).toBeEnabled({ timeout: 60_000 });
  await finish.click();
  await page.waitForURL((url) => !/\/resultados$/.test(url.pathname), { waitUntil: 'commit', timeout: 90_000 });
}

/** Resultado "aleatório" reprodutível: 45% brancas, 20% empate, 35% pretas. */
function pickResult(seed: string): Result {
  let h = 2166136261;
  for (const ch of seed) h = Math.imul(h ^ ch.charCodeAt(0), 16777619);
  const x = (h >>> 0) % 100;
  return x < 45 ? 'Brancas' : x < 65 ? 'Empate' : 'Pretas';
}
