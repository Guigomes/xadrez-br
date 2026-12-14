export const ACCOUNT_INTERESTS = [
  { id: 'organizer', label: 'Quero organizar torneios' },
  { id: 'player', label: 'Quero jogar ou acompanhar torneios' },
  { id: 'arbiter', label: 'Vou arbitrar torneios' },
  { id: 'teacher', label: 'Sou professor de xadrez' },
] as const;

export type AccountInterest = (typeof ACCOUNT_INTERESTS)[number]['id'];

interface InterestProfile {
  account_interests?: readonly string[] | null;
  welcome_seen_at?: string | null;
  is_teacher: boolean | null;
}

/** Preferências só afetam a navegação, nunca a autorização. */
export function hasAccountInterest(profile: InterestProfile | null | undefined, interest: AccountInterest): boolean {
  if (!profile) return false;
  if (profile.account_interests) return profile.account_interests.includes(interest);
  if (profile.account_interests === null && profile.welcome_seen_at === null) return false;
  // Conta anterior à escolha: mantenha a navegação que já conhecia.
  return interest !== 'teacher' || profile.is_teacher === true;
}

/** Contas antigas ainda podem descobrir a ativação de professor como antes. */
export function showAccountTeacherSettings(profile: InterestProfile | null | undefined): boolean {
  return !!profile && (
    hasAccountInterest(profile, 'teacher')
    || (profile.account_interests == null && profile.welcome_seen_at !== null)
  );
}

export function playerAreaLinks(
  pathname: string,
  profile: InterestProfile | null | undefined,
  unread = 0,
  invites = 0,
) {
  const player = hasAccountInterest(profile, 'player');
  const organizer = hasAccountInterest(profile, 'organizer');
  const arbiter = hasAccountInterest(profile, 'arbiter');
  const teacher = hasAccountInterest(profile, 'teacher');

  return [
    { href: '/minha-area', label: 'Minha área', active: pathname === '/minha-area', visible: player },
    { href: '/admin', label: 'Meus torneios', active: pathname === '/admin', visible: organizer },
    { href: '/minha-area/jogadores', label: 'Meus enxadristas', active: pathname.startsWith('/minha-area/jogadores'), visible: player },
    { href: '/minha-area/mensagens', label: 'Mensagens', active: pathname.startsWith('/minha-area/mensagens'), badge: unread, visible: true },
    { href: profile?.is_teacher ? '/grupos' : '/conta#professor', label: 'Área do professor', active: pathname.startsWith('/grupos'), visible: teacher },
    { href: '/admin/arbitro', label: 'Área do árbitro', active: pathname.startsWith('/admin/arbitro'), badge: invites, visible: arbiter },
  ].filter((link) => link.visible);
}
