import { describe, it, expect } from 'vitest';
import { buildTeamPodiumOptions, TEAM_PODIUM_OPTION } from '@/lib/tournament/podium';

const rows = [
  { teamId: 'A', rank: 1, name: 'Dupla A', matchPoints: 6, boardPoints: 4.5 },
  { teamId: 'B', rank: 2, name: 'Dupla B', matchPoints: 4, boardPoints: 5 },
  { teamId: 'C', rank: 3, name: 'Dupla C', matchPoints: 3, boardPoints: 3 },
  { teamId: 'D', rank: 4, name: 'Dupla D', matchPoints: 1, boardPoints: 1.5 },
];
const m = (id: string, name: string) => ({ playerId: id, name, fideName: null, title: null });
const teams = [
  { id: 'A', members: [m('p1', 'Ana'), m('p2', 'Bia')] },
  { id: 'B', members: [m('p3', 'Caio'), { ...m('x', 'Sem cadastro'), playerId: null }] },
  { id: 'C', members: [m('p5', 'Eva'), m('p6', 'Fábio')] },
  { id: 'D', members: [m('p7', 'Gil'), m('p8', 'Hugo')] },
];

describe('pódio de duplas', () => {
  it('só com o torneio encerrado', () => {
    expect(buildTeamPodiumOptions(rows, teams, { status: 'ongoing' })).toEqual([]);
  });

  it('1º a 3º com os membros de cada dupla e a pontuação do critério', () => {
    const [option] = buildTeamPodiumOptions(rows, teams, { status: 'finished', team_primary_score: 'match' });
    expect(option.id).toBe(TEAM_PODIUM_OPTION);
    expect(option.players.map((p) => [p.position, p.name, p.points])).toEqual([[1, 'Dupla A', 6], [2, 'Dupla B', 4], [3, 'Dupla C', 3]]);
    expect(option.players[0].members?.map((x) => x.playerId)).toEqual(['p1', 'p2']);
    // Membro sem cadastro global não tem foto possível: fica de fora da lista de fotos.
    expect(option.players[1].members?.map((x) => x.playerId)).toEqual(['p3']);
  });

  it('critério pontos de partida mostra os pontos de partida', () => {
    const [option] = buildTeamPodiumOptions(rows, teams, { status: 'finished', team_primary_score: 'board' });
    expect(option.players[0].points).toBe(4.5);
  });
});
