'use client';

import { useEffect, useState } from 'react';
import { Input } from '@/components/ui/input';
import { Select } from '@/components/ui/select';
import { Button } from '@/components/ui/button';
import { CbxLookupHint } from '@/components/player/cbx-lookup-hint';
import { useCbxLookup } from '@/lib/hooks/use-cbx-lookup';
import { useParticipantNameSearch, type ParticipantNameMatch } from '@/lib/hooks/use-player';
import { BR_STATES } from '@/lib/utils/chess';
import type { AccountPlayer, AccountPlayerRelation } from '@/lib/account-players';

type Draft = {
  relation: AccountPlayerRelation;
  full_name: string;
  birth_year: string;
  sex: '' | 'm' | 'w';
  city: string;
  state: string;
  club_or_school: string;
  federation: string;
  cbx_id: string;
  fide_id: string;
};

const toDraft = (p: Partial<AccountPlayer> | null, relation: AccountPlayerRelation): Draft => ({
  relation: p?.relation ?? relation,
  full_name: p?.full_name ?? '',
  birth_year: p?.birth_year ? String(p.birth_year) : '',
  sex: p?.sex ?? '',
  city: p?.city ?? '',
  state: p?.state ?? '',
  club_or_school: p?.club_or_school ?? '',
  federation: p?.federation ?? 'BRA',
  cbx_id: p?.cbx_id ?? '',
  fide_id: p?.fide_id ?? '',
});

interface Props {
  /** Ficha a editar; sem ela, cria uma nova. */
  player?: AccountPlayer | null;
  defaultRelation?: AccountPlayerRelation;
  /** Já existe um "eu" na conta (fora esta ficha): a opção "eu" fica desligada. */
  selfTaken?: boolean;
  /** Rota que cria a ficha (padrão: /api/me/account-players). O grupo do professor cria e já inclui o aluno. */
  endpoint?: string;
  onSaved: (player: AccountPlayer) => void;
  onCancel?: () => void;
}

/**
 * Formulário da ficha de um enxadrista da conta (Meus enxadristas). Digitar o ID CBX busca o
 * enxadrista e preenche o resto, como na inscrição. Aluno novo: o nome sugere enxadristas do
 * cadastro do Gambito.
 */
export function AccountPlayerForm({ player = null, defaultRelation = 'other', selfTaken = false, endpoint, onSaved, onCancel }: Props) {
  const [draft, setDraft] = useState<Draft>(() => toDraft(player, selfTaken ? 'other' : defaultRelation));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const set = <K extends keyof Draft>(key: K, value: Draft[K]) => setDraft((d) => ({ ...d, [key]: value }));

  // Aluno novo: digitar o nome (3 letras ou mais) sugere enxadristas do cadastro do Gambito
  // (só a base do site, nada de CBX/FIDE). Escolher um preenche a ficha e já a liga ao cadastro.
  const suggest = !player && draft.relation === 'student';
  const [picked, setPicked] = useState<ParticipantNameMatch | null>(null);
  const [typedName, setTypedName] = useState('');
  const [debouncedName, setDebouncedName] = useState('');
  useEffect(() => {
    const timer = setTimeout(() => setDebouncedName(typedName.trim()), 250);
    return () => clearTimeout(timer);
  }, [typedName]);
  const { data: nameMatches } = useParticipantNameSearch(suggest && !picked && typedName.trim() === debouncedName ? debouncedName : '');

  function changeName(value: string) {
    setTypedName(value);
    if (picked) {
      // Voltar a digitar deixa de apontar para o cadastro escolhido e limpa o que veio dele.
      setPicked(null);
      setDraft((d) => ({ ...toDraft(null, d.relation), club_or_school: d.club_or_school, full_name: value }));
      return;
    }
    set('full_name', value);
  }

  function pick(found: ParticipantNameMatch) {
    setPicked(found);
    setTypedName('');
    setDraft((d) => ({
      ...d,
      full_name: found.full_name,
      birth_year: found.birth_year ? String(found.birth_year) : '',
      sex: found.sex ?? '',
      city: found.city ?? '',
      state: found.state ?? '',
      federation: found.federation ?? 'BRA',
      cbx_id: found.cbx_id ?? '',
      fide_id: found.fide_id ?? '',
    }));
  }

  const cbxLookup = useCbxLookup(draft.cbx_id, (found) => {
    setDraft((d) => ({
      ...d,
      full_name: found.full_name,
      birth_year: found.birth_year ? String(found.birth_year) : d.birth_year,
      sex: found.sex ?? d.sex,
      city: found.city ?? d.city,
      state: found.state ?? d.state,
      club_or_school: found.club_or_school ?? d.club_or_school,
      federation: found.federation ?? d.federation,
      fide_id: found.fide_id ?? d.fide_id,
    }));
  }, { initialId: player?.cbx_id ?? '' });

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    if (draft.full_name.trim().length < 2) { setError('Informe o nome do enxadrista.'); return; }
    const year = draft.birth_year ? Number(draft.birth_year) : null;
    if (year !== null && (!Number.isInteger(year) || year < 1900 || year > new Date().getFullYear())) {
      setError('Ano de nascimento inválido.');
      return;
    }
    setSaving(true);
    try {
      const body = {
        relation: draft.relation,
        full_name: draft.full_name.trim(),
        birth_year: year,
        sex: draft.sex || null,
        city: draft.city.trim() || null,
        state: draft.state || null,
        club_or_school: draft.club_or_school.trim() || null,
        federation: draft.federation.trim() || null,
        cbx_id: draft.cbx_id.trim() || null,
        fide_id: draft.fide_id.trim() || null,
      };
      const res = await fetch(player ? `/api/me/account-players/${player.id}` : endpoint ?? '/api/me/account-players', {
        method: player ? 'PATCH' : 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(endpoint && !player ? { student: body, ...(picked ? { playerId: picked.id } : {}) } : body),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error ?? 'Não foi possível salvar o enxadrista.');
      onSaved(json.player as AccountPlayer);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Não foi possível salvar o enxadrista.');
    } finally {
      setSaving(false);
    }
  }

  return (
    <form onSubmit={submit} className="space-y-4">
      {error && <p className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-600 dark:bg-red-950/30 dark:text-red-400">{error}</p>}

      {draft.relation !== 'student' && <fieldset>
        <legend className="mb-2 text-sm font-medium text-gray-700 dark:text-gray-300">Quem é?</legend>
        <div className="grid grid-cols-2 gap-2">
          {([['self', 'Eu mesmo'], ['other', 'Enxadrista sob minha responsabilidade']] as const).map(([value, label]) => {
            const disabled = value === 'self' && selfTaken;
            return (
              <label key={value}
                className={'flex min-h-11 cursor-pointer items-center gap-2 rounded-lg border px-3 py-2 text-sm '
                  + (draft.relation === value ? 'border-brand-500 bg-brand-50 font-semibold text-brand-800 dark:bg-brand-950/40 dark:text-brand-200' : 'border-gray-300 dark:border-gray-700')
                  + (disabled ? ' cursor-not-allowed opacity-50' : '')}>
                <input type="radio" name="relation" value={value} checked={draft.relation === value} disabled={disabled}
                  onChange={() => set('relation', value)} className="h-4 w-4" />
                {label}
              </label>
            );
          })}
        </div>
        {selfTaken && <p className="mt-1 text-xs text-gray-500 dark:text-gray-400">Sua conta já tem um enxadrista marcado como “eu”.</p>}
      </fieldset>}

      <div className="grid gap-4 sm:grid-cols-2">
        <div>
          <Input label="ID CBX" inputMode="numeric" value={draft.cbx_id} onChange={(e) => set('cbx_id', e.target.value.replace(/\D/g, ''))} />
          <CbxLookupHint lookup={cbxLookup} />
        </div>
        <Input label="ID FIDE" inputMode="numeric" value={draft.fide_id} onChange={(e) => set('fide_id', e.target.value.replace(/\D/g, ''))} />
      </div>
      <div className="space-y-2">
        <Input label="Nome completo *" placeholder="Como consta na CBX/FIDE" autoComplete="off" value={draft.full_name}
          onChange={(e) => (suggest ? changeName(e.target.value) : set('full_name', e.target.value))} />
        {suggest && picked && (
          <p className="text-xs text-green-700 dark:text-green-400">Ligado ao cadastro do Gambito. Volte a digitar o nome para cadastrar outra pessoa.</p>
        )}
        {suggest && !picked && !!nameMatches?.length && (
          <ul aria-label="Enxadristas encontrados no Gambito" className="divide-y divide-gray-100 rounded-lg border border-gray-200 dark:divide-gray-800 dark:border-gray-700">
            {nameMatches.map((found) => (
              <li key={found.id}>
                <button type="button" onClick={() => pick(found)}
                  className="w-full px-3 py-2 text-left text-sm hover:bg-gray-50 focus-visible:bg-gray-50 dark:hover:bg-gray-800 dark:focus-visible:bg-gray-800">
                  <span className="block font-medium text-gray-900 dark:text-gray-100">{found.full_name}</span>
                  {(found.birth_year || found.state || found.cbx_id || found.fide_id) && (
                    <span className="block text-xs text-gray-500 dark:text-gray-400">
                      {[found.birth_year, found.state, found.cbx_id && `CBX ${found.cbx_id}`, found.fide_id && `FIDE ${found.fide_id}`].filter(Boolean).join(' · ')}
                    </span>
                  )}
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        <Input label="Ano de nascimento" type="number" inputMode="numeric" placeholder="2015" value={draft.birth_year} onChange={(e) => set('birth_year', e.target.value)} />
        <Select label="Sexo" value={draft.sex} onChange={(e) => set('sex', e.target.value as Draft['sex'])}>
          <option value="">Prefiro não informar</option>
          <option value="m">Masculino</option>
          <option value="w">Feminino</option>
        </Select>
      </div>
      <div className="grid gap-4 sm:grid-cols-[1fr_8rem]">
        <Input label="Cidade" value={draft.city} onChange={(e) => set('city', e.target.value)} />
        <Select label="UF" value={draft.state} onChange={(e) => set('state', e.target.value)}>
          <option value="">—</option>
          {BR_STATES.map((s) => <option key={s.uf} value={s.uf}>{s.uf}</option>)}
        </Select>
      </div>
      <div className="grid gap-4 sm:grid-cols-[1fr_8rem]">
        <Input label="Escola / clube de xadrez" value={draft.club_or_school} onChange={(e) => set('club_or_school', e.target.value)} />
        <Input label="Federação" maxLength={3} value={draft.federation} onChange={(e) => set('federation', e.target.value.toUpperCase())} />
      </div>
      <p className="text-xs text-gray-500 dark:text-gray-400">
        {draft.relation === 'student'
          ? 'Os dados do aluno ficam só na sua conta. Com o ID CBX ou FIDE, as partidas dele aparecem no painel do grupo.'
          : 'Os dados ficam só na sua conta e servem para preencher as inscrições. Com o ID CBX ou FIDE, o histórico do enxadrista aparece na sua área.'}
      </p>
      <div className="flex flex-wrap gap-2">
        <Button type="submit" loading={saving}>{player ? 'Salvar' : draft.relation === 'student' ? 'Cadastrar aluno' : 'Cadastrar enxadrista'}</Button>
        {onCancel && <Button type="button" variant="secondary" onClick={onCancel}>Cancelar</Button>}
      </div>
    </form>
  );
}
