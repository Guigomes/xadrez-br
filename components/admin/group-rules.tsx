'use client';

import { useState } from 'react';
import { useTournamentPlayers, useTournamentRounds } from '@/lib/hooks/use-tournament';
import { useUpdateGroup } from '@/lib/hooks/use-native-rounds';
import { Input } from '@/components/ui/input';
import { Select } from '@/components/ui/select';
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
    <section className="card p-5 space-y-3" data-tour="regras-por-grupo">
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
            key={`${group.id}:${group.updated_at}`}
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
  const [tiebreaks, setTiebreaks] = useState<TiebreakKey[]>(
    group.tiebreak_order?.length ? group.tiebreak_order : tournament.tiebreak_order,
  );
  const tournamentSystem = groupSystem(null, tournament);

  function save(patch: Parameters<typeof update.mutateAsync>[0]) {
    onError('');
    update.mutateAsync(patch).catch((e: Error) => onError(e.message));
  }

  function changeSystem(value: string) {
    const next = (value || null) as GroupSystem | null;
    if (draftRound && !window.confirm(`O rascunho da rodada ${draftRound} de ${group.name} será apagado, porque foi gerado pelo outro sistema. Continuar?`)) return;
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
              setTiebreaks(initial.length ? initial : ['buchholz', 'buchholz_cut1', 'sonneborn_berger']);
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
          value={tiebreaks}
          onChange={(next) => {
            setTiebreaks(next);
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
