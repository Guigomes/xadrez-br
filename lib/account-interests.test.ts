import { describe, expect, it } from 'vitest';
import { ACCOUNT_INTERESTS, getAccountAreaGuide, getAccountAreas, getAccountLoginDestination, getHeaderAreaShortcuts, getWelcomeDestination, hasAccountInterest, playerAreaLinks, showAccountTeacherSettings, type AccountInterest } from './account-interests';

const seen = '2026-12-14T12:00:00Z';
const profile = { welcome_seen_at: seen, is_teacher: false };
const areaUrls = (account: Parameters<typeof playerAreaLinks>[1]) => playerAreaLinks('/', account).map(({ href }) => href);

describe('preferências da conta', () => {
  it.each([
    ['organizer', ['/admin']],
    ['player', ['/minha-area/jogadores']],
    ['arbiter', ['/admin/arbitro']],
    ['teacher', ['/grupos']],
  ] satisfies [AccountInterest, string[]][])('mostra só os atalhos escolhidos: %s', (interest, expected) => {
    expect(areaUrls({ ...profile, account_interests: [interest] })).toEqual(expected);
  });

  it('aceita todos os interesses e mantém professor ativo no destino de grupos', () => {
    const all = { ...profile, is_teacher: true, account_interests: ACCOUNT_INTERESTS.map(({ id }) => id) };
    expect(areaUrls(all)).toEqual(['/minha-area', '/admin', '/minha-area/jogadores', '/admin/arbitro', '/grupos']);
  });

  it('mostra no cabeçalho os atalhos de torneios, arbitragem e ensino quando escolhidos', () => {
    const paths = (account: Parameters<typeof getHeaderAreaShortcuts>[0]) => getHeaderAreaShortcuts(account).map(({ href }) => href);
    expect(paths({ ...profile, account_interests: ['organizer', 'player', 'arbiter', 'teacher'] })).toEqual(['/admin', '/admin/arbitro', '/grupos']);
    expect(paths({ ...profile, account_interests: ['teacher'] })).toEqual(['/grupos']); // permite abrir a tela de ativação
    expect(paths({ ...profile, account_interests: ['organizer'] })).toEqual(['/admin']);
    expect(paths({ ...profile, is_teacher: true, account_interests: ['player', 'arbiter'] })).toEqual(['/admin/arbitro']);
    expect(paths({ ...profile, is_teacher: true, account_interests: ['player'] })).toEqual([]);
    expect(paths({ ...profile, is_teacher: true, account_interests: null })).toEqual(['/admin', '/grupos']);
    expect(paths(undefined)).toEqual([]);
  });

  it('distingue primeiro acesso, pular e manter a navegação antiga', () => {
    expect(areaUrls({ ...profile, account_interests: null, welcome_seen_at: null })).toEqual([]);
    expect(areaUrls({ ...profile, account_interests: [] })).toEqual([]);
    expect(areaUrls({ ...profile, account_interests: null })).toEqual(['/minha-area', '/admin', '/minha-area/jogadores', '/admin/arbitro']);
    expect(hasAccountInterest(profile, 'organizer')).toBe(true); // código antes da migration
  });

  it('não usa o interesse do professor como ativação e não altera a função ao ocultar o atalho', () => {
    expect(showAccountTeacherSettings({ ...profile, account_interests: ['teacher'] })).toBe(true);
    expect(showAccountTeacherSettings({ ...profile, account_interests: null })).toBe(true);
    expect(showAccountTeacherSettings({ ...profile, account_interests: [] })).toBe(false);
    const teacher = { ...profile, is_teacher: true, account_interests: ['player'] };
    expect(areaUrls(teacher)).not.toContain('/grupos');
    expect(teacher.is_teacher).toBe(true);
  });

  it('só mostra o selo de convites na aba de árbitro quando ela foi escolhida', () => {
    const withArbiter = { ...profile, account_interests: ['arbiter'] };
    expect(playerAreaLinks('/admin/arbitro', withArbiter, 3)).toEqual([
      expect.objectContaining({ href: '/admin/arbitro', badge: 3, active: true }),
    ]);
    expect(playerAreaLinks('/admin/arbitro', { ...profile, account_interests: [] }, 3)).toEqual([]);
  });

  it.each([
    ['organizer', '/admin'],
    ['player', '/minha-area/jogadores'],
    ['arbiter', '/admin/arbitro'],
    ['teacher', '/grupos'],
  ] satisfies [AccountInterest, string][])('encaminha o primeiro acesso com um só interesse (%s)', (interest, href) => {
    expect(getWelcomeDestination([interest])).toBe(href);
    expect(getAccountAreaGuide(href, { ...profile, account_interests: [interest] })?.id).toBe(interest);
  });

  it('encaminha vários interesses ao resumo e não redireciona se pulou', () => {
    expect(getWelcomeDestination(['teacher', 'arbiter'])).toBe('/minha-area');
    expect(getWelcomeDestination([])).toBeUndefined();
    const selected = { ...profile, account_interests: ['teacher', 'arbiter'] };
    expect(getAccountAreas(selected).map(({ id }) => id)).toEqual(['arbiter', 'teacher']);
    expect(areaUrls(selected)).toContain('/minha-area');
  });

  it('não abre a ajuda em subpáginas ou em áreas não escolhidas', () => {
    const selected = { ...profile, account_interests: ['player', 'organizer'] };
    expect(getAccountAreaGuide('/minha-area/jogadores/atividade', selected)).toBeUndefined();
    expect(getAccountAreaGuide('/admin/torneios/novo', selected)).toBeUndefined();
    expect(getAccountAreaGuide('/admin/arbitro', selected)).toBeUndefined();
  });

  it('entra no primeiro acesso sem passar pelo painel e usa os interesses salvos no retorno', () => {
    expect(getAccountLoginDestination({ ...profile, welcome_seen_at: null })).toBe('/');
    expect(getAccountLoginDestination({ ...profile, account_interests: ['organizer', 'teacher'] })).toBe('/minha-area');
    expect(getAccountLoginDestination({ ...profile, account_interests: ['teacher'] })).toBe('/grupos');
    expect(getAccountLoginDestination({ ...profile, account_interests: [] })).toBe('/minha-area');
    expect(getAccountLoginDestination({ ...profile, account_interests: null })).toBe('/admin');
  });

  it('mostra um guia separado só na entrada de Minha área, depois das boas-vindas', () => {
    expect(getAccountAreaGuide('/minha-area', { ...profile, account_interests: ['teacher'] })).toMatchObject({
      id: 'overview', title: 'Por onde você quer começar?',
    });
    expect(getAccountAreaGuide('/minha-area', { ...profile, account_interests: [] })).toMatchObject({
      id: 'overview', title: 'Quer deixar essa área do seu jeito?',
    });
    expect(getAccountAreaGuide('/minha-area', { ...profile, welcome_seen_at: null })).toBeUndefined();
    expect(getAccountAreaGuide('/minha-area/mensagens', profile)).toBeUndefined();
  });
});
