'use client';

import { forwardRef, useEffect, useState } from 'react';
import { useForm, type FieldErrors } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { Input } from '@/components/ui/input';
import { Select } from '@/components/ui/select';
import { Button } from '@/components/ui/button';
import { TiebreakOrderPicker } from '@/components/tournament/tiebreak-order-picker';
import { Gambito } from '@/components/mascot/gambito';
import { BR_STATES } from '@/lib/utils/chess';
import { useEntitlements } from '@/lib/hooks/use-entitlements';
import { useCheckinEnabled, useRegistrationPaymentEnabled } from '@/lib/hooks/use-tournament';
import {
  TIME_CONTROL_PRESETS, TIME_CONTROL_OTHER, findPresetByValue,
} from '@/lib/utils/time-control';
import type { TournamentFormValues, TiebreakKey } from '@/types/database';
import { BILLING_UI_VISIBLE } from '@/lib/billing/visibility';

/** 06:00 até 22:00, de 30 em 30 min — faixa de horário de abertura de clube/federação. */
const START_TIME_OPTIONS = Array.from({ length: (22 - 6) * 2 + 1 }, (_, i) => {
  const totalMinutes = 6 * 60 + i * 30;
  const h = String(Math.floor(totalMinutes / 60)).padStart(2, '0');
  const m = String(totalMinutes % 60).padStart(2, '0');
  return `${h}:${m}`;
});

const schema = z.object({
  name:            z.string().min(3, 'Nome muito curto'),
  description:     z.string().optional(),
  // Opcional; vazio = sem transmissão. https obrigatório (o banco também exige).
  live_broadcast_url: z.string().trim()
    .refine((v) => v === '' || /^https:\/\/\S+$/i.test(v), 'Cole o link completo, começando com https://')
    .optional().nullable(),
  live_broadcast_note: z.string().trim().max(200, 'Use até 200 caracteres').optional().nullable(),
  // Cidade, UF, organizador e data de início são opcionais: o que não for informado não aparece.
  city:            z.string().optional().nullable(),
  state:           z.string().optional().nullable(),
  venue:           z.string().optional(),
  organizer_name:  z.string().optional().nullable(),
  chief_arbiter:   z.string().optional(),
  time_control:    z.string().min(2, 'Ritmo obrigatório'),
  time_control_kind: z.enum(['bullet', 'blitz', 'rapid', 'classical', 'other']),
  tournament_type: z.enum(['swiss', 'round_robin']),
  start_date:      z.string().optional(),
  start_time:      z.string().optional(),
  end_date:        z.string().optional(),
  registration_start_date: z.string().optional(),
  registration_end_date:   z.string().optional(),
  max_participants: z.preprocess(
    (value) => value === '' || value == null ? undefined : value,
    z.coerce.number().int().min(2, 'Informe pelo menos 2 participantes').optional()
  ),
  waitlist_enabled: z.boolean(),
  checkin_enabled: z.boolean(),
  checkin_opens_at: z.string().optional(),
  checkin_closes_at: z.string().optional(),
  rounds_count:    z.coerce.number().int().min(1).max(20),
  is_public:       z.boolean(),
  is_international: z.boolean(),
  show_city_ranking: z.boolean(),
  mode:            z.enum(['native', 'imported', 'app']),
  initial_color:   z.enum(['white1', 'black1']),
  rating_kind:     z.enum(['std', 'rpd', 'blz']),
  requested_bye_score: z.coerce.number(),
  tiebreak_order: z.array(z.enum(['buchholz', 'buchholz_cut1', 'sonneborn_berger', 'wins', 'progressive'])),
  require_payment_receipt: z.boolean(),
  registration_fee_text: z.string().optional(),
  is_free: z.boolean({ required_error: 'Responda se a inscrição é gratuita' }),
  accept_online_payment: z.boolean(),
  registration_fee_cents: z.coerce.number().int().min(0).optional(),
  require_cbx_id: z.boolean(),
  is_premium: z.boolean().optional(),
}).superRefine((values, ctx) => {
  if (values.accept_online_payment && !(values.registration_fee_cents && values.registration_fee_cents > 0)) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ['registration_fee_cents'],
      message: 'Informe o valor da inscrição para aceitar pagamento online',
    });
  }

  if (values.registration_start_date && values.registration_end_date
    && values.registration_end_date < values.registration_start_date) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ['registration_end_date'],
      message: 'Encerramento das inscrições deve ser após o início das inscrições',
    });
  }

  if (values.end_date && !values.start_date) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['end_date'], message: 'Informe a data de início para usar a data de encerramento' });
  }
  if (values.end_date && values.start_date && values.end_date < values.start_date) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['end_date'], message: 'O encerramento deve ser no dia do início ou depois' });
  }

  if (values.registration_end_date && values.start_date
    && values.registration_end_date > values.start_date) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ['registration_end_date'],
      message: 'Inscrições devem encerrar até a data de início do torneio',
    });
  }
  if (values.waitlist_enabled && !values.max_participants) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['max_participants'], message: 'Defina o limite para usar lista de espera' });
  }
  if (values.checkin_opens_at && values.checkin_closes_at && values.checkin_opens_at > values.checkin_closes_at) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['checkin_closes_at'], message: 'O encerramento deve ser depois da abertura' });
  }
});

/** Converte null -> undefined em todo o objeto (ver comentário de uso abaixo). */
function stripNulls<T extends object>(obj: T | undefined): Partial<T> {
  if (!obj) return {};
  const out: any = {};
  for (const [k, v] of Object.entries(obj)) out[k] = v === null ? undefined : v;
  return out;
}

function toLocalDateTime(value: string | undefined): string | undefined {
  if (!value) return undefined;
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  const local = new Date(date.getTime() - date.getTimezoneOffset() * 60_000);
  return local.toISOString().slice(0, 16);
}

/**
 * Ordem visual dos campos que podem falhar validação — usada pra rolar até o
 * PRIMEIRO erro num submit inválido. is_free não é um input registrado (são
 * chips via setValue), então tem data-field no wrapper.
 */
const FIELD_ORDER: Array<keyof TournamentFormValues> = [
  'name', 'rounds_count',
  'time_control', 'start_date', 'end_date', 'registration_start_date', 'registration_end_date',
  'is_free',
];

const FIELD_LABELS: Partial<Record<keyof TournamentFormValues, string>> = {
  name: 'Nome do torneio',
  rounds_count: 'Número de rodadas',
  time_control: 'Ritmo de jogo',
  start_date: 'Data de início',
  end_date: 'Data de encerramento',
  registration_start_date: 'Início das inscrições',
  registration_end_date: 'Encerramento das inscrições',
  is_free: 'Inscrição gratuita',
};

interface Props {
  defaultValues?: Partial<TournamentFormValues>;
  onSubmit: (values: TournamentFormValues) => void;
  loading?: boolean;
  submitLabel?: string;
  /**
   * Quando informado, o form ganha esse id e NÃO renderiza o próprio botão
   * de salvar — quem chama coloca um `<Button type="submit" form={formId}>`
   * onde quiser (fora do form, inclusive), via o atributo HTML5 `form`. Usado
   * em edit/page.tsx pra deixar o salvar depois de Classificação e
   * Emparceiramento, que ficam fora deste componente.
   */
  formId?: string;
  /**
   * Torneio em andamento/encerrado: mostra os dados mas não deixa editar. Um
   * `<fieldset disabled>` só, em volta de tudo — desabilita nativamente todo
   * input/select/textarea/button descendente, inclusive os chips de Cobrança e
   * o TiebreakOrderPicker, sem precisar passar `disabled` campo por campo (e
   * sem risco de esquecer um campo novo depois). Quem chama também precisa
   * esconder o próprio botão de salvar quando usa `formId` — ele fica FORA do
   * form (atributo HTML5 `form`), logo fora do fieldset.
   */
  readOnly?: boolean;
  /** Torneio importado não tem Premium (o limite de participantes é só do nativo). */
  hidePremium?: boolean;
  /**
   * Conteúdo extra antes das opções finais (ID CBX obrigatório, internacional, por cidade e
   * público), que ficam sempre no fim. A criação põe a Classificação aqui.
   */
  children?: React.ReactNode;
  /** Torneio de duplas (fase 1): o sistema é sempre todos contra todos entre as duplas. */
  teamMode?: boolean;
}

export function TournamentForm({ defaultValues, onSubmit, loading, submitLabel = 'Salvar', formId, readOnly = false, hidePremium = false, children, teamMode = false }: Props) {
  const entitlements = useEntitlements();
  const showPremium = BILLING_UI_VISIBLE && !hidePremium && (defaultValues?.mode ?? 'native') === 'native';
  const lacksOnlinePayment = !entitlements.isLoading && !entitlements.can('registration.payment');
  const normalizedDefaults = stripNulls(defaultValues);
  normalizedDefaults.checkin_opens_at = toLocalDateTime(normalizedDefaults.checkin_opens_at);
  normalizedDefaults.checkin_closes_at = toLocalDateTime(normalizedDefaults.checkin_closes_at);
  // Data a definir: a data gravada é só provisória e o campo aparece vazio.
  if ((defaultValues as { start_date_pending?: boolean } | undefined)?.start_date_pending) {
    normalizedDefaults.start_date = undefined;
    normalizedDefaults.end_date = undefined;
  }
  const {
    register, handleSubmit, watch, setValue, getValues,
    formState: { errors, isSubmitted },
  } = useForm<TournamentFormValues>({
    resolver: zodResolver(schema),
    defaultValues: {
      tournament_type: 'swiss',
      rounds_count: 6,
      is_public: true,
      is_international: false,
      show_city_ranking: false,
      mode: 'native',
      rating_kind: 'std',
      time_control_kind: 'other',
      requested_bye_score: 0.5,
      tiebreak_order: ['buchholz', 'buchholz_cut1', 'sonneborn_berger'],
      require_payment_receipt: false,
      accept_online_payment: false,
      waitlist_enabled: false,
      checkin_enabled: false,
      require_cbx_id: false,
      is_premium: false,
      // Torneio novo já vem como inscrição gratuita (pedido do dono, 2026-12-11);
      // na edição vale o que está gravado (defaultValues abaixo sobrescreve).
      is_free: true,
      // stripNulls: defaultValues vem direto da linha do banco (edit/page.tsx
      // passa o torneio inteiro) — colunas opcionais sem valor chegam como
      // null, mas o schema só aceita string | undefined nesses campos
      // (z.string().optional() rejeita null). Sem isso, editar um torneio
      // sem data de inscrição preenchida, por exemplo, falhava a validação
      // sem nenhum aviso visível e "Salvar alterações" nunca completava.
      ...normalizedDefaults,
      initial_color: 'white1',
    },
  });

  // Duplas: o sistema fica fixo em todos contra todos (o seletor fica escondido).
  useEffect(() => {
    if (teamMode) setValue('tournament_type', 'round_robin');
  }, [teamMode, setValue]);

  const isFree = watch('is_free');
  // Interruptor global: com o pagamento online desligado, o formulário mostra só o fluxo manual.
  const paymentFeature = useRegistrationPaymentEnabled().data === true;
  const acceptOnlinePayment = watch('accept_online_payment') && paymentFeature;
  const registrationFeeCents = watch('registration_fee_cents');
  const maxParticipants = watch('max_participants');
  const checkinEnabled = watch('checkin_enabled');
  // Interruptor global: desligado, a opção some do formulário e o valor salvo do torneio fica intacto.
  const checkinFeature = useCheckinEnabled().data === true;

  // Estado do select de ritmo: valor do preset, sentinela "Outro" ou vazio.
  const initialPreset = findPresetByValue(defaultValues?.time_control);
  const [tcChoice, setTcChoice] = useState<string>(
    initialPreset ? initialPreset.value
      : defaultValues?.time_control ? TIME_CONTROL_OTHER
      : ''
  );
  const isOtherTc = tcChoice === TIME_CONTROL_OTHER;
  // Enquanto o organizador não trocar o rating na mão, o preset de ritmo
  // sugere o rating de seed. Depois de um ajuste manual, para de sugerir.
  const [ratingTouched, setRatingTouched] = useState(false);

  function onTcChange(choice: string) {
    setTcChoice(choice);
    if (choice === TIME_CONTROL_OTHER) {
      setValue('time_control', '', { shouldDirty: true });
      setValue('time_control_kind', 'other', { shouldDirty: true });
      return;
    }
    const preset = TIME_CONTROL_PRESETS.find((p) => p.value === choice);
    if (!preset) return;
    setValue('time_control', preset.value, { shouldDirty: true, shouldValidate: true });
    setValue('time_control_kind', preset.kind, { shouldDirty: true });
    if (!ratingTouched) {
      setValue('rating_kind', preset.suggestedRatingKind, { shouldDirty: true });
    }
  }

  // Primeiro os campos conhecidos na ordem da tela, depois qualquer outro com erro (limite de
  // participantes, valor da inscrição, check-in…): antes esses falhavam sem aviso nenhum.
  const orderedErrorKeys = (errs: FieldErrors<TournamentFormValues>) => {
    const keys = Object.keys(errs) as Array<keyof TournamentFormValues>;
    return [...FIELD_ORDER.filter((f) => keys.includes(f)), ...keys.filter((k) => !FIELD_ORDER.includes(k))];
  };
  const erroredFields = orderedErrorKeys(errors);

  function scrollToField(field: keyof TournamentFormValues): boolean {
    if (typeof document === 'undefined') return false;
    const el = document.querySelector<HTMLElement>(
      `[name="${field}"], [data-field="${field}"]`
    );
    if (!el) return false;
    el.scrollIntoView({ behavior: 'smooth', block: 'center' });
    if (typeof (el as HTMLInputElement).focus === 'function') {
      try { (el as HTMLInputElement).focus({ preventScroll: true }); } catch { el.focus(); }
    }
    return true;
  }

  // Recebe os erros do próprio submit: o `errors` do render ainda está vazio no primeiro clique
  // (o botão "Criar torneio" fica no fim da página, então sem rolar parecia não responder).
  function onInvalid(fieldErrors: FieldErrors<TournamentFormValues>) {
    const [first] = orderedErrorKeys(fieldErrors);
    if (first && scrollToField(first)) return;
    // Campo sem elemento próprio na tela: leva ao topo do formulário, onde está o aviso.
    document.getElementById(formId ?? 'tournament-form')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  return (
    <form
      id={formId ?? 'tournament-form'}
      onSubmit={handleSubmit((values) => {
        const payload: TournamentFormValues = {
          ...values,
          // O campo oculto ou travado não altera o estado Premium já gravado.
          is_premium: showPremium && !defaultValues?.is_premium ? values.is_premium : undefined,
          city: values.city?.trim() || null,
          state: values.state || null,
          organizer_name: values.organizer_name?.trim() || null,
          start_date: values.start_date || undefined,
          start_time: values.start_time || undefined,
          // null (não undefined) pra apagar o link ao editar — undefined não mexe na coluna.
          live_broadcast_url: values.live_broadcast_url?.trim() || null,
          live_broadcast_note: values.live_broadcast_note?.trim() || null,
          end_date: values.end_date || undefined,
          registration_start_date: values.registration_start_date || undefined,
          registration_end_date: values.registration_end_date || undefined,
          max_participants: values.max_participants || undefined,
          checkin_opens_at: values.checkin_opens_at ? new Date(values.checkin_opens_at).toISOString() : undefined,
          checkin_closes_at: values.checkin_closes_at ? new Date(values.checkin_closes_at).toISOString() : undefined,
        };
        onSubmit(payload);
      }, onInvalid)}
      className="space-y-5"
    >
      <div className="relative overflow-hidden rounded-xl border border-brand-100 bg-brand-50/70 px-4 py-4 pr-24 dark:border-brand-900 dark:bg-brand-950/25 sm:pr-36">
        <div className="max-w-lg">
          <p className="font-semibold text-brand-900 dark:text-brand-100">
            {readOnly ? 'O Gambito está de olho nos detalhes' : 'Revise os dados antes de criar o torneio'}
          </p>
          <p className="mt-1 text-sm text-brand-800/80 dark:text-brand-200/80">
            Confira as informações do evento, as regras e a cobrança antes de salvar.
          </p>
        </div>
        <Gambito
          pose={readOnly ? 'investigando' : 'pareamento'}
          alt=""
          className="absolute -bottom-5 right-1 w-24 sm:-bottom-8 sm:right-4 sm:w-36"
        />
      </div>
      {/* min-w-0: fieldset tem `min-width: min-content` por padrão, o que
          estoura os grids de 2 colunas de dentro em tela estreita. */}
      <fieldset disabled={readOnly} className="min-w-0 space-y-5">
      {isSubmitted && erroredFields.length > 0 && (
        <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 dark:border-red-900 dark:bg-red-950/30">
          <p className="text-sm font-medium text-red-700 dark:text-red-400">
            {erroredFields.length} campo{erroredFields.length > 1 ? 's precisam' : ' precisa'} de atenção.
          </p>
          <button
            type="button"
            onClick={() => scrollToField(erroredFields[0])}
            className="mt-1 text-sm text-red-600 underline hover:text-red-700 dark:text-red-400"
          >
            Ir para {FIELD_LABELS[erroredFields[0]] ?? 'o primeiro erro'}
          </button>
        </div>
      )}

      {/* Basic info */}
      <div className="card p-5 space-y-4" data-tour="info-basica">
        <h2 className="font-semibold text-gray-900 dark:text-gray-100">Informações do evento</h2>
        <Input label="Nome do torneio *" error={errors.name?.message} {...register('name')} />
        <div>
          <label className="text-sm font-medium text-gray-700 dark:text-gray-300 block mb-1">
            Descrição
          </label>
          <textarea
            className="w-full rounded-lg border border-gray-300 dark:border-gray-700 bg-white dark:bg-gray-900 px-3 py-2 text-sm text-gray-900 dark:text-gray-100 placeholder-gray-400 focus:outline-none focus:ring-2 focus:ring-brand-500 resize-none"
            rows={3}
            placeholder="Informações sobre categorias, premiação, etc."
            {...register('description')}
          />
        </div>
        <div className="grid grid-cols-2 gap-3">
          <Input label="Cidade" error={errors.city?.message} {...register('city')} />
          <Select label="Estado" error={errors.state?.message} {...register('state')}>
            <option value="">Não informar</option>
            {BR_STATES.map((s) => <option key={s.uf} value={s.uf}>{s.uf}</option>)}
          </Select>
        </div>
        <Input label="Local (endereço/clube)" {...register('venue')} />
        <Input
          label="Transmissão ao vivo (opcional)"
          placeholder="https://lichess.org/broadcast/..."
          hint="Link da transmissão da organização. Do Lichess, aparece dentro da aba Acompanhe ao Vivo; de outros sites, como botão para abrir."
          error={errors.live_broadcast_url?.message}
          {...register('live_broadcast_url')}
        />
        <Input
          label="Observação da transmissão (opcional)"
          placeholder="Ex.: São transmitidas as 15 primeiras mesas."
          hint="Aparece no aviso da aba Acompanhe ao Vivo."
          error={errors.live_broadcast_note?.message}
          {...register('live_broadcast_note')}
        />
      </div>

      {/* Organizer */}
      <div className="card p-5 space-y-4" data-tour="organizacao">
        <h2 className="font-semibold text-gray-900 dark:text-gray-100">Organização</h2>
        <Input label="Organizador" error={errors.organizer_name?.message} {...register('organizer_name')} />
        <Input label="Árbitro-chefe" {...register('chief_arbiter')} />
      </div>

      {/* Format */}
      <div className="card p-5 space-y-4" data-tour="formato">
        <h2 className="font-semibold text-gray-900 dark:text-gray-100">Formato e datas</h2>
        <div className="grid grid-cols-2 gap-3">
          <div className={teamMode ? 'hidden' : undefined}>
            <Select label="Sistema *" {...register('tournament_type')}>
              <option value="swiss">Suíço</option>
              <option value="round_robin">Todos contra todos</option>
            </Select>
          </div>
          {teamMode && (
            <div className="flex flex-col gap-1">
              <span className="text-sm font-medium text-gray-700 dark:text-gray-300">Sistema</span>
              <p className="text-sm text-gray-900 dark:text-gray-100">Todos contra todos entre as duplas</p>
              <p className="text-xs text-gray-500 dark:text-gray-400">O número de rodadas sai do número de duplas.</p>
            </div>
          )}
          <Input
            label="Número de rodadas *"
            type="number"
            min={1}
            max={20}
            error={errors.rounds_count?.message}
            {...register('rounds_count')}
          />
        </div>

        <div data-field="time_control">
          <Select
            label="Ritmo de jogo *"
            value={tcChoice}
            onChange={(e) => onTcChange(e.target.value)}
          >
            <option value="">Selecionar...</option>
            {TIME_CONTROL_PRESETS.map((p) => (
              <option key={p.value} value={p.value}>{p.label}</option>
            ))}
            <option value={TIME_CONTROL_OTHER}>Outro (personalizado)</option>
          </Select>
          {isOtherTc && (
            <div className="mt-3">
              <Input
                label="Ritmo personalizado *"
                placeholder='Ex: G/30+10 ou 90"+30"'
                error={errors.time_control?.message}
                hint="Use notação padrão, ex: G/30+10 (30 min + 10 seg por lance)"
                {...register('time_control')}
              />
            </div>
          )}
          {!isOtherTc && errors.time_control && (
            <p className="mt-1 text-xs text-red-600 dark:text-red-400">{errors.time_control.message}</p>
          )}
        </div>

        <div className="grid grid-cols-2 gap-3">
          <Input
            label="Data de início" type="date" error={errors.start_date?.message}
            {...register('start_date', {
              // Maioria dos torneios começa e termina no mesmo dia — só
              // preenche sozinho enquanto o organizador não mexeu no campo
              // de encerramento (não sobrescreve escolha manual).
              onChange: (e) => {
                if (!getValues('end_date')) setValue('end_date', e.target.value);
              },
            })}
          />
          <Input label="Data de encerramento" type="date" error={errors.end_date?.message} {...register('end_date')} />
        </div>
        <p className="-mt-2 text-xs text-gray-500 dark:text-gray-400">
          Ainda não sabe a data? Deixe em branco: ela vira o dia em que você iniciar o torneio.
        </p>
        <Select label="Horário de início (opcional)" {...register('start_time')}>
          <option value="">Não informado</option>
          {START_TIME_OPTIONS.map((t) => <option key={t} value={t}>{t}</option>)}
        </Select>

        <div className="pt-2 border-t border-gray-100 dark:border-gray-800">
          <p className="text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">Período de inscrições</p>
          <div className="grid grid-cols-2 gap-3">
            <Input
              label="Início"
              type="date"
              error={errors.registration_start_date?.message}
              {...register('registration_start_date')}
            />
            <Input
              label="Encerramento"
              type="date"
              error={errors.registration_end_date?.message}
              {...register('registration_end_date')}
            />
          </div>
        </div>

        <div className="space-y-3 border-t border-gray-100 pt-4 dark:border-gray-800">
          <Input
            label="Limite de participantes"
            type="number"
            min={2}
            placeholder="Sem limite"
            hint="Pode ser alterado depois. Deixe vazio para aceitar inscrições sem limite."
            error={errors.max_participants?.message}
            {...register('max_participants', {
              onChange: (event) => {
                if (!event.target.value) setValue('waitlist_enabled', false, { shouldDirty: true });
              },
            })}
          />
          <label className={`flex items-start gap-3 ${maxParticipants ? 'cursor-pointer' : 'opacity-50'}`}>
            <input
              type="checkbox"
              className="mt-0.5 h-5 w-5 rounded border-gray-300 text-brand-600 focus:ring-brand-500"
              disabled={!maxParticipants}
              {...register('waitlist_enabled')}
            />
            <span>
              <span className="block text-sm font-medium text-gray-900 dark:text-gray-100">Ativar lista de espera</span>
              <span className="block text-sm text-gray-500 dark:text-gray-400">Novas inscrições entram na fila quando as vagas acabarem.</span>
            </span>
          </label>
        </div>
      </div>

      {/* Gerenciamento — antes de Cobrança: são as decisões de operação do
          torneio (rating de seed, desempate, exigência de ID). O modo do
          torneio (nativo/importado) é implícito: toda criação é nativa. */}
      <div className="card p-5 space-y-4" data-tour="gerenciamento">
        <h2 className="font-semibold text-gray-900 dark:text-gray-100">Regras e critérios</h2>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          <Select
            label="Rating para seed"
            {...register('rating_kind', { onChange: () => setRatingTouched(true) })}
          >
            <option value="std">Clássico</option>
            <option value="rpd">Rápido</option>
            <option value="blz">Blitz</option>
          </Select>
          <Select label="Bye solicitado" {...register('requested_bye_score')}>
            <option value="0.5">½ ponto só na 1ª rodada</option>
            <option value="0">0 pontos em todas as rodadas</option>
          </Select>
        </div>
        <p className="text-xs text-gray-500 dark:text-gray-400">
          {!ratingTouched && tcChoice && tcChoice !== TIME_CONTROL_OTHER
            ? 'Rating sugerido pelo ritmo — pode trocar. '
            : ''}
          Podem ser editadas até a 1ª rodada ser publicada.
        </p>

        <TiebreakOrderPicker
          value={watch('tiebreak_order') as TiebreakKey[]}
          onChange={(v) => setValue('tiebreak_order', v, { shouldDirty: true })}
        />
        {checkinFeature && (
          <>
          <label className="flex items-start gap-3 cursor-pointer pt-2 border-t border-gray-100 dark:border-gray-800">
            <input
              type="checkbox"
              className="h-5 w-5 mt-0.5 rounded border-gray-300 text-brand-600 focus:ring-brand-500"
              {...register('checkin_enabled')}
            />
            <span>
              <span className="block text-sm font-medium text-gray-900 dark:text-gray-100">Check-in digital</span>
              <span className="block text-sm text-gray-500 dark:text-gray-400">Enxadristas vinculados à conta poderão confirmar presença.</span>
            </span>
          </label>
          {checkinEnabled && (
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <Input label="Abertura do check-in" type="datetime-local" {...register('checkin_opens_at')} />
              <Input label="Encerramento do check-in" type="datetime-local" error={errors.checkin_closes_at?.message} {...register('checkin_closes_at')} />
            </div>
          )}
          </>
        )}
      </div>

      {/* Cobrança — card próprio, depois de Gerenciamento. */}
      <div className="card p-5 space-y-3" data-tour="pergunta-gratuita" data-field="is_free">
        <h2 className="font-semibold text-gray-900 dark:text-gray-100">Cobrança</h2>
        <div className="flex items-center justify-between gap-3">
          <p className="text-sm font-medium text-gray-900 dark:text-gray-100">Seu torneio tem inscrição gratuita?</p>
          <div className="flex gap-1.5 shrink-0">
            <Chip
              active={isFree === true}
              onClick={() => {
                setValue('is_free', true, { shouldDirty: true, shouldValidate: true });
                setValue('require_payment_receipt', false, { shouldDirty: true });
              }}
            >
              Sim
            </Chip>
            <Chip
              active={isFree === false}
              onClick={() => setValue('is_free', false, { shouldDirty: true, shouldValidate: true })}
            >
              Não
            </Chip>
          </div>
        </div>
        {errors.is_free && (
          <p className="text-xs text-red-600 dark:text-red-400">{errors.is_free.message}</p>
        )}
        {isFree === false && (
          <div className="space-y-4 pt-1">
            {paymentFeature && (
              <label className="flex items-start gap-3 cursor-pointer">
                <input
                  type="checkbox"
                  className="h-5 w-5 mt-0.5 rounded border-gray-300 text-brand-600 focus:ring-brand-500"
                  {...register('accept_online_payment', {
                    onChange: (e) => {
                      if (e.target.checked) setValue('require_payment_receipt', false, { shouldDirty: true });
                    },
                  })}
                />
                <div>
                  <p className="font-medium text-gray-900 dark:text-gray-100 text-sm">Aceitar pagamento online na inscrição</p>
                  <p className="text-xs text-gray-500 dark:text-gray-400 mt-0.5">
                    O inscrito paga a taxa na hora via Pix/cartão (Asaas), sem precisar anexar comprovante.
                    {BILLING_UI_VISIBLE && lacksOnlinePayment && ' Requer plano com essa funcionalidade liberada.'}
                  </p>
                </div>
              </label>
            )}

            {acceptOnlinePayment ? (
              <Input
                label="Valor da inscrição (R$)"
                type="number"
                step="0.01"
                min="0"
                placeholder="50.00"
                value={registrationFeeCents != null ? (registrationFeeCents / 100).toFixed(2) : ''}
                onChange={(e) => {
                  const reais = parseFloat(e.target.value);
                  setValue('registration_fee_cents', Number.isFinite(reais) ? Math.round(reais * 100) : undefined, {
                    shouldDirty: true, shouldValidate: true,
                  });
                }}
                error={errors.registration_fee_cents?.message}
              />
            ) : (
              <>
                <Input
                  label="Valor da inscrição"
                  placeholder='Ex: R$50 (Absoluto) / R$30 (Sub-14)'
                  {...register('registration_fee_text')}
                />
                <label className="flex items-start gap-3 cursor-pointer">
                  <input
                    type="checkbox"
                    className="h-5 w-5 mt-0.5 rounded border-gray-300 text-brand-600 focus:ring-brand-500"
                    {...register('require_payment_receipt')}
                  />
                  <div>
                    <p className="font-medium text-gray-900 dark:text-gray-100 text-sm">Exigir comprovante de pagamento</p>
                    <p className="text-xs text-gray-500 dark:text-gray-400 mt-0.5">
                      A inscrição só é aceita com o comprovante anexado.
                    </p>
                  </div>
                </label>
              </>
            )}
          </div>
        )}
      </div>

      {/* Premium: escolhido aqui ou depois (upgrade); nunca volta ao padrão. Só torneio nativo. */}
      {showPremium && (
        <div className="card p-5" data-tour="premium">
          <label className="flex cursor-pointer items-start gap-3">
            <input
              type="checkbox"
              disabled={!!defaultValues?.is_premium}
              className="mt-0.5 h-5 w-5 rounded border-gray-300 text-brand-600 focus:ring-brand-500"
              {...register('is_premium')}
            />
            <span>
              <span className="block text-sm font-medium text-gray-900 dark:text-gray-100">
                Torneio Premium{defaultValues?.is_premium ? ' (ativo)' : ''}
              </span>
              <span className="block text-xs text-gray-500 dark:text-gray-400">
                Libera mais de 20 participantes. Pode ser ligado agora ou depois, mas um torneio Premium não volta ao padrão.
                Exige assinatura do Organizador ou o teste gratuito (em Planos).
              </span>
            </span>
          </label>
        </div>
      )}

      {children}

      {/* Opções finais: sempre no fim do formulário (depois da Classificação, na criação). */}
      <div className="card p-5 space-y-4" data-tour="visibilidade">
        <h2 className="font-semibold text-gray-900 dark:text-gray-100">Inscrição e divulgação</h2>
        <FinalOption label="ID CBX obrigatório" hint="A inscrição pública só é aceita com o ID CBX preenchido." {...register('require_cbx_id')} />
        <FinalOption label="Torneio internacional" hint="Mostra o país dos enxadristas, o filtro por país e a aba de desempenho por país." {...register('is_international')} />
        <FinalOption label="Desempenho por cidade" hint={'Mostra a aba "Por cidade", que soma os resultados pela cidade de cada enxadrista. Útil em festivais e circuitos regionais.'} {...register('show_city_ranking')} />
        <FinalOption label="Torneio público" hint="Torneios públicos aparecem na listagem do site. Desmarcado, o torneio só é visto por quem tem o link." {...register('is_public')} />
      </div>
      </fieldset>

      {!formId && !readOnly && (
        <div data-tour="criar">
          <Button type="submit" loading={loading} size="lg" className="w-full sm:w-auto">
            {submitLabel}
          </Button>
        </div>
      )}
    </form>
  );
}

/** Caixa de marcar das opções finais (nome + explicação). */
const FinalOption = forwardRef<HTMLInputElement, React.InputHTMLAttributes<HTMLInputElement> & { label: string; hint: string }>(
  ({ label, hint, ...props }, ref) => (
    <label className="flex cursor-pointer items-start gap-3">
      <input ref={ref} type="checkbox" className="mt-0.5 h-5 w-5 shrink-0 rounded border-gray-300 text-brand-600 focus:ring-brand-500" {...props} />
      <span>
        <span className="block text-sm font-medium text-gray-900 dark:text-gray-100">{label}</span>
        <span className="block text-xs text-gray-500 dark:text-gray-400">{hint}</span>
      </span>
    </label>
  ),
);
FinalOption.displayName = 'FinalOption';

/** Mesmo estilo das perguntas Sim/Não da tela de Classificação (groups/page.tsx). */
function Chip({ active, onClick, children }: { active: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`min-h-11 rounded-full px-4 py-2 text-sm font-medium transition-colors ${
        active
          ? 'bg-brand-600 text-white'
          : 'bg-gray-100 text-gray-600 hover:bg-gray-200 dark:bg-gray-800 dark:text-gray-400 dark:hover:bg-gray-700'
      }`}
    >
      {children}
    </button>
  );
}
