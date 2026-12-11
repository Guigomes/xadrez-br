'use client';

import { useEffect, useMemo, useState } from 'react';
import { Link, useRouter } from '@/i18n/navigation';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { createClient } from '@/lib/supabase/client';
import { Input } from '@/components/ui/input';
import { Select } from '@/components/ui/select';
import { Button } from '@/components/ui/button';
import { BR_STATES } from '@/lib/utils/chess';
import { deriveCategory, type CategoryCandidate } from '@/lib/utils/classification-match';
import { useCbxLookup } from '@/lib/hooks/use-cbx-lookup';
import { CbxLookupHint } from '@/components/player/cbx-lookup-hint';
import { relationLabel, type AccountPlayer } from '@/lib/account-players';

const CURRENT_YEAR = new Date().getFullYear();
const MAX_RECEIPT_BYTES = 5 * 1024 * 1024;
const RECEIPT_TYPES = ['image/jpeg', 'image/png', 'image/webp', 'application/pdf'];

// birth_year usa valueAsNumber (register mais abaixo) — input number vazio
// vira NaN, não '', antes de chegar aqui. Sem tratar isso, deixar "Ano de
// nascimento" em branco quebrava a validação em silêncio (zod rejeitava NaN)
// e a inscrição nunca era enviada, sem nenhum erro visível pro inscrito.
const emptyToUndef = (v: unknown) => (v === '' || v == null || (typeof v === 'number' && Number.isNaN(v)) ? undefined : v);

const schema = z.object({
  full_name:  z.string().min(5, 'Informe o nome completo'),
  birth_year: z.preprocess(emptyToUndef,
    z.coerce.number().int().min(1900, 'Ano inválido').max(CURRENT_YEAR, 'Ano inválido').optional()),
  sex:        z.enum(['m', 'w']).optional().or(z.literal('')),
  city:       z.string().optional(),
  state:      z.string().optional(),
  club_or_school: z.string().optional(),
  federation: z.string().length(3, 'Use a sigla de 3 letras (ex: BRA)').default('BRA'),
  fide_id:    z.string().regex(/^\d*$/, 'Apenas números').optional(),
  cbx_id:     z.string().regex(/^\d*$/, 'Apenas números').optional(),
  email:      z.string().email('E-mail inválido').optional().or(z.literal('')),
  phone:      z.string().optional(),
  category_id: z.string().optional(),
  cpf_cnpj:   z.string().optional(),
});

type FormValues = z.infer<typeof schema>;

/** Campos do enxadrista no formulário a partir da ficha da conta (vazio = outra pessoa). */
function playerFormValues(p: AccountPlayer | null) {
  return {
    full_name: p?.full_name ?? '',
    birth_year: p?.birth_year ?? undefined,
    sex: (p?.sex ?? '') as FormValues['sex'],
    city: p?.city ?? '',
    state: p?.state ?? '',
    club_or_school: p?.club_or_school ?? '',
    federation: p?.federation ?? 'BRA',
    fide_id: p?.fide_id ?? '',
    cbx_id: p?.cbx_id ?? '',
  };
}


export interface RegistrationClassification extends CategoryCandidate {
  name: string;
}

interface Props {
  tournamentId: string;
  tournamentSlug: string;
  classifications: RegistrationClassification[];
  /** Ano do início do torneio — usado pra derivar idade (convenção CBX: ano do torneio - ano de nascimento). */
  tournamentStartYear: number | null;
  requirePaymentReceipt?: boolean;
  registrationFeeText?: string | null;
  isFree?: boolean;
  /** migration 078: inscrito paga a taxa na hora via Asaas — substitui o comprovante manual quando true. */
  acceptOnlinePayment?: boolean;
  registrationFeeCents?: number | null;
  requireCbxId?: boolean;
  /** migration 065: false = o torneio premia só as faixas, então o aviso de "vai concorrer em" não menciona o absoluto. */
  hasAbsoluteClassification?: boolean;
  /** Há sessão: oferece salvar "outra pessoa" na conta. */
  signedIn?: boolean;
  /** Enxadristas da conta (Meus enxadristas): escolher um preenche o formulário. */
  accountPlayers?: AccountPlayer[];
  /** E-mail da conta, sugerido no contato. */
  accountEmail?: string | null;
  /** Telefone da conta (user_profiles.phone): preenche o contato; a inscrição salva o que for enviado. */
  accountPhone?: string | null;
  /** Enxadristas da conta que já estão no torneio (inscrição não rejeitada de qualquer conta ou participante): ficam fora da escolha. */
  registeredAccountPlayerIds?: string[];
  maxParticipants?: number | null;
  reservedParticipants?: number;
  waitlistEnabled?: boolean;
}

export function RegistrationForm({
  tournamentId, tournamentSlug, classifications, tournamentStartYear,
  requirePaymentReceipt = false, registrationFeeText, isFree = false, requireCbxId = false,
  acceptOnlinePayment = false, registrationFeeCents = null,
  hasAbsoluteClassification = true,
  signedIn = false, accountPlayers = [], accountEmail = null, accountPhone = null, registeredAccountPlayerIds = [],
  maxParticipants = null, reservedParticipants = 0, waitlistEnabled = false,
}: Props) {
  const payOnline = acceptOnlinePayment && !isFree;
  const router = useRouter();
  const [receipt, setReceipt] = useState<File | null>(null);
  const [receiptError, setReceiptError] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [submitted, setSubmitted] = useState(false);
  const [joinedWaitlist, setJoinedWaitlist] = useState(false);
  const [error, setError] = useState('');
  // Enquanto o inscrito não mexe manualmente no dropdown, ele segue a
  // pré-seleção derivada de ano de nascimento/sexo. Depois que ele escolhe,
  // paramos de sobrescrever — é uma sugestão, não uma trava.
  const [categoryTouched, setCategoryTouched] = useState(false);
  // Enxadrista da conta escolhido ('other' = outra pessoa, digitada à mão).
  // Inscritos agora, antes de a página recarregar a lista do servidor.
  const [justRegistered, setJustRegistered] = useState<string[]>([]);
  const registered = new Set([...registeredAccountPlayerIds, ...justRegistered]);
  const nextToRegister = (done: Set<string>) => accountPlayers.find((p) => !done.has(p.id))?.id ?? 'other';
  const [chosen, setChosen] = useState<string>(() => nextToRegister(new Set(registeredAccountPlayerIds)));
  const available = accountPlayers.filter((p) => !registered.has(p.id));
  const alreadyIn = accountPlayers.filter((p) => registered.has(p.id));
  // Desmarcado por padrão: muita inscrição de "outra pessoa" é única (um amigo) e não precisa ficar na conta.
  const [saveToAccount, setSaveToAccount] = useState(false);
  const chosenPlayer = accountPlayers.find((p) => p.id === chosen) ?? null;

  const { register, handleSubmit, watch, setValue, formState: { errors } } = useForm<FormValues>({
    resolver: zodResolver(schema),
    defaultValues: {
      ...playerFormValues(chosenPlayer),
      email: accountEmail || '',
      phone: accountPhone || '',
      category_id: undefined,
      cpf_cnpj: '',
    },
  });

  function choose(id: string) {
    setChosen(id);
    setCategoryTouched(false);
    const values = playerFormValues(accountPlayers.find((p) => p.id === id) ?? null);
    for (const [key, value] of Object.entries(values) as [keyof typeof values, (typeof values)[keyof typeof values]][]) {
      setValue(key, value as never, { shouldValidate: false, shouldDirty: true });
    }
  }

  // A lista do servidor mudou (inscrição em lote, outra aba): o escolhido já inscrito dá lugar ao próximo.
  const registeredKey = [...registered].sort().join(',');
  useEffect(() => {
    if (chosen !== 'other' && registered.has(chosen)) choose(nextToRegister(registered));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [registeredKey]);

  const watchedSex = watch('sex');
  const watchedBirthYear = watch('birth_year');
  const watchedCategoryId = watch('category_id');
  // Digitou o ID CBX: busca primeiro no nosso cadastro e, se não houver, na CBX, e
  // preenche os dados do enxadrista com o que vier.
  const cbxLookup = useCbxLookup(watch('cbx_id'), (found) => {
    // Substitui tudo (vazio quando a fonte não sabe): trocar de ID não pode deixar
    // FIDE/sexo/escola do enxadrista consultado antes.
    const opts = { shouldValidate: true, shouldDirty: true };
    setValue('full_name', found.full_name, opts);
    setValue('birth_year', found.birth_year ?? undefined, opts);
    setValue('sex', found.sex ?? '', opts);
    setValue('city', found.city ?? '', opts);
    setValue('state', found.state ?? '', opts);
    setValue('club_or_school', found.club_or_school ?? '', opts);
    setValue('federation', found.federation ?? 'BRA', opts);
    setValue('fide_id', found.fide_id ?? '', opts);
  // O CBX que veio da ficha escolhida não é consultado de novo (não sobrescreve a ficha).
  }, { initialId: chosenPlayer?.cbx_id || '' });

  // Espelho client-side de derive_player_category (035) — mesma regra, mesmo
  // desempate por especificidade. Só usa birth_year/sex: rating não é
  // capturado neste formulário (025), então recorte por rating nunca
  // pré-seleciona aqui — o organizador ajusta depois em Participantes.
  const derivedCategory = useMemo(() => {
    if (classifications.length === 0) return null;
    const birthYear = typeof watchedBirthYear === 'number' && !Number.isNaN(watchedBirthYear)
      ? watchedBirthYear
      : null;
    return deriveCategory(
      classifications,
      { sex: (watchedSex || null) as 'm' | 'w' | null, birthYear, ratingStd: null },
      tournamentStartYear
    );
  }, [classifications, watchedSex, watchedBirthYear, tournamentStartYear]);

  useEffect(() => {
    if (categoryTouched || !derivedCategory) return;
    setValue('category_id', derivedCategory.id, { shouldValidate: true });
  }, [derivedCategory, categoryTouched, setValue]);

  const selectedClassificationName = classifications.find((c) => c.id === watchedCategoryId)?.name ?? null;

  function handleReceiptChange(e: React.ChangeEvent<HTMLInputElement>) {
    setReceiptError('');
    const file = e.target.files?.[0] ?? null;
    if (file && file.size > MAX_RECEIPT_BYTES) {
      setReceiptError('Arquivo muito grande (máximo 5 MB).');
      setReceipt(null);
      return;
    }
    if (file && !RECEIPT_TYPES.includes(file.type)) {
      setReceiptError('Formato não suportado (use JPG, PNG, WebP ou PDF).');
      setReceipt(null);
      return;
    }
    setReceipt(file);
  }

  async function onSubmit(values: FormValues) {
    if (classifications.length > 0 && !values.category_id) {
      setError('Selecione sua classificação.');
      return;
    }
    if (requireCbxId && !values.cbx_id) {
      setError('Este torneio exige o ID CBX para concluir a inscrição.');
      return;
    }
    if (payOnline) {
      if (!values.cpf_cnpj?.trim()) {
        setError('Informe seu CPF ou CNPJ para pagar a inscrição.');
        return;
      }
      if (!values.email?.trim()) {
        setError('Informe seu e-mail para pagar a inscrição.');
        return;
      }
    } else if (!isFree && requirePaymentReceipt && !receipt) {
      setError('Este torneio exige o comprovante de pagamento para concluir a inscrição.');
      return;
    }
    setSubmitting(true);
    setError('');
    try {
      const supabase = createClient();

      let payment_receipt_path: string | null = null;
      if (receipt) {
        const ext = receipt.name.split('.').pop()?.toLowerCase() ?? 'bin';
        const path = `${tournamentId}/${crypto.randomUUID()}.${ext}`;
        const { data, error: upErr } = await supabase.storage
          .from('payment-receipts')
          .upload(path, receipt, { contentType: receipt.type });
        if (upErr) throw new Error(`Falha ao enviar comprovante: ${upErr.message}`);
        payment_receipt_path = data.path;
      }

      const registrationResponse = await fetch('/api/registrations', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          tournament_id: tournamentId,
          category_id: values.category_id || null,
          full_name: values.full_name.trim(),
          birth_year: values.birth_year ?? null,
          sex: values.sex || null,
          city: values.city?.trim() || null,
          state: values.state || null,
          club_or_school: values.club_or_school?.trim() || null,
          federation: values.federation.toUpperCase(),
          fide_id: values.fide_id || null,
          cbx_id: values.cbx_id || null,
          email: values.email || null,
          phone: values.phone?.trim() || null,
          cpf_cnpj: values.cpf_cnpj?.replace(/\D/g, '') || null,
          payment_receipt_path,
          ...(chosenPlayer
            ? { account_player_id: chosenPlayer.id }
            : signedIn ? { save_to_account: saveToAccount } : {}),
        }),
      });
      const registrationBody = await registrationResponse.json();
      const inserted = registrationResponse.ok ? registrationBody as {
        id: string; payment_status: string; is_waitlisted: boolean;
      } : null;
      const insErr = registrationResponse.ok ? null : new Error(registrationBody.error ?? 'Erro ao enviar inscrição.');
      if (insErr) {
        if (insErr.message.includes('row-level security')) {
          throw new Error('As inscrições não estão abertas para este torneio.');
        }
        if (insErr.message.includes('PAYMENT_RECEIPT_REQUIRED')) {
          throw new Error('Este torneio exige o comprovante de pagamento para concluir a inscrição.');
        }
        if (insErr.message.includes('CBX_ID_REQUIRED')) {
          throw new Error('Este torneio exige o ID CBX para concluir a inscrição.');
        }
        if (insErr.message.includes('CPF_CNPJ_REQUIRED')) {
          throw new Error('Informe seu CPF ou CNPJ para pagar a inscrição.');
        }
        if (insErr.message.includes('EMAIL_REQUIRED')) {
          throw new Error('Informe seu e-mail para pagar a inscrição.');
        }
        if (insErr.message.includes('TOURNAMENT_FULL')) {
          throw new Error('As vagas deste torneio já foram preenchidas.');
        }
        throw insErr;
      }

      // Torneio cobra online (payment_status='pending', decidido pelo
      // trigger enforce_registration_payment_status no banco, não aqui) —
      // inicia a cobrança na Asaas e manda o inscrito pro checkout em vez
      // de mostrar a tela "inscrição enviada".
      if (inserted?.payment_status === 'pending') {
        const payRes = await fetch(`/api/registrations/${inserted.id}/pay`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({}),
        });
        const payBody = await payRes.json().catch(() => ({}));
        if (!payRes.ok) throw new Error(payBody.error ?? 'Erro ao iniciar pagamento.');
        if (payBody.invoiceUrl) {
          window.location.href = payBody.invoiceUrl;
          return;
        }
      }

      setJoinedWaitlist(!!inserted?.is_waitlisted);
      setSubmitted(true);
    } catch (err: any) {
      setError(err.message ?? 'Erro ao enviar inscrição.');
    } finally {
      setSubmitting(false);
    }
  }

  // Volta ao formulário para a próxima pessoa; a página recarrega a lista "Suas inscrições".
  function registerAnother() {
    const done = new Set(registered);
    if (chosenPlayer) done.add(chosenPlayer.id);
    setJustRegistered([...done]);
    setSubmitted(false);
    setJoinedWaitlist(false);
    setReceipt(null);
    setError('');
    choose(nextToRegister(done));
    router.refresh();
    window.scrollTo({ top: 0 });
  }

  if (submitted) {
    return (
      <div className="card p-6 text-center space-y-3">
        <span className="text-4xl">✅</span>
        <h2 className="text-lg font-semibold text-gray-900 dark:text-gray-100">
          {joinedWaitlist ? 'Você entrou na lista de espera!' : 'Inscrição enviada!'}
        </h2>
        <p className="text-sm text-gray-600 dark:text-gray-400">
          {joinedWaitlist
            ? 'As vagas estão preenchidas. Sua inscrição ficou na fila e será promovida automaticamente quando uma vaga abrir.'
            : 'Sua inscrição foi recebida e está aguardando a confirmação da organização. Você aparecerá na lista de participantes assim que for aprovada.'}
        </p>
        {signedIn && (
          <div>
            <Button type="button" onClick={registerAnother}>Inscrever outra pessoa</Button>
          </div>
        )}
        <Link
          href={`/torneios/${tournamentSlug}`}
          className="inline-block text-sm font-medium text-brand-600 dark:text-brand-400 hover:underline"
        >
          ← Voltar ao torneio
        </Link>
      </div>
    );
  }

  return (
    <form onSubmit={handleSubmit(onSubmit)} className="space-y-5">
      {maxParticipants && (
        <div className={`rounded-xl border px-4 py-3 text-sm ${reservedParticipants >= maxParticipants ? 'border-amber-200 bg-amber-50 text-amber-800 dark:border-amber-900 dark:bg-amber-950/30 dark:text-amber-300' : 'border-brand-200 bg-brand-50 text-brand-800 dark:border-brand-900 dark:bg-brand-950/30 dark:text-brand-300'}`}>
          <strong>{Math.max(0, maxParticipants - reservedParticipants)} {maxParticipants - reservedParticipants === 1 ? 'vaga disponível' : 'vagas disponíveis'}</strong>
          {reservedParticipants >= maxParticipants && waitlistEnabled && ' · Você pode entrar na lista de espera.'}
        </div>
      )}
      {error && (
        <p className="rounded-lg bg-red-50 dark:bg-red-950/30 px-4 py-3 text-sm text-red-600 dark:text-red-400">
          {error}
        </p>
      )}

      {(available.length > 0 || signedIn) && (
        <div className="card p-5 space-y-3">
          <h2 className="font-semibold text-gray-900 dark:text-gray-100">Quem você vai inscrever?</h2>
          <div className="flex flex-wrap gap-2" role="radiogroup" aria-label="Enxadrista">
            {available.map((p) => (
              <button key={p.id} type="button" role="radio" aria-checked={chosen === p.id} onClick={() => choose(p.id)}
                className={'min-h-11 rounded-lg border px-3 py-2 text-left text-sm ' + (chosen === p.id
                  ? 'border-brand-500 bg-brand-50 font-semibold text-brand-800 dark:bg-brand-950/40 dark:text-brand-200'
                  : 'border-gray-300 hover:bg-gray-50 dark:border-gray-700 dark:hover:bg-gray-800')}>
                {p.full_name}
                {p.relation === 'self' && <span className="ml-1 text-xs font-normal text-gray-500 dark:text-gray-400">({relationLabel(p.relation)})</span>}
              </button>
            ))}
            <button type="button" role="radio" aria-checked={chosen === 'other'} onClick={() => choose('other')}
              className={'min-h-11 rounded-lg border px-3 py-2 text-sm ' + (chosen === 'other'
                ? 'border-brand-500 bg-brand-50 font-semibold text-brand-800 dark:bg-brand-950/40 dark:text-brand-200'
                : 'border-dashed border-gray-300 hover:bg-gray-50 dark:border-gray-700 dark:hover:bg-gray-800')}>
              + Outra pessoa
            </button>
          </div>
          {alreadyIn.length > 0 && (
            <p className="text-xs text-gray-500 dark:text-gray-400">
              Já no torneio: {alreadyIn.map((p) => p.full_name).join(', ')}.
            </p>
          )}
          {chosenPlayer ? (
            <p className="text-xs text-gray-500 dark:text-gray-400">
              Dados preenchidos com a ficha de {chosenPlayer.full_name}. Mudanças aqui valem só para esta inscrição — para corrigir a ficha, use{' '}
              <Link href="/minha-area/jogadores" className="text-brand-600 hover:underline dark:text-brand-400">Meus enxadristas</Link>.
            </p>
          ) : signedIn ? (
            <label className="flex items-start gap-2 text-sm text-gray-700 dark:text-gray-300">
              <input type="checkbox" checked={saveToAccount} onChange={(e) => setSaveToAccount(e.target.checked)} className="mt-0.5 h-4 w-4" />
              <span>
                Guardar este enxadrista na minha conta para inscrever de novo
                <span className="mt-0.5 block text-xs text-gray-500 dark:text-gray-400">
                  Deixe desmarcado se for uma inscrição só desta vez, como a de um amigo. Dá para remover depois em Meus enxadristas.
                </span>
              </span>
            </label>
          ) : null}
        </div>
      )}

      <div className="card p-5 space-y-4">
        <h2 className="font-semibold text-gray-900 dark:text-gray-100">Registros</h2>
        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <Input
              label={`ID CBX${requireCbxId ? ' *' : ''}`}
              inputMode="numeric"
              {...register('cbx_id')}
              error={errors.cbx_id?.message}
            />
            <CbxLookupHint lookup={cbxLookup} />
          </div>
          <Input label="ID FIDE" inputMode="numeric" {...register('fide_id')} error={errors.fide_id?.message} />
        </div>
        <Input label="Federação" maxLength={3} {...register('federation')} error={errors.federation?.message} hint="Sigla de 3 letras. Padrão: BRA" />
      </div>

      <div className="card p-5 space-y-4">
        <h2 className="font-semibold text-gray-900 dark:text-gray-100">Dados do enxadrista</h2>
        <Input label="Nome completo *" placeholder="Como consta na CBX/FIDE" {...register('full_name')} error={errors.full_name?.message} />
        <div className="grid gap-4 sm:grid-cols-2">
          <Input label="Ano de nascimento" type="number" inputMode="numeric" placeholder="2010" {...register('birth_year', { valueAsNumber: true })} error={errors.birth_year?.message} />
          <div>
            <Select label="Sexo" {...register('sex')}>
              <option value="">Prefiro não informar</option>
              <option value="m">Masculino</option>
              <option value="w">Feminino</option>
            </Select>
            <p className="text-xs text-gray-500 dark:text-gray-400 mt-1">Usado para categoria Feminino e homologação (TRF).</p>
          </div>
        </div>
        <Input label="Cidade" placeholder="Sua cidade" {...register('city')} error={errors.city?.message} />
        <div className="grid gap-4 sm:grid-cols-2">
          <Select label="UF" {...register('state')}>
            <option value="">Selecione…</option>
            {BR_STATES.map((s) => <option key={s.uf} value={s.uf}>{s.uf} — {s.name}</option>)}
          </Select>
          <Input label="Escola / clube de xadrez" placeholder="Opcional" {...register('club_or_school')} error={errors.club_or_school?.message} />
        </div>
        {classifications.length > 0 && (
          <div>
            <Select
              label="Classificação *"
              {...register('category_id', { onChange: () => setCategoryTouched(true) })}
              error={errors.category_id?.message}
              defaultValue=""
            >
              <option value="" disabled>Selecione sua classificação…</option>
              {classifications.map((c) => (
                <option key={c.id} value={c.id}>{c.name}</option>
              ))}
            </Select>
            {selectedClassificationName && (
              <p className="text-xs text-gray-500 dark:text-gray-400 mt-1">
                Você vai concorrer em: {hasAbsoluteClassification
                  ? `Absoluto e ${selectedClassificationName}`
                  : selectedClassificationName}
              </p>
            )}
          </div>
        )}
      </div>

      <div className="card p-5 space-y-4">
        <h2 className="font-semibold text-gray-900 dark:text-gray-100">Contato</h2>
        <p className="text-xs text-gray-500 dark:text-gray-400 -mt-2">
          Visível apenas para a organização do torneio.
        </p>
        <div className="grid gap-4 sm:grid-cols-2">
          <Input label={`E-mail${payOnline ? ' *' : ''}`} type="email" placeholder="voce@exemplo.com" {...register('email')} error={errors.email?.message} />
          <Input
            label="Telefone / WhatsApp" type="tel" placeholder="(11) 99999-9999" {...register('phone')} error={errors.phone?.message}
            hint={signedIn ? 'Fica salvo na sua conta para as próximas inscrições.' : undefined}
          />
        </div>
      </div>

      {payOnline && (
        <div className="card p-5 space-y-4">
          <h2 className="font-semibold text-gray-900 dark:text-gray-100">Pagamento</h2>
          {registrationFeeCents != null && (
            <p className="text-sm text-gray-700 dark:text-gray-300 -mt-1">
              💰 Valor da inscrição:{' '}
              <strong>
                {(registrationFeeCents / 100).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })}
              </strong>
            </p>
          )}
          <p className="text-xs text-gray-500 dark:text-gray-400 -mt-2">
            Ao enviar a inscrição, você será levado ao checkout (Pix ou cartão) para pagar na hora.
          </p>
          <Input label="CPF ou CNPJ *" placeholder="Só números" {...register('cpf_cnpj')} />
        </div>
      )}

      {!isFree && !payOnline && (
        <div className="card p-5 space-y-3">
          <h2 className="font-semibold text-gray-900 dark:text-gray-100">
            Comprovante de pagamento{requirePaymentReceipt && ' *'}
          </h2>
          {registrationFeeText && (
            <p className="text-sm text-gray-700 dark:text-gray-300 -mt-1">
              💰 Valor da inscrição: <strong>{registrationFeeText}</strong>
            </p>
          )}
          <p className="text-xs text-gray-500 dark:text-gray-400 -mt-1">
            {requirePaymentReceipt
              ? 'Obrigatório para esta inscrição — anexe o comprovante (JPG, PNG ou PDF, até 5 MB).'
              : 'Se o torneio exige taxa de inscrição, anexe o comprovante (JPG, PNG ou PDF, até 5 MB).'}
          </p>
          <input
            type="file"
            accept={RECEIPT_TYPES.join(',')}
            onChange={handleReceiptChange}
            className="block w-full text-sm text-gray-600 dark:text-gray-400
              file:mr-3 file:rounded-lg file:border-0 file:bg-brand-50 file:px-4 file:py-2
              file:text-sm file:font-medium file:text-brand-700
              dark:file:bg-brand-950/50 dark:file:text-brand-300"
          />
          {receiptError && <p className="text-xs text-red-600 dark:text-red-400">{receiptError}</p>}
          {receipt && !receiptError && (
            <p className="text-xs text-green-600 dark:text-green-400">📎 {receipt.name}</p>
          )}
        </div>
      )}

      <Button type="submit" size="lg" loading={submitting} className="w-full">
        {payOnline ? 'Ir para pagamento' : 'Enviar inscrição'}
      </Button>
    </form>
  );
}
