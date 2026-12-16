'use client';

import { useEffect, useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { usePathname, useRouter } from '@/i18n/navigation';
import { createClient } from '@/lib/supabase/client';
import { getWelcomeDestination, type AccountAreaGuideId, type AccountInterest } from '@/lib/account-interests';
import { isLocallyFollowed, toggleLocalFollow, getLocalFollowedPlayerIds } from '@/lib/utils/local-follows';
import type { User } from '@supabase/supabase-js';
import type { UserProfile } from '@/types/database';

let _client: ReturnType<typeof createClient> | null = null;
function getClient() {
  if (!_client) _client = createClient();
  return _client;
}

/** Sessão mínima lida no servidor e passada pro primeiro paint (ver app/layout.tsx). */
export type InitialUser = { id: string; email: string | null } | null;

export function useUser() {
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    getClient().auth.getUser().then(({ data }) => {
      setUser(data.user);
      setLoading(false);
    });

    const { data: { subscription } } = getClient().auth.onAuthStateChange((_event, session) => {
      setUser(session?.user ?? null);
    });

    return () => subscription.unsubscribe();
  }, []);

  return { user, loading };
}

export function useProfile() {
  const { user } = useUser();
  return useQuery({
    queryKey: ['profile', user?.id],
    queryFn: async (): Promise<UserProfile | null> => {
      if (!user) return null;
      const { data, error } = await getClient()
        .from('user_profiles')
        .select('*')
        .eq('id', user.id)
        .single();
      if (error) throw error;
      return data;
    },
    enabled: !!user,
    staleTime: 300_000,
  });
}

export function useSignIn() {
  return useMutation({
    mutationFn: async ({ email, password }: { email: string; password: string }) => {
      const { data, error } = await getClient().auth.signInWithPassword({ email, password });
      if (error) throw error;
      return data;
    },
  });
}

/**
 * Login padrão do produto — signInWithOAuth já redireciona o navegador
 * sozinho (data.url), então esta mutation nunca resolve de verdade num login
 * bem-sucedido. Primeiro login de uma conta Google nova É o cadastro: sem
 * trava de beta aqui, ao contrário do e-mail/senha (lib/auth/beta.ts) —
 * decisão consciente do usuário, Google abre o cadastro pra qualquer conta.
 * `redirectTo` aponta pro route handler que troca o `code` por sessão.
 */
export function useSignInWithGoogle(locale: string) {
  return useMutation({
    mutationFn: async (next?: string) => {
      const callbackUrl = new URL('/auth/callback', window.location.origin);
      if (next) callbackUrl.searchParams.set('next', next);
      callbackUrl.searchParams.set('locale', locale);
      const { data, error } = await getClient().auth.signInWithOAuth({
        provider: 'google',
        options: { redirectTo: callbackUrl.toString() },
      });
      if (error) throw error;
      return data;
    },
  });
}

/**
 * Login com Google pelo botão do próprio Google (Google Identity Services): o
 * navegador recebe um ID token e entrega ao Supabase, sem a tela de "continuar
 * para xxxx.supabase.co" do fluxo OAuth por redirecionamento. `nonce` é o valor
 * CRU — o GIS recebeu o hash SHA-256 dele, e o Supabase confere os dois.
 * Como no OAuth, o primeiro login cria a conta (handle_new_user).
 */
export function useSignInWithGoogleIdToken() {
  return useMutation({
    mutationFn: async ({ token, nonce }: { token: string; nonce: string }) => {
      const { data, error } = await getClient().auth.signInWithIdToken({ provider: 'google', token, nonce });
      if (error) throw error;
      return data;
    },
  });
}

export function useSignUp() {
  return useMutation({
    mutationFn: async ({ email, password, fullName }: {
      email: string; password: string; fullName: string;
    }) => {
      const { data, error } = await getClient().auth.signUp({
        email,
        password,
        options: {
          // Organizar e arbitrar valem para toda conta (o trigger handle_new_user
          // grava as duas como true); só o nome vai no metadata.
          data: { full_name: fullName },
        },
      });
      if (error) throw error;
      return data;
    },
  });
}

/** Liga/desliga o preenchimento automático da inscrição com os dados do
 * perfil (is_participant). Organizar e arbitrar não são mais escolha da conta
 * (migration 20261116120000): a RPC grava as duas como true de qualquer jeito. */
export function useUpdateMyAutofill() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (isParticipant: boolean) => {
      const { error } = await getClient().rpc('set_my_capabilities', {
        p_is_organizer: true, p_is_arbiter: true, p_is_participant: isParticipant,
      });
      if (error) throw error;
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ['profile'] }),
  });
}

/** Dados usados para pré-preencher uma inscrição futura (só faz sentido com is_participant). */
export function useUpdateMyParticipantData() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (data: {
      birthYear: number | null; city: string; state: string; clubOrSchool: string;
      federation: string; fideId: string; cbxId: string; phone: string;
    }) => {
      const { data: { user } } = await getClient().auth.getUser();
      if (!user) throw new Error('Não autenticado.');
      const { error } = await getClient().from('user_profiles').update({
        birth_year: data.birthYear,
        city: data.city.trim() || null,
        state: data.state || null,
        club_or_school: data.clubOrSchool.trim() || null,
        federation: (data.federation || 'BRA').toUpperCase(),
        fide_id: data.fideId || null,
        cbx_id: data.cbxId || null,
        phone: data.phone.trim() || null,
      }).eq('id', user.id);
      if (error) throw error;
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ['profile'] }),
  });
}

/** Nome e contato de suporte da conta, independentes das fichas e inscrições. */
export function useUpdateMyAccount() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ fullName, supportPhone }: { fullName: string; supportPhone?: string | null }) => {
      const { data: { user } } = await getClient().auth.getUser();
      if (!user) throw new Error('Não autenticado.');
      const patch = {
        full_name: fullName.trim(),
        ...(supportPhone !== undefined ? { support_phone: supportPhone } : {}),
      };
      const { error } = await getClient().from('user_profiles').update(patch).eq('id', user.id).select('id').single();
      if (error) throw error;
      return { userId: user.id, patch };
    },
    onSuccess: async ({ userId, patch }) => {
      const queryKey = ['profile', userId];
      await qc.cancelQueries({ queryKey });
      qc.setQueryData<UserProfile>(queryKey, (old) => old ? { ...old, ...patch } : old);
    },
  });
}

export function useUpdateAccountInterests() {
  const qc = useQueryClient();
  const router = useRouter();
  const pathname = usePathname();
  return useMutation({
    mutationFn: async ({ profile, interests, supportPhone }: {
      profile: UserProfile; interests: AccountInterest[]; supportPhone?: string;
      navigateFromWelcome?: (destination: string) => void;
    }) => {
      const { data, error } = await getClient()
        .from('user_profiles')
        .update({
          account_interests: interests,
          ...(profile.welcome_seen_at === null ? { welcome_seen_at: new Date().toISOString() } : {}),
          ...(supportPhone !== undefined ? { support_phone: supportPhone } : {}),
        })
        .eq('id', profile.id)
        .select('account_interests, welcome_seen_at')
        .single();
      if (error) throw error;
      return supportPhone === undefined ? data : { ...data, support_phone: supportPhone };
    },
    onSuccess: async (data, { profile, navigateFromWelcome }) => {
      const queryKey = ['profile', profile.id];
      await qc.cancelQueries({ queryKey });
      const destination = getWelcomeDestination(data.account_interests ?? []);
      const shouldNavigate = navigateFromWelcome && destination && pathname !== destination;
      // Começa a transição antes de atualizar o perfil e fechar as boas-vindas.
      if (shouldNavigate) navigateFromWelcome(destination);
      qc.setQueryData<UserProfile>(queryKey, (old) => old ? { ...old, ...data } : old);
      if (!shouldNavigate) router.refresh();
    },
  });
}

export function useDismissAccountAreaGuide() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ area, userId }: { area: AccountAreaGuideId; userId: string }) => {
      const { data, error } = await getClient().rpc('dismiss_my_area_guide', { p_area: area });
      if (error) throw error;
      return { dismissedAreaGuides: data, userId };
    },
    onSuccess: async ({ dismissedAreaGuides, userId }) => {
      const queryKey = ['profile', userId];
      await qc.cancelQueries({ queryKey });
      qc.setQueryData<UserProfile>(queryKey, (old) => old ? { ...old, dismissed_area_guides: dismissedAreaGuides } : old);
    },
  });
}

export function useSignOut() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async () => {
      const { error } = await getClient().auth.signOut();
      if (error) throw error;
    },
    onSuccess: () => {
      qc.clear();
    },
  });
}

/**
 * Enxadristas acompanhados automaticamente pela conta: as fichas de "Meus enxadristas"
 * já ligadas ao cadastro global e os vínculos verificados. Mesma regra dos avisos de
 * partida (`getTrackedUserIds` em lib/push.ts), sem precisar clicar em Seguir.
 */
export function useAccountPlayerIds() {
  const { user, loading } = useUser();
  const enabled = !loading && !!user && !user.is_anonymous;
  return useQuery({
    queryKey: ['account-player-ids', user?.id],
    enabled,
    staleTime: 60_000,
    queryFn: async () => {
      const client = getClient();
      const [accountPlayers, links] = await Promise.all([
        client.from('account_players').select('player_id').eq('user_id', user!.id).not('player_id', 'is', null),
        client.from('user_player_links').select('player_id').eq('user_id', user!.id).eq('status', 'verified'),
      ]);
      return new Set<string>([
        ...(accountPlayers.data ?? []).map((row) => row.player_id as string),
        ...(links.data ?? []).map((row) => row.player_id as string),
      ]);
    },
  });
}

/**
 * Quantos enxadristas (fichas, sem alunos) a conta tem em Meus enxadristas. O menu
 * principal só mostra o atalho quando há ao menos um. A RLS limita às fichas da conta.
 */
export const ACCOUNT_PLAYER_COUNT_KEY = 'account-player-count';
export function useAccountPlayerCount() {
  const { user, loading } = useUser();
  return useQuery({
    queryKey: [ACCOUNT_PLAYER_COUNT_KEY, user?.id],
    enabled: !loading && !!user && !user.is_anonymous,
    staleTime: 60_000,
    queryFn: async () => {
      const { count, error } = await getClient()
        .from('account_players').select('id', { count: 'exact', head: true })
        .eq('user_id', user!.id).neq('relation', 'student');
      if (error) throw error;
      return count ?? 0;
    },
  });
}

export function useFollowedInTournament(tournamentId: string) {
  const { user, loading } = useUser();
  const qc = useQueryClient();
  const { data: accountPlayerIds, isLoading: loadingAccountPlayers } = useAccountPlayerIds();
  const accountKey = accountPlayerIds ? [...accountPlayerIds].sort().join(',') : '';

  useEffect(() => {
    if (user) return;
    const handler = () =>
      qc.invalidateQueries({ queryKey: ['followed-in-tournament', 'local', tournamentId] });
    window.addEventListener('xbr:follows:changed', handler);
    return () => window.removeEventListener('xbr:follows:changed', handler);
  }, [user, tournamentId, qc]);

  return useQuery({
    queryKey: ['followed-in-tournament', user?.id ?? 'local', tournamentId, accountKey],
    enabled: !loading && !!tournamentId && !(user && loadingAccountPlayers),
    staleTime: 30_000,
    queryFn: async () => {
      let playerIds: Set<string>;

      if (user) {
        const { data: follows } = await getClient()
          .from('player_follows')
          .select('player_id')
          .eq('user_id', user.id)
          .eq('tournament_id', tournamentId);
        playerIds = new Set<string>([
          ...(follows ?? []).map((f) => f.player_id),
          ...(accountPlayerIds ?? []),
        ]);
      } else {
        playerIds = getLocalFollowedPlayerIds(tournamentId);
      }

      if (!playerIds.size) return { playerIds, tpIds: new Set<string>() };

      const { data: tps } = await getClient()
        .from('tournament_players')
        .select('id')
        .eq('tournament_id', tournamentId)
        .in('player_id', [...playerIds]);

      const tpIds = new Set<string>((tps ?? []).map((tp) => tp.id));
      return { playerIds, tpIds };
    },
  });
}

export function usePlayerFollow(playerId: string, tournamentId?: string) {
  const { user } = useUser();
  const qc = useQueryClient();

  const [localFollowing, setLocalFollowing] = useState(false);
  useEffect(() => {
    setLocalFollowing(isLocallyFollowed(playerId, tournamentId ?? null));
  }, [playerId, tournamentId]);

  const { data: dbFollowing } = useQuery({
    queryKey: ['follow', user?.id, playerId, tournamentId],
    queryFn: async () => {
      if (!user) return false;
      const query = getClient()
        .from('player_follows')
        .select('id')
        .eq('user_id', user.id)
        .eq('player_id', playerId);
      if (tournamentId) query.eq('tournament_id', tournamentId);
      else query.is('tournament_id', null);
      const { data } = await query.single();
      return !!data;
    },
    enabled: !!user,
  });

  const isFollowing = user ? (dbFollowing ?? false) : localFollowing;

  const toggleFollow = useMutation({
    mutationFn: async () => {
      if (!user) {
        const next = toggleLocalFollow(playerId, tournamentId ?? null);
        setLocalFollowing(next);
        return;
      }
      if (isFollowing) {
        const query = getClient()
          .from('player_follows')
          .delete()
          .eq('user_id', user.id)
          .eq('player_id', playerId);
        if (tournamentId) query.eq('tournament_id', tournamentId);
        else query.is('tournament_id', null);
        const { error } = await query;
        if (error) throw error;
      } else {
        const { error } = await getClient()
          .from('player_follows')
          .insert({ user_id: user.id, player_id: playerId, tournament_id: tournamentId ?? null });
        if (error) throw error;
      }
    },
    onSuccess: () => {
      if (user) {
        qc.invalidateQueries({ queryKey: ['follow', user?.id, playerId, tournamentId] });
        // A aba "Meus favoritos" e os destaques do torneio leem a lista de seguidos.
        qc.invalidateQueries({ queryKey: ['followed-in-tournament', user.id] });
      }
    },
  });

  // Enxadrista da conta: acompanhado sempre, o botão de seguir não se aplica.
  const { data: accountPlayerIds } = useAccountPlayerIds();
  const isAccountPlayer = !!user && !!playerId && !!accountPlayerIds?.has(playerId);

  return { isFollowing, toggleFollow, user, isAccountPlayer };
}
