'use client';

import { use, useState } from 'react';
import { useRouter } from '@/i18n/navigation';
import { useQueryClient } from '@tanstack/react-query';
import { useTournament, useUpdateTournament, useDeleteTournament, tournamentKeys } from '@/lib/hooks/use-tournament';
import { TournamentForm } from '@/components/tournament/tournament-form';
import { ClassificationSetup } from '@/components/admin/classification-setup';
import { PageSpinner } from '@/components/ui/spinner';
import { Button } from '@/components/ui/button';
import { createClient } from '@/lib/supabase/client';
import { resolveStartDate } from '@/lib/tournament/display';
import type { TournamentFormValues, TournamentStatus } from '@/types/database';

interface Props {
  params: Promise<{ slug: string }>;
}

export default function EditTournamentPage({ params }: Props) {
  const { slug } = use(params);
  const router = useRouter();
  const qc = useQueryClient();
  const { data: tournament, isLoading } = useTournament(slug);
  const updateTournament = useUpdateTournament(tournament?.id ?? '');
  const deleteTournament = useDeleteTournament(slug);
  const [error, setError] = useState('');
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [statusSaving, setStatusSaving] = useState<TournamentStatus | null>(null);

  // Depois de excluir, o cache do torneio some antes da navegação terminar: sem isto a tela piscava
  // "Torneio não encontrado." e o layout do servidor, relido, caía no 404 do slug apagado.
  const [deleted, setDeleted] = useState(false);

  if (isLoading || deleted) return <PageSpinner />;
  if (!tournament) return <p className="text-red-500">Torneio não encontrado.</p>;

  async function handleSubmit(values: TournamentFormValues) {
    // Não deveria chegar aqui com o torneio travado (o fieldset desabilita os
    // campos e o botão de salvar nem é renderizado), mas o submit também sai
    // de um Enter num input — guarda explícita em vez de confiar no layout.
    if (isLocked) return;
    setError('');
    try {
      // Data vazia = a definir (mantém a data gravada como provisória); preenchida = definida.
      await updateTournament.mutateAsync({ ...values, ...resolveStartDate(values, tournament!) });
      // Volta pra Visão geral (de onde se chega aqui pelo botão "Editar
      // torneio"), não pro painel geral — Editar deixou de ser aba.
      router.push(`/admin/torneios/${slug}`);
    } catch (err: any) {
      setError(err.message ?? 'Erro ao salvar.');
    }
  }

  async function handleDelete() {
    try {
      const deletedName = tournament?.name ?? '';
      await deleteTournament.mutateAsync();
      setDeleted(true);
      // replace (a página do torneio apagado não pode ficar no "voltar") e sem router.refresh():
      // o refresh relia a rota atual, ainda a do slug excluído, e o layout respondia 404. A
      // página /admin é dinâmica e já busca a lista atualizada ao ser aberta.
      router.replace(`/admin?excluido=${encodeURIComponent(deletedName)}`);
    } catch (err: any) {
      setError(err.message ?? 'Erro ao excluir.');
      setConfirmDelete(false);
    }
  }

  async function handleStatusChange(newStatus: TournamentStatus) {
    setError('');
    setStatusSaving(newStatus);
    try {
      const supabase = createClient();
      const { error: updErr } = await supabase
        .from('tournaments').update({ status: newStatus }).eq('id', tournament!.id);
      if (updErr) throw updErr;
      await qc.invalidateQueries({ queryKey: tournamentKeys.detail(slug) });
      // O badge/abas do cabeçalho (AdminTournamentChrome/Tabs) vêm de props
      // de Server Component, lidas uma vez no layout — invalidar o React
      // Query não alcança isso. Sem o refresh, o cabeçalho só refletiria
      // "cancelado" depois de um F5 manual.
      router.refresh();
    } catch (err: any) {
      setError(err.message ?? 'Erro ao atualizar a situação.');
    } finally {
      setStatusSaving(null);
    }
  }

  const isCancelled = tournament.status === 'cancelled';
  // A configuração do torneio congela quando ele começa: mudar nº de rodadas,
  // ritmo, desempate ou classificação com rodada já pareada deixaria o que já
  // aconteceu inconsistente com a regra vigente. `cancelled` NÃO trava — dá
  // pra reativar, e aí o torneio volta a ser editável.
  const isLocked = tournament.status === 'ongoing' || tournament.status === 'finished';

  return (
    <div className="max-w-2xl">
      {error && (
        <p className="mb-4 rounded-lg bg-red-50 dark:bg-red-950/30 px-4 py-3 text-sm text-red-600 dark:text-red-400">
          {error}
        </p>
      )}

      {isLocked && (
        <div className="mb-4 rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 dark:border-amber-900 dark:bg-amber-950/30">
          <p className="text-sm font-medium text-amber-800 dark:text-amber-300">
            {tournament.status === 'ongoing'
              ? 'Torneio em andamento — dados não editáveis.'
              : 'Torneio encerrado — dados não editáveis.'}
          </p>
          <p className="mt-1 text-xs text-amber-700 dark:text-amber-400">
            A configuração fica congelada a partir do início do torneio. Resultados, participantes e
            rodadas continuam sendo gerenciados nas abas próprias.
          </p>
        </div>
      )}

      <TournamentForm
        defaultValues={tournament as any}
        onSubmit={handleSubmit}
        loading={updateTournament.isPending}
        submitLabel="Salvar alterações"
        formId="tournament-edit-form"
        readOnly={isLocked}
        teamMode={tournament.format === 'team'}
      />

      {/* Só Classificação aqui — Emparceiramento tem aba própria
          (app/admin/torneios/[slug]/emparceiramento), pra não duplicar a seção. */}
      {/* Duplas são sempre Absoluto: sem classificação separada para configurar. */}
      {tournament.format !== 'team' && (
      <div className="mt-8 pt-8 border-t border-gray-200 dark:border-gray-800">
        {/* Mesmo fieldset do TournamentForm: o ClassificationSetup persiste por
            vários caminhos (chips que já excluem, "Salvar classificações",
            mapeamento em CustomMapping) — desabilitar tudo de uma vez evita
            passar `disabled` por dezenas de controles e por cada um que for
            adicionado depois. */}
        <fieldset disabled={isLocked} className="min-w-0">
          <ClassificationSetup
            tournamentId={tournament.id}
            mode={tournament.mode}
            defaultRounds={tournament.rounds_count}
            currentMode={tournament.pairing_mode}
            currentSplit={tournament.pairing_split ?? null}
            initialDimensions={tournament.classification_dimensions ?? []}
            initialHasAbsolute={tournament.has_absolute_classification ?? true}
            showPairing={false}
          />
        </fieldset>
      </div>
      )}

      {/* Salvar fica depois de Classificação — o form em si (TournamentForm,
          formId acima) não muda, só onde o botão aparece: `form="tournament-
          edit-form"` submete de fora, via atributo HTML5. */}
      {!isLocked && (
        <div className="mt-8 pt-8 border-t border-gray-200 dark:border-gray-800">
          <Button type="submit" form="tournament-edit-form" loading={updateTournament.isPending} size="lg" className="w-full sm:w-auto">
            Salvar alterações
          </Button>
        </div>
      )}

      {/* Danger zone — cancelar e excluir juntos: as duas ações incomuns,
          fora do fluxo normal de status. */}
      <div className="mt-8 rounded-lg border border-red-200 dark:border-red-900/60 p-4">
        <p className="text-sm font-semibold text-red-700 dark:text-red-400 mb-1">Zona de perigo</p>

        {!isCancelled && (
          <div className="mb-4 pb-4 border-b border-red-100 dark:border-red-900/40">
            <p className="text-xs text-gray-500 dark:text-gray-400 mb-3">
              Cancelar interrompe o torneio sem apagar nada — dá pra reativar depois.
            </p>
            <button
              onClick={() => handleStatusChange('cancelled')}
              disabled={!!statusSaving}
              className="rounded-lg border border-red-300 dark:border-red-800 px-3 py-1.5 text-xs font-semibold text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/30 disabled:opacity-50"
            >
              {statusSaving === 'cancelled' && <Spinner />} Cancelar torneio
            </button>
          </div>
        )}

        <p className="text-xs text-gray-500 dark:text-gray-400 mb-3">
          Excluir o torneio remove permanentemente todos os participantes, rodadas e resultados.
        </p>
        {confirmDelete ? (
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-sm font-medium text-red-700 dark:text-red-400">Tem certeza? Esta ação não pode ser desfeita.</span>
            <button
              onClick={handleDelete}
              disabled={deleteTournament.isPending}
              className="rounded-lg bg-red-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-red-700 disabled:opacity-50"
            >
              {deleteTournament.isPending ? 'Excluindo...' : 'Confirmar exclusão'}
            </button>
            <button
              onClick={() => setConfirmDelete(false)}
              className="rounded-lg border border-gray-200 dark:border-gray-700 px-3 py-1.5 text-xs font-medium text-gray-600 dark:text-gray-400 hover:bg-gray-50 dark:hover:bg-gray-800"
            >
              Cancelar
            </button>
          </div>
        ) : (
          <button
            onClick={() => setConfirmDelete(true)}
            className="rounded-lg border border-red-300 dark:border-red-800 px-3 py-1.5 text-xs font-semibold text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/30"
          >
            Excluir torneio
          </button>
        )}
      </div>
    </div>
  );
}

function Spinner() {
  return (
    <svg className="h-3 w-3 animate-spin" viewBox="0 0 24 24" fill="none">
      <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
      <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z" />
    </svg>
  );
}
