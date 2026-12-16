import { test, expect as baseExpect, type Browser, type Page } from '@playwright/test';
import { randomUUID } from 'node:crypto';
import { mkdirSync } from 'node:fs';
import { adminClient } from './utils/admin';
import { loginByEmail } from './utils/auth';

/**
 * Fluxo do professor e dos alunos, pela interface:
 * 1. Minha conta: liga a área do professor (exige a declaração dos termos).
 * 2. /grupos: cria a escola (grupo do tipo Escola), a "Turma A" dentro dela e "Particulares";
 *    a escola não aceita aluno direto.
 * 3. Turma A: três alunos novos (fichas). Particulares: inclui um aluno já cadastrado
 *    e um enxadrista do cadastro do site pelo campo de nome de "Incluir aluno", e o modal de remoção.
 * 4. /grupos/alunos (Meus alunos): busca, filtro por grupo, editar ficha, incluir em grupo e
 *    tirar de grupo.
 * 5. Torneio de outro organizador: "Inscrever alunos" da Turma A em lote (classificação pelo
 *    ano de nascimento); de novo, aparecem como já inscritos. O organizador aprova e a ficha
 *    passa a apontar para o cadastro do enxadrista.
 * 6. Torneio do próprio professor: "Dos meus alunos" inclui todos direto como participantes.
 * 7. Meus alunos: remover um aluno (some da conta, a participação no torneio continua) e
 *    tirar o enxadrista do cadastro de todos os grupos.
 * 8. Excluir a escola: a turma dela continua, sem escola.
 *
 * Fica fora da suíte normal: só roda com SIM_PROFESSOR=1. Escreve no banco do ambiente (duas
 * contas, dois torneios, um enxadrista fictício no cadastro) e apaga tudo no fim, a menos que
 * SIM_MANTER=1.
 *   SIM_PROFESSOR=1 E2E_BROWSER_CHANNEL=msedge npx playwright test e2e/professor-alunos.spec.ts
 */

const PASSWORD = 'TesteJoyride2026!';
const START_DATE = '2026-12-20';
const SHOTS = 'test-results/professor-alunos';
const tag = new Date().toISOString().slice(5, 16).replace(/[-T:]/g, '');
const P = `PA ${tag}`;
const STUDENTS = [
  { name: `${P} Ana Aluna`, year: 2017, sex: 'w', category: 'Sub-9' },
  { name: `${P} Bruno Aluno`, year: 2016, sex: 'm', category: 'Sub-11' },
  { name: `${P} Caio Aluno`, year: 2018, sex: 'm', category: 'Sub-9' },
] as const;
const REGISTRY_PLAYER = `${P} Davi Cadastro`;
const SCHOOL = `Escola ${P}`;
const TURMA = `Turma A ${tag}`;
const PARTICULARES = `Particulares ${tag}`;
/** Em Meus alunos, turma de escola aparece como "Escola › Turma". */
const TURMA_PATH = `${SCHOOL} › ${TURMA}`;

test.skip(!process.env.SIM_PROFESSOR, 'roteiro manual: rode com SIM_PROFESSOR=1');
test.use({ navigationTimeout: 480_000, actionTimeout: 90_000 });
// Servidor local lento (compila cada rota na 1ª visita): espera longa por padrão.
const expect = baseExpect.configure({ timeout: 60_000 });

test('professor: grupos, Meus alunos e inscrição em lote', async ({ browser }) => {
  test.setTimeout(45 * 60_000);
  mkdirSync(SHOTS, { recursive: true });
  const admin = adminClient();
  const teacher = await createAccount('Professor');
  const organizer = await createAccount('Organizador');
  const { error: playerError } = await admin.from('players')
    .insert({ full_name: REGISTRY_PLAYER, state: 'MS', birth_year: 2015 });
  if (playerError) throw new Error(`enxadrista do cadastro: ${playerError.message}`);
  const tournamentIds: string[] = [];
  try {
    const page = await openAs(browser, teacher.email);
    page.on('dialog', (d) => void d.accept());

    // 1. Liga a área do professor.
    await test.step('ligar área do professor', async () => {
      await page.goto('/conta');
      const card = page.locator('.card', { hasText: 'Professor de xadrez' });
      await card.getByRole('button', { name: 'Sou professor' }).click();
      await expect(card.getByText('Marque a declaração para ligar a área do professor.')).toBeVisible();
      await card.getByRole('checkbox').check();
      await card.getByRole('button', { name: 'Sou professor' }).click();
      await expect(card.getByRole('link', { name: /Abrir área do professor/ })).toBeVisible({ timeout: 180_000 });
      const { data: profile } = await admin.from('user_profiles').select('is_teacher, teacher_terms_accepted_at').eq('id', teacher.id).single();
      expect(profile?.is_teacher).toBe(true);
      expect(profile?.teacher_terms_accepted_at).toBeTruthy();
    });

    // 2. Escola e grupos.
    const groupIds: Record<string, string> = {};
    await test.step('escola e grupos', async () => {
      const create = async (label: string, fill: () => Promise<void>) => {
        const before = page.url();
        await page.getByRole('button', { name: label }).click();
        const dialog = page.getByRole('dialog');
        await fill();
        await dialog.getByRole('button', { name: 'Criar' }).click();
        await page.waitForURL((url) => url.href !== before && /\/grupos\/[0-9a-f-]{36}/.test(url.pathname), { timeout: 180_000 });
        return page.url().match(/grupos\/([0-9a-f-]{36})/)![1];
      };
      await page.goto('/grupos');
      groupIds[SCHOOL] = await create('Novo grupo', async () => {
        const dialog = page.getByRole('dialog');
        await dialog.getByRole('radio', { name: /^Escola/ }).check();
        await dialog.getByLabel('Nome da escola *').fill(SCHOOL);
        await dialog.getByLabel('Cidade').fill('Campo Grande');
        await dialog.getByLabel('UF').selectOption('MS');
      });
      await expect(page.getByRole('heading', { level: 1, name: SCHOOL })).toBeVisible({ timeout: 180_000 });
      await expect(page.getByText('Escola · Campo Grande/MS')).toBeVisible();

      groupIds[TURMA] = await create('Nova turma', async () => {
        await page.getByRole('dialog').getByLabel('Nome *').fill(TURMA);
      });
      await expect(page.getByRole('heading', { level: 1, name: TURMA })).toBeVisible({ timeout: 180_000 });
      await expect(page.getByRole('link', { name: `← ${SCHOOL}` })).toBeVisible();

      await page.goto('/grupos');
      groupIds[PARTICULARES] = await create('Novo grupo', async () => {
        const dialog = page.getByRole('dialog');
        await dialog.getByRole('radio', { name: /^Particulares/ }).check();
        await dialog.getByLabel('Nome *').fill(PARTICULARES);
      });
      await expect(page.getByRole('heading', { level: 1, name: PARTICULARES })).toBeVisible({ timeout: 180_000 });

      // A lista mostra a turma dentro da escola e Particulares à parte.
      await page.goto('/grupos');
      const school = page.locator('section', { has: page.getByRole('heading', { name: SCHOOL }) });
      await expect(school.getByRole('link', { name: new RegExp(TURMA) })).toBeVisible({ timeout: 180_000 });
      await expect(page.getByRole('link', { name: new RegExp(`${PARTICULARES}.*Particulares`) })).toBeVisible();
      await shot(page, '02-grupos');

      // Escola não tem aluno direto.
      const direct = await page.request.post(`/api/groups/${groupIds[SCHOOL]}/members`, { data: { student: { full_name: `${P} Direto` } }, timeout: 300_000 });
      expect(direct.status()).toBe(409);
      expect((await direct.json()).error).toMatch(/turma da escola/);
    });

    // 3. Turma A: três alunos novos.
    await test.step('Turma A: alunos novos', async () => {
      await page.goto(`/grupos/${groupIds[TURMA]}`);
      await expect(page.getByText(`Turma da ${SCHOOL}`)).toBeVisible({ timeout: 180_000 });
      const dialog = page.getByRole('dialog', { name: 'Incluir aluno' });
      const memberList = page.getByRole('list', { name: 'Alunos do grupo' });
      await expect(dialog).toBeHidden();
      await expect(page.getByText('Ainda não há alunos neste grupo.')).toBeVisible();
      await page.route('**/api/players/cbx-lookup?id=123456', (route) => route.fulfill({
        json: { source: 'cbx', full_name: 'Aluno da consulta CBX', birth_year: 2015, state: 'MS' },
      }));
      await page.getByRole('button', { name: 'Incluir aluno', exact: true }).click();
      await dialog.getByLabel('ID CBX').fill('123456');
      await expect(dialog.getByLabel('Nome completo *')).toHaveValue('Aluno da consulta CBX');
      await expect(dialog.getByText('Encontrado na CBX pelo ID.')).toBeVisible();
      await expect(dialog.getByText('Aluno da consulta CBX')).toHaveCount(0);
      await dialog.getByRole('button', { name: 'Cancelar' }).click();
      for (const s of STUDENTS) {
        await page.getByRole('button', { name: 'Incluir aluno', exact: true }).click();
        await dialog.getByLabel('Nome completo *').fill(s.name);
        await dialog.getByLabel('Ano de nascimento').fill(String(s.year));
        await dialog.getByLabel('Sexo').selectOption(s.sex);
        await dialog.getByLabel('UF', { exact: true }).selectOption('MS');
        await dialog.getByRole('button', { name: 'Incluir aluno', exact: true }).click();
        await expect(memberList.getByText(s.name)).toBeVisible({ timeout: 180_000 });
      }
      for (const s of STUDENTS) await expect(memberList.getByText(s.name)).toBeVisible();
      await expect(page.getByText('(sem histórico ainda)')).toHaveCount(3);
      const { data: fichas } = await admin.from('account_players').select('full_name, relation, birth_year').eq('user_id', teacher.id).order('full_name');
      expect(fichas).toEqual(STUDENTS.map((s) => ({ full_name: s.name, relation: 'student', birth_year: s.year })));
      await shot(page, '03-turma-a');
    });

    // 4. Particulares: aluno já cadastrado, enxadrista do cadastro e confirmação de remoção.
    await test.step('Particulares: inclusão e confirmação de remoção', async () => {
      await page.goto(`/grupos/${groupIds[PARTICULARES]}`);
      const dialog = page.getByRole('dialog', { name: 'Incluir aluno' });
      const memberList = page.getByRole('list', { name: 'Alunos do grupo' });
      const add = page.getByRole('button', { name: 'Incluir aluno', exact: true });
      await add.click();
      await dialog.getByLabel('Nome completo *').fill(STUDENTS[0].name);
      await dialog.getByRole('button', { name: /Da sua conta/ }).click();
      await expect(dialog.getByLabel('ID CBX')).toBeHidden();
      await dialog.getByRole('button', { name: 'Incluir aluno', exact: true }).click();
      await expect(memberList.getByText(STUDENTS[0].name)).toBeVisible({ timeout: 180_000 });

      await add.click();
      await dialog.getByLabel('Nome completo *').fill(REGISTRY_PLAYER);
      await dialog.getByRole('button', { name: new RegExp(REGISTRY_PLAYER) }).click();
      await expect(dialog.getByLabel('Ano de nascimento')).toHaveValue('2015');
      await dialog.getByRole('button', { name: 'Incluir aluno', exact: true }).click();
      const profileLink = memberList.getByRole('link', { name: `Ver perfil de ${REGISTRY_PLAYER}` });
      await expect(profileLink).toBeVisible({ timeout: 180_000 });
      await expect(profileLink).toHaveText(/Ver perfil/);
      await expect(profileLink).toHaveAttribute('href', /\/jogadores\//);

      const row = page.getByRole('list', { name: 'Alunos do grupo' }).getByRole('listitem').filter({ hasText: STUDENTS[0].name });
      await expect(row.getByRole('button', { name: /anotação/i })).toHaveCount(0);
      const remove = row.getByRole('button', { name: `Remover ${STUDENTS[0].name} do grupo` });
      const confirm = page.getByRole('dialog', { name: 'Remover aluno do grupo?' });
      const memberEndpoint = `**/api/groups/${groupIds[PARTICULARES]}/members`;
      let removeRequests = 0;
      await page.route(memberEndpoint, async (route) => {
        if (route.request().method() !== 'DELETE') return route.continue();
        removeRequests++;
        await route.fulfill({ status: 500, json: { error: 'Não foi possível remover.' } });
      });
      await remove.click();
      await expect(confirm.getByText(STUDENTS[0].name, { exact: true })).toBeVisible();
      await confirm.getByRole('button', { name: 'Cancelar' }).click();
      await expect(confirm).toBeHidden();
      await expect(remove).toBeFocused();
      expect(removeRequests).toBe(0);
      await remove.click();
      await confirm.getByRole('button', { name: 'Remover do grupo' }).click();
      await expect(confirm.getByRole('alert')).toHaveText('Não foi possível remover.');
      expect(removeRequests).toBe(1);
      await confirm.getByRole('button', { name: 'Cancelar' }).click();
      await page.unroute(memberEndpoint);
      await expect(row).toBeVisible();
      await expect(profileLink).toBeVisible();
      await shot(page, '04-particulares');
    });

    // 5. Meus alunos: lista, busca, filtro, editar, incluir e tirar de grupo.
    await test.step('Meus alunos', async () => {
      await page.goto('/grupos');
      await page.getByRole('link', { name: /Meus alunos/ }).click();
      await page.waitForURL('**/grupos/alunos');
      const status = page.getByRole('status');
      await expect(status).toHaveText('4 alunos', { timeout: 180_000 });
      const card = (name: string) => page.getByRole('listitem', { name, exact: true });
      await expect(card(STUDENTS[0].name).getByRole('link', { name: TURMA_PATH })).toBeVisible();
      await expect(card(STUDENTS[0].name).getByRole('link', { name: PARTICULARES })).toBeVisible();
      await expect(card(REGISTRY_PLAYER).getByRole('link', { name: 'Ver histórico' })).toBeVisible();

      await page.getByLabel('Buscar aluno').fill('bruno');
      await expect(status).toHaveText('1 de 4 alunos');
      await page.getByLabel('Buscar aluno').fill('');
      await page.getByLabel('Filtrar por grupo').selectOption({ label: PARTICULARES });
      await expect(status).toHaveText('2 de 4 alunos');
      await page.getByLabel('Filtrar por grupo').selectOption({ label: 'Todos os alunos' });

      // Editar a ficha do Bruno: cidade e escola.
      await card(STUDENTS[1].name).getByRole('button', { name: `Editar ${STUDENTS[1].name}` }).click();
      await card(STUDENTS[1].name).getByLabel('Cidade').fill('Dourados');
      await card(STUDENTS[1].name).getByLabel('Escola / clube de xadrez').fill(SCHOOL);
      await card(STUDENTS[1].name).getByRole('button', { name: 'Salvar' }).click();
      await expect(card(STUDENTS[1].name).getByText(/Dourados\/MS/)).toBeVisible({ timeout: 180_000 });

      // Caio entra também em Particulares; Ana sai da Turma A.
      await card(STUDENTS[2].name).getByLabel(`Incluir ${STUDENTS[2].name} em um grupo`).selectOption({ label: PARTICULARES });
      await expect(card(STUDENTS[2].name).getByRole('link', { name: PARTICULARES })).toBeVisible({ timeout: 180_000 });
      await card(STUDENTS[0].name).getByRole('button', { name: `Tirar ${STUDENTS[0].name} do grupo ${TURMA_PATH}` }).click();
      await expect(card(STUDENTS[0].name).getByRole('link', { name: TURMA_PATH })).toBeHidden({ timeout: 180_000 });

      const members = await groupMembers(groupIds);
      expect(members[TURMA]).toEqual([STUDENTS[1].name, STUDENTS[2].name].sort());
      expect(members[PARTICULARES]).toEqual([STUDENTS[0].name, STUDENTS[2].name, REGISTRY_PLAYER].sort());
      const { data: bruno } = await admin.from('account_players').select('city, club_or_school').eq('user_id', teacher.id).eq('full_name', STUDENTS[1].name).single();
      expect(bruno).toEqual({ city: 'Dourados', club_or_school: SCHOOL });
      await shot(page, '05-meus-alunos');
    });

    // 6. Torneio de outro organizador: inscrição em lote da Turma A.
    const orgPage = await openAs(browser, organizer.email);
    const other = await createTournament(orgPage, organizer, `Torneio Alunos ${tag}`, true);
    tournamentIds.push(other.id);
    await test.step('inscrição em lote (Turma A)', async () => {
      await page.goto(`/torneios/${other.slug}/inscricao`);
      const batch = page.locator('section', { has: page.getByRole('heading', { name: 'Inscrever alunos' }) });
      await batch.getByRole('button', { name: 'Inscrever alunos' }).click();
      await batch.getByLabel('Grupo').selectOption(TURMA);
      await expect(batch.getByRole('checkbox')).toHaveCount(2);
      await batch.getByRole('button', { name: 'Marcar todos do grupo' }).click();
      for (const s of [STUDENTS[1], STUDENTS[2]]) {
        await expect(batch.getByLabel(`Classificação de ${s.name}`).locator('option:checked')).toHaveText(s.category);
      }
      if (!(await batch.getByLabel('E-mail de contato').inputValue())) await batch.getByLabel('E-mail de contato').fill(teacher.email);
      await batch.getByRole('button', { name: 'Inscrever 2 alunos' }).click();
      for (const s of [STUDENTS[1], STUDENTS[2]]) {
        await expect(batch.locator('li', { hasText: s.name }).getByText('Inscrito', { exact: true })).toBeVisible({ timeout: 180_000 });
      }
      await shot(page, '06-lote-resultado');
      await batch.getByRole('button', { name: 'Inscrever mais alunos' }).click();
      await batch.getByLabel('Grupo').selectOption('');
      for (const s of [STUDENTS[1], STUDENTS[2]]) {
        await expect(batch.locator('li', { hasText: s.name }).getByText('Já inscrito')).toBeVisible({ timeout: 180_000 });
      }
      await expect(batch.locator('li', { hasText: STUDENTS[0].name }).getByRole('checkbox')).toBeEnabled();

      // O formulário individual esconde quem já tem inscrição; a API recusa repetir.
      await page.reload();
      const chooser = page.getByRole('radiogroup', { name: 'Enxadrista' });
      await expect(chooser.getByRole('radio', { name: STUDENTS[0].name, exact: true })).toBeVisible();
      for (const s of [STUDENTS[1], STUDENTS[2]]) await expect(chooser.getByRole('radio', { name: s.name, exact: true })).toHaveCount(0);
      await expect(page.getByText(`Já no torneio: ${STUDENTS[1].name}, ${STUDENTS[2].name}.`)).toBeVisible();
      await expect(page.getByLabel('Nome completo *')).toHaveValue(STUDENTS[0].name);
      await shot(page, '06b-formulario-sem-inscritos');
      const { data: brunoFicha } = await admin.from('account_players').select('id').eq('user_id', teacher.id).eq('full_name', STUDENTS[1].name).single();
      const repeat = () => page.request.post('/api/registrations', {
        data: { tournament_id: other.id, full_name: STUDENTS[1].name, account_player_id: brunoFicha!.id, federation: 'BRA', email: teacher.email },
      });
      const again = await repeat();
      expect(again.status()).toBe(409);
      expect((await again.json()).error).toBe(`${STUDENTS[1].name} já tem inscrição neste torneio.`);

      const { data: regs } = await admin.from('tournament_registrations')
        .select('full_name, status, account_player_id, category_id').eq('tournament_id', other.id).order('full_name');
      expect(regs?.map((r) => [r.full_name, r.status, !!r.account_player_id, !!r.category_id])).toEqual([
        [STUDENTS[1].name, 'pending', true, true], [STUDENTS[2].name, 'pending', true, true],
      ]);

      // O organizador aprova as duas.
      await orgPage.goto(`/admin/torneios/${other.slug}/inscricoes`);
      for (let i = 0; i < 2; i++) {
        const approve = orgPage.getByRole('button', { name: 'Aprovar', exact: true }).first();
        await expect(approve).toBeEnabled({ timeout: 300_000 }); // espera a checagem do plano do organizador
        await approve.click();
        await expect(orgPage.getByRole('button', { name: 'Aprovar', exact: true })).toHaveCount(1 - i, { timeout: 180_000 });
      }
      await expect.poll(async () => (await admin.from('tournament_players').select('id', { count: 'exact', head: true }).eq('tournament_id', other.id)).count, { timeout: 180_000 }).toBe(2);
      const { data: linked } = await admin.from('account_players').select('full_name, player_id').eq('user_id', teacher.id).in('full_name', [STUDENTS[1].name, STUDENTS[2].name]);
      expect(linked?.every((f) => !!f.player_id)).toBe(true);
      const { data: links } = await admin.from('user_player_links').select('id').eq('user_id', teacher.id);
      expect(links ?? []).toHaveLength(0);
      const afterApproval = await repeat();
      expect(afterApproval.status()).toBe(409);
      expect((await afterApproval.json()).error).toBe(`${STUDENTS[1].name} já participa deste torneio.`);
      const { count: regCount } = await admin.from('tournament_registrations').select('id', { count: 'exact', head: true }).eq('tournament_id', other.id);
      expect(regCount, 'nenhuma inscrição repetida').toBe(2);
    });

    // 7. Torneio do próprio professor: "Dos meus alunos".
    await test.step('"Dos meus alunos" no torneio do professor', async () => {
      const own = await createTournament(page, teacher, `Torneio do Professor ${tag}`, false);
      tournamentIds.push(own.id);
      await page.goto(`/admin/torneios/${own.slug}/inscricoes`);
      await expect(page.getByRole('button', { name: 'Dos meus alunos' })).toBeEnabled({ timeout: 300_000 });
      await page.getByRole('button', { name: 'Dos meus alunos' }).click();
      const modal = page.getByRole('dialog');
      await expect(modal.getByRole('checkbox')).toHaveCount(4, { timeout: 180_000 });
      await modal.getByRole('button', { name: 'Marcar todos' }).click();
      await modal.getByRole('button', { name: 'Incluir 4 alunos' }).click();
      await expect(modal.getByText('Incluído', { exact: true })).toHaveCount(4, { timeout: 120_000 });
      await shot(page, '07-dos-meus-alunos');
      await modal.getByRole('button', { name: 'Concluir' }).click();
      const { data: players } = await admin.from('tournament_players').select('players(full_name)').eq('tournament_id', own.id);
      expect(players?.map((p) => (p.players as unknown as { full_name: string }).full_name).sort())
        .toEqual([...STUDENTS.map((s) => s.name), REGISTRY_PLAYER].sort());
    });

    // 8. Remover: Caio sai da conta (participação continua); Davi sai de todos os grupos.
    await test.step('remover alunos', async () => {
      await page.goto('/grupos/alunos');
      const status = page.getByRole('status');
      await expect(status).toHaveText('4 alunos', { timeout: 180_000 });
      await page.getByRole('button', { name: `Remover ${STUDENTS[2].name}` }).click();
      await expect(status).toHaveText('3 alunos', { timeout: 180_000 });
      await page.getByRole('button', { name: `Remover ${REGISTRY_PLAYER}` }).click();
      await expect(status).toHaveText('2 alunos', { timeout: 180_000 });
      await shot(page, '08-depois-de-remover');

      const { data: fichas } = await admin.from('account_players').select('full_name').eq('user_id', teacher.id).order('full_name');
      expect(fichas?.map((f) => f.full_name)).toEqual([STUDENTS[0].name, STUDENTS[1].name]);
      const members = await groupMembers(groupIds);
      expect(members[TURMA]).toEqual([STUDENTS[1].name]);
      expect(members[PARTICULARES]).toEqual([STUDENTS[0].name]);
      const { count } = await admin.from('tournament_players').select('id', { count: 'exact', head: true }).eq('tournament_id', other.id);
      expect(count, 'a participação do Caio continua no torneio').toBe(2);
    });

    // 8. Excluir a escola: a turma continua, solta.
    await test.step('excluir escola', async () => {
      await page.goto(`/grupos/${groupIds[SCHOOL]}`);
      await page.getByRole('button', { name: 'Excluir escola' }).click();
      const confirm = page.getByRole('dialog', { name: 'Excluir esta escola?' });
      await expect(confirm.getByText(SCHOOL, { exact: true })).toBeVisible();
      await confirm.getByRole('button', { name: 'Excluir escola' }).click();
      await page.waitForURL(/\/grupos$/, { timeout: 180_000 });
      const { data: turma } = await admin.from('player_groups').select('parent_id').eq('id', groupIds[TURMA]).single();
      expect(turma?.parent_id).toBeNull();
      await expect(page.getByRole('link', { name: new RegExp(`${TURMA}.*Turma`) })).toBeVisible({ timeout: 180_000 });
    });
  } finally {
    if (!process.env.SIM_MANTER) {
      for (const id of tournamentIds) await admin.from('tournaments').delete().eq('id', id);
      await admin.from('player_groups').delete().eq('owner_id', teacher.id);
      await admin.from('account_players').delete().eq('user_id', teacher.id);
      await admin.from('players').delete().like('full_name', `${P} %`);
      await admin.auth.admin.deleteUser(teacher.id);
      await admin.auth.admin.deleteUser(organizer.id);
      console.log('dados de teste apagados');
    }
  }

  async function groupMembers(ids: Record<string, string>) {
    const out: Record<string, string[]> = {};
    for (const [name, id] of Object.entries(ids)) {
      const { data } = await admin.from('player_group_members')
        .select('account_players(full_name), players(full_name)').eq('group_id', id);
      out[name] = (data ?? []).map((m) => {
        const row = m as unknown as { account_players: { full_name: string } | null; players: { full_name: string } | null };
        return row.account_players?.full_name ?? row.players?.full_name ?? '?';
      }).sort();
    }
    return out;
  }
});

/** Cria um torneio nativo gratuito, não listado, com Sub-9 e Sub-11; com `open`, abre as inscrições. */
async function createTournament(page: Page, owner: { id: string; name: string }, name: string, open: boolean) {
  const admin = adminClient();
  await page.goto('/admin/torneios/novo');
  const age = page.locator('[data-tour="pergunta-idade"]');
  await age.getByRole('button', { name: 'Sim', exact: true }).click();
  for (const c of ['Sub-9', 'Sub-11']) await age.getByRole('button', { name: c, exact: true }).click();
  await page.getByLabel('Nome do torneio *').fill(name);
  await page.getByLabel('Número de rodadas *').fill('5');
  await page.getByLabel('Cidade', { exact: true }).fill('Campo Grande');
  await page.getByLabel('Estado', { exact: true }).selectOption('MS');
  await page.getByLabel('Organizador', { exact: true }).fill(owner.name);
  await page.getByLabel('Ritmo de jogo *').selectOption('G/15+10');
  await page.getByLabel('Data de início', { exact: true }).fill(START_DATE);
  await page.locator('[data-tour="pergunta-gratuita"]').getByRole('button', { name: 'Sim', exact: true }).click();
  const listed = page.getByRole('checkbox', { name: /Torneio público/ });
  if (await listed.isChecked()) await listed.uncheck();
  await page.getByRole('button', { name: 'Criar torneio' }).click();
  await page.waitForURL(/\/admin\/torneios\/[^/]+\/emparceiramento/, { waitUntil: 'commit', timeout: 480_000 });
  await page.getByRole('dialog').getByRole('button', { name: /Entendi|Fechar/ }).first().click();
  const { data: t } = await admin.from('tournaments').select('id, slug').eq('created_by', owner.id).eq('name', name).single();
  if (open) {
    const status = async () => (await admin.from('tournaments').select('status').eq('id', t!.id).single()).data!.status as string;
    await page.goto(`/admin/torneios/${t!.slug}`);
    for (const [from, click, to] of [['draft', 'Publicar', 'published'], ['published', 'Abrir inscrições', 'registration']] as const) {
      if (await status() !== from) continue;
      await page.getByRole('button', { name: click, exact: true }).click();
      await expect.poll(status, { timeout: 180_000 }).toBe(to);
    }
  }
  console.log(`torneio: /torneios/${t!.slug}`);
  return t as { id: string; slug: string };
}

async function createAccount(role: string) {
  const name = `${role} ${P}`;
  const email = `xbr.e2e.prof.${tag}.${randomUUID().slice(0, 6)}@gmail.com`;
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
