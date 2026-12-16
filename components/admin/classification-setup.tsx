'use client';

import { useEffect, useMemo, useState } from 'react';
import { createClient } from '@/lib/supabase/client';
import { Link, usePathname, useRouter } from '@/i18n/navigation';
import { useTournamentRounds } from '@/lib/hooks/use-tournament';
import { useGroups, useCreateGroup, useUpdateGroup, useDeleteGroup } from '@/lib/hooks/use-native-rounds';
import {
  useCategories, useCreateCategory, useUpdateCategory, useDeleteCategory, useSetPairingMode,
  useSetClassificationDimensions, useSetPairingSplit, useBulkCreateCategories, useRefreshCategories,
  useSetAbsoluteClassification,
  type CategoryInput,
} from '@/lib/hooks/use-classifications';
import { generateClassificationCells } from '@/lib/utils/classification-match';
import {
  AGE_PRESETS, RATING_PRESETS, CLASSIFICATION_COUNT_WARNING_THRESHOLD,
  type AgePreset, type RatingPreset,
} from '@/lib/constants/classification-presets';
import { Input } from '@/components/ui/input';
import { Select } from '@/components/ui/select';
import { Button } from '@/components/ui/button';
import { PageSpinner } from '@/components/ui/spinner';
import { EmptyState } from '@/components/ui/empty-state';
import { DimensionQuestion, Chip, CustomRangeForm, ModeOption } from '@/components/admin/classification-ui';
import { GroupRules, GroupRulesSection } from '@/components/admin/group-rules';
import { ROUND_ROBIN_TIEBREAKS } from '@/lib/pairing/group-system';
import type {
  PairingMode, TournamentCategory, PairingGroup, ClassificationDimension, TournamentMode,
  TiebreakKey, TournamentType,
} from '@/types/database';

interface ClassificationSetupProps {
  tournamentId: string;
  mode: TournamentMode;
  defaultRounds: number;
  /** Sistema e desempate do torneio: o que o grupo não define segue estes. */
  tournamentType?: TournamentType;
  tiebreakOrder?: TiebreakKey[];
  currentMode: PairingMode;
  currentSplit: ClassificationDimension | null;
  initialDimensions: ClassificationDimension[];
  /** Valor atual de tournaments.has_absolute_classification (migration 065). */
  initialHasAbsolute: boolean;
  /**
   * Esconde a seção "Classificação" (idade/rating/feminina), mostrando só
   * "Emparceiramento". Usado quando quem chama já mostrou essa parte em
   * outro lugar da mesma tela — sem isso, a classificação aparecia
   * duplicada (uma vez ali, outra vez aqui embutido), com a segunda cópia
   * "empurrando" o emparceiramento pra baixo do lugar onde o botão que
   * revelou esse bloco estava. Default true = comportamento antigo, mostra
   * as duas seções (aba Editar).
   */
  showClassification?: boolean;
  /**
   * Esconde a seção "Emparceiramento", mostrando só "Classificação". Usado
   * pela aba Editar depois que Emparceiramento ganhou aba própria (app/admin/
   * tournaments/[slug]/groups) — sem isso, apareceria duplicado em duas abas.
   * Default true = comportamento antigo (mostra as duas seções).
   */
  showPairing?: boolean;
}

/** Bloco de classificação + emparceiramento, embutido na aba Editar (junto de criação/edição). */
export function ClassificationSetup({
  tournamentId, mode, defaultRounds, currentMode, currentSplit, initialDimensions, initialHasAbsolute,
  showClassification = true, showPairing = true, tournamentType = 'swiss', tiebreakOrder = [],
}: ClassificationSetupProps) {
  if (mode !== 'native') {
    return (
      <EmptyState
        icon="🔄"
        title={mode === 'app' ? 'Torneio do app Gambito Torneios' : 'Torneio importado'}
        description={mode === 'app'
          ? 'Este torneio é organizado no app Gambito Torneios: grupos e classificação vêm do celular do organizador.'
          : 'Classificações e grupos de torneios importados vêm da origem (chess-results).'}
      />
    );
  }

  return (
    <Setup
      tournamentId={tournamentId}
      defaultRounds={defaultRounds}
      tournamentType={tournamentType}
      tiebreakOrder={tiebreakOrder}
      currentMode={currentMode}
      currentSplit={currentSplit}
      initialDimensions={initialDimensions}
      initialHasAbsolute={initialHasAbsolute}
      showClassification={showClassification}
      showPairing={showPairing}
    />
  );
}

// Chave de faixa usada pra achar quantas faixas distintas de uma dimensão as
// classificações existentes têm — é isso que vira "1 grupo por faixa" no
// emparceiramento (mesma faixa em "Sub-17" e "Sub-17 Feminino" = mesmo grupo).
function bandKey(dim: 'age' | 'rating', c: TournamentCategory): string | null {
  if (dim === 'age') {
    if (c.min_age == null && c.max_age == null) return null;
    return `${c.min_age ?? ''}:${c.max_age ?? ''}`;
  }
  if (c.min_rating == null && c.max_rating == null) return null;
  return `${c.min_rating ?? ''}:${c.max_rating ?? ''}`;
}

function bandLabel(c: TournamentCategory): string {
  return c.name.replace(/\s+Feminino$/, '');
}

// Reconstrói a seleção de chips (idade/rating) a partir do que já existe em
// banco — sem isso, reabrir esta tela mostraria todos os chips como
// desmarcados mesmo com classificações já geradas, e desmarcar um chip pra
// excluir (ver toggleAgePreset/toggleRatingPreset) começaria do estado errado.
// Faixa sem preset correspondente (criada por "+ adicionar classificação
// manualmente" com idade/rating) também entra — vira um chip extra, mesmo
// mecanismo de exclusão.
function ageBandsFromCategories(cats: TournamentCategory[]): AgePreset[] {
  const seen = new Map<string, AgePreset>();
  for (const c of cats) {
    if (c.min_age == null && c.max_age == null) continue;
    const key = `${c.min_age ?? ''}:${c.max_age ?? ''}`;
    if (seen.has(key)) continue;
    const preset = AGE_PRESETS.find((p) => p.minAge === c.min_age && p.maxAge === c.max_age);
    seen.set(key, preset ?? { name: bandLabel(c), minAge: c.min_age, maxAge: c.max_age });
  }
  return Array.from(seen.values());
}
function ratingBandsFromCategories(cats: TournamentCategory[]): RatingPreset[] {
  const seen = new Map<string, RatingPreset>();
  for (const c of cats) {
    if (c.min_rating == null && c.max_rating == null) continue;
    const key = `${c.min_rating ?? ''}:${c.max_rating ?? ''}`;
    if (seen.has(key)) continue;
    const preset = RATING_PRESETS.find((p) => p.minRating === c.min_rating && p.maxRating === c.max_rating);
    seen.set(key, preset ?? { name: bandLabel(c), minRating: c.min_rating, maxRating: c.max_rating });
  }
  return Array.from(seen.values());
}

type PairingChoice = 'absolute' | 'age' | 'rating' | 'custom';

function Setup({
  tournamentId, defaultRounds, tournamentType, tiebreakOrder, currentMode, currentSplit, initialDimensions, initialHasAbsolute,
  showClassification, showPairing,
}: {
  tournamentId: string; defaultRounds: number; tournamentType: TournamentType; tiebreakOrder: TiebreakKey[];
  currentMode: PairingMode;
  currentSplit: ClassificationDimension | null;
  initialDimensions: ClassificationDimension[];
  initialHasAbsolute: boolean;
  showClassification: boolean;
  showPairing: boolean;
}) {
  const { data: categories, isLoading: loadingCats } = useCategories(tournamentId);
  const { data: groups, isLoading: loadingGroups } = useGroups(tournamentId);
  const createCategory = useCreateCategory(tournamentId);
  const updateCategory = useUpdateCategory(tournamentId);
  const deleteCategory = useDeleteCategory(tournamentId);
  const createGroup = useCreateGroup(tournamentId);
  const deleteGroup = useDeleteGroup(tournamentId);
  const setMode = useSetPairingMode(tournamentId);
  const setDimensions = useSetClassificationDimensions(tournamentId);
  const setPairingSplit = useSetPairingSplit(tournamentId);
  const setAbsolute = useSetAbsoluteClassification(tournamentId);
  const bulkCreate = useBulkCreateCategories(tournamentId);
  const refreshCategories = useRefreshCategories(tournamentId);

  const [error, setError] = useState('');
  const [applying, setApplying] = useState(false);
  const [unmatchedCount, setUnmatchedCount] = useState<number | null>(null);
  const [classificationsSaved, setClassificationsSaved] = useState(false);
  // Em Editar: a classificação passou a ser separada e a aba Emparceiramento apareceu.
  const [pairingTabShown, setPairingTabShown] = useState(false);
  const router = useRouter();
  const pathname = usePathname();

  // Emparceiramento: seleção fica local até "Salvar" — clicar num card só
  // marcava e já persistia na hora, sem nenhum retorno visual de que salvou;
  // ficava parecendo que não tinha feito nada. Agora clique só seleciona,
  // salvar é uma ação explícita com confirmação.
  // pairing_split aceita 'sex' no schema (approve_registration sabe lidar com
  // isso), mas esta tela só oferece dividir por idade/rating — se vier 'sex'
  // por algum outro caminho, cai em 'age' como seleção inicial padrão.
  const savedChoice: PairingChoice =
    currentMode === 'per_category' ? (currentSplit === 'rating' ? 'rating' : 'age') : currentMode;
  const [pendingChoice, setPendingChoice] = useState<PairingChoice>(savedChoice);
  const [pairingSaved, setPairingSaved] = useState(false);

  // Bloco 1 — as 3 perguntas.
  const [ageOn, setAgeOn] = useState(initialDimensions.includes('age'));
  const [ratingOn, setRatingOn] = useState(initialDimensions.includes('rating'));
  const [femaleOn, setFemaleOn] = useState(initialDimensions.includes('sex'));
  const [absoluteOn, setAbsoluteOn] = useState(initialHasAbsolute);
  const [ageBands, setAgeBands] = useState<AgePreset[]>([]);
  const [ratingBands, setRatingBands] = useState<RatingPreset[]>([]);
  const [customAge, setCustomAge] = useState({ name: '', min: '', max: '' });
  const [customRating, setCustomRating] = useState({ name: '', min: '', max: '' });

  const [showManual, setShowManual] = useState(false);
  const [name, setName] = useState('');
  const [sex, setSex] = useState('');
  const [minAge, setMinAge] = useState('');
  const [maxAge, setMaxAge] = useState('');
  const [minRating, setMinRating] = useState('');
  const [maxRating, setMaxRating] = useState('');

  // Definidos antes de qualquer return condicional (regra dos hooks) —
  // categories/groups ainda podem ser undefined durante o carregamento, mas
  // "?? []" já cobre isso sem precisar esperar o guard de loading.
  const cats = categories ?? [];
  const grps = groups ?? [];

  // useMemo precisa vir antes de qualquer return condicional (regra dos hooks).
  const previewCells = useMemo(
    () => generateClassificationCells({
      ageBands: ageOn ? ageBands : [],
      ratingBands: ratingOn ? ratingBands : [],
      female: femaleOn,
    }),
    [ageOn, ratingOn, femaleOn, ageBands, ratingBands]
  );

  // O scroll-to-top do App Router roda enquanto aqui ainda só existe o
  // spinner (página curta, nada pra scrollar); quando os dados chegam e o
  // conteúdo cresce, a posição antiga volta a valer e a tela aparece no
  // meio. Força o topo de novo quando o conteúdo real termina de montar.
  const contentReady = !loadingCats && !loadingGroups;
  useEffect(() => {
    if (contentReady) window.scrollTo(0, 0);
  }, [contentReady]);

  // Semeia os chips de idade/rating a partir do que já existe em banco — só
  // roda uma vez, quando os dados chegam (contentReady vira true e fica).
  // Depois disso, chips e banco ficam sincronizados pelas próprias mutações
  // de toggle (ver toggleAgePreset/toggleRatingPreset/toggleAgeOn/etc.), não
  // por re-sincronizar aqui de novo — senão uma exclusão em andamento
  // reapareceria no próximo refetch antes do delete confirmar.
  useEffect(() => {
    if (!contentReady) return;
    setAgeBands(ageBandsFromCategories(cats));
    setRatingBands(ratingBandsFromCategories(cats));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [contentReady]);

  if (loadingCats || loadingGroups) return <PageSpinner />;

  const existingNames = new Set(cats.map((c) => c.name.trim().toLowerCase()));
  const missingCells = previewCells.filter((c) => !existingNames.has(c.name.trim().toLowerCase()));

  // Desmarcar um chip que já tem classificação gerada EXCLUI na hora — não
  // existe botão "Excluir" separado nem confirmação extra, o clique no chip
  // já é a ação deliberada. Marcar só atualiza a seleção local; a criação de
  // verdade continua acontecendo em "Salvar classificações".
  async function deleteCatsMatching(pred: (c: TournamentCategory) => boolean) {
    const toDelete = cats.filter(pred);
    if (toDelete.length === 0) return;
    try {
      await Promise.all(toDelete.map((c) => deleteCategory.mutateAsync(c.id)));
    } catch (e: any) { setError(e.message); }
  }

  async function toggleAgePreset(preset: AgePreset) {
    setClassificationsSaved(false);
    const isActive = ageBands.some((b) => b.name === preset.name);
    setAgeBands((prev) => (isActive ? prev.filter((b) => b.name !== preset.name) : [...prev, preset]));
    if (isActive) {
      const key = `${preset.minAge ?? ''}:${preset.maxAge ?? ''}`;
      await deleteCatsMatching((c) => `${c.min_age ?? ''}:${c.max_age ?? ''}` === key);
    }
  }
  async function toggleRatingPreset(preset: RatingPreset) {
    setClassificationsSaved(false);
    const isActive = ratingBands.some((b) => b.name === preset.name);
    setRatingBands((prev) => (isActive ? prev.filter((b) => b.name !== preset.name) : [...prev, preset]));
    if (isActive) {
      const key = `${preset.minRating ?? ''}:${preset.maxRating ?? ''}`;
      await deleteCatsMatching((c) => `${c.min_rating ?? ''}:${c.max_rating ?? ''}` === key);
    }
  }
  async function toggleAgeOn() {
    setClassificationsSaved(false);
    const next = !ageOn;
    setAgeOn(next);
    if (!next) {
      setAgeBands([]);
      await deleteCatsMatching((c) => c.min_age != null || c.max_age != null);
    }
  }
  async function toggleRatingOn() {
    setClassificationsSaved(false);
    const next = !ratingOn;
    setRatingOn(next);
    if (!next) {
      setRatingBands([]);
      await deleteCatsMatching((c) => c.min_rating != null || c.max_rating != null);
    }
  }
  async function toggleFemale() {
    setClassificationsSaved(false);
    const next = !femaleOn;
    setFemaleOn(next);
    if (!next) await deleteCatsMatching((c) => c.sex === 'w');
  }
  // Persiste na hora, e não em "Salvar classificações": é um booleano só, não
  // participa da prévia de células, e exigir o botão de salvar pra virar uma
  // chave dessas confunde (as próprias chips de faixa já gravam no clique).
  async function toggleAbsolute() {
    const next = !absoluteOn;
    setAbsoluteOn(next);
    try {
      await setAbsolute.mutateAsync(next);
    } catch (e: any) {
      setAbsoluteOn(!next);
      setError(e.message);
    }
  }
  function addCustomAge() {
    if (!customAge.name.trim()) { setError('Informe o nome da faixa de idade.'); return; }
    setError('');
    setClassificationsSaved(false);
    setAgeBands((prev) => [...prev, {
      name: customAge.name.trim(),
      minAge: customAge.min ? Number(customAge.min) : null,
      maxAge: customAge.max ? Number(customAge.max) : null,
    }]);
    setCustomAge({ name: '', min: '', max: '' });
  }
  function addCustomRating() {
    if (!customRating.name.trim()) { setError('Informe o nome da faixa de rating.'); return; }
    setError('');
    setClassificationsSaved(false);
    setRatingBands((prev) => [...prev, {
      name: customRating.name.trim(),
      minRating: customRating.min ? Number(customRating.min) : null,
      maxRating: customRating.max ? Number(customRating.max) : null,
    }]);
    setCustomRating({ name: '', min: '', max: '' });
  }

  async function generate() {
    setApplying(true);
    setError('');
    setUnmatchedCount(null);
    setClassificationsSaved(false);
    try {
      const dims: ClassificationDimension[] = [
        ...(ageOn ? (['age'] as const) : []),
        ...(ratingOn ? (['rating'] as const) : []),
        ...(femaleOn ? (['sex'] as const) : []),
      ];
      await setDimensions.mutateAsync(dims);

      if (missingCells.length > 0) {
        const inputs: CategoryInput[] = missingCells.map((c) => ({
          name: c.name, sex: c.sex, min_age: c.minAge, max_age: c.maxAge,
          min_rating: c.minRating, max_rating: c.maxRating,
        }));
        await bulkCreate.mutateAsync({ cells: inputs, startOrder: cats.length });
      }

      const unmatched = await refreshCategories.mutateAsync();
      setUnmatchedCount(unmatched);
      setClassificationsSaved(true);
      setPairingTabShown(!showPairing && dims.length > 0);
      // As abas do painel vêm do servidor: atualiza para a aba Emparceiramento aparecer ou sumir.
      router.refresh();
    } catch (e: any) { setError(e.message); }
    finally { setApplying(false); }
  }

  async function addCategory() {
    if (name.trim().length < 1) { setError('Informe o nome da classificação.'); return; }
    setError('');
    try {
      await createCategory.mutateAsync({
        name,
        sex: (sex || null) as 'm' | 'w' | null,
        min_age: minAge ? Number(minAge) : null,
        max_age: maxAge ? Number(maxAge) : null,
        min_rating: minRating ? Number(minRating) : null,
        max_rating: maxRating ? Number(maxRating) : null,
      });
      setName(''); setSex(''); setMinAge(''); setMaxAge(''); setMinRating(''); setMaxRating('');
    } catch (e: any) { setError(e.message); }
  }

  // Reconciliação por modo — grava pairing_mode (+ pairing_split) e ajusta
  // grupos/vínculos. Não gerenciam applying/error próprio: quem chama
  // (saveEmparceiramento) centraliza isso, já que agora há um único botão
  // "Salvar" em vez de cada card aplicar sozinho.
  async function applyAbsolute() {
    let groupId = grps[0]?.id;
    if (!groupId) {
      const g = await createGroup.mutateAsync({ name: 'Absoluto', sort_order: 0 });
      groupId = (g as any)?.id;
    }
    for (const c of cats) {
      if (c.pairing_group_id !== groupId) {
        await updateCategory.mutateAsync({ id: c.id, patch: { pairing_group_id: groupId } });
      }
    }
    await setPairingSplit.mutateAsync(null);
    await setMode.mutateAsync('absolute');
  }

  // Um grupo por FAIXA da dimensão escolhida — não por classificação. Assim
  // "Sub-17" e "Sub-17 Feminino" (mesma faixa de idade) caem no MESMO grupo;
  // as outras dimensões continuam como recorte de premiação dentro dele.
  async function applySplit(dim: 'age' | 'rating') {
    const bands = new Map<string, { label: string; catIds: string[] }>();
    for (const c of cats) {
      const key = bandKey(dim, c);
      if (key === null) continue;
      if (!bands.has(key)) bands.set(key, { label: bandLabel(c), catIds: [] });
      bands.get(key)!.catIds.push(c.id);
    }
    if (bands.size === 0) {
      throw new Error(`Nenhuma classificação usa ${dim === 'age' ? 'idade' : 'rating'} ainda — crie as classificações na aba Editar primeiro.`);
    }
    let i = 0;
    const usados = new Set<string>();
    for (const [, band] of bands) {
      let groupId = grps.find((g) => g.name === band.label)?.id;
      if (!groupId) {
        const g = await createGroup.mutateAsync({ name: band.label, sort_order: i });
        groupId = (g as any)?.id;
      }
      if (groupId) usados.add(groupId);
      for (const catId of band.catIds) {
        const cat = cats.find((c) => c.id === catId);
        if (cat && cat.pairing_group_id !== groupId) {
          await updateCategory.mutateAsync({ id: catId, patch: { pairing_group_id: groupId } });
        }
      }
      i++;
    }

    // Todo torneio nativo nasce com o grupo "Absoluto" (create-tournament-setup.ts:
    // participante não entra sem grupo). Ao dividir por faixa, ele fica órfão —
    // some da lógica mas continua aparecendo como aba na tela de Rodadas,
    // vazio e sem sentido. Limpa aqui os grupos que sobraram, mas só os
    // comprovadamente vazios: grupo com enxadrista ou rodada é dado de verdade e
    // nunca é apagado em silêncio.
    await removerGruposVazios(usados);

    await setPairingSplit.mutateAsync(dim);
    await setMode.mutateAsync('per_category');
  }

  async function removerGruposVazios(manter: Set<string>) {
    const supabase = createClient();
    for (const g of grps) {
      if (manter.has(g.id)) continue;
      const [{ count: comJogador }, { count: comRodada }] = await Promise.all([
        supabase.from('tournament_players').select('id', { count: 'exact', head: true }).eq('pairing_group_id', g.id),
        supabase.from('rounds').select('id', { count: 'exact', head: true }).eq('pairing_group_id', g.id),
      ]);
      if ((comJogador ?? 0) === 0 && (comRodada ?? 0) === 0) {
        await deleteGroup.mutateAsync(g.id);
      }
    }
  }

  async function applyCustom() {
    await setPairingSplit.mutateAsync(null);
    await setMode.mutateAsync('custom');
  }

  async function saveEmparceiramento() {
    setApplying(true);
    setError('');
    setPairingSaved(false);
    try {
      if (pendingChoice === 'absolute') await applyAbsolute();
      else if (pendingChoice === 'custom') await applyCustom();
      else await applySplit(pendingChoice);
      setPairingSaved(true);
    } catch (e: any) { setError(e.message); }
    finally { setApplying(false); }
  }

  function selectPairing(choice: PairingChoice) {
    setPendingChoice(choice);
    setPairingSaved(false);
  }

  const hasAgeCats = cats.some((c) => c.min_age != null || c.max_age != null);
  const hasRatingCats = cats.some((c) => c.min_rating != null || c.max_rating != null);
  // Faixas customizadas (fora dos presets) viram chip extra — mesmo
  // mecanismo de marcar/desmarcar dos presets, sem campo de nome separado.
  const customAgeBands = ageBands.filter((b) => !AGE_PRESETS.some((p) => p.name === b.name));
  const customRatingBands = ratingBands.filter((b) => !RATING_PRESETS.some((p) => p.name === b.name));

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-lg font-bold text-gray-900 dark:text-gray-100">
          {showClassification && showPairing
            ? 'Classificação e Emparceiramento'
            : showPairing ? 'Emparceiramento' : 'Classificação'}
        </h2>
        <p className="text-sm text-gray-500 dark:text-gray-400 mt-1">
          {showClassification && showPairing && (
            <>Classificação é o ranking de premiação: cada enxadrista cai numa faixa (ou só no Absoluto).
            Emparceiramento é quem joga contra quem — pode ser junto ou dividido por idade/rating.</>
          )}
          {!showClassification && showPairing && (
            <>Quem joga contra quem: todos num grupo só, ou divididos por idade/rating. As
            classificações de premiação você define na aba Editar.</>
          )}
          {showClassification && !showPairing && (
            <>Ranking de premiação: cada enxadrista cai numa faixa (ou só no Absoluto), classificado
            automaticamente pelos próprios dados — idade, rating e sexo.</>
          )}
        </p>
      </div>

      {error && (
        <p className="rounded-lg bg-red-50 dark:bg-red-950/30 px-4 py-3 text-sm text-red-600 dark:text-red-400">{error}</p>
      )}

      {/* Classificação vem primeiro: emparceiramento "por idade"/"por rating"
          depende de já existir classificação usando aquela dimensão. */}
      {showClassification && (
      <section className="card p-5 space-y-3" data-tour="secao-classificacao">
        <h3 className="font-semibold text-gray-900 dark:text-gray-100">Classificação</h3>

        <DimensionQuestion
          dataTour="pergunta-idade"
          question="Seu torneio vai ter classificação separada por idade?"
          on={ageOn}
          onToggle={toggleAgeOn}
        >
          <div className="flex flex-wrap gap-1.5">
            {AGE_PRESETS.map((p) => (
              <Chip key={p.name} active={ageBands.some((b) => b.name === p.name)} onClick={() => toggleAgePreset(p)}>
                {p.name}
              </Chip>
            ))}
          </div>
          {customAgeBands.length > 0 && (
            <div className="flex flex-wrap gap-1.5">
              {customAgeBands.map((b) => (
                <Chip key={b.name} active onClick={() => toggleAgePreset(b)}>{b.name}</Chip>
              ))}
            </div>
          )}
          <CustomRangeForm
            label="idade"
            value={customAge}
            onChange={setCustomAge}
            onAdd={addCustomAge}
          />
        </DimensionQuestion>

        <DimensionQuestion
          dataTour="pergunta-rating"
          question="Seu torneio vai ter classificação separada por rating?"
          on={ratingOn}
          onToggle={toggleRatingOn}
        >
          <p className="text-xs text-amber-600 dark:text-amber-400">
            Rating não é pedido na inscrição pública — preencha em Participantes pra cada enxadrista que precisar.
          </p>
          <div className="flex flex-wrap gap-1.5">
            {RATING_PRESETS.map((p) => (
              <Chip key={p.name} active={ratingBands.some((b) => b.name === p.name)} onClick={() => toggleRatingPreset(p)}>
                {p.name}
              </Chip>
            ))}
          </div>
          {customRatingBands.length > 0 && (
            <div className="flex flex-wrap gap-1.5">
              {customRatingBands.map((b) => (
                <Chip key={b.name} active onClick={() => toggleRatingPreset(b)}>{b.name}</Chip>
              ))}
            </div>
          )}
          <CustomRangeForm
            label="rating"
            value={customRating}
            onChange={setCustomRating}
            onAdd={addCustomRating}
          />
        </DimensionQuestion>

        <DimensionQuestion
          dataTour="pergunta-feminina"
          question="Seu torneio vai ter classificação feminina?"
          on={femaleOn}
          onToggle={toggleFemale}
        >
          <p className="text-xs text-gray-500 dark:text-gray-400">
            Cruza com idade/rating quando marcados — ex: idade + feminina gera &quot;Sub-17&quot; e &quot;Sub-17 Feminino&quot;,
            não uma &quot;Feminino&quot; avulsa. Só feminina marcada gera &quot;Feminino&quot; sozinha.
          </p>
        </DimensionQuestion>

        {/* Só faz sentido perguntar quando existe (ou vai existir) faixa: sem
            nenhuma, o absoluto é a única classificação do torneio. Considera
            também `cats` e não só a prévia, porque classificação criada
            manualmente sem critério de idade/rating não semeia chip nenhum e
            deixaria a prévia vazia. */}
        {(previewCells.length > 0 || cats.length > 0) && (
          <DimensionQuestion
            question="Seu torneio vai ter classificação absoluta?"
            on={absoluteOn}
            onToggle={toggleAbsolute}
            hint={
              <>
                O absoluto é o ranking que atravessa todas as faixas — todo enxadrista aparece nele.
                Respondendo &quot;não&quot;, a classificação pública mostra só as faixas.
              </>
            }
          />
        )}

        {/* Bloco 2 — preview e geração */}
        {previewCells.length > 0 && (
          <div className="card p-4 space-y-3" data-tour="gerar-classificacoes">
            <div className="flex items-center justify-between">
              <p className="text-sm font-semibold text-gray-900 dark:text-gray-100">
                Prévia — {previewCells.length} classificaç{previewCells.length !== 1 ? 'ões' : 'ão'}
              </p>
              {missingCells.length > 0 && (
                <span className="text-xs text-gray-500 dark:text-gray-400">{missingCells.length} nova{missingCells.length !== 1 ? 's' : ''}</span>
              )}
            </div>
            {previewCells.length > CLASSIFICATION_COUNT_WARNING_THRESHOLD && (
              <p className="text-xs text-amber-600 dark:text-amber-400">
                {previewCells.length} classificações é bastante — confira se não cruzou dimensão demais.
              </p>
            )}
            <div className="flex flex-wrap gap-1.5">
              {previewCells.map((c) => (
                <span
                  key={c.name}
                  className={`rounded-full px-2.5 py-1 text-xs ${
                    existingNames.has(c.name.trim().toLowerCase())
                      ? 'bg-gray-100 text-gray-500 dark:bg-gray-800 dark:text-gray-400'
                      : 'bg-brand-50 text-brand-700 dark:bg-brand-950/40 dark:text-brand-300'
                  }`}
                >
                  {c.name}
                </span>
              ))}
            </div>
            <div className="flex items-center gap-3">
              <Button loading={applying} onClick={generate}>Salvar classificações</Button>
              {classificationsSaved && !applying && (
                <span className="text-sm text-green-600 dark:text-green-400">✓ Salvo</span>
              )}
            </div>
            {pairingTabShown && classificationsSaved && (
              <p className="area-notice">
                Com classificações separadas, a aba <strong className="font-semibold">Emparceiramento</strong> apareceu no
                painel. É lá que você decide quem joga contra quem.{' '}
                <Link href={pathname.replace(/\/editar$/, '/emparceiramento')} className="font-semibold text-brand-700 underline dark:text-brand-400">
                  Abrir Emparceiramento
                </Link>
              </p>
            )}
            {unmatchedCount !== null && unmatchedCount > 0 && (
              <p className="text-xs text-amber-600 dark:text-amber-400">
                {unmatchedCount} enxadrista{unmatchedCount !== 1 ? 's' : ''} sem classificação — falta ano de
                nascimento{ratingOn ? ' ou rating' : ''}. Corrija em Participantes.
              </p>
            )}
          </div>
        )}

        <button
          type="button"
          onClick={() => setShowManual((v) => !v)}
          className="text-xs font-medium text-brand-600 dark:text-brand-400 hover:underline"
        >
          {showManual ? '– esconder' : '+ adicionar classificação manualmente'}
        </button>

        {showManual && (
          <div className="card p-4 space-y-3">
            <Input label="Nome" placeholder="Ex: Sub-7 Masculino" value={name} onChange={(e) => setName(e.target.value)} />
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3">
              <Select label="Sexo" value={sex} onChange={(e) => setSex(e.target.value)}>
                <option value="">—</option>
                <option value="m">Masculino</option>
                <option value="w">Feminino</option>
              </Select>
              <Input label="Idade mín." type="number" value={minAge} onChange={(e) => setMinAge(e.target.value)} />
              <Input label="Idade máx." type="number" value={maxAge} onChange={(e) => setMaxAge(e.target.value)} />
              <Input label="Rating mín." type="number" value={minRating} onChange={(e) => setMinRating(e.target.value)} />
              <Input label="Rating máx." type="number" value={maxRating} onChange={(e) => setMaxRating(e.target.value)} />
            </div>
            <p className="text-xs text-gray-500 dark:text-gray-400">Critérios são a regra de derivação (não bloqueiam a inscrição).</p>
            <Button loading={createCategory.isPending} onClick={addCategory}>Adicionar</Button>
          </div>
        )}
      </section>
      )}

      {/* Emparceiramento — seleção fica local até "Salvar". */}
      {showPairing && (
      <section className="card p-5 space-y-3" data-tour="secao-emparceiramento">
        <h3 className="font-semibold text-gray-900 dark:text-gray-100">Emparceiramento</h3>
        <p className="text-xs text-gray-500 dark:text-gray-400">O emparceiramento é separado?</p>
        <div className="space-y-2">
          <ModeOption
            active={pendingChoice === 'absolute'} disabled={applying}
            title="Não — todos juntos" desc="Um grupo único. As classificações continuam valendo pra premiação."
            onSelect={() => selectPairing('absolute')}
          />
          <ModeOption
            active={pendingChoice === 'age'} disabled={applying || !hasAgeCats}
            title="Por idade" desc="Um grupo por faixa de idade. As demais classificações viram recorte dentro do grupo."
            onSelect={() => selectPairing('age')}
          />
          <ModeOption
            active={pendingChoice === 'rating'} disabled={applying || !hasRatingCats}
            title="Por rating" desc="Um grupo por faixa de rating."
            onSelect={() => selectPairing('rating')}
          />
          <ModeOption
            active={pendingChoice === 'custom'} disabled={applying}
            title="Personalizado" desc="Você define os grupos e mapeia cada classificação a um grupo."
            onSelect={() => selectPairing('custom')}
          />
        </div>

        <div className="flex items-center gap-3">
          <Button loading={applying} onClick={saveEmparceiramento}>
            Salvar emparceiramento
          </Button>
          {pairingSaved && !applying && (
            <span className="text-sm text-green-600 dark:text-green-400">✓ Salvo</span>
          )}
        </div>
        {/* Reconciliação é idempotente — clicar de novo depois de gerar mais
            classificações na mesma dimensão vincula as novas ao grupo certo. */}

        {pendingChoice === 'custom' && (
          <CustomMapping
            tournamentId={tournamentId}
            defaultRounds={defaultRounds}
            categories={cats}
            groups={grps}
            onError={setError}
          />
        )}
      </section>
      )}

      {showPairing && grps.length > 1 && (
        <GroupRulesSection
          tournamentId={tournamentId}
          tournamentType={tournamentType}
          tournamentRounds={defaultRounds}
          tournamentTiebreaks={tiebreakOrder}
          groups={grps}
          onError={setError}
        />
      )}
      {showPairing && grps.length === 1 && (
        <GroupRules
          tournamentId={tournamentId}
          tournamentType={tournamentType}
          tournamentRounds={defaultRounds}
          tournamentTiebreaks={tiebreakOrder}
          groups={grps}
          onError={setError}
        />
      )}
    </div>
  );
}

function CustomMapping({
  tournamentId, defaultRounds, categories, groups, onError,
}: {
  tournamentId: string; defaultRounds: number;
  categories: TournamentCategory[]; groups: PairingGroup[]; onError: (m: string) => void;
}) {
  const createGroup = useCreateGroup(tournamentId);
  const updateGroup = useUpdateGroup(tournamentId);
  const deleteGroup = useDeleteGroup(tournamentId);
  const updateCategory = useUpdateCategory(tournamentId);
  const { data: rounds } = useTournamentRounds(tournamentId);
  const [newGroup, setNewGroup] = useState('');
  const [newRounds, setNewRounds] = useState('');
  const [newSystem, setNewSystem] = useState<'' | 'swiss' | 'round_robin'>('');

  // useDeleteGroup é um DELETE cru — as FKs são ON DELETE SET NULL, então
  // apagar um grupo com rodada já em andamento/encerrada orfanaria enxadristas
  // e rodadas (pairing_group_id = null), quebrando enforce_native_pairing_group
  // na próxima escrita. Recusar aqui em vez de deixar quebrar depois.
  function groupHasLockedRound(groupId: string): boolean {
    return (rounds ?? []).some((r) => r.pairing_group_id === groupId && r.status !== 'draft');
  }

  function handleDeleteGroup(g: PairingGroup) {
    if (groupHasLockedRound(g.id)) {
      onError(`"${g.name}" já tem rodada publicada ou encerrada — não dá pra excluir sem orfanar enxadristas/rodadas.`);
      return;
    }
    deleteGroup.mutateAsync(g.id).catch((er) => onError(er.message));
  }

  async function addGroup() {
    if (newGroup.trim().length < 1) { onError('Informe o nome do grupo.'); return; }
    onError('');
    try {
      await createGroup.mutateAsync({
        name: newGroup,
        rounds_count: newSystem === 'round_robin' || !newRounds ? null : Number(newRounds),
        sort_order: groups.length,
        pairing_system: newSystem || null,
        tiebreak_order: newSystem === 'round_robin' ? ROUND_ROBIN_TIEBREAKS : null,
      });
      setNewGroup(''); setNewRounds(''); setNewSystem('');
    } catch (e: any) { onError(e.message); }
  }

  return (
    <div className="space-y-4 pt-2">
      {/* Grupos */}
      <div className="space-y-2">
        <p className="text-sm font-semibold text-gray-900 dark:text-gray-100">Grupos</p>
        {groups.map((g) => (
          <div key={g.id} className="card p-3 flex flex-wrap items-end gap-2">
            <div className="flex-1 min-w-[8rem]">
              <label className="text-xs text-gray-500 dark:text-gray-400 block mb-1">Nome</label>
              <Input
                defaultValue={g.name}
                onBlur={(e) => {
                  const v = e.target.value.trim();
                  if (v && v !== g.name) updateGroup.mutateAsync({ id: g.id, name: v }).catch((er) => onError(er.message));
                }}
              />
            </div>
            <button
              onClick={() => handleDeleteGroup(g)}
              disabled={groupHasLockedRound(g.id)}
              className="mb-1 rounded-lg border border-gray-200 dark:border-gray-700 px-3 h-10 text-sm text-gray-500 hover:text-red-600 disabled:opacity-40 disabled:hover:text-gray-500 dark:text-gray-400"
              aria-label="Excluir grupo"
              title={groupHasLockedRound(g.id) ? 'Tem rodada publicada/encerrada — não dá pra excluir' : undefined}
            >✕</button>
          </div>
        ))}
        <div className="flex flex-wrap items-end gap-2">
          <div className="flex-1">
            <Input label="Novo grupo" placeholder="Ex: Base" value={newGroup} onChange={(e) => setNewGroup(e.target.value)} />
          </div>
          <div className="w-40">
            <Select label="Sistema" value={newSystem} onChange={(e) => setNewSystem(e.target.value as typeof newSystem)}>
              <option value="">Igual ao torneio</option>
              <option value="swiss">Suíço</option>
              <option value="round_robin">Todos contra todos</option>
            </Select>
          </div>
          {newSystem !== 'round_robin' && (
            <div className="w-20">
              <Input label="Rodadas" type="number" min={1} max={20} placeholder={String(defaultRounds)} value={newRounds} onChange={(e) => setNewRounds(e.target.value)} />
            </div>
          )}
          <Button size="sm" loading={createGroup.isPending} onClick={addGroup}>Adicionar</Button>
        </div>
      </div>

      {/* Mapeamento classificação → grupo */}
      <div className="space-y-2">
        <p className="text-sm font-semibold text-gray-900 dark:text-gray-100">Classificação → grupo</p>
        {categories.length === 0 && <p className="text-xs text-gray-500 dark:text-gray-400">Crie classificações na aba Editar.</p>}
        {categories.map((c) => (
          <div key={c.id} className="flex items-center gap-3">
            <span className="flex-1 text-sm text-gray-800 dark:text-gray-200">{c.name}</span>
            <div className="w-48">
              <Select
                value={c.pairing_group_id ?? ''}
                onChange={(e) => updateCategory.mutateAsync({ id: c.id, patch: { pairing_group_id: e.target.value || null } }).catch((er) => onError(er.message))}
              >
                <option value="">— sem grupo —</option>
                {groups.map((g) => <option key={g.id} value={g.id}>{g.name}</option>)}
              </Select>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
