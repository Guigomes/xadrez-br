export const ACCOUNT_INTERESTS = [
  {
    id: 'organizer', label: 'Quero organizar torneios', title: 'Meus torneios', href: '/admin',
    guide: 'Crie seus torneios, acompanhe as inscrições e gerencie emparceiramentos e resultados. Os torneios que você coorganiza também aparecem aqui.',
    metrics: [{ key: 'tournaments', label: 'Torneios' }, { key: 'ongoing', label: 'Em andamento' }],
  },
  {
    id: 'player', label: 'Quero jogar ou acompanhar torneios', title: 'Meus enxadristas', href: '/minha-area/jogadores',
    guide: 'Cadastre você e as pessoas que acompanha. Na hora de se inscrever, é só escolher um dos enxadristas. Em Partidas e inscrições, você acompanha torneios, resultados e presença.',
    metrics: [{ key: 'players', label: 'Enxadristas cadastrados' }, { key: 'tournaments', label: 'Torneios disputados' }],
  },
  {
    id: 'arbiter', label: 'Vou arbitrar torneios', title: 'Área do árbitro', href: '/admin/arbitro',
    guide: 'Peça ao organizador que convide você pelo nome ou e-mail da conta. Depois de aceitar, abra o torneio por aqui para acompanhar mesas e lançar resultados.',
    metrics: [{ key: 'pending', label: 'Convites pendentes' }, { key: 'invitations', label: 'Convites recebidos' }, { key: 'tournaments', label: 'Torneios arbitrados' }],
  },
  {
    id: 'teacher', label: 'Sou professor de xadrez', title: 'Área do professor', href: '/grupos',
    guide: 'Organize seus alunos em turmas, escolas ou grupos de particulares. Depois de ativar a área, você pode cadastrar alunos e acompanhar seus torneios e partidas.',
    metrics: [{ key: 'classes', label: 'Turmas' }, { key: 'students', label: 'Alunos cadastrados' }],
  },
] as const;

export type AccountInterest = (typeof ACCOUNT_INTERESTS)[number]['id'];
export type AccountArea = (typeof ACCOUNT_INTERESTS)[number];
export type AccountAreaGuideId = AccountInterest | 'overview';
export interface AccountAreaGuideContent {
  id: AccountAreaGuideId;
  title: string;
  guide: string;
}

const overviewGuide: AccountAreaGuideContent = {
  id: 'overview',
  title: 'Conheça Minha área',
  guide: 'Cada cartão resume uma das áreas que você escolheu e leva à página completa. Você pode mudar suas escolhas em Preferências. Para ler seus recados, toque no envelope ao lado do botão de tema.',
};

export const PLAYER_ACTIVITY_HREF = '/minha-area/jogadores/atividade';
export const ACCOUNT_INBOX_HREF = '/minha-area/mensagens';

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

export function getAccountAreas(profile: InterestProfile | null | undefined): readonly AccountArea[] {
  return ACCOUNT_INTERESTS.filter(({ id }) => hasAccountInterest(profile, id));
}

export function getHeaderAreaShortcuts(profile: InterestProfile | null | undefined) {
  return getAccountAreas(profile).filter(({ id }) => id === 'organizer' || id === 'teacher');
}

export function getWelcomeDestination(interests: readonly string[]): string | undefined {
  const areas = ACCOUNT_INTERESTS.filter(({ id }) => interests.includes(id));
  return areas.length > 1 ? '/minha-area' : areas[0]?.href;
}

/** Primeiro acesso abre as boas-vindas sem carregar uma área específica. */
export function getAccountLoginDestination(profile: Pick<InterestProfile, 'account_interests' | 'welcome_seen_at'> | null): string {
  if (!profile || profile.welcome_seen_at === null) return '/';
  if (!profile.account_interests) return '/admin'; // contas anteriores à escolha de interesses
  return getWelcomeDestination(profile.account_interests) ?? '/minha-area';
}

export function getAccountAreaGuide(pathname: string, profile: InterestProfile): AccountAreaGuideContent | undefined {
  if (profile.welcome_seen_at === null) return undefined;
  if (pathname === '/minha-area') return overviewGuide;
  return ACCOUNT_INTERESTS.find((area) => area.href === pathname && profile.account_interests?.includes(area.id));
}

export function playerAreaLinks(
  pathname: string,
  profile: InterestProfile | null | undefined,
  invites = 0,
) {
  const areas = getAccountAreas(profile);

  return [
    ...(areas.length > 1 ? [{ href: '/minha-area', label: 'Minha área', active: pathname === '/minha-area', badge: 0 }] : []),
    ...areas.map((area) => ({
      href: area.href,
      label: area.title,
      active: pathname === area.href || (area.id !== 'organizer' && pathname.startsWith(`${area.href}/`)),
      badge: area.id === 'arbiter' ? invites : 0,
    })),
  ];
}
