'use client';

import { useEffect, useId, useState } from 'react';
import { useAddTournamentPlayer, useDeleteTournamentPlayer, useSetPlayerCategory, useRelinkTournamentPlayer } from '@/lib/hooks/use-tournament';
import { useCreatePlayer, useUpdatePlayer, useSyncCbxRating, findPlayerIdByCbx, useParticipantNameSearch, type ParticipantNameMatch } from '@/lib/hooks/use-player';
import { deriveCategory, type CategoryCandidate } from '@/lib/utils/classification-match';
import { Input } from '@/components/ui/input';
import { Select } from '@/components/ui/select';
import { Button } from '@/components/ui/button';
import { Modal } from '@/components/ui/modal';
import { ExternalIdLinks } from '@/components/player/external-id-links';
import { CbxLookupHint } from '@/components/player/cbx-lookup-hint';
import { useCbxLookup } from '@/lib/hooks/use-cbx-lookup';
import { CBX_ID_PATTERN, isCbxId } from '@/lib/cbx/lookup';
import { BR_STATES } from '@/lib/utils/chess';
import type { PlayerFormValues, PairingGroup, TournamentCategory } from '@/types/database';

/** Enxadrista em edição no modal, ou null quando o modal está fechado/em modo de cadastro. */
export interface EditingPlayer {
  tpId: string;
  playerId: string;
  categoryId: string;
  values: Partial<PlayerFormValues>;
}

/**
 * Modal de cadastro/edição de participante — mesmo formulário nos dois casos.
 * `editing` null = cadastra enxadrista novo e já adiciona ao torneio;
 * `editing` preenchido = salvar atualiza enxadrista/classificação sem trocar o vínculo;
 * excluir exige uma confirmação separada e remove somente a participação.
 */
export function PlayerFormModal({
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
  // na edição o enxadrista já tem (ou não) uma classificação salva, e trocar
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
    : lookupPending ? 'Buscando enxadrista…'
    : fieldsLocked ? 'Informe o ID CBX, obrigatório neste torneio, para liberar os outros campos.'
    : requireCbxId && cbxLookup.state === 'not_found' ? 'Enxadrista não encontrado. Você pode preencher os dados manualmente.'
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
        // enxadrista, o participante passa a ser esse enxadrista (cadastro dele fica como está)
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
        // entra como último recurso (ex.: o enxadrista já existia com dados que o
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
            O cadastro do enxadrista e sua participação em outros torneios serão mantidos.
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
    <Modal title={editing ? 'Editar participante' : 'Inscrever participante'} onClose={close}>
      <form onSubmit={handleSubmit} className="space-y-3">
        {error && (
          <p className="rounded-lg bg-red-50 dark:bg-red-950/30 px-3 py-2 text-xs text-red-600 dark:text-red-400">{error}</p>
        )}
        <div>
          <Input
            label={requireCbxId ? 'ID CBX *' : 'ID CBX'} inputMode="numeric" value={values.cbx_id ?? ''}
            hint={editing ? 'Trocar o ID busca o enxadrista aqui e na CBX e refaz o preenchimento. O rating vem da CBX depois.' : undefined}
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
            <ul aria-label="Enxadristas encontrados no Gambito" className="divide-y divide-gray-100 rounded-lg border border-gray-200 dark:divide-gray-800 dark:border-gray-700">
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
