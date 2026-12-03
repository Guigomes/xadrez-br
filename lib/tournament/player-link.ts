const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function isUuid(value: string) {
  return UUID.test(value);
}

/**
 * Link do enxadrista dentro do torneio. Usa o slug da participação
 * (tournament_players.slug) quando a tela já o tem; senão o UUID, que a página
 * redireciona para o slug. `groupId` só serve ao "Voltar" para a lista filtrada.
 */
export function tournamentPlayerHref(tournamentSlug: string, participant: { id: string; slug?: string | null }, groupId?: string | null) {
  return `/torneios/${tournamentSlug}/jogadores/${participant.slug || participant.id}${groupId ? `?group=${groupId}` : ''}`;
}
