'use client';

import { RelativeTime } from '@/components/ui/relative-time';
import { useState, useTransition } from 'react';
import { Modal } from '@/components/ui/modal';
import { Link, useRouter, usePathname } from '@/i18n/navigation';
import { checkGroupRounds, type RoundsWarning } from '@/lib/pairing/rounds-check';
import { useQueryClient } from '@tanstack/react-query';
import { AdminTournamentTabs } from './admin-tournament-tabs';
import { TournamentLogo } from '@/components/tournament/tournament-logo';
import { Badge } from '@/components/ui/badge';
import { Spinner } from '@/components/ui/spinner';
import { createClient } from '@/lib/supabase/client';
import { tournamentKeys } from '@/lib/hooks/use-tournament';
import { useProfile } from '@/lib/hooks/use-auth';
import { getTournamentStatusColor, getTournamentStatusLabel } from '@/lib/utils/chess';
import { todayInBrazil } from '@/lib/utils/date';
import { TOUR_STEPS } from '@/lib/tour/steps';
import { writeProgress, TOUR_ENABLED } from '@/lib/tour/state';
import type { TournamentMode, TournamentStatus, TablesUpdate } from '@/types/database';
import { BILLING_UI_VISIBLE } from '@/lib/billing/visibility';

interface Props {
  id: string;
  slug: string;
  name: string;
  mode: TournamentMode;
  status: TournamentStatus;
  registrationEndDate: string | null;
  /** false só quando status='draft' e pairing_mode='custom' sem grupo criado ou com classificação sem grupo — ver layout.tsx. */
  pairingReady: boolean;
  /** Torneio Premium (sem limite de participantes; nunca volta ao padrão). */
  isPremium?: boolean;
  /** Inscrições aprovadas — só consultado fora do rascunho (layout.tsx); alimenta o aviso de "Voltar ao rascunho". */
  approvedCount?: number;
  /** Importado: última sincronização das importações ligadas (layout.tsx). */
  lastSync?: { at: string | null; total: number; errors: number } | null;
  /** Organizador (dono, equipe com papel organizador ou admin). Árbitro não muda a fase: a política
   *  tournaments_update_manager (018) recusa, então os botões nem aparecem. */
  canChangePhase?: boolean;
  /** Há classificação separada ou grupos: mostra a aba Emparceiramento (layout.tsx). */
  hasSeparateClassification?: boolean;
  /** Avisos de rodadas que não cabem nos participantes, mostrados ao confirmar "Iniciar torneio" (layout.tsx). */
  roundsWarnings?: RoundsWarning[];
}

/**
 * Transições manuais por status — exceção ao avanço automático por data
 * (registration -> registration_closed, e published/registration/
 * registration_closed -> ongoing, migration 040/043). 'finished' não tem
 * entrada: estado terminal. Cancelar mora na zona de perigo; o painel
 * de fase permite reativar um torneio cancelado como rascunho.
 *
 * `extra`: campos além de `status` que a ação também grava. Usado só pelo
 * par Abrir/Reabrir Inscrições, pra ligar/desligar registration_closes_by_
 * date (migration 045) — sem isso, "Reabrir Inscrições" com o prazo já
 * vencido fechava de novo sozinho na consulta seguinte.
 */
type PhaseAction = { label: string; to: TournamentStatus; primary: boolean; extra?: Record<string, unknown>; confirm?: string };
// O organizador pode despublicar a qualquer momento; o texto do aviso é montado
// em draftWarning() conforme haja inscrições aprovadas ou torneio em andamento.
const BACK_TO_DRAFT: PhaseAction = { label: 'Voltar ao rascunho', to: 'draft', primary: false };
const STATUS_ACTIONS: Partial<Record<TournamentStatus, PhaseAction[]>> = {
  draft: [
    { label: 'Publicar', to: 'published', primary: true },
  ],
  published: [
    { label: 'Abrir inscrições', to: 'registration', primary: true, extra: { registration_closes_by_date: true } },
    BACK_TO_DRAFT,
  ],
  registration: [
    { label: 'Encerrar inscrições', to: 'registration_closed', primary: true, confirm: 'Novas inscrições deixarão de ser aceitas. Você poderá reabri-las antes de iniciar o torneio.' },
    BACK_TO_DRAFT,
  ],
  registration_closed: [
    { label: 'Iniciar torneio', to: 'ongoing', primary: true, confirm: 'O ranking inicial será preparado. A primeira rodada pode ser gerada na aba Rodadas.' },
    { label: 'Reabrir inscrições', to: 'registration', primary: false, extra: { registration_closes_by_date: false } },
    BACK_TO_DRAFT,
  ],
  ongoing: [
    { label: 'Encerrar torneio', to: 'finished', primary: true, confirm: 'A classificação passará a ser final. Não é possível reabrir o torneio por este painel.' },
    BACK_TO_DRAFT,
  ],
  finished: [BACK_TO_DRAFT],
  cancelled: [{ label: 'Reativar torneio', to: 'draft', primary: true, confirm: 'O torneio voltará ao rascunho.' }],
};

const PHASE_DESCRIPTION: Record<TournamentStatus, string> = {
  draft: 'O torneio ainda não foi publicado.',
  published: 'O torneio já foi publicado. As inscrições ainda não estão abertas.',
  registration: 'O torneio está recebendo inscrições.',
  registration_closed: 'As inscrições estão fechadas. Você pode iniciar o torneio ou reabrir as inscrições.',
  ongoing: 'O torneio está em disputa.',
  finished: 'O torneio foi encerrado.',
  cancelled: 'O torneio está cancelado.',
};

/**
 * Cabeçalho + abas do admin do torneio. Ausente no painel focado de
 * resultados do árbitro (rounds/[roundId]/results) — aquela tela é
 * mobile-first e não deve competir com a navegação por abas.
 */
export function AdminTournamentChrome({ id, slug, name, mode, status, registrationEndDate, pairingReady, lastSync, approvedCount = 0, isPremium = false, canChangePhase = true, hasSeparateClassification = true, roundsWarnings = [] }: Props) {
  const pathname = usePathname();
  const router = useRouter();
  const qc = useQueryClient();
  const { data: profile } = useProfile();
  const [statusSaving, setStatusSaving] = useState<TournamentStatus | null>(null);
  const [statusSaved, setStatusSaved] = useState(false);
  const [phaseOpen, setPhaseOpen] = useState(false);
  const [confirmTo, setConfirmTo] = useState<TournamentStatus | null>(null);
  const [error, setError] = useState('');
  const [syncing, setSyncing] = useState(false);
  const [syncResult, setSyncResult] = useState('');
  // O aviso de rodadas vem do servidor quando o painel carrega; o layout não recarrega ao salvar
  // as rodadas em outra aba, então "Iniciar torneio" confere de novo na hora (null = usa o do servidor).
  const [freshRoundsWarnings, setFreshRoundsWarnings] = useState<RoundsWarning[] | null>(null);
  const [checkingRounds, setCheckingRounds] = useState(false);
  const warnings = freshRoundsWarnings ?? roundsWarnings;
  // router.refresh() dentro de startTransition mantém a árvore atual montada
  // enquanto o novo payload RSC carrega, em vez de desmontar/remontar de uma
  // vez (que era o "pulo" dos componentes na troca de situação).
  const [isPending, startTransition] = useTransition();

  if (/\/rodadas\/(?:[^/]+\/)?resultados\/?$/.test(pathname)) return null;

  async function handleStatusChange(newStatus: TournamentStatus, extra?: Record<string, unknown>) {
    setError('');
    setStatusSaved(false);
    setStatusSaving(newStatus);
    try {
      const supabase = createClient();
      // Abrir inscrição com o prazo JÁ vencido desliga o fechamento por data.
      // Sem isto, o clique se desfazia sozinho: a ação gravava
      // registration_closes_by_date=true e a regra automática
      // (next_status_by_date, migration 056) reconhecia o prazo vencido e
      // fechava de volta na consulta seguinte — o organizador via "Abrir
      // Inscrições" não surtir efeito nenhum. A guarda da 056 só protege o
      // DIA DA CRIAÇÃO do torneio, não o dia da ação manual. Um clique de
      // hoje é uma intenção mais recente que uma data que já passou.
      const patch: Record<string, unknown> = { status: newStatus, ...extra };
      if (
        newStatus === 'registration' &&
        patch.registration_closes_by_date === true &&
        registrationEndDate &&
        registrationEndDate < todayInBrazil()
      ) {
        patch.registration_closes_by_date = false;
      }
      const { error: updErr } = await supabase.from('tournaments').update(patch as TablesUpdate<'tournaments'>).eq('id', id);
      if (updErr) throw updErr;

      // Ranking inicial não tem mais botão manual — gera sozinho aqui (clique
      // em "Iniciar Torneio") e também quando o torneio vira 'ongoing' sozinho
      // por data (refresh_tournament_statuses: agendamento a cada 5 min e abertura da página).
      // Rede de segurança pra quem pula os dois: generateRoundDraft (lib/
      // pairing/service.ts) semeia na hora se "Gerar rodada 1" ainda achar o
      // grupo sem seed. Melhor esforço: falha aqui não desfaz a transição de
      // status, que já aconteceu.
      if (newStatus === 'ongoing' && mode === 'native') {
        const { data: groups } = await supabase
          .from('pairing_groups').select('id').eq('tournament_id', id);
        for (const g of groups ?? []) {
          await supabase.rpc('generate_initial_ranking', { p_group_id: g.id }).then(
            ({ error: seedErr }) => { if (seedErr) console.error('[seed automático]', seedErr.message); }
          );
          // A rodada 1 NÃO é gerada aqui: o organizador gera na aba Rodadas, depois de marcar
          // as ausências (bye pedido) — pareada antes, ela já nascia sem considerar quem falta.
        }
        await qc.invalidateQueries({ queryKey: tournamentKeys.players(id) });
        await qc.invalidateQueries({ queryKey: ['group-rounds'] });
      }

      await qc.invalidateQueries({ queryKey: tournamentKeys.detail(slug) });
      // Badge/abas vêm de props de Server Component, lidas uma vez no
      // layout — invalidar o React Query não alcança isso (mesmo motivo de
      // antes, quando este controle morava em edit/page.tsx). O refresh vai
      // dentro da transition pra a troca não piscar/pular.
      startTransition(() => router.refresh());
      closePhase();
      setStatusSaved(true);
      setTimeout(() => setStatusSaved(false), 2500);
    } catch (err: any) {
      setError(err.message ?? 'Erro ao atualizar a situação.');
    } finally {
      setStatusSaving(null);
    }
  }

  async function handleForceSync() {
    setSyncing(true);
    setSyncResult('');
    try {
      const res = await fetch('/api/admin/dev/force-import', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ tournamentId: id }),
      });
      const body = await res.json();
      if (!res.ok) throw new Error(body.error ?? 'Erro ao sincronizar.');
      // Importa na hora, direto do chess-results (mesmo código do robô).
      const failed: { group: string | null; message: string }[] =
        (body.results ?? []).filter((r: { ok: boolean }) => !r.ok);
      setSyncResult(
        `Sincronizado: ${body.total - body.failed} de ${body.total} importação(ões).`
        + (failed.length ? ` Com erro: ${failed.map((f) => `${f.group ?? 'grupo único'} (${f.message})`).join('; ')}.` : '')
        + (body.skippedDisabled ? ` ${body.skippedDisabled} desligada(s) ficaram de fora.` : '')
        + ' Detalhes na aba Importações.',
      );
      router.refresh();
    } catch (err: any) {
      setSyncResult(`Erro: ${err.message ?? 'falha ao sincronizar'}`);
    } finally {
      setSyncing(false);
    }
  }

  function startTour() {
    writeProgress(TOUR_STEPS[0].id);
    router.push('/admin');
  }

  const started = status === 'ongoing' || status === 'finished';
  const draftWarning = started || approvedCount > 0
    ? `${started ? 'O torneio já começou' : `Há ${approvedCount} inscrição(ões) aprovada(s)`}. Voltar ao rascunho tira a página do torneio do ar: os participantes deixarão de vê-la até você publicar de novo.`
    : 'O torneio deixará de estar publicado.';
  const actions = (mode === 'native' && canChangePhase ? STATUS_ACTIONS[status] ?? [] : [])
    .map((action) => action === BACK_TO_DRAFT ? { ...action, confirm: draftWarning } : action);
  const primary = actions.find((action) => action.primary);
  // O painel de fase lista só os outros caminhos; o avanço normal fica sempre
  // no botão abaixo do seletor, em qualquer aba.
  const secondary = actions.filter((action) => !action.primary);
  const confirming = actions.find((action) => action.to === confirmTo);
  const busy = !!statusSaving || isPending;
  const phaseLabel = getTournamentStatusLabel(status);
  async function refreshRoundsWarnings() {
    setCheckingRounds(true);
    try {
      const supabase = createClient();
      const [{ data: t }, { data: groups }, { data: tps }] = await Promise.all([
        supabase.from('tournaments').select('tournament_type, rounds_count, format, team_size').eq('id', id).single(),
        supabase.from('pairing_groups').select('id, name, pairing_system, rounds_count').eq('tournament_id', id),
        supabase.from('tournament_players').select('pairing_group_id, status').eq('tournament_id', id),
      ]);
      if (!t || !groups || !tps) return;
      const active = tps.filter((p) => p.status !== 'withdrawn');
      setFreshRoundsWarnings(checkGroupRounds(
        groups.map((g) => ({
          name: g.name,
          pairing_system: g.pairing_system as 'swiss' | 'round_robin' | null,
          rounds_count: g.rounds_count,
          players: active.filter((p) => p.pairing_group_id === g.id).length,
        })),
        { tournament_type: t.tournament_type, rounds_count: t.rounds_count, format: t.format, team_size: t.team_size },
      ));
    } catch {
      // Sem conferir de novo, fica o aviso do servidor: só avisa, nunca bloqueia.
    } finally {
      setCheckingRounds(false);
    }
  }

  function openPhase(confirm: TournamentStatus | null = null) {
    setConfirmTo(confirm);
    setError('');
    setPhaseOpen(true);
    if (confirm === 'ongoing' && mode === 'native') void refreshRoundsWarnings();
  }

  function closePhase() {
    setPhaseOpen(false);
    setConfirmTo(null);
  }
  function actionButton(action: PhaseAction, inPanel = false, extraClass = '') {
    const blocked = action.to === 'published' && !pairingReady;
    return (
      <button key={action.to} type="button" disabled={busy || blocked || (action.to === 'ongoing' && checkingRounds)}
        title={blocked ? 'Defina o emparceiramento antes de publicar.' : undefined}
        onClick={() => action.confirm && !(inPanel && confirming === action)
          ? openPhase(action.to) : handleStatusChange(action.to, action.extra)}
        className={`inline-flex min-h-11 items-center justify-center gap-2 rounded-lg px-4 py-2 text-sm font-semibold disabled:opacity-50 ${extraClass} ${action.primary || confirming === action
          ? 'bg-brand-600 text-white hover:bg-brand-700'
          : 'text-gray-600 hover:bg-gray-100 dark:text-gray-300 dark:hover:bg-gray-800'}`}>
        {statusSaving === action.to && <Spinner className="h-4 w-4" />}{inPanel && confirming === action && action.to === 'ongoing' && warnings.length > 0 ? 'Iniciar mesmo assim' : action.label}
      </button>
    );
  }

  return (
    <div className="mb-6">
      {/* Nome sozinho na própria linha — dividindo a linha com os botões de
          ação (como antes) ele colapsava pra largura zero em telas estreitas:
          truncate liga overflow:hidden, que pelo spec de flexbox zera o
          min-width automático do item, e os botões (shrink-0) levavam todo o
          espaço. O nome do torneio sumia por completo no mobile. */}
      <div className="flex min-w-0 items-center gap-3">
        <TournamentLogo tournamentId={id} />
        <h1 className="min-w-0 flex-1 text-xl font-bold text-gray-900 dark:text-gray-100 truncate">{name}</h1>
        {/* A página pública redireciona quem gerencia para cá; este atalho liga a visão do
            público por 2 horas (cookie só deste torneio) para conferir como os outros veem. */}
        <a href={`/api/tournaments/${encodeURIComponent(slug)}/visao-publica`}
          className="inline-flex min-h-9 shrink-0 items-center gap-1.5 rounded-lg border border-gray-300 bg-white px-3 text-sm font-medium text-gray-700 hover:bg-gray-50 dark:border-gray-700 dark:bg-gray-900 dark:text-gray-300 dark:hover:bg-gray-800">
          <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" aria-hidden="true">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 12a3 3 0 11-6 0 3 3 0 016 0z" />
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M2.458 12C3.732 7.943 7.523 5 12 5c4.478 0 8.268 2.943 9.542 7-1.274 4.057-5.064 7-9.542 7-4.477 0-8.268-2.943-9.542-7z" />
          </svg>
          <span className="hidden sm:inline">Ver como o público</span>
          <span className="sr-only sm:hidden">Ver como o público</span>
        </a>
      </div>
      <div className={`mt-2 flex flex-wrap items-center justify-between gap-2 transition-opacity ${isPending ? 'opacity-60 cursor-progress' : ''}`}>
        <div className={`flex flex-wrap items-center gap-2 ${primary ? 'w-full sm:w-auto' : ''}`}>
          {secondary.length ? (
            <button type="button" aria-haspopup="dialog" disabled={busy} onClick={() => openPhase()}
              className="inline-flex min-h-11 items-center gap-2 rounded-full border border-brand-300 bg-brand-50 px-3 text-sm font-semibold text-brand-800 hover:bg-brand-100 disabled:opacity-60 dark:border-brand-700 dark:bg-brand-950 dark:text-brand-200">
              Fase: {phaseLabel} <span aria-hidden="true">▾</span>
            </button>
          ) : <Badge className={getTournamentStatusColor(status)}>Fase: {phaseLabel}</Badge>}
          {/* No celular o botão da próxima fase ocupa a linha toda (abaixo do
              seletor); a partir de sm volta ao lado do seletor. */}
          {BILLING_UI_VISIBLE && isPremium && mode === 'native' && <Badge className="bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-200">Premium</Badge>}
          {primary && actionButton(primary, false, 'order-last w-full sm:order-none sm:w-auto')}
          <span role="status" className="text-xs font-medium text-green-700 dark:text-green-400">
            {statusSaved ? '✓ Salvo' : ''}
          </span>
        </div>
        {actions.length > 0 && phaseOpen && (
          <Modal title={confirming ? `${confirming.label}?` : phaseLabel} onClose={closePhase} dismissible={!statusSaving} describedBy="phase-detail">
              <p id="phase-detail" className="mb-4 text-sm text-gray-600 dark:text-gray-300">{confirming?.confirm ?? PHASE_DESCRIPTION[status]}</p>
              {error && <p role="alert" className="mb-3 text-sm text-red-600 dark:text-red-400">{error}</p>}
              {status === 'draft' && !pairingReady && <p className="mb-3 text-sm text-amber-700 dark:text-amber-300">Complete o emparceiramento antes de publicar.</p>}
              {confirming?.to === 'ongoing' && checkingRounds && (
                <p role="status" className="mb-4 text-sm text-gray-600 dark:text-gray-300">Conferindo as rodadas e os participantes…</p>
              )}
              {confirming?.to === 'ongoing' && !checkingRounds && warnings.length > 0 && (
                <div className="area-notice mb-4 space-y-2" role="note">
                  <p className="font-semibold">Vale rever o número de rodadas</p>
                  <ul className="list-disc space-y-1 pl-5">
                    {warnings.map((w) => (
                      <li key={w.group} className={w.level === 'strong' ? 'text-amber-800 dark:text-amber-300' : undefined}>{w.message}</li>
                    ))}
                  </ul>
                  <Link href={hasSeparateClassification ? `/admin/torneios/${slug}/emparceiramento` : `/admin/torneios/${slug}/editar`}
                    onClick={closePhase}
                    className="inline-flex min-h-11 items-center font-semibold text-brand-700 underline dark:text-brand-400">
                    Ajustar rodadas
                  </Link>
                </div>
              )}
              <div className="grid gap-1">
                {(confirming ? [confirming] : secondary).map((action) => actionButton(action, true))}
                {confirming && <button type="button" disabled={busy} onClick={() => setConfirmTo(null)} className="min-h-11 rounded-lg text-sm font-medium">Cancelar</button>}
              </div>
          </Modal>
        )}
        {mode === 'imported' && profile?.role === 'admin' && (
          <details className="relative ml-auto">
            <summary className="flex min-h-11 cursor-pointer list-none items-center rounded-lg border border-gray-200 px-3 py-2 text-sm font-medium text-gray-600 hover:bg-gray-50 dark:border-gray-700 dark:text-gray-400 dark:hover:bg-gray-800">
              Mais ações
            </summary>
            <div className="absolute right-0 top-full z-20 mt-1 w-64 rounded-lg border border-gray-200 bg-white p-2 shadow-lg dark:border-gray-700 dark:bg-gray-900">
              <button
                onClick={handleForceSync}
                disabled={syncing}
                title="Atualiza enxadristas, rodadas e classificação a partir do chess-results."
                className="flex min-h-11 w-full items-center rounded-md px-3 py-2 text-left text-sm text-gray-700 hover:bg-gray-100 disabled:opacity-50 dark:text-gray-300 dark:hover:bg-gray-800"
              >
                {syncing && <Spinner className="mr-2 h-4 w-4" />} Sincronizar dados importados
              </button>
            </div>
          </details>
        )}
        {/* Botão de tour escondido enquanto TOUR_ENABLED = false. */}
        {TOUR_ENABLED && (
          <button
            type="button"
            onClick={startTour}
            title="Dicas de como criar um torneio"
            aria-label="Dicas de como criar um torneio"
            className="shrink-0 rounded-lg border border-gray-200 dark:border-gray-700 p-2 text-gray-500 dark:text-gray-400 hover:bg-gray-50 dark:hover:bg-gray-800 transition-colors"
          >
            ❔
          </button>
        )}
      </div>
      {mode === 'imported' && profile?.role === 'admin' && lastSync && (
        <p className="mt-2 text-xs text-gray-500 dark:text-gray-400">
          {lastSync.at ? (
            <>Última sincronização <RelativeTime iso={lastSync.at} /> ({new Date(lastSync.at).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit', timeZone: 'America/Campo_Grande' })})</>
          ) : 'Ainda não sincronizado'}
          {' · '}{lastSync.total} importação(ões) ligada(s)
          {lastSync.errors > 0 && (
            <span className="text-red-500 dark:text-red-400"> · {lastSync.errors} com erro (ver aba Importações)</span>
          )}
        </p>
      )}
      {syncResult && (
        <p className="mt-2 text-xs text-gray-600 dark:text-gray-400 animate-fade-in">{syncResult}</p>
      )}
      {status === 'draft' && !pairingReady && (
        <p className="mt-2 text-xs text-amber-600 dark:text-amber-400 animate-fade-in">
          Emparceiramento personalizado incompleto — falta criar grupo ou mapear classificação na
          aba{' '}
          <a href={`/admin/torneios/${slug}/emparceiramento`} className="underline">Emparceiramento</a>
          {' '}antes de publicar.
        </p>
      )}
      {error && (
        <p className="mt-2 text-xs text-red-600 dark:text-red-400">{error}</p>
      )}
      <div className="mt-4">
        <AdminTournamentTabs slug={slug} mode={mode} status={status} showPairing={hasSeparateClassification} />
      </div>
    </div>
  );
}
