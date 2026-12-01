-- Reabrir uma rodada encerrada que NÃO é a última do grupo, apagando as seguintes.
-- reopen_round (020) recusa quando a rodada seguinte existe; esta função faz o caminho
-- explícito: exige confirmação, apaga as rodadas posteriores do grupo (mesas, resultados
-- e PGNs saem em cascata), deixa a rodada em andamento, reabre o torneio se estava
-- encerrado e recalcula a classificação na mesma transação. Registra tudo na auditoria.
-- Ausências marcadas para a rodada seguinte à reaberta ficam (são o ponto de partida da
-- próxima geração); as de rodadas mais adiante saem junto.
-- Rollback: remover a UI e depois `drop function public.reopen_round_discarding_next(uuid, boolean)`.
create or replace function public.reopen_round_discarding_next(
  p_round_id uuid, p_confirm boolean default false
) returns integer language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_round rounds%rowtype;
  v_t tournaments%rowtype;
  v_later integer;
  v_results integer;
  v_numbers integer[];
begin
  select * into v_round from rounds where id = p_round_id for update;
  if not found then raise exception 'ROUND_NOT_FOUND'; end if;
  if not public.is_tournament_manager(v_round.tournament_id) then raise exception 'FORBIDDEN'; end if;
  select * into v_t from tournaments where id = v_round.tournament_id;
  if v_t.mode <> 'native' then raise exception 'NOT_NATIVE: ação disponível apenas em torneios nativos'; end if;
  if v_t.status = 'cancelled' then raise exception 'INVALID_STATE: torneio cancelado'; end if;
  if v_round.status <> 'finished' then raise exception 'INVALID_STATE: rodada não está encerrada'; end if;

  perform pg_advisory_xact_lock(hashtextextended(coalesce(v_round.pairing_group_id, v_round.tournament_id)::text, 42));

  -- Espera resultados em andamento nas rodadas que serão apagadas antes de contar.
  perform 1 from pairings p join rounds r on r.id = p.round_id
    where r.tournament_id = v_round.tournament_id
      and r.pairing_group_id is not distinct from v_round.pairing_group_id
      and r.round_number > v_round.round_number
    order by p.id for update of p;

  select count(*)::integer, coalesce(array_agg(r.round_number order by r.round_number), '{}')
    into v_later, v_numbers
  from rounds r
  where r.tournament_id = v_round.tournament_id
    and r.pairing_group_id is not distinct from v_round.pairing_group_id
    and r.round_number > v_round.round_number;

  if v_later > 0 and not coalesce(p_confirm, false) then
    raise exception 'DISCARD_CONFIRMATION_REQUIRED: % rodada(s) seguinte(s) serão apagadas; confirme para reabrir', v_later;
  end if;

  select count(*)::integer into v_results
  from pairings p join rounds r on r.id = p.round_id
  where r.tournament_id = v_round.tournament_id
    and r.pairing_group_id is not distinct from v_round.pairing_group_id
    and r.round_number > v_round.round_number
    and not p.is_bye and p.result <> '*';

  delete from rounds r
  where r.tournament_id = v_round.tournament_id
    and r.pairing_group_id is not distinct from v_round.pairing_group_id
    and r.round_number > v_round.round_number;

  delete from requested_byes rb
  where rb.tournament_id = v_round.tournament_id
    and rb.round_number > v_round.round_number + 1
    and rb.tp_id in (
      select tp.id from tournament_players tp
      where tp.tournament_id = v_round.tournament_id
        and tp.pairing_group_id is not distinct from v_round.pairing_group_id
    );

  update rounds set status = 'ongoing' where id = p_round_id;
  update tournaments set status = 'ongoing' where id = v_round.tournament_id and status = 'finished';
  perform public.recalculate_standings(v_round.tournament_id);
  perform public._audit(v_round.tournament_id, 'reopen_round_discard_next', 'round', p_round_id,
    jsonb_build_object('round_number', v_round.round_number, 'discarded_rounds', to_jsonb(v_numbers),
      'discarded_results_count', v_results));
  return v_later;
end $$;

revoke all on function public.reopen_round_discarding_next(uuid, boolean) from public, anon;
grant execute on function public.reopen_round_discarding_next(uuid, boolean) to authenticated, service_role;
