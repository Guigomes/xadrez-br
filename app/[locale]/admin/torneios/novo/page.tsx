'use client';

import { useEffect, useMemo, useState } from 'react';
import { useRouter } from '@/i18n/navigation';
import { createClient } from '@/lib/supabase/client';
import { TournamentForm } from '@/components/tournament/tournament-form';
import { TourTriggerButton } from '@/components/admin/tour-trigger-button';
import { DimensionQuestion, Chip, CustomRangeForm } from '@/components/admin/classification-ui';
import { applyClassificationDraft } from '@/lib/utils/create-tournament-setup';
import { generateClassificationCells } from '@/lib/utils/classification-match';
import {
  AGE_PRESETS, RATING_PRESETS, CLASSIFICATION_COUNT_WARNING_THRESHOLD,
  type AgePreset, type RatingPreset,
} from '@/lib/constants/classification-presets';
import { PageSpinner } from '@/components/ui/spinner';
import { Button } from '@/components/ui/button';
import { Select } from '@/components/ui/select';
import { slugify } from '@/lib/utils/chess';
import { resolveStartDate } from '@/lib/tournament/display';
import type { TournamentFormValues } from '@/types/database';
import { useUser, useProfile } from '@/lib/hooks/use-auth';
import { useEntitlements } from '@/lib/hooks/use-entitlements';

const FORM_ID = 'new-tournament-form';

export default function NewTournamentPage() {
  const router = useRouter();
  const { user } = useUser();
  const { data: profile, isLoading: loadingProfile } = useProfile();
  const { atLimit, isLoading: loadingEntitlements } = useEntitlements();
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  // Rascunho de Classificação — nada disso existe em banco ainda (categoria
  // tem FK pro torneio, que só nasce no submit). Mesma pergunta/aparência da
  // aba Editar (components/admin/classification-setup.tsx), só que em estado
  // local até "Criar torneio".
  const [ageOn, setAgeOn] = useState(false);
  const [ratingOn, setRatingOn] = useState(false);
  const [femaleOn, setFemaleOn] = useState(false);
  // Default ligado: é o comportamento de sempre (o ranking geral existia sem
  // ninguém pedir) e o caso comum — o organizador só desmarca se as faixas
  // forem a premiação inteira.
  const [absoluteOn, setAbsoluteOn] = useState(true);
  // Duplas (docs/plano-torneio-duplas.md): sempre Absoluto, sem classificação separada.
  const [teamOn, setTeamOn] = useState(false);
  const [teamPrimary, setTeamPrimary] = useState<'match' | 'board'>('match');
  const [ageBands, setAgeBands] = useState<AgePreset[]>([]);
  const [ratingBands, setRatingBands] = useState<RatingPreset[]>([]);
  const [customAge, setCustomAge] = useState({ name: '', min: '', max: '' });
  const [customRating, setCustomRating] = useState({ name: '', min: '', max: '' });

  const previewCells = useMemo(
    () => generateClassificationCells({
      ageBands: ageOn ? ageBands : [],
      ratingBands: ratingOn ? ratingBands : [],
      female: femaleOn,
    }),
    [ageOn, ratingOn, femaleOn, ageBands, ratingBands]
  );
  const customAgeBands = ageBands.filter((b) => !AGE_PRESETS.some((p) => p.name === b.name));
  const customRatingBands = ratingBands.filter((b) => !RATING_PRESETS.some((p) => p.name === b.name));

  // Toda conta logada pode criar (migration 20261116120000); o plano diz quantos.
  const canCreate = !!profile;
  // Admin não tem teto (mesmo critério do trigger enforce_tournament_plan_limit).
  const blockedByPlan = profile?.role !== 'admin' && atLimit('tournaments.active');
  const ready = !loadingProfile && !loadingEntitlements;

  useEffect(() => {
    if (ready && profile && (!canCreate || blockedByPlan)) router.replace('/admin');
  }, [ready, profile, canCreate, blockedByPlan, router]);

  if (!ready || !profile || !canCreate || blockedByPlan) return <PageSpinner />;

  function toggleAgePreset(preset: AgePreset) {
    setAgeBands((prev) => (prev.some((b) => b.name === preset.name) ? prev.filter((b) => b.name !== preset.name) : [...prev, preset]));
  }
  function toggleRatingPreset(preset: RatingPreset) {
    setRatingBands((prev) => (prev.some((b) => b.name === preset.name) ? prev.filter((b) => b.name !== preset.name) : [...prev, preset]));
  }
  function addCustomAge() {
    if (!customAge.name.trim()) { setError('Informe o nome da faixa de idade.'); return; }
    setError('');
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
    setRatingBands((prev) => [...prev, {
      name: customRating.name.trim(),
      minRating: customRating.min ? Number(customRating.min) : null,
      maxRating: customRating.max ? Number(customRating.max) : null,
    }]);
    setCustomRating({ name: '', min: '', max: '' });
  }

  async function handleSubmit(values: TournamentFormValues) {
    if (!user) return;
    setLoading(true);
    setError('');
    try {
      const supabase = createClient();
      // Sem data de início: fica "a definir", com a data de hoje só como provisória (e no slug).
      const dates = resolveStartDate(values);
      const slug = slugify(values.name) + '-' + dates.start_date.replace(/-/g, '');
      // Torneio criado por aqui é sempre nativo — modo não é escolha do
      // organizador (torneios importados só existem via painel de dev).
      const { data: tournament, error: err } = await supabase
        .from('tournaments')
        .insert({
          ...values, ...dates, mode: 'native', slug, created_by: user.id,
          ...(teamOn ? { format: 'team', team_primary_score: teamPrimary } : {}),
        })
        .select('id').single();
      if (err) throw err;

      await applyClassificationDraft(tournament.id, teamOn
        ? { ageOn: false, ratingOn: false, femaleOn: false, absoluteOn: true, ageBands: [], ratingBands: [] }
        : { ageOn, ratingOn, femaleOn, absoluteOn, ageBands, ratingBands });

      // Direto pra aba Emparceiramento — é a única decisão que falta antes
      // de poder publicar (?criado=1 aciona o popup de aviso lá, ver
      // groups/page.tsx). Torneio nasce em rascunho: sem isso, o organizador
      // só ia notar a pendência ao tentar publicar e ver o botão travado.
      // Sem classificação separada não há emparceiramento a decidir (a aba nem aparece):
      // o torneio já nasce com o grupo Absoluto e vai para a visão geral.
      const separated = !teamOn && (ageOn || ratingOn || femaleOn);
      router.push(teamOn ? `/admin/torneios/${slug}/jogadores`
        : separated ? `/admin/torneios/${slug}/emparceiramento?criado=1` : `/admin/torneios/${slug}`);
    } catch (err: any) {
      // 23505 = chave duplicada: o slug é nome + data de início (ou de criação), então repetir os dois colide.
      setError(
        err?.code === '23505'
          ? 'Já existe um torneio com esse nome e essa data de início. Mude o nome ou a data.'
          : String(err?.message ?? '').includes('PREMIUM_REQUIRED')
            ? 'Não foi possível criar o torneio com mais de 20 participantes. Tente de novo.'
            : err.message ?? 'Erro ao criar torneio.',
      );
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="max-w-2xl">
      <div className="mb-6">
        <TourTriggerButton
          stepId="info-basica"
          label="❔ Dicas de como criar um torneio"
          className="mb-2 inline-flex rounded-full bg-brand-50 dark:bg-brand-950/50 px-2.5 py-1 text-xs font-semibold text-brand-600 dark:text-brand-400 hover:bg-brand-100 dark:hover:bg-brand-900/60 transition-colors"
        />
        <h1 className="text-2xl font-bold text-gray-900 dark:text-gray-100">Novo torneio</h1>
      </div>
      {error && (
        <p className="mb-4 rounded-lg bg-red-50 dark:bg-red-950/30 px-4 py-3 text-sm text-red-600 dark:text-red-400">
          {error}
        </p>
      )}

      <TournamentForm onSubmit={handleSubmit} loading={loading} formId={FORM_ID} teamMode={teamOn}>
        <section className="card p-5 space-y-3">
          <DimensionQuestion
            question="O torneio é em duplas?"
            on={teamOn}
            onToggle={() => setTeamOn((v) => !v)}
            hint={<>Cada confronto entre duplas tem 2 partidas. Nas rodadas ímpares joga membro 1 contra membro 1; nas pares, cruzado. Suíço ou todos contra todos entre as duplas, sem categorias.</>}
          >
            <Select label="Classificação das duplas por" value={teamPrimary} onChange={(e) => setTeamPrimary(e.target.value as 'match' | 'board')}>
              <option value="match">Pontos de confronto (vitória 2, empate 1)</option>
              <option value="board">Pontos de partida (soma das 2 partidas)</option>
            </Select>
            <p className="text-xs text-gray-500 dark:text-gray-400">
              O outro critério vira o primeiro desempate. A dupla que folga ganha o confronto (2 × 0).
              No suíço, as duplas são agrupadas por pontos de confronto para emparceirar, mesmo que a classificação use pontos de partida.
              Depois de criar, monte as duplas em Participantes.
            </p>
          </DimensionQuestion>
        </section>
        {/* Classificação antes das opções finais do formulário (ID obrigatório, por cidade, por país, público). */}
        {!teamOn && (
        <div className="space-y-4 pt-3">
        <div>
          <h2 className="text-lg font-bold text-gray-900 dark:text-gray-100">Classificação</h2>
          <p className="text-sm text-gray-500 dark:text-gray-400 mt-1">
            Ranking de premiação: cada enxadrista cai numa faixa (ou só no Absoluto),
            classificado automaticamente pelos próprios dados — idade, rating e sexo.
          </p>
        </div>

        <section className="card p-5 space-y-3" data-tour="secao-classificacao">
          <DimensionQuestion
            dataTour="pergunta-idade"
            question="Seu torneio vai ter classificação separada por idade?"
            on={ageOn}
            onToggle={() => { setAgeOn((v) => !v); if (ageOn) setAgeBands([]); }}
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
            <CustomRangeForm label="idade" value={customAge} onChange={setCustomAge} onAdd={addCustomAge} />
            {ageBands.length === 0 && <p className="text-xs text-amber-600 dark:text-amber-400">Escolha ao menos uma faixa de idade.</p>}
          </DimensionQuestion>

          <DimensionQuestion
            dataTour="pergunta-rating"
            question="Seu torneio vai ter classificação separada por rating?"
            on={ratingOn}
            onToggle={() => { setRatingOn((v) => !v); if (ratingOn) setRatingBands([]); }}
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
            <CustomRangeForm label="rating" value={customRating} onChange={setCustomRating} onAdd={addCustomRating} />
            {ratingBands.length === 0 && <p className="text-xs text-amber-600 dark:text-amber-400">Escolha ao menos uma faixa de rating.</p>}
          </DimensionQuestion>

          <DimensionQuestion
            dataTour="pergunta-feminina"
            question="Seu torneio vai ter classificação feminina?"
            on={femaleOn}
            onToggle={() => setFemaleOn((v) => !v)}
          >
            <p className="text-xs text-gray-500 dark:text-gray-400">
              Cruza com idade/rating quando marcados — ex: idade + feminina gera &quot;Sub-17&quot; e &quot;Sub-17 Feminino&quot;,
              não uma &quot;Feminino&quot; avulsa. Só feminina marcada gera &quot;Feminino&quot; sozinha.
            </p>
          </DimensionQuestion>

          {/* Só faz sentido perguntar quando há faixa: sem nenhuma, o absoluto
              é a única classificação que existe e desligá-lo deixaria o torneio
              sem ranking nenhum. */}
          {previewCells.length > 0 && (
            <DimensionQuestion
              question="Seu torneio vai ter classificação absoluta?"
              on={absoluteOn}
              onToggle={() => setAbsoluteOn((v) => !v)}
              hint={
                <>
                  O absoluto é o ranking que atravessa todas as faixas — todo enxadrista aparece nele.
                  Respondendo &quot;não&quot;, a classificação mostra só as faixas acima.
                </>
              }
            />
          )}

          {previewCells.length > 0 && (
            <div className="card p-4 space-y-3" data-tour="gerar-classificacoes">
              <p className="text-sm font-semibold text-gray-900 dark:text-gray-100">
                Prévia — {previewCells.length} classificaç{previewCells.length !== 1 ? 'ões' : 'ão'}
              </p>
              {previewCells.length > CLASSIFICATION_COUNT_WARNING_THRESHOLD && (
                <p className="text-xs text-amber-600 dark:text-amber-400">
                  {previewCells.length} classificações é bastante — confira se não cruzou dimensão demais.
                </p>
              )}
              <div className="flex flex-wrap gap-1.5">
                {previewCells.map((c) => (
                  <span key={c.name} className="rounded-full px-2.5 py-1 text-xs bg-brand-50 text-brand-700 dark:bg-brand-950/40 dark:text-brand-300">
                    {c.name}
                  </span>
                ))}
              </div>
              <p className="text-xs text-gray-400">Serão criadas junto com o torneio, ao clicar em &quot;Criar torneio&quot;.</p>
            </div>
          )}
        </section>
        </div>
        )}
      </TournamentForm>

      <div className="mt-8 pt-8 border-t border-gray-200 dark:border-gray-800" data-tour="criar">
        {/* O erro do servidor também aparece aqui: o do topo fica fora da tela pra quem
            clicou no botão do fim da página, e parecia que nada tinha acontecido. */}
        {error && (
          <p role="alert" className="mb-4 rounded-lg bg-red-50 dark:bg-red-950/30 px-4 py-3 text-sm text-red-600 dark:text-red-400">
            {error}
          </p>
        )}
        <Button type="submit" form={FORM_ID} loading={loading} size="lg" className="w-full sm:w-auto">
          Criar torneio
        </Button>
      </div>
    </div>
  );
}
