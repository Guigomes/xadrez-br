'use client';

import { use, useState } from 'react';
import { useTournament, useTournamentPlayers, useAssignPlayerGroup, useSetPlayerCheckin, useCheckinEnabled } from '@/lib/hooks/use-tournament';
import { useGroups, useCreateDefaultGroup } from '@/lib/hooks/use-native-rounds';
import { useCategories } from '@/lib/hooks/use-classifications';
import { PageSpinner } from '@/components/ui/spinner';
import { Input } from '@/components/ui/input';
import { Button } from '@/components/ui/button';
import { PlayerFormModal, type EditingPlayer } from '@/components/admin/player-form-modal';
import { ExternalIdLinks } from '@/components/player/external-id-links';
import { useOrganizerSubscription, useUpgradeTournamentPremium } from '@/lib/hooks/use-organizer-subscription';
import { OrganizerSubscriptionNotice } from '@/components/admin/organizer-subscription-notice';
import { formatScore, compareGroupNames, tournamentRating } from '@/lib/utils/chess';
import { normalizeSearchText } from '@/lib/utils/text';
import { TeamsManager } from '@/components/teams/teams-manager';
import { useTournamentRounds } from '@/lib/hooks/use-tournament';

interface Props {
  params: Promise<{ slug: string }>;
}

export default function AdminPlayersPage({ params }: Props) {
  const { slug } = use(params);
  const { data: tournament, isLoading } = useTournament(slug);
  const { data: tPlayers, isLoading: loadingPlayers } = useTournamentPlayers(tournament?.id ?? '');
  const organizerSubscription = useOrganizerSubscription(slug, tournament?.mode === 'native' ? tournament.id : '');
  const upgradePremium = useUpgradeTournamentPremium(tournament?.mode === 'native' ? tournament.id : '');
  const assignGroup = useAssignPlayerGroup(tournament?.id ?? '');
  const { data: categories } = useCategories(tournament?.id ?? '');
  const isNative = tournament?.mode === 'native';
  const { data: groups, isLoading: loadingGroups } = useGroups(isNative ? tournament!.id : '');
  const createGroup = useCreateDefaultGroup(tournament?.id ?? '');
  const setCheckin = useSetPlayerCheckin(tournament?.id ?? '');
  // Interruptor global: com o check-in desligado no sistema, selo e contagem somem.
  const checkinOn = useCheckinEnabled().data === true;
  const isTeam = isNative && tournament?.format === 'team';
  const { data: rounds } = useTournamentRounds(isTeam ? tournament!.id : '');

  const [error, setError] = useState('');
  const [search, setSearch] = useState('');

  // Modal de cadastro/edição — null = fechado. editing !== null = modo edição
  // (aberto a partir de "✏️ Editar" numa linha). O cadastro novo mora na
  // aba Inscrições.
  const [editing, setEditing] = useState<EditingPlayer | null>(null);

  if (isLoading) return <PageSpinner />;
  if (!tournament) return <p>Torneio não encontrado.</p>;

  const showScore = tournament.status === 'ongoing' || tournament.status === 'finished';

  function startEdit(tpId: string, categoryId: string | null, player: any) {
    setEditing({
      tpId,
      playerId: player.id,
      categoryId: categoryId ?? '',
      values: {
        full_name: player.full_name,
        birth_year: player.birth_year ?? undefined,
        sex: player.sex ?? undefined,
        state: player.state ?? undefined,
        cbx_id: player.cbx_id ?? undefined,
        fide_id: player.fide_id ?? undefined,
        federation: player.federation ?? undefined,
      },
    });
  }

  async function handleAssignGroup(tpId: string, gId: string) {
    setError('');
    try {
      await assignGroup.mutateAsync({ tpId, groupId: gId });
    } catch (err: any) {
      setError(err.message);
    }
  }

  // Classificação (célula da partição) é derivada de birth_year/rating_std/sex.
  // Cadastro manual já deriva ao adicionar — mas import por URL não passa por
  // esse fluxo e chess-results não traz esses campos, então continua sem
  // classificação até alguém corrigir aqui. Melhor avisar do que fingir que
  // já classificou.
  const classificationDims = tournament.classification_dimensions ?? [];
  const hasClassifications = classificationDims.length > 0;
  const ratingOf = (p: any) => tournamentRating(tournament, p);
  function missingClassificationFields(player: any): string[] {
    const missing: string[] = [];
    if (classificationDims.includes('age') && player?.birth_year == null) missing.push('ano de nascimento');
    if (classificationDims.includes('rating') && player?.rating_std == null) missing.push('rating');
    if (classificationDims.includes('sex') && player?.sex == null) missing.push('sexo');
    return missing;
  }
  const unclassified = hasClassifications
    ? (tPlayers ?? []).filter((tp) => !(tp as any).category)
    : [];

  // Índice global estável pra numeração de fallback (initial_ranking ausente)
  // não reiniciar dentro de cada grupo.
  const indexOf = new Map<string, number>();
  (tPlayers ?? []).forEach((tp, i) => indexOf.set(tp.id, i));

  // Busca por nome, cidade/UF, clube, CBX ou FIDE — sem acento e sem diferenciar
  // maiúsculas, igual à lista pública de participantes.
  const norm = (v: unknown) => normalizeSearchText(String(v ?? ''));
  const query = norm(search.trim());
  const visiblePlayers = query
    ? (tPlayers ?? []).filter((tp) => {
        const pl = (tp as any).player;
        return norm([pl?.full_name, pl?.city, pl?.state, pl?.club_or_school, pl?.cbx_id, pl?.fide_id].join(' ')).includes(query);
      })
    : (tPlayers ?? []);

  // Participantes divididos por grupo de emparceiramento (mesmo padrão da
  // página pública). Sem grupo nenhum (importado ou nativo não configurado),
  // cai na lista chapada.
  const sortedGroups = [...(groups ?? [])].sort((a, b) => compareGroupNames(a.name, b.name));
  const groupSections = isNative && sortedGroups.length > 0
    ? [
        ...sortedGroups.map((g) => ({
          key: g.id,
          title: g.name,
          rows: visiblePlayers.filter((tp) => (tp as any).pairing_group_id === g.id),
        })),
        {
          key: '__none__',
          title: 'Sem grupo',
          rows: visiblePlayers.filter((tp) => !(tp as any).pairing_group_id),
        },
      ].filter((s) => s.key !== '__none__' || s.rows.length > 0)
    : [];
  // Uma seção só = o cabeçalho dela ("Absoluto (N)", o grupo que todo torneio
  // nativo ganha na criação) apenas repete o "Participantes (N)" logo acima.
  // A partir de duas seções o agrupamento passa a informar algo.
  const useGroupSections = groupSections.length > 1;

  function renderRow(tp: any, i: number) {
    const tpAny = tp as any;
    const missingGroup = isNative && !tpAny.pairing_group_id && (groups?.length ?? 0) > 0;
    const missingFields = hasClassifications && !tpAny.category ? missingClassificationFields(tpAny.player) : [];
    return (
      <div key={tp.id} className="flex items-center gap-3 px-4 py-3">
        <span className="text-xs text-gray-400 w-5 text-center">{tp.initial_ranking ?? i + 1}</span>
        <div className="flex-1 min-w-0">
          {/* Nome inteiro, quebrando linha quando precisar: nunca truncar nomes. */}
          <p className="break-words text-sm font-medium text-gray-900 dark:text-gray-100">
            {tpAny.player?.full_name}
          </p>
          <p className="text-xs text-gray-400">
            {tpAny.player?.city ?? tpAny.player?.state ?? ''}
            {ratingOf(tpAny.player) ? ` · ${ratingOf(tpAny.player)}` : ''}
            {(tpAny.player?.cbx_id || tpAny.player?.fide_id) && ' · '}
            <ExternalIdLinks cbxId={tpAny.player?.cbx_id} fideId={tpAny.player?.fide_id} />
          </p>
          {missingGroup && (
            <div className="mt-1 flex items-center gap-2">
              <span className="text-xs text-amber-600 dark:text-amber-400">⚠ sem grupo — não será pareado</span>
              <select
                className="rounded-md border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-950 px-1.5 py-0.5 text-xs"
                defaultValue=""
                disabled={assignGroup.isPending}
                onChange={(e) => e.target.value && handleAssignGroup(tp.id, e.target.value)}
              >
                <option value="" disabled>Atribuir grupo…</option>
                {groups!.map((g) => <option key={g.id} value={g.id}>{g.name}</option>)}
              </select>
            </div>
          )}
          {missingFields.length > 0 && (
            <p className="mt-1 text-xs text-amber-600 dark:text-amber-400">
              ⚠ sem classificação — falta {missingFields.join(', ')}
            </p>
          )}
        </div>
        {showScore && (
          <span className="text-sm font-semibold text-brand-600 dark:text-brand-400 tabular-nums shrink-0">
            {formatScore(tp.current_score)}
          </span>
        )}
        {tournament?.checkin_enabled && checkinOn && (
          <button
            type="button"
            disabled={setCheckin.isPending}
            onClick={() => setCheckin.mutate({ id: tp.id, checkedIn: tpAny.checkin_status !== 'checked_in' })}
            className={`shrink-0 rounded-full px-2.5 py-1 text-xs font-semibold ${tpAny.checkin_status === 'checked_in' ? 'bg-green-100 text-green-700 dark:bg-green-950/50 dark:text-green-400' : 'bg-amber-100 text-amber-700 dark:bg-amber-950/50 dark:text-amber-400'}`}
          >
            {tpAny.checkin_status === 'checked_in' ? '✓ Presente' : 'Pendente'}
          </button>
        )}
        {isNative && (
          <Button
            type="button"
            variant="secondary"
            onClick={() => startEdit(tp.id, tpAny.category_id ?? tpAny.category?.id ?? null, tpAny.player)}
            className="shrink-0"
          >
            ✏️ Editar
          </Button>
        )}
      </div>
    );
  }

  return (
    <div className="max-w-4xl">
      {isNative && <OrganizerSubscriptionNotice status={organizerSubscription.data} error={organizerSubscription.error} refresh={() => { void organizerSubscription.refetch(); }}
        onUpgrade={() => upgradePremium.mutate()} upgrading={upgradePremium.isPending} upgradeError={upgradePremium.error?.message} />}
      {error && (
        <p className="mb-4 rounded-lg bg-red-50 dark:bg-red-950/30 px-4 py-3 text-sm text-red-600 dark:text-red-400">{error}</p>
      )}

      {isTeam && (
        <div className="mb-4">
          <TeamsManager
            tournamentId={tournament.id}
            locked={(rounds ?? []).some((r) => r.status !== 'draft')}
            players={(tPlayers ?? []).map((tp: any) => ({ id: tp.id, name: tp.player?.full_name ?? '—' }))}
          />
        </div>
      )}

      {/* Native tournament sem nenhum grupo ainda — precisa existir pelo menos
          um antes de adicionar gente (DB recusa tournament_players sem
          pairing_group_id em torneio nativo). Configure em Classificação e
          Emparceiramento; este atalho só cobre quem pulou essa etapa. */}
      {isNative && !groups?.length && (
        <div className="card p-4 mb-4 flex items-center gap-2">
          <p className="text-sm text-gray-500 dark:text-gray-400">Nenhum grupo de emparceiramento ainda.</p>
          <Button size="sm" variant="secondary" loading={createGroup.isPending}
            onClick={() => createGroup.mutate('Absoluto')}>
            Criar grupo &quot;Absoluto&quot;
          </Button>
        </div>
      )}

      {unclassified.length > 0 && (
        <p className="mb-4 rounded-lg bg-amber-50 dark:bg-amber-950/30 px-4 py-3 text-sm text-amber-700 dark:text-amber-400">
          ⚠ {unclassified.length} enxadrista{unclassified.length !== 1 ? 's' : ''} sem classificação —
          falta ano de nascimento{classificationDims.includes('rating') ? ', rating' : ''}
          {classificationDims.includes('sex') ? ' ou sexo' : ''}. Corrija na lista abaixo.
        </p>
      )}

      {/* Player list */}
      <div className="card">
        <div className="p-4 border-b border-gray-100 dark:border-gray-800">
          <p className="font-semibold text-gray-900 dark:text-gray-100">
            Participantes ({tPlayers?.length ?? 0})
            {tournament.checkin_enabled && checkinOn && ` · ${(tPlayers ?? []).filter((tp) => (tp as any).checkin_status === 'checked_in').length} presentes`}
          </p>
          <Input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Buscar por nome, cidade, CBX ou FIDE…"
            aria-label="Buscar participantes"
            className="mt-3"
          />
        </div>
        {loadingPlayers ? (
          <div className="py-8 flex justify-center"><PageSpinner /></div>
        ) : !useGroupSections ? (
          <div className="divide-y divide-gray-100 dark:divide-gray-800/60">
            {visiblePlayers.length === 0 && query && (
              <p className="px-4 py-6 text-center text-sm text-gray-400">Nenhum participante encontrado.</p>
            )}
            {visiblePlayers.map((tp, i) => renderRow(tp, i))}
          </div>
        ) : (
          <div>
            {groupSections.map((section) => (
              <div key={section.key}>
                <div className="px-4 py-2 bg-gray-50 dark:bg-gray-900/40 border-b border-gray-100 dark:border-gray-800/60">
                  <p className="text-xs font-semibold text-gray-500 dark:text-gray-400">
                    {section.title} ({section.rows.length})
                  </p>
                </div>
                {section.rows.length === 0 ? (
                  <p className="px-4 py-3 text-xs text-gray-400">Nenhum participante neste grupo.</p>
                ) : (
                  <div className="divide-y divide-gray-100 dark:divide-gray-800/60">
                    {section.rows.map((tp) => renderRow(tp, indexOf.get(tp.id)!))}
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </div>

      {editing && (
        <PlayerFormModal
          tournamentId={tournament.id}
          isNative={isNative}
          groups={groups}
          categories={categories}
          hasClassifications={hasClassifications}
          tournamentStartYear={tournament.start_date ? new Date(tournament.start_date).getFullYear() : null}
          editing={editing}
          onClose={() => setEditing(null)}
        />
      )}
    </div>
  );
}
