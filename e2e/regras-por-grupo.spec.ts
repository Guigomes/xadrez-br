import { test, expect, type Browser, type Page } from '@playwright/test';
import { randomUUID } from 'node:crypto';
import { mkdirSync } from 'node:fs';
import { adminClient } from './utils/admin';
import { loginByEmail } from './utils/auth';

/**
 * Sistema e rodadas por grupo de emparceiramento (migration 20261210120000), pela interface:
 * - torneio suíço de 3 rodadas com Sub-7 (5 enxadristas) e Sub-9 (4 enxadristas);
 * - na aba Emparceiramento, "Regras por grupo": Sub-7 vira todos contra todos (5 rodadas,
 *   uma folga por rodada, desempate Sonneborn-Berger e vitórias) e Sub-9 fica suíço com 2;
 * - o organizador gera, lança e encerra todas as rodadas; o torneio encerra sozinho quando
 *   os dois grupos terminam;
 * - confere no banco: cada par do Sub-7 se enfrentou uma vez, travas de sistema e de elenco,
 *   ordem pela regra do grupo; e na página pública "2 a 5 rodadas" e o sistema misto.
 *
 * Fica fora da suíte normal: só roda com SIM_REGRAS=1. Escreve no banco do ambiente (contas,
 * torneio e enxadristas fictícios) e apaga tudo no fim, a menos que SIM_MANTER=1.
 *   SIM_REGRAS=1 E2E_BROWSER_CHANNEL=msedge npx playwright test e2e/regras-por-grupo.spec.ts
 */

const GROUPS = { 'Sub-7': 5, 'Sub-9': 4 } as const;
type Category = keyof typeof GROUPS;
const TOURNAMENT_ROUNDS = 3;
const PASSWORD = 'TesteJoyride2026!';
const START_DATE = '2026-12-20';
const SHOTS = 'test-results/regras-por-grupo';
const tag = new Date().toISOString().slice(5, 16).replace(/[-T:]/g, '');

test.skip(!process.env.SIM_REGRAS, 'roteiro manual: rode com SIM_REGRAS=1');
test.use({ navigationTimeout: 480_000, actionTimeout: 90_000 });

test('grupos com sistema e rodadas diferentes', async ({ browser }) => {
  test.setTimeout(60 * 60_000);
  mkdirSync(SHOTS, { recursive: true });
  const admin = adminClient();
  const organizer = await createAccount();
  let tournamentId = '';
  try {
    const page = await openAs(browser, organizer.email);

    // 1. Torneio suíço de 3 rodadas, classificação Sub-7 e Sub-9, não listado.
    await page.goto('/admin/torneios/novo');
    const age = page.locator('[data-tour="pergunta-idade"]');
    await age.getByRole('button', { name: 'Sim', exact: true }).click();
    for (const c of Object.keys(GROUPS)) await age.getByRole('button', { name: c, exact: true }).click();
    await page.getByLabel('Nome do torneio *').fill(`Regras por Grupo ${tag}`);
    await page.getByLabel('Número de rodadas *').fill(String(TOURNAMENT_ROUNDS));
    await page.getByLabel('Cidade', { exact: true }).fill('Campo Grande');
    await page.getByLabel('Estado', { exact: true }).selectOption('MS');
    await page.getByLabel('Organizador', { exact: true }).fill(organizer.name);
    await page.getByLabel('Ritmo de jogo *').selectOption('G/15+10');
    await page.getByLabel('Data de início', { exact: true }).fill(START_DATE);
    await page.locator('[data-tour="pergunta-gratuita"]').getByRole('button', { name: 'Sim', exact: true }).click();
    const listed = page.getByRole('checkbox', { name: /Torneio público/ });
    if (await listed.isChecked()) await listed.uncheck();
    await page.getByRole('button', { name: 'Criar torneio' }).click();
    await page.waitForURL(/\/admin\/torneios\/[^/]+\/emparceiramento/, { waitUntil: 'commit', timeout: 120_000 });
    await page.getByRole('dialog').getByRole('button', { name: /Entendi|Fechar/ }).first().click();
    const { data: t } = await admin.from('tournaments').select('id, slug').eq('created_by', organizer.id).single();
    tournamentId = t!.id;
    const slug = t!.slug;
    console.log(`torneio: /torneios/${slug}`);

    // 2. Emparceiramento por idade: um grupo por categoria.
    await page.getByText('Por idade', { exact: true }).click();
    await page.getByRole('button', { name: 'Salvar emparceiramento' }).click();
    await expect(page.getByText('✓ Salvo')).toBeVisible({ timeout: 60_000 });
    const groupId = async (name: Category) => {
      const { data } = await admin.from('pairing_groups').select('id').eq('tournament_id', tournamentId).eq('name', name).maybeSingle();
      return data?.id as string | undefined;
    };
    await expect.poll(async () => !!(await groupId('Sub-7')) && !!(await groupId('Sub-9')), { timeout: 30_000 }).toBe(true);
    const groups = { 'Sub-7': (await groupId('Sub-7'))!, 'Sub-9': (await groupId('Sub-9'))! };

    // 3. Enxadristas.
    await page.goto(`/admin/torneios/${slug}/inscricoes`);
    for (const [category, count] of Object.entries(GROUPS) as [Category, number][]) {
      for (let i = 1; i <= count; i++) {
        await addPlayer(page, `RG ${tag} ${category} Enxadrista ${i}`, birthYear(category, i), category);
      }
    }

    // 4. Regras por grupo: Sub-7 todos contra todos, Sub-9 suíço com 2 rodadas.
    await page.goto(`/admin/torneios/${slug}/emparceiramento`);
    const sub7 = page.getByTestId('regras-grupo-Sub-7');
    const sub9 = page.getByTestId('regras-grupo-Sub-9');
    await expect(sub7.getByText('5 enxadristas', { exact: true })).toBeVisible({ timeout: 60_000 });
    await sub7.getByLabel('Sistema').selectOption('round_robin');
    await expect(sub7.getByText('5 enxadristas = 5 rodadas')).toBeVisible({ timeout: 30_000 });
    await expect(sub7.getByLabel('Desempate próprio deste grupo')).toBeChecked();
    await expect(sub7.getByText('1º Sonneborn-Berger')).toBeVisible({ timeout: 30_000 });
    await expect(sub7.getByText('2º Vitórias no tabuleiro (WON)')).toBeVisible();
    await sub9.getByLabel('Rodadas').fill('2');
    await sub9.getByLabel('Rodadas').blur();
    await expect.poll(async () => (await admin.from('pairing_groups').select('pairing_system, rounds_count, tiebreak_order')
      .in('id', [groups['Sub-7'], groups['Sub-9']]).order('name')).data, { timeout: 30_000 }).toEqual([
      { pairing_system: 'round_robin', rounds_count: null, tiebreak_order: ['sonneborn_berger', 'wins'] },
      { pairing_system: null, rounds_count: 2, tiebreak_order: null },
    ]);
    await shot(page, '04-regras-por-grupo');

    // 5. Publicar, abrir e encerrar inscrições, iniciar.
    const status = async () => (await admin.from('tournaments').select('status').eq('id', tournamentId).single()).data!.status as string;
    await page.goto(`/admin/torneios/${slug}`);
    for (const [from, click, to] of [
      ['draft', 'Publicar', 'published'],
      ['published', 'Abrir inscrições', 'registration'],
      ['registration', 'Encerrar inscrições', 'registration_closed'],
      ['registration_closed', 'Iniciar torneio', 'ongoing'],
    ] as const) {
      if (await status() !== from) continue;
      await page.getByRole('button', { name: click, exact: true }).click();
      if (click === 'Encerrar inscrições' || click === 'Iniciar torneio') {
        await page.getByRole('dialog').getByRole('button', { name: click, exact: true }).click();
      }
      await expect.poll(status, { timeout: 30_000 }).toBe(to);
    }

    // 6. Rodadas. Sub-7: 5 (Berger, 2 mesas e uma folga). Sub-9: 2 (suíço, 2 mesas).
    const plan: [Category, number][] = [['Sub-7', 5], ['Sub-9', 2]];
    for (let round = 1; round <= 5; round++) {
      for (const [category, total] of plan) {
        if (round > total) continue;
        await test.step(`${category} rodada ${round} de ${total}`, async () => {
          const roundId = await generateAndPublish(page, slug, tournamentId, groups[category], round, total);
          if (round === 1 && category === 'Sub-7') {
            // Publicada a 1ª rodada, o sistema trava e o grupo não recebe enxadrista novo.
            const { error } = await admin.from('pairing_groups').update({ pairing_system: 'swiss' }).eq('id', groups['Sub-7']);
            expect(error?.message).toContain('GROUP_SYSTEM_LOCKED');
            const { data: other } = await admin.from('tournament_players').select('id').eq('pairing_group_id', groups['Sub-9']).limit(1).single();
            // Sem ranking inicial, como um inscrito novo (com ranking, a trava de ranking duplicado barra antes).
            const moved = await admin.from('tournament_players').update({ pairing_group_id: groups['Sub-7'], initial_ranking: null }).eq('id', other!.id);
            expect(moved.error?.message).toContain('ROUND_ROBIN_STARTED');
          }
          await page.goto(`/admin/torneios/${slug}/rodadas/${roundId}/resultados`);
          const boards = page.getByRole('group', { name: /^Resultado da mesa \d+(?: - .+)?$/ });
          await expect(boards.first()).toBeVisible({ timeout: 60_000 });
          const n = await boards.count();
          expect(n, `${category} rodada ${round}: mesas`).toBe(2);
          for (let i = 0; i < n; i++) {
            const label = pickResult(`${tag}-${category}-${round}-${i}`);
            const button = boards.nth(i).getByRole('button', { name: new RegExp(`^${label}`) });
            await button.click();
            await expect(button).toHaveAttribute('aria-pressed', 'true', { timeout: 30_000 });
          }
          await expect(page.getByText('Salvando…')).toHaveCount(0, { timeout: 120_000 });
          const finish = page.getByRole('button', { name: 'Encerrar rodada' });
          await expect(finish).toBeEnabled({ timeout: 60_000 });
          await finish.click();
          await expect.poll(async () => (await roundOf(tournamentId, groups[category], round))?.status, { timeout: 60_000 }).toBe('finished');
        });
      }
    }

    // 7. Conferência.
    await expect.poll(status, { timeout: 60_000 }).toBe('finished');
    const { data: rr } = await admin.from('pairings').select('white_tp_id, black_tp_id, is_bye, rounds!inner(pairing_group_id)')
      .eq('tournament_id', tournamentId).eq('rounds.pairing_group_id', groups['Sub-7']);
    const games = (rr ?? []).filter((p) => !p.is_bye && p.black_tp_id);
    const pairs = new Set(games.map((p) => [p.white_tp_id, p.black_tp_id].sort().join('|')));
    expect(games, 'Sub-7: 10 partidas').toHaveLength(10);
    expect(pairs.size, 'Sub-7: cada par uma vez').toBe(10);
    expect((rr ?? []).filter((p) => p.is_bye), 'Sub-7: 1 folga por rodada').toHaveLength(5);
    const { data: g7 } = await admin.from('pairing_groups').select('rounds_count').eq('id', groups['Sub-7']).single();
    expect(g7!.rounds_count, 'Sub-7: rodadas gravadas na geração').toBe(5);

    // Ordem do Sub-7 pela regra do grupo: pontos, Sonneborn-Berger, vitórias.
    const { data: st } = await admin.from('standings').select('rank, points, sonneborn_berger, wins, tournament_players!inner(pairing_group_id)')
      .eq('tournament_id', tournamentId).eq('tournament_players.pairing_group_id', groups['Sub-7']).order('rank');
    for (let i = 1; i < st!.length; i++) {
      const [a, b] = [st![i - 1], st![i]].map((r) => [Number(r.points), Number(r.sonneborn_berger), r.wins]);
      expect(a[0] > b[0] || (a[0] === b[0] && (a[1] > b[1] || (a[1] === b[1] && a[2] >= b[2]))), `Sub-7 posição ${i + 1}`).toBe(true);
    }

    // Organizador é levado ao painel; "Ver como o público" abre a página pública.
    await page.goto(`/api/tournaments/${slug}/visao-publica`);
    await expect(page.getByText('2 a 5 rodadas')).toBeVisible({ timeout: 60_000 });
    await expect(page.getByText('Suíço e todos contra todos (por grupo)')).toBeVisible();
    await expect(page.getByText('Desempate do grupo Sub-7')).toBeVisible();
    // Selo ao lado do status, no topo.
    await expect(page.getByText('Suíço e todos contra todos', { exact: true })).toBeVisible();
    await shot(page, '07-pagina-publica');
    await page.goto(`/torneios/${slug}/classificacao`);
    await expect(page.locator('table tbody tr').first()).toBeVisible({ timeout: 60_000 });
    await shot(page, '07-classificacao');
    console.log(`pronto: /torneios/${slug}`);
  } finally {
    if (!process.env.SIM_MANTER) {
      if (tournamentId) await admin.from('tournaments').delete().eq('id', tournamentId);
      await admin.from('players').delete().like('full_name', `RG ${tag} %`);
      await admin.auth.admin.deleteUser(organizer.id);
      console.log('dados de teste apagados');
    }
  }
});

async function createAccount() {
  const name = `Organizador Regras ${tag}`;
  const email = `xbr.e2e.regras.${tag}.${randomUUID().slice(0, 6)}@gmail.com`;
  const { data, error } = await adminClient().auth.admin.createUser({
    email, password: PASSWORD, email_confirm: true, user_metadata: { full_name: name, is_organizer: true },
  });
  if (error || !data.user) throw new Error(`conta: ${error?.message}`);
  await adminClient().from('user_profiles').update({ full_name: name }).eq('id', data.user.id);
  return { id: data.user.id, email, name };
}

async function openAs(browser: Browser, email: string): Promise<Page> {
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 }, locale: 'pt-BR' });
  await context.addCookies([{ name: 'NEXT_LOCALE', value: 'pt-BR', url: test.info().project.use.baseURL! }]);
  const page = await context.newPage();
  await page.goto('/entrar?metodo=email');
  await page.evaluate(() => localStorage.setItem('xbr_tour_criar_torneio_dispensado', '1'));
  await loginByEmail(page, email, PASSWORD);
  return page;
}

async function shot(page: Page, name: string) {
  await page.screenshot({ path: `${SHOTS}/${tag}-${name}.png`, fullPage: true });
}

function birthYear(category: Category, i: number): number {
  return Number(START_DATE.slice(0, 4)) - (Number(category.slice(4)) - (i % 2));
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

async function roundOf(tournamentId: string, groupId: string, round: number) {
  return (await adminClient().from('rounds').select('id, status')
    .eq('tournament_id', tournamentId).eq('pairing_group_id', groupId).eq('round_number', round).maybeSingle()).data;
}

async function generateAndPublish(page: Page, slug: string, tournamentId: string, groupId: string, round: number, total: number) {
  const current = () => roundOf(tournamentId, groupId, round);
  await page.goto(`/admin/torneios/${slug}/rodadas?group=${groupId}`);
  await page.getByRole('button', { name: new RegExp(`Gerar rodada ${round} de ${total}`) }).click();
  await expect.poll(async () => (await current())?.status, { timeout: 60_000 }).toBe('draft');
  const publish = page.getByRole('button', { name: 'Publicar rodada' });
  await expect(publish).toBeEnabled({ timeout: 60_000 });
  await publish.click();
  await expect.poll(async () => (await current())?.status, { timeout: 60_000 }).toBe('ongoing');
  return (await current())!.id;
}

function pickResult(seed: string): 'Brancas' | 'Empate' | 'Pretas' {
  let h = 2166136261;
  for (const ch of seed) h = Math.imul(h ^ ch.charCodeAt(0), 16777619);
  const x = (h >>> 0) % 100;
  return x < 45 ? 'Brancas' : x < 65 ? 'Empate' : 'Pretas';
}
