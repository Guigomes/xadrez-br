'use client';

import { useState } from 'react';
import { useDialogs } from '@/components/ui/dialog-provider';
import { useTournamentPlayers, useTournamentRounds, useUpdateTournament } from '@/lib/hooks/use-tournament';
import { useUpdateGroup } from '@/lib/hooks/use-native-rounds';
import { Input } from '@/components/ui/input';
import { Select } from '@/components/ui/select';
import { Button } from '@/components/ui/button';
import { ModeOption } from '@/components/admin/classification-ui';
import { TiebreakOrderPicker } from '@/components/tournament/tiebreak-order-picker';
import {
  GROUP_SYSTEM_LABEL, ROUND_ROBIN_TIEBREAKS, groupRounds, groupSystem, type GroupSystem,
} from '@/lib/pairing/group-system';
import { roundRobinTotalRounds } from '@/lib/pairing/berger';
import { compareGroupNames } from '@/lib/utils/chess';
import type { PairingGroup, TiebreakKey, TournamentType } from '@/types/database';

interface Props {
  tournamentId: string;
  tournamentType: TournamentType;
  tournamentRounds: number;
  tournamentTiebreaks: TiebreakKey[];
  groups: PairingGroup[];
  onError: (message: string) => void;
}

/**
 * Sistema, rodadas e desempate de cada grupo de emparceiramento. O que o grupo não
 * define segue o torneio. As travas estão no banco (migration 20261210120000): o
 * sistema só muda sem rodada publicada e as rodadas não ficam abaixo da publicada.
 */
export function GroupRules({ tournamentId, tournamentType, tournamentRounds, tournamentTiebreaks, groups, onError }: Props) {
  const { data: rounds } = useTournamentRounds(tournamentId);
  const { data: players } = useTournamentPlayers(tournamentId);
  const sorted = [...groups].sort((a, b) => compareGroupNames(a.name, b.name));
  const tournament = { tournament_type: tournamentType, rounds_count: tournamentRounds, tiebreak_order: tournamentTiebreaks };

  return (
    <section className="card account-area-card space-y-3 p-4 sm:p-5" data-tour="regras-por-grupo">
      <div>
        <h3 className="font-semibold text-gray-900 dark:text-gray-100">Regras por grupo</h3>
        <p className="text-xs text-gray-500 dark:text-gray-400">
          Cada grupo pode ter sistema, número de rodadas e desempate próprios. O sistema só muda antes de publicar a 1ª rodada do grupo.
        </p>
      </div>
      {sorted.map((group) => {
        const groupRoundsList = (rounds ?? []).filter((r) => r.pairing_group_id === group.id);
        const lastPublished = Math.max(0, ...groupRoundsList.filter((r) => r.status !== 'draft').map((r) => r.round_number));
        const draft = groupRoundsList.find((r) => r.status === 'draft');
        const playerCount = (players ?? []).filter((p: any) => p.pairing_group_id === group.id).length;
        return (
          <GroupRow
            key={group.id}
            tournamentId={tournamentId}
            group={group}
            tournament={tournament}
            lastPublished={lastPublished}
            draftRound={draft?.round_number ?? null}
            playerCount={players ? playerCount : null}
            onError={onError}
          />
        );
      })}
    </section>
  );
}

/**
 * Depois de salvar o emparceiramento com mais de um grupo: primeiro a pergunta se todos os
 * grupos jogam igual. "Sim" grava um sistema e um número de rodadas no torneio e tira as
 * exceções dos grupos; "Não" abre o cartão com as regras de cada grupo. Abre em "Não"
 * quando algum grupo já tem regra própria.
 */
export function GroupRulesSection(props: Props) {
  const { tournamentId, tournamentType, tournamentRounds, tournamentTiebreaks, groups, onError } = props;
  const hasOwnRules = groups.some((g) => g.pairing_system || g.rounds_count != null || g.tiebreak_order?.length);
  const [choice, setChoice] = useState<'same' | 'custom'>(hasOwnRules ? 'custom' : 'same');
  const [system, setSystem] = useState<GroupSystem>(tournamentType === 'round_robin' ? 'round_robin' : 'swiss');
  const [roundsInput, setRoundsInput] = useState(String(tournamentRounds));
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const updateTournament = useUpdateTournament(tournamentId);
  const updateGroup = useUpdateGroup(tournamentId);

  async function applySame() {
    const rounds = Number(roundsInput);
    if (system === 'swiss' && (!Number.isInteger(rounds) || rounds < 1 || rounds > 20)) {
      onError('Rodadas: de 1 a 20.');
      return;
    }
    onError('');
    setSaving(true);
    setSaved(false);
    try {
      const patch: Parameters<typeof updateTournament.mutateAsync>[0] = { tournament_type: system };
      if (system === 'swiss') patch.rounds_count = rounds;
      // Mesma troca automática de desempate das regras por grupo, só quando ninguém escolheu à mão.
      if (system === 'round_robin' && tournamentTiebreaks[0] !== 'sonneborn_berger') patch.tiebreak_order = ROUND_ROBIN_TIEBREAKS;
      if (system === 'swiss' && sameOrder(tournamentTiebreaks, ROUND_ROBIN_TIEBREAKS)) patch.tiebreak_order = ['buchholz', 'buchholz_cut1', 'sonneborn_berger'];
      await updateTournament.mutateAsync(patch);
      for (const g of groups) {
        if (g.pairing_system == null && g.rounds_count == null && !g.tiebreak_order?.length) continue;
        await updateGroup.mutateAsync({ id: g.id, pairing_system: null, rounds_count: null, tiebreak_order: null });
      }
      setSaved(true);
    } catch (e) {
      onError(e instanceof Error ? e.message : 'Não foi possível salvar.');
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="space-y-4">
      <section className="card account-area-card space-y-3 p-4 sm:p-5">
        <div>
          <h3 className="font-semibold text-gray-900 dark:text-gray-100">Sistema e rodadas</h3>
          <p className="mt-1 text-sm text-gray-600 dark:text-gray-400">Todos os grupos usam o mesmo sistema e o mesmo número de rodadas?</p>
        </div>
        <div className="space-y-2">
          <ModeOption active={choice === 'same'} disabled={saving} title="Sim, todos iguais"
            desc="Você escolhe uma vez e vale para todos os grupos." onSelect={() => { setChoice('same'); setSaved(false); }} />
          <ModeOption active={choice === 'custom'} disabled={saving} title="Não, personalizar por grupo"
            desc="Cada grupo pode ter sistema, rodadas e desempate próprios." onSelect={() => { setChoice('custom'); setSaved(false); }} />
        </div>
        {choice === 'same' && (
          <div className="space-y-3 border-t border-gray-100 pt-3 dark:border-gray-800">
            <div className="grid gap-3 sm:grid-cols-[1fr_auto]">
              <Select id="sistema-todos" label="Sistema" value={system} disabled={saving}
                onChange={(e) => { setSystem(e.target.value as GroupSystem); setSaved(false); }}>
                <option value="swiss">{GROUP_SYSTEM_LABEL.swiss}</option>
                <option value="round_robin">{GROUP_SYSTEM_LABEL.round_robin}</option>
              </Select>
              {system === 'swiss' ? (
                <div className="w-28">
                  <Input id="rodadas-todos" label="Rodadas" type="number" min={1} max={20} value={roundsInput} disabled={saving}
                    onChange={(e) => { setRoundsInput(e.target.value); setSaved(false); }} />
                </div>
              ) : (
                <p className="text-sm text-gray-700 sm:self-end sm:pb-2 dark:text-gray-300">Rodadas: conforme o número de enxadristas de cada grupo</p>
              )}
            </div>
            {hasOwnRules && (
              <p className="text-xs text-gray-500 dark:text-gray-400">As regras próprias dos grupos serão substituídas por estas.</p>
            )}
            <div className="flex items-center gap-3">
              <Button className="min-h-11" loading={saving} onClick={applySame}>Salvar para todos os grupos</Button>
              {saved && !saving && <span className="text-sm text-green-600 dark:text-green-400">✓ Salvo</span>}
            </div>
          </div>
        )}
      </section>
      {choice === 'custom' && <GroupRules {...props} />}
    </div>
  );
}

function GroupRow({
  tournamentId, group, tournament, lastPublished, draftRound, playerCount, onError,
}: {
  tournamentId: string;
  group: PairingGroup;
  tournament: { tournament_type: TournamentType; rounds_count: number; tiebreak_order: TiebreakKey[] };
  lastPublished: number;
  draftRound: number | null;
  playerCount: number | null;
  onError: (message: string) => void;
}) {
  const update = useUpdateGroup(tournamentId);
  const system = groupSystem(group, tournament);
  const systemLocked = lastPublished > 0;
  const ownTiebreaks = !!group.tiebreak_order?.length;
  const tournamentSystem = groupSystem(null, tournament);

  function save(patch: Parameters<typeof update.mutateAsync>[0]) {
    onError('');
    update.mutateAsync(patch).catch((e: Error) => onError(e.message));
  }

  const { confirmAction } = useDialogs();

  async function changeSystem(value: string) {
    const next = (value || null) as GroupSystem | null;
    if (draftRound && !await confirmAction({ title: 'Trocar sistema de emparceiramento?', description: `O rascunho da rodada ${draftRound} de ${group.name} será apagado, pois foi gerado pelo sistema anterior.`, action: 'Trocar sistema', tone: 'danger' })) return;
    const nextSystem = next ?? tournamentSystem;
    const patch: Parameters<typeof update.mutateAsync>[0] = { id: group.id, pairing_system: next };
    // Todos contra todos costuma desempatar por Sonneborn-Berger e vitórias; o suíço,
    // por Buchholz. Só troca o desempate que o organizador não escolheu à mão.
    if (nextSystem === 'round_robin' && !ownTiebreaks) patch.tiebreak_order = ROUND_ROBIN_TIEBREAKS;
    if (nextSystem === 'swiss' && sameOrder(group.tiebreak_order, ROUND_ROBIN_TIEBREAKS)) patch.tiebreak_order = null;
    save(patch);
  }

  return (
    <div className="rounded-lg border border-gray-200 dark:border-gray-700 p-3 space-y-3" data-testid={`regras-grupo-${group.name}`}>
      <div className="flex items-baseline justify-between gap-2">
        <p className="font-medium text-gray-900 dark:text-gray-100">{group.name}</p>
        {playerCount !== null && (
          <span className="text-xs text-gray-500 dark:text-gray-400">
            {playerCount} enxadrista{playerCount === 1 ? '' : 's'}
          </span>
        )}
      </div>
      <div className="grid gap-3 sm:grid-cols-[1fr_auto]">
        <Select
          id={`sistema-${group.id}`}
          label="Sistema"
          value={group.pairing_system ?? ''}
          disabled={systemLocked || update.isPending}
          onChange={(e) => changeSystem(e.target.value)}
        >
          <option value="">Igual ao torneio ({GROUP_SYSTEM_LABEL[tournamentSystem]})</option>
          <option value="swiss">{GROUP_SYSTEM_LABEL.swiss}</option>
          <option value="round_robin">{GROUP_SYSTEM_LABEL.round_robin}</option>
        </Select>
        {system === 'round_robin' ? (
          <div className="text-sm text-gray-700 dark:text-gray-300 sm:self-end sm:pb-2">
            {playerCount !== null && playerCount >= 2
              ? `${playerCount} enxadristas = ${roundRobinTotalRounds(playerCount)} rodadas`
              : 'Rodadas: conforme o número de enxadristas'}
          </div>
        ) : (
          <div className="w-28">
            <Input
              id={`rodadas-${group.id}`}
              label="Rodadas"
              type="number"
              min={Math.max(1, lastPublished)}
              max={20}
              placeholder={String(tournament.rounds_count)}
              defaultValue={group.rounds_count ?? ''}
              disabled={update.isPending}
              onBlur={(e) => {
                const value = e.target.value ? Number(e.target.value) : null;
                if (value === group.rounds_count) return;
                if (value !== null && (value < 1 || value > 20)) { onError('Rodadas: de 1 a 20.'); return; }
                const effective = value ?? tournament.rounds_count;
                if (effective < lastPublished) {
                  onError(`${group.name} já publicou a rodada ${lastPublished}: o número de rodadas não pode ficar abaixo disso.`);
                  e.target.value = group.rounds_count == null ? '' : String(group.rounds_count);
                  return;
                }
                save({ id: group.id, rounds_count: value });
              }}
            />
          </div>
        )}
      </div>
      {systemLocked && (
        <p className="text-xs text-gray-500 dark:text-gray-400">
          {GROUP_SYSTEM_LABEL[system]}: a rodada {lastPublished} já foi publicada, então o sistema não muda mais.
          {system === 'round_robin' && ' O grupo também não recebe enxadrista novo.'}
        </p>
      )}
      {system === 'round_robin' && !systemLocked && (
        <p className="text-xs text-gray-500 dark:text-gray-400">
          O número de rodadas é fixado ao gerar a 1ª rodada. Depois de publicá-la, não entra enxadrista novo no grupo.
        </p>
      )}

      <label className="flex items-center gap-2 text-sm text-gray-700 dark:text-gray-300">
        <input
          type="checkbox"
          checked={ownTiebreaks}
          disabled={update.isPending}
          onChange={(e) => {
            if (e.target.checked) {
              const initial = system === 'round_robin' ? ROUND_ROBIN_TIEBREAKS : tournament.tiebreak_order;
              save({ id: group.id, tiebreak_order: initial.length ? initial : ['buchholz', 'buchholz_cut1', 'sonneborn_berger'] });
            } else {
              save({ id: group.id, tiebreak_order: null });
            }
          }}
        />
        Desempate próprio deste grupo
      </label>
      {ownTiebreaks && (
        <TiebreakOrderPicker
          value={group.tiebreak_order ?? []}
          onChange={(next) => {
            save({ id: group.id, tiebreak_order: next.length ? next : null });
          }}
        />
      )}
    </div>
  );
}

function sameOrder(a: readonly string[] | null | undefined, b: readonly string[]): boolean {
  return !!a && a.length === b.length && a.every((key, i) => key === b[i]);
}
