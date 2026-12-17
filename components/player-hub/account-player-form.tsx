'use client';

import { useEffect, useId, useRef, useState } from 'react';
import { useDialogs } from '@/components/ui/dialog-provider';
import { Input } from '@/components/ui/input';
import { Select } from '@/components/ui/select';
import { Button } from '@/components/ui/button';
import { CbxLookupHint } from '@/components/player/cbx-lookup-hint';
import { useCbxLookup } from '@/lib/hooks/use-cbx-lookup';
import { useParticipantNameSearch } from '@/lib/hooks/use-player';
import { studentSuggestions, type GroupStudents, type StudentSuggestion } from '@/lib/teacher/student-suggestions';
import { BR_STATES } from '@/lib/utils/chess';
import type { AccountPlayer, AccountPlayerRelation } from '@/lib/account-players';
import { playerPhotoFileError } from '@/lib/player-photos/config';
import { AccountPlayerPhoto, EMPTY_PHOTO_DRAFT, PhotoDraftFields, uploadFichaPhoto, type PhotoDraft } from '@/components/player-hub/account-player-photo';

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
  /** Rota que cria a ficha (padrão: /api/me/account-players). O grupo do professor cria e já inclui o aluno. */
  endpoint?: string;
  /** Ao incluir em uma turma, também ofereça fichas já cadastradas nesta conta. */
  groupStudents?: GroupStudents;
  onSaved: (player: AccountPlayer) => void;
  onCancel?: () => void;
}

/**
 * Formulário da ficha de um enxadrista da conta (Meus enxadristas). Digitar o ID CBX busca o
 * enxadrista e preenche o resto. Para incluir em uma turma, o nome sugere fichas da conta
 * e enxadristas do cadastro do Gambito.
 */
export function AccountPlayerForm({ player = null, defaultRelation = 'other', endpoint, groupStudents, onSaved, onCancel }: Props) {
  const { showNotice } = useDialogs();
  // Sem a pergunta "Eu mesmo / sob minha responsabilidade" (não mudava nada): ficha nova é 'other';
  // a que já é 'self' continua assim ao editar.
  const [draft, setDraft] = useState<Draft>(() => toDraft(player, defaultRelation));
  const [saving, setSaving] = useState(false);
  // Ficha nova: a foto escolhida vai logo depois do cadastro.
  const [photo, setPhoto] = useState<PhotoDraft>(EMPTY_PHOTO_DRAFT);
  const [error, setError] = useState('');
  const [invalidField, setInvalidField] = useState<'full_name' | 'birth_year' | null>(null);
  const fieldId = useId();
  const nameInput = useRef<HTMLInputElement>(null);
  const yearInput = useRef<HTMLInputElement>(null);
  const set = <K extends keyof Draft>(key: K, value: Draft[K]) => setDraft((d) => ({ ...d, [key]: value }));

  // A busca por nome não consulta a CBX. Os alunos da conta aparecem junto aos resultados do Gambito.
  const suggest = !player && draft.relation === 'student';
  const [picked, setPicked] = useState<StudentSuggestion | null>(null);
  const [typedName, setTypedName] = useState('');
  const [debouncedName, setDebouncedName] = useState('');
  useEffect(() => {
    const timer = setTimeout(() => setDebouncedName(typedName.trim()), 250);
    return () => clearTimeout(timer);
  }, [typedName]);
  const searchName = suggest && !picked && typedName.trim() === debouncedName ? debouncedName : '';
  const { data: nameMatches } = useParticipantNameSearch(searchName);
  const suggestions = studentSuggestions(searchName, nameMatches ?? [], groupStudents);
  const existing = picked?.source === 'account' ? picked.player : null;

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

  function pick(suggestion: StudentSuggestion) {
    if (invalidField === 'full_name') setInvalidField(null);
    setPicked(suggestion);
    setTypedName('');
    const found = suggestion.player;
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
    if (invalidField === 'full_name') setInvalidField(null);
    setTypedName('');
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
  }, { initialId: player?.cbx_id ?? '', enabled: !picked });

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    if (draft.full_name.trim().length < 2) {
      setInvalidField('full_name');
      nameInput.current?.focus();
      return;
    }
    const year = draft.birth_year ? Number(draft.birth_year) : null;
    if (!existing && year !== null && (!/^\d{4}$/.test(draft.birth_year) || year < 1900 || year > new Date().getFullYear())) {
      setInvalidField('birth_year');
      yearInput.current?.focus();
      return;
    }
    setInvalidField(null);
    const withPhoto = !player && !existing && !!photo.file;
    if (withPhoto) {
      const problem = playerPhotoFileError(photo.file!);
      if (problem) { setError(problem); return; }
      if (!photo.consent) { setError('Confirme a autorização de uso da foto ou tire a foto escolhida.'); return; }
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
      let payload: object = body;
      if (endpoint && !player) {
        payload = existing ? { accountPlayerId: existing.id } : {
          student: body,
          ...(picked?.source === 'gambito' ? { playerId: picked.player.id } : {}),
        };
      }
      const res = await fetch(player ? `/api/me/account-players/${player.id}` : endpoint ?? '/api/me/account-players', {
        method: player ? 'PATCH' : 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error ?? 'Não foi possível salvar o enxadrista.');
      let saved = existing ?? (json.player as AccountPlayer);
      if (withPhoto && saved?.id) {
        try {
          const result = await uploadFichaPhoto(saved.id, photo.file!, photo.permissions);
          saved = { ...saved, photo_updated_at: result.updatedAt };
        } catch {
          // A ficha já foi salva: avisa e deixa trocar a foto pelo Editar.
          await showNotice({ title: 'Ficha salva sem a foto', description: `A ficha de ${saved.full_name} foi salva. Você pode tentar enviar a foto de novo em Editar.` });
        }
        setPhoto(EMPTY_PHOTO_DRAFT);
      }
      onSaved(saved);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Não foi possível salvar o enxadrista.');
    } finally {
      setSaving(false);
    }
  }

  return (
    <form onSubmit={submit} noValidate className="space-y-4">
      <div className="space-y-2">
        <Input ref={nameInput} id={`${fieldId}-name`} label="Nome completo *" required autoComplete="off" value={draft.full_name}
          className="aria-[invalid=true]:border-red-500"
          aria-invalid={invalidField === 'full_name' || undefined}
          aria-describedby={invalidField === 'full_name' ? `${fieldId}-name-error` : undefined}
          placeholder={groupStudents ? 'Digite o nome do aluno' : undefined}
          onChange={(e) => {
            if (invalidField === 'full_name') setInvalidField(null);
            if (suggest) changeName(e.target.value); else set('full_name', e.target.value);
          }} />
        {invalidField === 'full_name' && (
          <p id={`${fieldId}-name-error`} role="alert" className="text-sm text-red-700 dark:text-red-400">Informe o nome do enxadrista.</p>
        )}
        {picked && (
          <p className="text-xs text-green-700 dark:text-green-400">{existing ? 'Aluno já cadastrado na sua conta.' : 'Dados do cadastro do Gambito.'}</p>
        )}
        {suggestions.length > 0 && (
          <ul aria-label="Sugestões de alunos" className="max-h-56 overflow-y-auto divide-y divide-gray-100 rounded-lg border border-gray-200 dark:divide-gray-800 dark:border-gray-700">
            {suggestions.map((suggestion) => {
              const found = suggestion.player;
              const label = suggestion.alreadyInGroup ? 'Já está no grupo' : suggestion.source === 'account' ? 'Da sua conta' : undefined;
              const details = [label, found.birth_year, found.state, found.cbx_id && `CBX ${found.cbx_id}`, found.fide_id && `FIDE ${found.fide_id}`].filter(Boolean).join(' · ');
              return (
                <li key={`${suggestion.source}:${found.id}`}>
                  <button type="button" disabled={suggestion.alreadyInGroup || saving} onClick={() => pick(suggestion)}
                    className="min-h-11 w-full px-3 py-2 text-left text-sm hover:bg-gray-50 focus-visible:bg-gray-50 disabled:opacity-60 dark:hover:bg-gray-800 dark:focus-visible:bg-gray-800">
                    <span className="block font-medium text-gray-900 dark:text-gray-100">{found.full_name}</span>
                    {details && <span className="block text-xs text-gray-500 dark:text-gray-400">{details}</span>}
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </div>
      {!existing && <>
      <fieldset>
        <legend className="mb-2 text-sm font-medium text-gray-700 dark:text-gray-300">IDs de federação (opcionais)</legend>
        <div className="grid grid-cols-2 gap-3 sm:gap-4">
          <div className="min-w-0">
            <Input id={`${fieldId}-cbx`} label="ID CBX" inputMode="numeric" value={draft.cbx_id} onChange={(e) => {
              const cbxId = e.target.value.replace(/\D/g, '');
              if (picked && cbxId !== draft.cbx_id) {
                setPicked(null);
                setDraft((d) => ({ ...toDraft(null, d.relation), cbx_id: cbxId, club_or_school: d.club_or_school }));
              } else set('cbx_id', cbxId);
            }} />
            <CbxLookupHint lookup={cbxLookup} compact />
          </div>
          <Input id={`${fieldId}-fide`} label="ID FIDE" inputMode="numeric" value={draft.fide_id} onChange={(e) => set('fide_id', e.target.value.replace(/\D/g, ''))} />
        </div>
      </fieldset>
      <div className="grid gap-4 sm:grid-cols-2">
        <div>
          <Input ref={yearInput} id={`${fieldId}-year`} label="Ano de nascimento" inputMode="numeric" placeholder="2015" value={draft.birth_year}
            className="aria-[invalid=true]:border-red-500"
            aria-invalid={invalidField === 'birth_year' || undefined}
            aria-describedby={invalidField === 'birth_year' ? `${fieldId}-year-error` : undefined}
            onChange={(e) => {
              if (invalidField === 'birth_year') setInvalidField(null);
              set('birth_year', e.target.value);
            }} />
          {invalidField === 'birth_year' && (
            <p id={`${fieldId}-year-error`} role="alert" className="mt-1 text-sm text-red-700 dark:text-red-400">Ano de nascimento inválido.</p>
          )}
        </div>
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
      {player ? <AccountPlayerPhoto fichaId={player.id} name={player.full_name} />
        : <PhotoDraftFields value={photo} onChange={setPhoto} disabled={saving} />}
      </>}
      {error && <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-600 dark:bg-red-950/30 dark:text-red-400">{error}</p>}
      <div className="flex flex-wrap gap-2">
        <Button type="submit" className="min-h-11" loading={saving}>{player ? 'Salvar' : groupStudents ? 'Incluir aluno' : draft.relation === 'student' ? 'Cadastrar aluno' : 'Cadastrar enxadrista'}</Button>
        {onCancel && <Button type="button" className="min-h-11" variant="secondary" onClick={onCancel}>Cancelar</Button>}
      </div>
    </form>
  );
}
