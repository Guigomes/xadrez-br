'use client';

import { useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link } from '@/i18n/navigation';
import { Button } from '@/components/ui/button';
import { Spinner } from '@/components/ui/spinner';
import { AdminSectionHeader } from '@/components/admin/admin-section-header';
import { createClient } from '@/lib/supabase/client';
import { useGroups } from '@/lib/hooks/use-native-rounds';
import { useTournamentPlayers } from '@/lib/hooks/use-tournament';
import { compareGroupNames } from '@/lib/utils/chess';
import {
  TV_DEFAULTS, TV_DISPLAY_LABELS, TV_LIMITS, TV_SPEED_PRESETS, TV_VISIBLE_ROWS_ESTIMATE,
  estimateGroupSeconds, formatDuration, isDefaultTvSettings, parseTvSettings,
  type TvDisplayMode, type TvSettings,
} from '@/lib/tournament/tv-settings';
import type { Tournament } from '@/types/database';
import type { Json } from '@/types/database.generated';

const DISPLAY_HELP: Record<TvDisplayMode, string> = {
  alternate: 'Mostra as mesas da rodada e depois a classificação, sem parar. Bom para a maioria dos torneios.',
  round: 'Só as mesas da rodada em andamento: ajuda o enxadrista a achar a mesa dele.',
  standings: 'Só a classificação: bom para uma segunda TV, ao lado de outra que mostra as mesas.',
  split: 'Mesas e classificação ao mesmo tempo, em duas colunas que rolam sozinhas. Melhor numa TV grande.',
};

type Draft = { display: TvDisplayMode; groups: string; screenSeconds: string; rowsPerMinute: string; edgePauseSeconds: string };
const toDraft = (s: TvSettings): Draft => ({
  display: s.display, groups: s.groups, screenSeconds: String(s.screenSeconds),
  rowsPerMinute: String(s.rowsPerMinute), edgePauseSeconds: String(s.edgePauseSeconds),
});

const radioCard = (checked: boolean) => `flex min-h-11 cursor-pointer items-start gap-3 rounded-xl border p-3 text-sm ${checked
  ? 'border-brand-600 bg-brand-50 dark:border-brand-500 dark:bg-brand-950/40'
  : 'border-gray-200 hover:border-brand-400 dark:border-gray-700 dark:hover:border-brand-600'}`;
const inputClass = 'min-h-11 w-24 rounded-lg border border-gray-300 bg-white px-3 text-base dark:border-gray-700 dark:bg-gray-900';

function NumberField({ id, label, help, unit, value, onChange, limits }: {
  id: string; label: string; help: string; unit: string; value: string; onChange: (v: string) => void;
  limits: { min: number; max: number };
}) {
  return (
    <div>
      <label htmlFor={id} className="block font-medium text-gray-900 dark:text-gray-100">{label}</label>
      <p id={`${id}-help`} className="text-sm text-gray-600 dark:text-gray-400">{help}</p>
      <div className="mt-2 flex items-center gap-2">
        <input id={id} type="number" inputMode="numeric" min={limits.min} max={limits.max} step={1} value={value}
          aria-describedby={`${id}-help`} onChange={(e) => onChange(e.target.value)} className={inputClass} />
        <span className="text-sm text-gray-600 dark:text-gray-400">{unit} (de {limits.min} a {limits.max})</span>
      </div>
    </div>
  );
}

/** Tela "Configurar o painel": o que a TV mostra, quais grupos e o ritmo da apresentação. */
export function TvSettingsForm({ tournament }: { tournament: Tournament }) {
  const queryClient = useQueryClient();
  const saved = useQuery({
    queryKey: ['tv-settings', tournament.id],
    queryFn: async () => {
      const { data, error } = await createClient().from('tournaments').select('tv_settings').eq('id', tournament.id).single();
      if (error) throw error;
      return parseTvSettings(data.tv_settings);
    },
  });
  const { data: groupsData } = useGroups(tournament.id);
  const { data: players } = useTournamentPlayers(tournament.id);
  const groups = useMemo(() => [...(groupsData ?? [])].sort((a, b) => compareGroupNames(a.name, b.name)), [groupsData]);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  const current = draft ?? (saved.data ? toDraft(saved.data) : null);
  const settings = current ? parseTvSettings(current) : TV_DEFAULTS;
  const set = (patch: Partial<Draft>) => { setMessage(null); setDraft({ ...(current ?? toDraft(TV_DEFAULTS)), ...patch }); };

  const save = useMutation({
    mutationFn: async (next: TvSettings) => {
      const value = isDefaultTvSettings(next) ? null : next as unknown as Json;
      const { error } = await createClient().from('tournaments').update({ tv_settings: value }).eq('id', tournament.id);
      if (error) throw error;
      return next;
    },
    onSuccess: (next) => {
      queryClient.setQueryData(['tv-settings', tournament.id], next);
      setDraft(toDraft(next));
      setMessage('Configuração salva. As TVs com o painel aberto mudam em até 20 segundos.');
    },
  });

  if (saved.isLoading || !current) return <div className="py-10 text-center"><Spinner /></div>;
  if (saved.isError) return <p role="alert" className="text-red-600">Não foi possível carregar a configuração do painel.</p>;

  const multiGroup = groups.length > 1;
  const fixedGroup = settings.groups !== 'rotate' && groups.some((g) => g.id === settings.groups);
  const activeByGroup = new Map<string, number>();
  for (const p of players ?? []) {
    if (p.status !== 'active' || !p.pairing_group_id) continue;
    activeByGroup.set(p.pairing_group_id, (activeByGroup.get(p.pairing_group_id) ?? 0) + 1);
  }
  const estimates = (multiGroup ? groups : groups.slice(0, 1)).map((g) => {
    const count = multiGroup ? activeByGroup.get(g.id) ?? 0 : (players ?? []).filter((p) => p.status === 'active').length;
    const boards = Math.ceil(count / 2);
    return { id: g.id, name: g.name, count, boards, seconds: estimateGroupSeconds(boards, count, settings) };
  });
  const shown = multiGroup && !fixedGroup ? estimates : estimates.filter((e) => !multiGroup || e.id === settings.groups);
  const rotationTotal = shown.reduce((sum, e) => sum + e.seconds, 0);

  return (
    <div className="space-y-4">
      <AdminSectionHeader title="Painel para TV"
        description="Escolha o que a TV mostra e o ritmo da tela. Vale para toda TV que abrir o painel deste torneio; quem estiver na TV ainda pode trocar na hora.">
        <Link href={`/torneios/${tournament.slug}/painel`} target="_blank"
          className="inline-flex min-h-11 items-center rounded-lg bg-brand-600 px-4 text-sm font-semibold text-white hover:bg-brand-700">
          Mostrar o painel
        </Link>
      </AdminSectionHeader>

      <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); save.mutate(settings); }}>
        <fieldset className="card account-area-card space-y-2 p-4">
          <legend className="sr-only">O que mostrar</legend>
          <h3 className="font-semibold text-gray-900 dark:text-gray-100">O que mostrar</h3>
          {(Object.keys(TV_DISPLAY_LABELS) as TvDisplayMode[]).map((mode) => (
            <label key={mode} className={radioCard(settings.display === mode)}>
              <input type="radio" name="display" value={mode} checked={settings.display === mode} onChange={() => set({ display: mode })} className="mt-1" />
              <span>
                <span className="block font-medium text-gray-900 dark:text-gray-100">{TV_DISPLAY_LABELS[mode]}{mode === TV_DEFAULTS.display ? ' (padrão)' : ''}</span>
                <span className="block text-gray-600 dark:text-gray-400">{DISPLAY_HELP[mode]}</span>
              </span>
            </label>
          ))}
        </fieldset>

        {multiGroup && (
          <fieldset className="card account-area-card space-y-2 p-4">
            <legend className="sr-only">Grupos</legend>
            <h3 className="font-semibold text-gray-900 dark:text-gray-100">Grupos</h3>
            <label className={radioCard(!fixedGroup)}>
              <input type="radio" name="groups" checked={!fixedGroup} onChange={() => set({ groups: 'rotate' })} className="mt-1" />
              <span>
                <span className="block font-medium text-gray-900 dark:text-gray-100">Todos os grupos, um de cada vez (padrão)</span>
                <span className="block text-gray-600 dark:text-gray-400">A TV passa sozinha para o próximo grupo com rodada publicada depois de mostrar o atual.</span>
              </span>
            </label>
            <label className={radioCard(fixedGroup)}>
              <input type="radio" name="groups" checked={fixedGroup} onChange={() => set({ groups: groups[0].id })} className="mt-1" />
              <span className="min-w-0 flex-1">
                <span className="block font-medium text-gray-900 dark:text-gray-100">Só um grupo</span>
                <span className="block text-gray-600 dark:text-gray-400">Bom quando cada grupo tem a própria TV.</span>
              </span>
            </label>
            {fixedGroup && (
              <label className="flex flex-wrap items-center gap-2 pl-3 text-sm text-gray-700 dark:text-gray-300">
                <span>Grupo da TV</span>
                <select value={settings.groups} onChange={(e) => set({ groups: e.target.value })}
                  className="min-h-11 rounded-lg border border-gray-300 bg-white px-3 dark:border-gray-700 dark:bg-gray-900">
                  {groups.map((g) => <option key={g.id} value={g.id}>{g.name}</option>)}
                </select>
              </label>
            )}
          </fieldset>
        )}

        <fieldset className="card account-area-card space-y-5 p-4">
          <legend className="sr-only">Ritmo da tela</legend>
          <h3 className="font-semibold text-gray-900 dark:text-gray-100">Ritmo da tela</h3>
          <NumberField id="tv-screen-seconds" label="Tempo de cada tela" unit="segundos" limits={TV_LIMITS.screenSeconds}
            help={`Quanto tempo a tela fica parada quando a lista cabe inteira, antes de trocar. Padrão: ${TV_DEFAULTS.screenSeconds} s.`}
            value={current.screenSeconds} onChange={(v) => set({ screenSeconds: v })} />
          <div>
            <NumberField id="tv-rows-per-minute" label="Velocidade da rolagem" unit="linhas por minuto" limits={TV_LIMITS.rowsPerMinute}
              help={`Quando a lista não cabe, a tela desce devagar. Cada linha é uma mesa ou um enxadrista da classificação. Padrão: ${TV_DEFAULTS.rowsPerMinute} por minuto (uma linha a cada ${60 / TV_DEFAULTS.rowsPerMinute} s).`}
              value={current.rowsPerMinute} onChange={(v) => set({ rowsPerMinute: v })} />
            <div role="group" aria-label="Atalhos de velocidade" className="mt-2 flex flex-wrap gap-2">
              {TV_SPEED_PRESETS.map((preset) => (
                <Button key={preset.label} type="button" variant={settings.rowsPerMinute === preset.rowsPerMinute ? 'primary' : 'secondary'}
                  aria-pressed={settings.rowsPerMinute === preset.rowsPerMinute} onClick={() => set({ rowsPerMinute: String(preset.rowsPerMinute) })}>
                  {preset.label} · {preset.rowsPerMinute}
                </Button>
              ))}
            </div>
          </div>
          <NumberField id="tv-edge-pause" label="Parada no começo e no fim da lista" unit="segundos" limits={TV_LIMITS.edgePauseSeconds}
            help={`Antes de começar a descer e depois de chegar à última linha, para dar tempo de ler. Padrão: ${TV_DEFAULTS.edgePauseSeconds} s.`}
            value={current.edgePauseSeconds} onChange={(v) => set({ edgePauseSeconds: v })} />
        </fieldset>

        {estimates.length > 0 && (
          <section aria-labelledby="tv-estimate" className="card account-area-card space-y-2 p-4">
            <h3 id="tv-estimate" className="font-semibold text-gray-900 dark:text-gray-100">Quanto tempo leva</h3>
            <p className="text-sm text-gray-600 dark:text-gray-400">
              Estimativa para uma TV que mostra cerca de {TV_VISIBLE_ROWS_ESTIMATE} linhas por vez, com os enxadristas inscritos hoje.
            </p>
            <ul className="divide-y divide-gray-100 text-sm dark:divide-gray-800">
              {shown.map((e) => (
                <li key={e.id} className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 py-2">
                  <span className="min-w-0 break-words font-medium text-gray-900 dark:text-gray-100">{multiGroup ? e.name : 'Torneio'}</span>
                  <span className="text-gray-600 dark:text-gray-400">
                    {e.boards} mesas · {e.count} na classificação · <strong className="text-gray-900 dark:text-gray-100">{formatDuration(e.seconds)}</strong> por volta
                  </span>
                </li>
              ))}
            </ul>
            {multiGroup && !fixedGroup && shown.length > 1 && (
              <p className="text-sm text-gray-700 dark:text-gray-300">
                Rodízio completo (todos os grupos): cerca de <strong>{formatDuration(rotationTotal)}</strong>. Só entram no rodízio os grupos com rodada publicada.
              </p>
            )}
          </section>
        )}

        <div className="flex flex-wrap items-center gap-3">
          <Button type="submit" disabled={save.isPending}>{save.isPending ? 'Salvando…' : 'Salvar configuração'}</Button>
          <Button type="button" variant="secondary" onClick={() => set(toDraft(TV_DEFAULTS))}>Voltar aos padrões</Button>
          {message && <p role="status" className="text-sm text-brand-700 dark:text-brand-300">{message}</p>}
          {save.isError && <p role="alert" className="text-sm text-red-600">Não foi possível salvar. Tente de novo.</p>}
        </div>
      </form>
    </div>
  );
}
