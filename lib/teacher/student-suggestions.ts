import type { AccountPlayer } from '@/lib/account-players';
import type { ParticipantNameMatch } from '@/lib/hooks/use-player';
import { normalizeSearchText } from '@/lib/utils/text';

export interface GroupStudents {
  students: readonly AccountPlayer[];
  memberIds: readonly string[];
  memberAccountIds: readonly string[];
}

export type StudentSuggestion = (
  | { source: 'account'; player: AccountPlayer }
  | { source: 'gambito'; player: ParticipantNameMatch }
) & { alreadyInGroup: boolean };

export function studentSuggestions(query: string, matches: readonly ParticipantNameMatch[], group?: GroupStudents): StudentSuggestion[] {
  const words = normalizeSearchText(query).split(/\s+/).filter(Boolean);
  if (words.join('').length < 3) return [];

  const privateStudents = group?.students ?? [];
  const suggestions = new Map<string, StudentSuggestion>();
  function addAccount(player: AccountPlayer, linkedPlayerId = player.player_id) {
    suggestions.set(`account:${player.id}`, {
      source: 'account', player,
      alreadyInGroup: !!(group?.memberAccountIds.includes(player.id) || (linkedPlayerId && group?.memberIds.includes(linkedPlayerId))),
    });
  }
  for (const player of privateStudents) {
    const name = normalizeSearchText(player.full_name);
    if (words.every((word) => name.includes(word))) addAccount(player);
    if (suggestions.size === 6) break;
  }
  for (const player of matches) {
    // Homônimos não são a mesma pessoa; só junte fichas com vínculo/ID conhecido.
    const existing = privateStudents.find((student) => student.player_id === player.id || (
      !student.player_id && ((player.cbx_id && student.cbx_id === player.cbx_id) || (player.fide_id && student.fide_id === player.fide_id))
    ));
    if (existing) addAccount(existing, player.id);
    else suggestions.set(`gambito:${player.id}`, { source: 'gambito', player, alreadyInGroup: group?.memberIds.includes(player.id) ?? false });
  }
  return Array.from(suggestions.values()).slice(0, 8);
}
