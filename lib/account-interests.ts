export const ACCOUNT_INTERESTS = [
  {
    id: 'organizer', label: 'Quero organizar torneios', title: 'Meus torneios', href: '/admin',
    guide: 'Vai organizar um torneio? Comece em “Novo torneio”. Se já criou um ou ajuda na organização, abra o torneio pra acompanhar as inscrições e as rodadas.',
    metrics: [{ key: 'tournaments', label: 'Torneios' }, { key: 'ongoing', label: 'Em andamento' }],
  },
  {
    id: 'player', label: 'Quero jogar ou acompanhar torneios', title: 'Meus enxadristas', href: '/minha-area/jogadores',
    guide: 'Vai jogar ou inscrever alguém sob sua responsabilidade? Cadastre os enxadristas aqui. Na próxima inscrição, é só escolher quem vai jogar.',
    metrics: [{ key: 'players', label: 'Enxadristas cadastrados' }, { key: 'tournaments', label: 'Torneios disputados' }],
  },
  {
    id: 'arbiter', label: 'Vou arbitrar torneios', title: 'Área do árbitro', href: '/admin/arbitro',
    guide: 'Vai arbitrar um torneio? Peça pra organização te convidar pelo nome ou pelo e-mail da sua conta. Assim que aceitar, é só abrir o torneio pra ver suas mesas.',
    metrics: [{ key: 'pending', label: 'Convites pendentes' }, { key: 'invitations', label: 'Convites recebidos' }, { key: 'tournaments', label: 'Torneios arbitrados' }],
  },
  {
    id: 'teacher', label: 'Sou professor de xadrez', title: 'Área do professor', href: '/grupos',
    guide: 'Cadastre seus alunos e reúna suas turmas. Assim, na hora de inscrever alguém pelo Gambito, os dados já estão à mão. Com o ID CBX na ficha, você também acompanha os resultados dos torneios homologados pela CBX que aparecem aqui, inclusive os realizados fora do Gambito.',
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
  title: 'Por onde você quer começar?',
  guide: 'Aqui estão as áreas que você escolheu. Toque na que quiser abrir primeiro. Se mudar de ideia, dá pra ajustar tudo em Preferências.',
};

const emptyOverviewGuide: AccountAreaGuideContent = {
  id: 'overview',
  title: 'Quer deixar essa área do seu jeito?',
  guide: 'Em Preferências, escolha o que você quer fazer no Gambito. Os atalhos dessas áreas vão ficar aqui, à mão quando você precisar.',
};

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

/**
 * Atalhos do menu da conta: torneios, arbitragem e ensino. Arbitragem só entra quando a
 * conta marcou o interesse; contas antigas (sem escolha) mantêm o menu que já conheciam.
 */
export function getHeaderAreaShortcuts(profile: InterestProfile | null | undefined) {
  return getAccountAreas(profile).filter(({ id }) =>
    id === 'organizer' || id === 'teacher' || (id === 'arbiter' && !!profile?.account_interests?.includes('arbiter')));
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
  if (pathname === '/minha-area') return getAccountAreas(profile).length ? overviewGuide : emptyOverviewGuide;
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
