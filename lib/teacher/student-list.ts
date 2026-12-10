import type { AccountPlayer } from '@/lib/account-players';

/**
 * Lista "Meus alunos" da área do professor (/grupos/alunos): junta as fichas de aluno da
 * conta e os membros dos grupos, um item por aluno, com os grupos em que ele está.
 *
 * O mesmo aluno pode entrar num grupo pela ficha e noutro pelo cadastro do site (mesmo
 * player_id): vira um item só, como em get_my_students_for_tournament (chave = player_id
 * ou a ficha, quando ela ainda não tem cadastro).
 */

export interface StudentMemberRow {
  id: string;
  group_id: string;
  account_player_id: string | null;
  player_id: string | null;
}

export interface StudentPlayerInfo {
  id: string;
  full_name: string;
  birth_year: number | null;
  state: string | null;
  cbx_id: string | null;
}

export interface StudentGroupRef { groupId: string; groupName: string; memberId: string }

export interface StudentListItem {
  key: string;
  name: string;
  /** Ficha da conta (aluno ou alguém da família). Sem ficha: enxadrista do cadastro do site. */
  ficha: AccountPlayer | null;
  player: StudentPlayerInfo | null;
  playerId: string | null;
  groups: StudentGroupRef[];
}

const keyOf = (playerId: string | null, accountPlayerId: string | null) =>
  playerId ?? `ap:${accountPlayerId}`;

export function buildStudentList({ fichas, members, players, groups }: {
  fichas: AccountPlayer[];
  members: StudentMemberRow[];
  players: StudentPlayerInfo[];
  groups: { id: string; name: string }[];
}): StudentListItem[] {
  const fichaById = new Map(fichas.map((f) => [f.id, f]));
  const playerById = new Map(players.map((p) => [p.id, p]));
  const groupName = new Map(groups.map((g) => [g.id, g.name]));
  const items = new Map<string, StudentListItem>();

  const ensure = (ficha: AccountPlayer | null, playerId: string | null) => {
    const key = keyOf(ficha?.player_id ?? playerId, ficha?.id ?? null);
    let item = items.get(key);
    if (!item) {
      const player = playerId || ficha?.player_id ? playerById.get((ficha?.player_id ?? playerId)!) ?? null : null;
      item = { key, name: ficha?.full_name ?? player?.full_name ?? '', ficha, player, playerId: ficha?.player_id ?? playerId, groups: [] };
      items.set(key, item);
    } else if (ficha && (!item.ficha || (ficha.relation === 'student' && item.ficha.relation !== 'student'))) {
      // Prefere a ficha de aluno; o nome da ficha vale sobre o do cadastro.
      item.ficha = ficha;
      item.name = ficha.full_name;
    }
    return item;
  };

  // Fichas de aluno aparecem mesmo fora de grupo (ex.: tirado do último grupo).
  for (const ficha of fichas) if (ficha.relation === 'student') ensure(ficha, null);

  for (const member of members) {
    const ficha = member.account_player_id ? fichaById.get(member.account_player_id) ?? null : null;
    if (member.account_player_id && !ficha) continue;
    if (!ficha && !member.player_id) continue;
    const item = ensure(ficha, member.player_id);
    if (!item.groups.some((g) => g.groupId === member.group_id)) {
      item.groups.push({ groupId: member.group_id, groupName: groupName.get(member.group_id) ?? 'Grupo', memberId: member.id });
    }
  }

  for (const item of items.values()) item.groups.sort((a, b) => a.groupName.localeCompare(b.groupName, 'pt-BR'));
  return [...items.values()].sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'));
}

const fold = (text: string) => text.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

/** Filtro da tela: nome (sem acento), CBX/FIDE ou grupo; e "só deste grupo". */
export function filterStudents(list: StudentListItem[], query: string, groupId: string): StudentListItem[] {
  const q = fold(query.trim());
  return list.filter((item) => {
    if (groupId === 'none' ? item.groups.length > 0 : groupId && !item.groups.some((g) => g.groupId === groupId)) return false;
    if (!q) return true;
    const ids = [item.ficha?.cbx_id, item.ficha?.fide_id, item.player?.cbx_id].filter(Boolean).join(' ');
    return fold(`${item.name} ${ids} ${item.groups.map((g) => g.groupName).join(' ')}`).includes(q);
  });
}
