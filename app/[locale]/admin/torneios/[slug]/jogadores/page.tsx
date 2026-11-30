'use client';

import { use, useEffect, useId, useState } from 'react';
import { useTournament, useTournamentPlayers, useAddTournamentPlayer, useDeleteTournamentPlayer, useAssignPlayerGroup, useSetPlayerCategory, useRelinkTournamentPlayer, useSetPlayerCheckin, useCheckinEnabled } from '@/lib/hooks/use-tournament';
import { useCreatePlayer, useUpdatePlayer, useSyncCbxRating, findPlayerIdByCbx, useParticipantNameSearch, type ParticipantNameMatch } from '@/lib/hooks/use-player';
import { useGroups, useCreateDefaultGroup } from '@/lib/hooks/use-native-rounds';
import { useCategories } from '@/lib/hooks/use-classifications';
import { deriveCategory, type CategoryCandidate } from '@/lib/utils/classification-match';
import { PageSpinner } from '@/components/ui/spinner';
import { Input } from '@/components/ui/input';
import { Select } from '@/components/ui/select';
import { Button } from '@/components/ui/button';
import { Modal } from '@/components/ui/modal';
import { ExternalIdLinks } from '@/components/player/external-id-links';
import { CbxLookupHint } from '@/components/player/cbx-lookup-hint';
import { useCbxLookup } from '@/lib/hooks/use-cbx-lookup';
import { CBX_ID_PATTERN, isCbxId } from '@/lib/cbx/lookup';
import { useOrganizerSubscription } from '@/lib/hooks/use-organizer-subscription';
import { OrganizerSubscriptionNotice } from '@/components/admin/organizer-subscription-notice';
import { formatScore, BR_STATES, compareGroupNames, tournamentRating } from '@/lib/utils/chess';
import { normalizeSearchText } from '@/lib/utils/text';
import type { PlayerFormValues, PairingGroup, TournamentCategory } from '@/types/database';

interface Props {
  params: Promise<{ slug: string }>;
}

/** Jogador em edição no modal, ou null quando o modal está fechado/em modo de cadastro. */
interface EditingPlayer {
  tpId: string;
  playerId: string;
  categoryId: string;
  values: Partial<PlayerFormValues>;
}

export default function AdminPlayersPage({ params }: Props) {
  const { slug } = use(params);
  const { data: tournament, isLoading } = useTournament(slug);
  const { data: tPlayers, isLoading: loadingPlayers } = useTournamentPlayers(tournament?.id ?? '');
  const organizerSubscription = useOrganizerSubscription(slug, tournament?.mode === 'native' ? tournament.id : '');
  const assignGroup = useAssignPlayerGroup(tournament?.id ?? '');
  const { data: categories } = useCategories(tournament?.id ?? '');
  const isNative = tournament?.mode === 'native';
  const { data: groups, isLoading: loadingGroups } = useGroups(isNative ? tournament!.id : '');
  const createGroup = useCreateDefaultGroup(tournament?.id ?? '');
  const setCheckin = useSetPlayerCheckin(tournament?.id ?? '');
  // Interruptor global: com o check-in desligado no sistema, selo e contagem somem.
  const checkinOn = useCheckinEnabled().data === true;

  const [error, setError] = useState('');
  const [search, setSearch] = useState('');

  // Modal de cadastro/edição — null = fechado. editing !== null = modo edição
  // (aberto a partir de "✏️ Editar" numa linha); showCreateModal cobre o
  // cadastro novo, os dois nunca ficam abertos ao mesmo tempo.
  const [showCreateModal, setShowCreateModal] = useState(false);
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
          {/* line-clamp-2 em vez de truncate: nome comprido de participante
              cortado com "..." na primeira palavra é ilegível — deixar quebrar
              em até duas linhas mostra o nome inteiro nos casos reais. */}
          <p className="text-sm font-medium text-gray-900 dark:text-gray-100 line-clamp-2">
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
      {isNative && <OrganizerSubscriptionNotice status={organizerSubscription.data} error={organizerSubscription.error} refresh={() => { void organizerSubscription.refetch(); }} />}
      {error && (
        <p className="mb-4 rounded-lg bg-red-50 dark:bg-red-950/30 px-4 py-3 text-sm text-red-600 dark:text-red-400">{error}</p>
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

      {/* A maioria dos participantes chega por inscrição pública — o cadastro
          manual é a exceção, não o caminho principal. Fica atrás de um botão
          em vez de um formulário sempre aberto competindo por atenção.
          Torneio importado não tem cadastro manual: o roster vem do
          chess-results via sincronização (botão "Sincronizar" no cabeçalho) —
          mesmo motivo do card de import por link que saiu daqui. */}
      {isNative && (
        <div className="mb-4" data-tour="cadastrar-participante">
          <Button
            type="button"
            disabled={loadingGroups || !groups?.length || !organizerSubscription.data?.canAddPlayer || !!organizerSubscription.error}
            onClick={() => setShowCreateModal(true)}
          >
            + Cadastrar participante
          </Button>
        </div>
      )}

      {unclassified.length > 0 && (
        <p className="mb-4 rounded-lg bg-amber-50 dark:bg-amber-950/30 px-4 py-3 text-sm text-amber-700 dark:text-amber-400">
          ⚠ {unclassified.length} jogador{unclassified.length !== 1 ? 'es' : ''} sem classificação —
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

      {showCreateModal && (
        <PlayerFormModal
          tournamentId={tournament.id}
          isNative={isNative}
          groups={groups}
          categories={categories}
          hasClassifications={hasClassifications}
          tournamentStartYear={tournament.start_date ? new Date(tournament.start_date).getFullYear() : null}
          requireCbxId={tournament.require_cbx_id}
          editing={null}
          onClose={() => setShowCreateModal(false)}
        />
      )}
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

/**
 * Modal de cadastro/edição de participante — mesmo formulário nos dois casos.
 * `editing` null = cadastra jogador novo e já adiciona ao torneio;
 * `editing` preenchido = salvar atualiza jogador/classificação sem trocar o vínculo;
 * excluir exige uma confirmação separada e remove somente a participação.
 */
function PlayerFormModal({
  tournamentId, isNative, groups, categories, hasClassifications, tournamentStartYear, requireCbxId = false, editing, onClose,
}: {
  tournamentId: string;
  isNative: boolean;
  groups: PairingGroup[] | undefined;
  categories: TournamentCategory[] | undefined;
  hasClassifications: boolean;
  tournamentStartYear: number | null;
  requireCbxId?: boolean;
  editing: EditingPlayer | null;
  onClose: () => void;
}) {
  const createPlayer = useCreatePlayer();
  const updatePlayer = useUpdatePlayer(tournamentId);
  const addPlayer = useAddTournamentPlayer(tournamentId);
  const deletePlayer = useDeleteTournamentPlayer(tournamentId);
  const setCategory = useSetPlayerCategory(tournamentId);
  const relinkPlayer = useRelinkTournamentPlayer(tournamentId);
  const syncCbxRating = useSyncCbxRating(tournamentId);

  const [values, setValues] = useState<Partial<PlayerFormValues>>(editing?.values ?? { federation: 'BRA' });
  const [categoryId, setCategoryId] = useState(editing?.categoryId ?? '');
  // Só o cadastro novo sugere classificação sozinho ao digitar idade/sexo —
  // na edição o jogador já tem (ou não) uma classificação salva, e trocar
  // idade não deveria mudar a seleção sem o organizador pedir.
  const [categoryTouched, setCategoryTouched] = useState(!!editing);
  const [error, setError] = useState('');

  const [confirmDelete, setConfirmDelete] = useState(false);

  const [autofilled, setAutofilled] = useState(false);
  const [selectedPlayer, setSelectedPlayer] = useState<ParticipantNameMatch | null>(null);
  const [searchName, setSearchName] = useState('');
  const [debouncedName, setDebouncedName] = useState('');
  const cbxHintId = useId();
  const cbxId = values.cbx_id?.trim() ?? '';
  const hasValidCbxId = isCbxId(cbxId);
  const invalidCbxId = !editing && !!cbxId && !hasValidCbxId;

  function fillPlayer(found: Omit<ParticipantNameMatch, 'id' | 'cbx_id' | 'rating_std'>, id: string, rating: number | null) {
    setAutofilled(true);
    setSearchName('');
    setValues((v) => ({
      ...v,
      cbx_id: id,
      full_name: found.full_name,
      birth_year: found.birth_year ?? undefined,
      sex: found.sex ?? undefined,
      state: found.state ?? undefined,
      city: found.city ?? undefined,
      fide_id: found.fide_id ?? undefined,
      federation: found.federation ?? 'BRA',
    }));
    if (!categoryTouched) {
      setCategoryId(deriveCategoryId({ sex: found.sex, birth_year: found.birth_year, rating_std: rating }) ?? '');
    }
  }

  const cbxLookup = useCbxLookup(cbxId, (found) => fillPlayer(found, cbxId, null), {
    initialId: (editing?.values.cbx_id ?? '').trim(),
    enabled: !selectedPlayer,
    fallbackOnly: !editing,
  });
  const lookupPending = !editing && cbxLookup.state === 'loading';
  const fieldsLocked = requireCbxId && (!hasValidCbxId || lookupPending);
  const cbxMessage = invalidCbxId ? 'Informe um ID CBX com até 9 dígitos.'
    : lookupPending ? 'Buscando jogador…'
    : fieldsLocked ? 'Informe o ID CBX, obrigatório neste torneio, para liberar os outros campos.'
    : requireCbxId && cbxLookup.state === 'not_found' ? 'Jogador não encontrado. Você pode preencher os dados manualmente.'
    : requireCbxId && cbxLookup.state === 'error' ? 'Busca indisponível. Você pode preencher os dados manualmente.'
    : '';
  const nameToSearch = fieldsLocked ? '' : searchName.trim();
  useEffect(() => {
    const timer = setTimeout(() => setDebouncedName(nameToSearch), 250);
    return () => clearTimeout(timer);
  }, [nameToSearch]);
  const { data: nameMatches } = useParticipantNameSearch(
    nameToSearch === debouncedName ? debouncedName : '', requireCbxId ? cbxId : undefined
  );

  function changeCbxId(id: string) {
    if (!editing && id.trim() !== cbxId) {
      setSelectedPlayer(null);
      setSearchName('');
      if (autofilled) {
        setValues({ cbx_id: id, federation: 'BRA' });
        setAutofilled(false);
        if (!categoryTouched) setCategoryId('');
        return;
      }
    }
    setValues((v) => ({ ...v, cbx_id: id }));
  }

  function changeName(fullName: string) {
    if (!editing) setSearchName(fullName);
    // Se era uma sugestão selecionada sem ID obrigatório, voltar a digitar
    // deixa de apontar para aquele cadastro, inclusive pelo ID que ele trouxe.
    if (selectedPlayer) setSelectedPlayer(null);
    setValues((v) => ({ ...v, full_name: fullName,
      ...(selectedPlayer && !requireCbxId ? { cbx_id: undefined, birth_year: undefined, sex: undefined,
        state: undefined, city: undefined, fide_id: undefined, federation: 'BRA' } : {}),
    }));
    if (selectedPlayer && !requireCbxId) {
      setAutofilled(false);
      if (!categoryTouched) setCategoryId('');
    }
  }

  const categoryCandidates: CategoryCandidate[] = (categories ?? []).map((c) => ({
    id: c.id, sortOrder: c.sort_order, sex: c.sex,
    minAge: c.min_age, maxAge: c.max_age, minRating: c.min_rating, maxRating: c.max_rating,
  }));
  function deriveCategoryId(player: { sex: string | null; birth_year: number | null; rating_std: number | null }): string | undefined {
    if (categoryCandidates.length === 0) return undefined;
    const derived = deriveCategory(
      categoryCandidates,
      { sex: player.sex as 'm' | 'w' | null, birthYear: player.birth_year, ratingStd: player.rating_std },
      tournamentStartYear
    );
    return derived?.id;
  }

  // O que o organizador escolhe pro participante é a classificação (idade/rating/
  // sexo, derivada automaticamente) — o grupo de emparceiramento é consequência
  // dela, não uma segunda escolha manual. Cada categoria já carrega seu
  // pairing_group_id (definido em Classificação e Emparceiramento); só cai no
  // fallback "grupo único" quando não há classificação pra derivar daí.
  function resolveGroupId(categoryId: string | undefined): string | undefined {
    if (categoryId) {
      const cat = categories?.find((c) => c.id === categoryId);
      if (cat?.pairing_group_id) return cat.pairing_group_id;
    }
    return groups?.length === 1 ? groups[0].id : undefined;
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (confirmDelete || saving || deletePlayer.isPending || createBlocked) return;
    setError('');
    try {
      if (editing) {
        // O ID CBX é único em `players`. Se o organizador trocou por um que já é de outro
        // jogador, o participante passa a ser esse jogador (cadastro dele fica como está)
        // em vez de tentar repetir o ID neste — era o "players_cbx_id_unique".
        let playerId = editing.playerId;
        const cbxId = values.cbx_id?.trim();
        const owner = cbxId && cbxId !== editing.values.cbx_id?.trim() ? await findPlayerIdByCbx(cbxId) : null;
        if (owner && owner !== editing.playerId) {
          await relinkPlayer.mutateAsync({ tpId: editing.tpId, playerId: owner });
          playerId = owner;
        } else {
          await updatePlayer.mutateAsync({ id: editing.playerId, patch: values });
        }
        if (categoryId !== editing.categoryId) {
          await setCategory.mutateAsync({ tpId: editing.tpId, categoryId: categoryId || null });
        }
        // Consulta automática do rating CBX — pedido do usuário: tira o botão
        // manual da lista, a consulta acontece sozinha aqui e na aprovação de
        // inscrição (use-registrations.ts). Melhor esforço: não bloqueia o
        // fechamento do modal nem vira erro visível se a CBX falhar.
        if (values.cbx_id?.trim()) syncCbxRating.mutate(playerId);
      } else {
        const p = selectedPlayer ?? await createPlayer.mutateAsync({
          ...values, full_name: values.full_name?.trim() ?? '', cbx_id: cbxId || undefined,
        });
        // categoryId reflete a sugestão automática (idade/sexo) ou a escolha
        // manual do organizador, se ele mudou o select — deriveCategoryId(p) só
        // entra como último recurso (ex.: o jogador já existia com dados que o
        // form não mostrou, então nada aqui foi tocado).
        const finalCategoryId = categoryId || deriveCategoryId(p);
        await addPlayer.mutateAsync({
          player_id: p.id,
          pairing_group_id: resolveGroupId(finalCategoryId),
          category_id: finalCategoryId,
        });
        if (cbxLookup.state === 'found' && cbxLookup.source === 'cbx') syncCbxRating.mutate(p.id);
      }
      onClose();
    } catch (err: any) {
      setError(err.message);
    }
  }

  const saving = createPlayer.isPending || addPlayer.isPending || updatePlayer.isPending || setCategory.isPending || relinkPlayer.isPending;
  const busy = saving || deletePlayer.isPending;
  const createBlocked = !editing && (fieldsLocked || lookupPending || invalidCbxId || (isNative && !groups?.length) || !values.full_name?.trim());
  const close = () => { if (!busy) onClose(); };

  async function handleDelete() {
    if (!editing || !isNative || !confirmDelete || busy) return;
    setError('');
    try {
      await deletePlayer.mutateAsync(editing.tpId);
      onClose();
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'Não foi possível excluir o participante.');
    }
  }

  if (confirmDelete && editing) {
    return (
      <Modal title="Excluir participante?" onClose={close}>
        <div className="space-y-4">
          <p className="break-words text-sm text-gray-700 dark:text-gray-200">
            Excluir <strong>{editing.values.full_name}</strong> deste torneio?
          </p>
          <p className="text-sm text-gray-500 dark:text-gray-400">
            O cadastro do jogador e sua participação em outros torneios serão mantidos.
            Registros de inscrição e pagamentos não serão apagados; não há reembolso automático.
          </p>
          <p className="rounded-lg bg-amber-50 p-3 text-sm text-amber-800 dark:bg-amber-950/30 dark:text-amber-200">
            Se houver partidas vinculadas, inclusive em rascunho, a exclusão será bloqueada para preservar o histórico.
            Alterações não salvas neste formulário serão descartadas ao excluir.
          </p>
          {error && <p role="alert" className="rounded-lg bg-red-50 p-3 text-sm text-red-600 dark:bg-red-950/30 dark:text-red-400">{error}</p>}
          <div className="flex flex-wrap gap-2">
            <Button type="button" variant="secondary" disabled={busy} onClick={() => { setConfirmDelete(false); setError(''); }}>Voltar à edição</Button>
            <Button type="button" variant="danger" loading={deletePlayer.isPending} disabled={saving} onClick={handleDelete}>Confirmar exclusão</Button>
          </div>
        </div>
      </Modal>
    );
  }

  return (
    <Modal title={editing ? 'Editar participante' : 'Cadastrar participante'} onClose={close}>
      <form onSubmit={handleSubmit} className="space-y-3">
        {error && (
          <p className="rounded-lg bg-red-50 dark:bg-red-950/30 px-3 py-2 text-xs text-red-600 dark:text-red-400">{error}</p>
        )}
        <div>
          <Input
            label={requireCbxId ? 'ID CBX *' : 'ID CBX'} inputMode="numeric" value={values.cbx_id ?? ''}
            hint={editing ? 'Trocar o ID busca o jogador aqui e na CBX e refaz o preenchimento. O rating vem da CBX depois.' : undefined}
            required={requireCbxId}
            pattern={editing ? undefined : CBX_ID_PATTERN}
            aria-invalid={invalidCbxId || undefined}
            aria-describedby={cbxMessage ? cbxHintId : undefined}
            disabled={busy}
            onChange={(e) => changeCbxId(editing ? e.target.value : e.target.value.trim())}
          />
          {editing ? <CbxLookupHint lookup={cbxLookup} /> : (
            <div id={cbxHintId} role="status" className="text-xs text-gray-500 dark:text-gray-400">
              {cbxMessage}
            </div>
          )}
        </div>
        <fieldset disabled={fieldsLocked || busy} className="min-w-0 space-y-3 disabled:opacity-60">
          <Input
            label="Nome completo *" required value={values.full_name ?? ''} autoComplete="off"
            onChange={(e) => changeName(e.target.value)}
          />
          {!!nameMatches?.length && (
            <ul aria-label="Jogadores encontrados no Gambito" className="divide-y divide-gray-100 rounded-lg border border-gray-200 dark:divide-gray-800 dark:border-gray-700">
              {nameMatches.map((player) => (
                <li key={player.id}>
                  <button
                    type="button"
                    className="w-full px-3 py-2 text-left text-sm hover:bg-gray-50 focus-visible:bg-gray-50 dark:hover:bg-gray-800 dark:focus-visible:bg-gray-800"
                    onClick={() => {
                      setSelectedPlayer(player);
                      fillPlayer(player, player.cbx_id ?? '', player.rating_std);
                    }}
                  >
                    <span className="block font-medium">{player.full_name}</span>
                    {(player.state || player.cbx_id || player.fide_id) && (
                      <span className="block text-xs text-gray-500 dark:text-gray-400">
                        {[player.state, player.cbx_id && `CBX ${player.cbx_id}`, player.fide_id && `FIDE ${player.fide_id}`].filter(Boolean).join(' · ')}
                      </span>
                    )}
                  </button>
                </li>
              ))}
            </ul>
          )}
          <div className="grid grid-cols-2 gap-3">
            <Input
              label="Ano de nascimento" type="number" value={values.birth_year ?? ''}
              onChange={(e) => {
                const birth_year = parseInt(e.target.value) || undefined;
                setValues((v) => ({ ...v, birth_year }));
                if (!categoryTouched) {
                  setCategoryId(deriveCategoryId({ sex: values.sex ?? null, birth_year: birth_year ?? null, rating_std: null }) ?? '');
                }
              }}
            />
            <Select
              label="Sexo" value={values.sex ?? ''}
              onChange={(e) => {
                const sex = (e.target.value || undefined) as PlayerFormValues['sex'];
                setValues((v) => ({ ...v, sex }));
                if (!categoryTouched) {
                  setCategoryId(deriveCategoryId({ sex: sex ?? null, birth_year: values.birth_year ?? null, rating_std: null }) ?? '');
                }
              }}
            >
              <option value="">Prefiro não informar</option>
              <option value="m">Masculino</option>
              <option value="w">Feminino</option>
            </Select>
          </div>
          {hasClassifications && (categories?.length ?? 0) > 0 && (
            <div>
              <Select
                label="Classificação"
                value={categoryId}
                onChange={(e) => { setCategoryId(e.target.value); setCategoryTouched(true); }}
              >
                <option value="">Absoluto (sem faixa)</option>
                {categories!.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
              </Select>
              {!editing && <p className="mt-1 text-xs text-gray-400">Sugerida pela idade/sexo — troque se quiser.</p>}
            </div>
          )}
          <div className="grid grid-cols-2 gap-3">
            <Select label="UF" value={values.state ?? ''} onChange={(e) => setValues((v) => ({ ...v, state: e.target.value || undefined }))}>
              <option value="">Selecione…</option>
              {BR_STATES.map((s) => <option key={s.uf} value={s.uf}>{s.uf} — {s.name}</option>)}
            </Select>
            <Input label="ID FIDE" value={values.fide_id ?? ''} onChange={(e) => setValues((v) => ({ ...v, fide_id: e.target.value }))} />
          </div>
          <Input
            label="Federação" maxLength={3} value={values.federation ?? ''}
            onChange={(e) => setValues((v) => ({ ...v, federation: e.target.value.toUpperCase() }))}
            hint="Sigla de 3 letras. Padrão: BRA"
          />
        </fieldset>
        <div className="flex gap-2">
          <Button type="submit" loading={saving} disabled={createBlocked}>
            {editing ? 'Salvar' : 'Adicionar'}
          </Button>
          <Button type="button" variant="secondary" disabled={busy} onClick={close}>Cancelar</Button>
        </div>
        {editing && isNative && (
          <div className="border-t border-gray-200 pt-3 dark:border-gray-700">
            <Button type="button" variant="danger" disabled={busy} onClick={() => { setError(''); setConfirmDelete(true); }}>
              Excluir participante
            </Button>
          </div>
        )}
      </form>
    </Modal>
  );
}
