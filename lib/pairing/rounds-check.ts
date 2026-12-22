import { groupSystem, type GroupSettings, type TournamentSettings } from './group-system';

/**
 * Aviso ao iniciar o torneio: o número de rodadas de um grupo suíço não cabe nos
 * participantes. O motor não acha emparceiramento sem repetir adversário quando há
 * rodadas demais (retorno "sem emparceiramento válido" no meio do torneio). Só avisa,
 * nunca bloqueia: o organizador pode ter inscrições a chegar ou preferir arriscar.
 * Todos contra todos fixa as rodadas pelo número de enxadristas e não entra aqui.
 */
export interface RoundsCheckGroup extends GroupSettings {
  name: string;
  /** Participantes ativos do grupo (sem desistentes). */
  players: number;
}

export interface RoundsWarning {
  group: string;
  level: 'strong' | 'light';
  message: string;
}

export function checkGroupRounds(groups: RoundsCheckGroup[], tournament: TournamentSettings): RoundsWarning[] {
  const warnings: RoundsWarning[] = [];
  for (const group of groups) {
    if (groupSystem(group, tournament) !== 'swiss') continue;
    const rounds = group.rounds_count ?? tournament.rounds_count;
    // Duplas: quem é emparceirado são as duplas.
    const team = tournament.format === 'team';
    const n = team ? Math.floor(group.players / (tournament.team_size || 2)) : group.players;
    const unit = team ? 'dupla' : 'enxadrista';
    const label = groups.length > 1 ? group.name : 'O torneio';
    if (n < 2) {
      warnings.push({
        group: group.name,
        level: 'strong',
        message: `${label} tem ${n === 0 ? `nenhum${team ? 'a' : ''} ${unit}` : `1 ${unit}`}: não há como emparceirar.`,
      });
      continue;
    }
    const suggested = Math.max(1, Math.floor(n / 2));
    if (rounds >= n) {
      warnings.push({
        group: group.name,
        level: 'strong',
        message: `${label}: ${rounds} rodadas para ${n} ${unit}s. O suíço vai repetir adversários e pode travar antes do fim. Use até ${suggested} rodada${suggested === 1 ? '' : 's'} ou todos contra todos.`,
      });
    } else if (rounds > n / 2) {
      warnings.push({
        group: group.name,
        level: 'light',
        message: `${label}: ${rounds} rodadas para ${n} ${unit}s. Pode faltar adversário inédito nas últimas rodadas; o recomendado é até ${suggested}.`,
      });
    }
  }
  return warnings;
}
