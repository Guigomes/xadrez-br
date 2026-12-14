import { describe, expect, it } from 'vitest';
import { ACCOUNT_INTERESTS, hasAccountInterest, playerAreaLinks, showAccountTeacherSettings, type AccountInterest } from './account-interests';

const seen = '2026-12-14T12:00:00Z';
const profile = { welcome_seen_at: seen, is_teacher: false };
const messages = '/minha-area/mensagens';
const areaUrls = (account: Parameters<typeof playerAreaLinks>[1]) => playerAreaLinks('/', account).map(({ href }) => href);

describe('preferências da conta', () => {
  it.each([
    ['organizer', ['/admin']],
    ['player', ['/minha-area', '/minha-area/jogadores']],
    ['arbiter', ['/admin/arbitro']],
    ['teacher', ['/conta#professor']],
  ] satisfies [AccountInterest, string[]][])('mostra só os atalhos escolhidos: %s', (interest, expected) => {
    expect(areaUrls({ ...profile, account_interests: [interest] }).sort()).toEqual([...expected, messages].sort());
  });

  it('aceita todos os interesses e mantém professor ativo no destino de grupos', () => {
    const all = { ...profile, is_teacher: true, account_interests: ACCOUNT_INTERESTS.map(({ id }) => id) };
    expect(areaUrls(all)).toEqual(['/minha-area', '/admin', '/minha-area/jogadores', messages, '/grupos', '/admin/arbitro']);
  });

  it('distingue primeiro acesso, pular e manter a navegação antiga', () => {
    expect(areaUrls({ ...profile, account_interests: null, welcome_seen_at: null })).toEqual([messages]);
    expect(areaUrls({ ...profile, account_interests: [] })).toEqual([messages]);
    expect(areaUrls({ ...profile, account_interests: null })).toEqual(['/minha-area', '/admin', '/minha-area/jogadores', messages, '/admin/arbitro']);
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

  it('mantém mensagens e só mostra o selo de convites na aba de árbitro quando ela foi escolhida', () => {
    const withArbiter = { ...profile, account_interests: ['arbiter'] };
    expect(playerAreaLinks('/admin/arbitro', withArbiter, 2, 3)).toEqual([
      expect.objectContaining({ href: messages, badge: 2, active: false }),
      expect.objectContaining({ href: '/admin/arbitro', badge: 3, active: true }),
    ]);
    expect(playerAreaLinks(messages, { ...profile, account_interests: [] }, 2, 3)).toEqual([
      expect.objectContaining({ href: messages, badge: 2, active: true }),
    ]);
  });
});
