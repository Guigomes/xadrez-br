'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { createClient } from '@/lib/supabase/client';
import type { TournamentRegistration } from '@/types/database';

/**
 * Colunas que o painel de inscrições do organizador usa. Lista explícita de
 * propósito: com `select('*')`, CPF/CNPJ e os dados de cobrança da Asaas de
 * cada inscrito (muitos menores) chegavam ao navegador do organizador sem
 * aparecer em tela nenhuma. Coluna nova só entra aqui se a tela precisar.
 */
// Uma string literal só (sem concatenação): o cliente Supabase tipa o retorno a partir dela.
const ORGANIZER_REGISTRATION_SELECT = 'id, tournament_id, status, created_at, full_name, birth_year, sex, city, state, federation, club_or_school, fide_id, cbx_id, rating_std, email, phone, pairing_group_id, payment_status, payment_receipt_path, is_waitlisted, rejected_reason, pairing_groups(name), category:tournament_categories(id, name)';

export type RegistrationRow = Pick<TournamentRegistration,
  | 'id' | 'tournament_id' | 'status' | 'created_at' | 'full_name' | 'birth_year' | 'sex' | 'city'
  | 'state' | 'federation' | 'club_or_school' | 'fide_id' | 'cbx_id' | 'rating_std' | 'email'
  | 'phone' | 'pairing_group_id' | 'payment_status' | 'payment_receipt_path' | 'is_waitlisted'
  | 'rejected_reason'> & {
  pairing_groups: { name: string } | null;
  /** Classificação declarada no formulário (034) — comparada com a derivada no admin. */
  category: { id: string; name: string } | null;
};

/** Próxima rodada de entrada por grupo (F8): maior rodada não-rascunho + 1. */
export function useNextRoundByGroup(tournamentId: string) {
  return useQuery({
    queryKey: ['next-round-by-group', tournamentId],
    enabled: !!tournamentId,
    queryFn: async (): Promise<Map<string, number>> => {
      const supabase = createClient();
      const { data, error } = await supabase
        .from('rounds').select('pairing_group_id, round_number')
        .eq('tournament_id', tournamentId).neq('status', 'draft');
      if (error) throw error;
      const map = new Map<string, number>();
      for (const r of data ?? []) {
        // pairing_group_id é nullable no banco (torneio importado não usa
        // grupo) — sem grupo não tem "próxima rodada DESSE grupo" pra calcular.
        if (!r.pairing_group_id) continue;
        const cur = map.get(r.pairing_group_id) ?? 0;
        if (r.round_number > cur) map.set(r.pairing_group_id, r.round_number);
      }
      for (const [k, v] of map) map.set(k, v + 1);
      return map;
    },
  });
}

export function useRegistrations(tournamentId: string) {
  return useQuery({
    queryKey: ['registrations', tournamentId],
    enabled: !!tournamentId,
    queryFn: async (): Promise<RegistrationRow[]> => {
      const supabase = createClient();
      const { data, error } = await supabase
        .from('tournament_registrations')
        .select(ORGANIZER_REGISTRATION_SELECT)
        .eq('tournament_id', tournamentId)
        .order('created_at', { ascending: false });
      if (error) throw error;
      return (data ?? []) as RegistrationRow[];
    },
  });
}

/**
 * Aprova uma inscrição via RPC approve_registration (migration 020):
 * encontra/cria o player global, cria o tournament_player no grupo (com
 * entrada tardia + byes se o torneio já começou) e marca como aprovada —
 * tudo numa transação, com auditoria.
 */
export function useApproveRegistration(tournamentId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({ registration }: { registration: RegistrationRow; userId: string }) => {
      const supabase = createClient();
      const { error } = await supabase.rpc('approve_registration', {
        p_registration_id: registration.id,
      });
      if (error) throw new Error(`Erro ao aprovar inscrição: ${error.message}`);

      // Consulta automática do rating CBX assim que o enxadrista entra no
      // torneio — pedido do usuário: tira o botão manual da lista de
      // participantes (players/page.tsx), a consulta acontece sozinha aqui
      // e no cadastro manual. approve_registration (RPC, migration 020) cria
      // ou reaproveita o player pelo cbx_id (mesma chave de dedupe de
      // useCreatePlayer), por isso buscamos o id dele de novo aqui. Melhor
      // esforço: falha na CBX não desfaz a aprovação, que já aconteceu.
      if (registration.cbx_id) {
        try {
          const { data: player } = await supabase
            .from('players').select('id').eq('cbx_id', registration.cbx_id).maybeSingle();
          if (player) await fetch(`/api/admin/players/${player.id}/cbx-rating`, { method: 'POST' });
        } catch {
          // não bloqueia a aprovação
        }
      }
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['registrations', tournamentId] });
      queryClient.invalidateQueries({ queryKey: ['tournament-players', tournamentId] });
      queryClient.invalidateQueries({ queryKey: ['organizer-subscription', tournamentId] });
    },
  });
}

/**
 * Rejeita via API route (não update direto do client): inscrição paga
 * online (migration 078) precisa de estorno na Asaas antes, e isso exige
 * ASAAS_API_KEY — que só existe no servidor (app/api/admin/registrations/
 * [id]/reject/route.ts).
 */
export function useRejectRegistration(tournamentId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({ registrationId, reason }: { registrationId: string; reason: string }) => {
      const res = await fetch(`/api/admin/registrations/${registrationId}/reject`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ reason }),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(body.error ?? 'Erro ao rejeitar inscrição.');
      return body;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['registrations', tournamentId] });
    },
  });
}

/** Abre o comprovante de pagamento numa nova aba via signed URL (bucket privado). */
export async function openReceipt(path: string) {
  const supabase = createClient();
  const { data, error } = await supabase.storage
    .from('payment-receipts')
    .createSignedUrl(path, 60);
  if (error || !data?.signedUrl) {
    throw new Error('Não foi possível abrir o comprovante.');
  }
  window.open(data.signedUrl, '_blank', 'noopener');
}
