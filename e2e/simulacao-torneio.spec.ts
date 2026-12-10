import { test, expect, type Browser, type BrowserContext, type Page } from '@playwright/test';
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
 * - dois árbitros convidados na aba Equipe, que aceitam o convite no Painel;
 * - em cada grupo, mesas 1 e 2 ficam com o árbitro A e mesas 3 e 4 com o árbitro B
 *   (a atribuição vale para todas as rodadas do grupo);
 * - a cada rodada o organizador gera e publica, cada árbitro lança o resultado das suas mesas
 *   e o organizador encerra. Encerrar a última rodada de todos os grupos encerra o torneio.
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
  const a = await openAs(browser, arbiterA);
  const b = await openAs(browser, arbiterB);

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
    await page.getByLabel('Cidade *').fill('Campo Grande');
    await page.getByLabel('Estado *').selectOption('MS');
    await page.getByLabel('Organizador *').fill(organizer.name);
    await page.getByLabel('Ritmo de jogo *').selectOption('G/15+10');
    await page.getByLabel('Data de início *').fill(START_DATE);
    await page.locator('[data-tour="pergunta-gratuita"]').getByRole('button', { name: 'Sim', exact: true }).click();
    const listed = page.locator('[data-tour="visibilidade"] input[type="checkbox"]');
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
        await ctx.page.goto('/admin');
        const invites = ctx.page.getByRole('region', { name: 'Convites para equipe' });
        await invites.getByRole('button', { name: 'Aceitar' }).click();
        await expect.poll(() => staffOf(arbiter.id), { timeout: 30_000 }).toBe('accepted');
      }
    }
    await page.goto(`/admin/torneios/${slug}/equipe`);
    await shot(page, '04-equipe');
  });

  // 5. Publicar → abrir inscrições → encerrar inscrições → iniciar torneio.
  const status = async () => (await admin.from('tournaments').select('status').eq('id', tournamentId).single()).data!.status as string;
  if (await status() !== 'ongoing') await step('5. fases até iniciar', async () => {
    const page = org.page;
    await page.goto(`/admin/torneios/${slug}`);
    const phases: [string, string, string][] = [
      ['draft', 'Publicar', 'published'],
      ['published', 'Abrir inscrições', 'registration'],
      ['registration', 'Encerrar inscrições', 'registration_closed'],
      ['registration_closed', 'Iniciar torneio', 'ongoing'],
    ];
    for (const [from, click, to] of phases) {
      if (await status() !== from) continue;
      await page.getByRole('button', { name: click, exact: true }).click();
      if (click === 'Encerrar inscrições' || click === 'Iniciar torneio') {
        await page.getByRole('dialog').getByRole('button', { name: click, exact: true }).click();
      }
      await expect.poll(status, { timeout: 30_000 }).toBe(to);
    }
  });

  // 6. Rodadas: em cada grupo, gera e publica; árbitros lançam; organizador encerra.
  for (let round = 1; round <= ROUNDS; round++) {
    for (const category of CATEGORIES) {
      const groupId = groups.get(category)!;
      const current = await roundOf(tournamentId, groupId, round);
      if (current?.status === 'finished') continue;
      await step(`6. rodada ${round} · ${category}`, async () => {
        const roundId = await generateAndPublish(org.page, slug, tournamentId, groupId, round);
        const resultsUrl = `/admin/torneios/${slug}/rodadas/${roundId}/resultados`;

        const { count: assigned } = await admin.from('board_arbiters').select('board_number', { count: 'exact', head: true }).eq('pairing_group_id', groupId);
        if (!assigned) await assignBoards(org.page, resultsUrl, arbiterA.name, arbiterB.name);

        await enterResults(a.page, resultsUrl, [1, 2], [3, 4], `${tag}-${category}-${round}`);
        await enterResults(b.page, resultsUrl, [3, 4], [1, 2], `${tag}-${category}-${round}`);
        if (round === 1 && category === CATEGORIES[0]) await shot(b.page, '06-arbitro-b-rodada-1');

        await finishRound(org.page, resultsUrl);
        await expect.poll(async () => (await roundOf(tournamentId, groupId, round))?.status, { timeout: 60_000 }).toBe('finished');
      });
    }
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

async function openAs(browser: Browser, account: Account): Promise<{ context: BrowserContext; page: Page }> {
  const context = await browser.newContext({ storageState: 'e2e/.auth/vercel.json', viewport: { width: 1280, height: 900 }, locale: 'pt-BR' });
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

function boardCard(page: Page, board: number) {
  return page.locator('div.card').filter({ has: page.getByRole('heading', { name: `Mesa ${board}`, exact: true }) });
}

/** Organizador atribui mesas 1–2 ao árbitro A e 3–4 ao B (vale para as próximas rodadas do grupo). */
async function assignBoards(page: Page, resultsUrl: string, nameA: string, nameB: string) {
  await page.goto(resultsUrl);
  for (const [board, name] of [[1, nameA], [2, nameA], [3, nameB], [4, nameB]] as const) {
    const card = boardCard(page, board);
    await card.locator('select').selectOption({ label: name });
    await expect(card.getByText(`⚖️ ${name}`)).toBeVisible({ timeout: 30_000 });
  }
}

/** Árbitro lança as mesas dele e confere que as do colega estão travadas. */
async function enterResults(page: Page, resultsUrl: string, mine: number[], others: number[], seed: string) {
  await page.goto(resultsUrl);
  for (const board of mine) {
    const card = boardCard(page, board);
    await expect(card.getByText('⚖️ Sua mesa')).toBeVisible({ timeout: 30_000 });
    const label = pickResult(`${seed}-${board}`);
    const group = page.getByRole('group', { name: `Resultado da mesa ${board}` });
    await group.getByRole('button', { name: new RegExp(`^${label}`) }).click();
    await expect(group.getByRole('button', { name: new RegExp(`^${label}`) })).toHaveAttribute('aria-pressed', 'true', { timeout: 30_000 });
  }
  for (const board of others) {
    await expect(page.getByRole('group', { name: `Resultado da mesa ${board}` })).toHaveCount(0);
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
