'use client';

import { useQuery } from '@tanstack/react-query';
import { createClient } from '@/lib/supabase/client';
import { useProfile } from '@/lib/hooks/use-auth';
import type { Database } from '@/types/database.generated';
import type { TournamentStudent } from '@/lib/teacher/batch-registration';

export type StudentInTournament = Database['public']['Functions']['get_my_students_in_tournament']['Returns'][number];

let _client: ReturnType<typeof createClient> | null = null;
function getClient() {
  if (!_client) _client = createClient();
  return _client;
}

/**
 * Alunos do professor logado neste torneio (get_my_students_in_tournament, migration
 * 20261202090000). Só roda para quem ligou "Sou professor". `planRequired` = recurso do
 * plano Professor com a cobrança ligada e sem assinatura/teste.
 */
export function useMyStudentsInTournament(tournamentId: string, { live = false }: { live?: boolean } = {}) {
  const { data: profile } = useProfile();
  const enabled = !!profile?.is_teacher && !!tournamentId;
  const query = useQuery({
    queryKey: ['my-students-in-tournament', profile?.id, tournamentId],
    enabled,
    staleTime: 30_000,
    refetchInterval: live ? 60_000 : false,
    queryFn: async () => {
      const { data, error } = await getClient().rpc('get_my_students_in_tournament', { p_tournament_id: tournamentId });
      if (error) {
        if (error.message.includes('PLAN_REQUIRED')) return { students: [] as StudentInTournament[], planRequired: true };
        throw error;
      }
      return { students: data ?? [], planRequired: false };
    },
  });
  const tpIds = new Set((query.data?.students ?? []).map((s) => s.tp_id));
  return { ...query, isTeacher: !!profile?.is_teacher, tpIds };
}

/**
 * Alunos do professor logado com a situação neste torneio (get_my_students_for_tournament,
 * migration 20261202150000): base da inscrição em lote, como participante e como organizador.
 */
export function useMyStudentsForTournament(tournamentId: string, enabled = true) {
  const { data: profile } = useProfile();
  return useQuery({
    queryKey: ['my-students-for-tournament', profile?.id, tournamentId],
    enabled: enabled && !!profile?.is_teacher && !!tournamentId,
    staleTime: 10_000,
    queryFn: async () => {
      const { data, error } = await getClient().rpc('get_my_students_for_tournament', { p_tournament_id: tournamentId });
      if (error) {
        if (error.message.includes('PLAN_REQUIRED')) return { students: [] as TournamentStudent[], planRequired: true };
        throw error;
      }
      return { students: data ?? [], planRequired: false };
    },
  });
}
