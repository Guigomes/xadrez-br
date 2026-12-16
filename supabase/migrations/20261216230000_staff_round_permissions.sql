-- Permissões do árbitro sobre as rodadas, escolhidas pelo organizador (no convite ou depois):
--   can_publish_rounds : gerar, ajustar e publicar rodada nova (e voltar uma rodada ao rascunho);
--   can_finish_rounds  : encerrar rodada (e reabrir uma encerrada).
-- Organizador, dono e Dev sempre podem. Lançar resultado e atribuir mesas continuam como antes.
-- Árbitros que já estavam na equipe (inclusive convites pendentes) ficam com as duas permissões, para
-- nada mudar no que já funciona; só os convites novos nascem sem elas, a menos que o organizador marque.

-- Colunas novas e backfill só na primeira aplicação (reaplicar não devolve permissões a quem perdeu).
do $migration$
begin
  if not exists (select 1 from information_schema.columns
                  where table_schema = 'public' and table_name = 'tournament_staff' and column_name = 'can_publish_rounds') then
    alter table public.tournament_staff add column can_publish_rounds boolean not null default false;
    alter table public.tournament_staff add column can_finish_rounds boolean not null default false;
    update public.tournament_staff set can_publish_rounds = true, can_finish_rounds = true where role = 'arbiter';
  end if;
end
$migration$;

create or replace function public.can_manage_rounds(p_tournament_id uuid, p_action text)
 returns boolean
 language sql
 stable security definer
 set search_path to 'public', 'pg_temp'
as $function$
  select is_tournament_organizer(p_tournament_id) or exists (
    select 1 from public.tournament_staff s
    where s.tournament_id = p_tournament_id and s.user_id = auth.uid() and s.status = 'accepted'
      and case p_action when 'publish' then s.can_publish_rounds when 'finish' then s.can_finish_rounds else false end
  );
$function$;
revoke all on function public.can_manage_rounds(uuid, text) from public;
grant execute on function public.can_manage_rounds(uuid, text) to authenticated, service_role;

-- publish_round: exige a permissão de publicar rodadas.
CREATE OR REPLACE FUNCTION public.publish_round(p_round_id uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  v_round    rounds%rowtype;
  v_unpaired int;
begin
  select * into v_round from rounds where id = p_round_id for update;
  if not found then raise exception 'ROUND_NOT_FOUND'; end if;
  perform pg_advisory_xact_lock(hashtextextended(coalesce(v_round.pairing_group_id, v_round.tournament_id)::text, 42));

  if not can_manage_rounds(v_round.tournament_id, 'publish') then raise exception 'FORBIDDEN'; end if;
  if v_round.status <> 'draft' then raise exception 'INVALID_STATE: rodada não está em rascunho'; end if;

  select count(*) into v_unpaired
  from tournament_players tp
  where tp.pairing_group_id = v_round.pairing_group_id
    and tp.status = 'active'
    and tp.joined_at_round <= v_round.round_number
    and not exists (
      select 1 from pairings p
      where p.round_id = p_round_id
        and (p.white_tp_id = tp.id or p.black_tp_id = tp.id)
    );
  if v_unpaired > 0 then
    raise exception 'UNPAIRED_PLAYERS: % jogador(es) ativo(s) sem mesa', v_unpaired;
  end if;

  update rounds set status = 'ongoing', published_at = now() where id = p_round_id;
  perform _audit(v_round.tournament_id, 'publish_round', 'round', p_round_id,
    jsonb_build_object('round_number', v_round.round_number));
end $function$;

-- save_round_draft: exige a permissão de publicar rodadas.
CREATE OR REPLACE FUNCTION public.save_round_draft(p_group_id uuid, p_round_number integer, p_pairings jsonb)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  v_group    pairing_groups%rowtype;
  v_t        tournaments%rowtype;
  v_round_id uuid;
  v_rounds_count int;
  v_item jsonb;
begin
  perform pg_advisory_xact_lock(hashtextextended(p_group_id::text, 42));

  select * into v_group from pairing_groups where id = p_group_id;
  if not found then raise exception 'GROUP_NOT_FOUND'; end if;
  select * into v_t from tournaments where id = v_group.tournament_id;

  if not can_manage_rounds(v_t.id, 'publish') then raise exception 'FORBIDDEN'; end if;
  if v_t.mode <> 'native' then raise exception 'NOT_NATIVE: torneio não é nativo'; end if;

  v_rounds_count := coalesce(v_group.rounds_count, v_t.rounds_count);
  if p_round_number < 1 or p_round_number > v_rounds_count then
    raise exception 'INVALID_ROUND: rodada % fora do intervalo 1..%', p_round_number, v_rounds_count;
  end if;

  if p_round_number > 1 and not exists (
    select 1 from rounds r
    where r.pairing_group_id = p_group_id
      and r.round_number = p_round_number - 1
      and r.status = 'finished'
  ) then
    raise exception 'PREV_ROUND_NOT_FINISHED: rodada % ainda não foi encerrada', p_round_number - 1;
  end if;

  select id into v_round_id from rounds
  where pairing_group_id = p_group_id and round_number = p_round_number;

  if v_round_id is not null then
    if (select status from rounds where id = v_round_id) <> 'draft' then
      raise exception 'INVALID_STATE: rodada % já foi publicada', p_round_number;
    end if;
    delete from pairings where round_id = v_round_id;
  else
    insert into rounds (tournament_id, pairing_group_id, round_number, status)
    values (v_t.id, p_group_id, p_round_number, 'draft')
    returning id into v_round_id;
  end if;

  for v_item in select * from jsonb_array_elements(p_pairings) loop
    insert into pairings (
      tournament_id, round_id, board_number,
      white_tp_id, black_tp_id, result,
      white_points, black_points, is_bye, bye_kind
    ) values (
      v_t.id, v_round_id, (v_item->>'board')::smallint,
      (v_item->>'white_tp')::uuid,
      nullif(v_item->>'black_tp', '')::uuid,
      case
        when v_item->>'bye_kind' = 'requested_zero' then 'not_paired'::game_result
        when v_item->>'bye_kind' is not null then 'bye'::game_result
        else '*'::game_result
      end,
      nullif(v_item->>'points_w', '')::numeric,
      nullif(v_item->>'points_b', '')::numeric,
      v_item->>'bye_kind' is not null,
      nullif(v_item->>'bye_kind', '')::bye_kind
    );
  end loop;

  perform _audit(v_t.id, 'generate_round', 'round', v_round_id,
    jsonb_build_object('round_number', p_round_number, 'pairing_group_id', p_group_id,
                       'pairings_count', jsonb_array_length(p_pairings)));
  return v_round_id;
end $function$;

-- override_pairing_players: exige a permissão de publicar rodadas.
CREATE OR REPLACE FUNCTION public.override_pairing_players(p_round_id uuid, p_moves jsonb, p_justification text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  v_round rounds%rowtype;
  v_item jsonb;
  v_moves jsonb := '[]'::jsonb;
  v_white_name text;
  v_black_name text;
  v_board smallint;
  v_actor_name text;
  v_before uuid[];
  v_after uuid[];
begin
  select * into v_round from rounds where id = p_round_id for update;
  if not found then raise exception 'ROUND_NOT_FOUND'; end if;
  if not can_manage_rounds(v_round.tournament_id, 'publish') then raise exception 'FORBIDDEN'; end if;
  if v_round.status <> 'draft' or v_round.published_at is not null then
    raise exception 'INVALID_STATE: o pareamento não pode ser alterado depois de publicar a rodada';
  end if;
  if not exists (select 1 from tournaments where id = v_round.tournament_id and mode = 'native') then
    raise exception 'INVALID_STATE: o pareamento pertence à fonte externa';
  end if;
  if p_justification is null or length(btrim(p_justification)) < 3 then
    raise exception 'JUSTIFICATION_REQUIRED: informe a justificativa da alteração';
  end if;
  if p_moves is null or jsonb_typeof(p_moves) <> 'array' then raise exception 'INVALID_MOVES'; end if;
  if jsonb_array_length(p_moves) = 0 then raise exception 'INVALID_MOVES'; end if;

  perform 1 from pairings where round_id = p_round_id order by id for update;
  if exists (
    select 1 from jsonb_array_elements(p_moves) item
    left join pairings p on p.id = (item->>'pairing_id')::uuid and p.round_id = p_round_id
    where p.id is null or p.is_bye or nullif(item->>'white_tp', '') is null
      or nullif(item->>'black_tp', '') is null
      or item->>'white_tp' = item->>'black_tp'
  ) then raise exception 'INVALID_MOVES: selecione mesas com dois jogadores desta rodada'; end if;
  if (select count(*) from jsonb_array_elements(p_moves)) <>
     (select count(distinct item->>'pairing_id') from jsonb_array_elements(p_moves) item) then
    raise exception 'INVALID_MOVES: mesa repetida';
  end if;

  select array_agg(seat.tp_id order by seat.tp_id) into v_before
  from pairings p cross join lateral (values (p.white_tp_id), (p.black_tp_id)) seat(tp_id)
  where p.round_id = p_round_id and not p.is_bye;

  -- Release both selected seats inside this transaction before swapping, so
  -- the non-deferrable white/black uniqueness indexes do not reject a valid swap.
  update pairings set white_tp_id = null, black_tp_id = null
  where round_id = p_round_id and id in (
    select (item->>'pairing_id')::uuid from jsonb_array_elements(p_moves) item
  );
  for v_item in select * from jsonb_array_elements(p_moves) loop
    update pairings set
      white_tp_id = (v_item->>'white_tp')::uuid,
      black_tp_id = (v_item->>'black_tp')::uuid,
      manual_override = true, result = '*', white_points = null, black_points = null
    where id = (v_item->>'pairing_id')::uuid and round_id = p_round_id
    returning board_number into v_board;

    select p.full_name into v_white_name from tournament_players tp join players p on p.id = tp.player_id
      where tp.id = (v_item->>'white_tp')::uuid;
    select p.full_name into v_black_name from tournament_players tp join players p on p.id = tp.player_id
      where tp.id = (v_item->>'black_tp')::uuid;
    v_moves := v_moves || jsonb_build_object('board', v_board, 'white_name', v_white_name, 'black_name', v_black_name);
  end loop;
  select array_agg(seat.tp_id order by seat.tp_id) into v_after
  from pairings p cross join lateral (values (p.white_tp_id), (p.black_tp_id)) seat(tp_id)
  where p.round_id = p_round_id and not p.is_bye;
  if v_after is distinct from v_before then
    raise exception 'INVALID_MOVES: a alteração deve preservar todos os jogadores, sem duplicação';
  end if;

  select full_name into v_actor_name from user_profiles where id = auth.uid();
  perform _audit(v_round.tournament_id, 'override_pairing', 'round', p_round_id,
    jsonb_build_object('round_number', v_round.round_number,
      'justification', btrim(p_justification),
      'actor_name', coalesce(nullif(btrim(v_actor_name), ''), 'Organizador'), 'moves', v_moves));
end $function$;

-- return_round_to_draft: exige a permissão de publicar rodadas.
CREATE OR REPLACE FUNCTION public.return_round_to_draft(p_round_id uuid, p_discard_results boolean DEFAULT false)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  v_round rounds%rowtype;
  v_t tournaments%rowtype;
  v_count integer;
  v_results jsonb;
begin
  select * into v_round from rounds where id = p_round_id for update;
  if not found then raise exception 'ROUND_NOT_FOUND'; end if;
  if not public.can_manage_rounds(v_round.tournament_id, 'publish') then raise exception 'FORBIDDEN'; end if;
  select * into v_t from tournaments where id = v_round.tournament_id;
  if v_t.mode <> 'native' then raise exception 'NOT_NATIVE: ação disponível apenas em torneios nativos'; end if;
  if v_t.status = 'cancelled' then raise exception 'INVALID_STATE: torneio cancelado'; end if;

  perform pg_advisory_xact_lock(hashtextextended(coalesce(v_round.pairing_group_id, v_round.tournament_id)::text, 42));
  if exists (
    select 1 from rounds r where r.tournament_id = v_round.tournament_id
      and r.pairing_group_id is not distinct from v_round.pairing_group_id
      and r.round_number > v_round.round_number
  ) then raise exception 'NEXT_ROUND_EXISTS: só é possível voltar a última rodada do grupo para rascunho'; end if;
  if v_round.status = 'draft' then return 0; end if;
  if v_round.status not in ('ongoing', 'finished') then raise exception 'INVALID_STATE: rodada não publicada'; end if;

  -- Wait for in-flight result submissions before deciding whether explicit
  -- result deletion was acknowledged. A stale dialog cannot erase new results.
  perform 1 from pairings where round_id = p_round_id order by id for update;
  select count(*)::integer, coalesce(jsonb_agg(jsonb_build_object(
    'pairing_id', id, 'result', result, 'white_points', white_points, 'black_points', black_points
  )), '[]'::jsonb) into v_count, v_results
  from pairings where round_id = p_round_id and not is_bye and result <> '*';
  if v_count > 0 and not coalesce(p_discard_results, false) then
    raise exception 'RESULTS_CONFIRMATION_REQUIRED: já existem % resultado(s); confirme a exclusão para voltar ao rascunho', v_count;
  end if;

  update rounds set status = 'draft', published_at = null where id = p_round_id;
  update pairings set result = '*', white_points = null, black_points = null
    where round_id = p_round_id and not is_bye;
  -- Returning the final round also reopens a previously finished tournament.
  update tournaments set status = 'ongoing' where id = v_round.tournament_id and status = 'finished';
  perform public.recalculate_standings(v_round.tournament_id);
  perform public._audit(v_round.tournament_id, 'return_round_to_draft', 'round', p_round_id,
    jsonb_build_object('round_number', v_round.round_number, 'before_status', v_round.status,
      'before_published_at', v_round.published_at, 'discarded_results_count', v_count,
      'discarded_results', v_results));
  return v_count;
end $function$;

-- finish_round: exige a permissão de encerrar rodadas.
CREATE OR REPLACE FUNCTION public.finish_round(p_round_id uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  v_round      rounds%rowtype;
  v_pending    int;
  v_tournament tournaments%rowtype;
  v_all_done   boolean;
begin
  select * into v_round from rounds where id = p_round_id for update;
  if not found then raise exception 'ROUND_NOT_FOUND'; end if;
  perform pg_advisory_xact_lock(hashtextextended(coalesce(v_round.pairing_group_id, v_round.tournament_id)::text, 42));

  if not can_manage_rounds(v_round.tournament_id, 'finish') then raise exception 'FORBIDDEN'; end if;
  if v_round.status <> 'ongoing' then raise exception 'INVALID_STATE: rodada não está publicada'; end if;

  select count(*) into v_pending from pairings
  where round_id = p_round_id and result = '*';
  if v_pending > 0 then
    raise exception 'PENDING_RESULTS: % mesa(s) sem resultado', v_pending;
  end if;

  update rounds set status = 'finished' where id = p_round_id;
  perform recalculate_standings(v_round.tournament_id);
  perform _audit(v_round.tournament_id, 'finish_round', 'round', p_round_id,
    jsonb_build_object('round_number', v_round.round_number));

  -- Trava a linha do torneio: o advisory lock acima é por grupo, não protege
  -- contra dois grupos terminando ao mesmo tempo.
  select * into v_tournament from tournaments where id = v_round.tournament_id for update;

  select
    exists (select 1 from pairing_groups where tournament_id = v_tournament.id)
    and not exists (
      select 1 from pairing_groups pg
      where pg.tournament_id = v_tournament.id
        and (
          select count(*) from rounds r2
          where r2.pairing_group_id = pg.id and r2.status = 'finished'
        ) < coalesce(pg.rounds_count, v_tournament.rounds_count)
    )
  into v_all_done;

  if v_all_done and v_tournament.status = 'ongoing' then
    update tournaments set status = 'finished' where id = v_tournament.id;
    perform _audit(v_tournament.id, 'auto_finish_tournament', 'tournament', v_tournament.id, '{}'::jsonb);
  end if;
end $function$;

-- reopen_round: exige a permissão de encerrar rodadas.
CREATE OR REPLACE FUNCTION public.reopen_round(p_round_id uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  v_round rounds%rowtype;
begin
  select * into v_round from rounds where id = p_round_id for update;
  if not found then raise exception 'ROUND_NOT_FOUND'; end if;
  perform pg_advisory_xact_lock(hashtextextended(coalesce(v_round.pairing_group_id, v_round.tournament_id)::text, 42));

  if not can_manage_rounds(v_round.tournament_id, 'finish') then raise exception 'FORBIDDEN'; end if;
  if v_round.status <> 'finished' then raise exception 'INVALID_STATE: rodada não está encerrada'; end if;
  if exists (
    select 1 from rounds r
    where r.pairing_group_id = v_round.pairing_group_id
      and r.round_number = v_round.round_number + 1
  ) then
    raise exception 'NEXT_ROUND_EXISTS: a rodada seguinte já foi gerada';
  end if;

  update rounds set status = 'ongoing' where id = p_round_id;
  perform _audit(v_round.tournament_id, 'reopen_round', 'round', p_round_id,
    jsonb_build_object('round_number', v_round.round_number));
end $function$;

-- Convite: o organizador marca as permissões do árbitro. Assinatura nova (as duas últimas opcionais).
drop function if exists public.invite_staff(uuid, text, public.staff_role);

create or replace function public.invite_staff(
  p_tournament_id uuid, p_email text, p_role public.staff_role,
  p_can_publish boolean default false, p_can_finish boolean default false
)
 returns table(staff_id uuid, user_id uuid, notify boolean)
 language plpgsql
 security definer
 set search_path to 'public', 'pg_temp'
as $function$
declare
  v_user uuid;
  v_row public.tournament_staff%rowtype;
  v_notify boolean;
begin
  if not is_tournament_organizer(p_tournament_id) then raise exception 'FORBIDDEN'; end if;

  select up.id into v_user from public.user_profiles up
  where lower(up.email) = lower(btrim(p_email)) limit 1;
  if v_user is null then
    raise exception 'USER_NOT_FOUND: nenhuma conta com este e-mail — peça para a pessoa criar conta primeiro';
  end if;
  if v_user = auth.uid() then
    raise exception 'SELF_INVITE: você já faz parte da equipe deste torneio';
  end if;
  if exists (select 1 from public.tournaments t where t.id = p_tournament_id and t.created_by = v_user) then
    raise exception 'OWNER: esta conta é a dona do torneio';
  end if;

  select * into v_row from public.tournament_staff s
  where s.tournament_id = p_tournament_id and s.user_id = v_user
  for update;

  if not found then
    insert into public.tournament_staff (tournament_id, user_id, role, invited_by, status, can_publish_rounds, can_finish_rounds)
    values (p_tournament_id, v_user, p_role, auth.uid(), 'pending',
            p_role = 'arbiter' and coalesce(p_can_publish, false), p_role = 'arbiter' and coalesce(p_can_finish, false))
    returning * into v_row;
    v_notify := true;
  elsif v_row.status = 'accepted' then
    update public.tournament_staff s
    set role = p_role,
        can_publish_rounds = p_role = 'arbiter' and coalesce(p_can_publish, false),
        can_finish_rounds = p_role = 'arbiter' and coalesce(p_can_finish, false)
    where s.id = v_row.id;
    v_notify := false;
  else
    update public.tournament_staff s
    set role = p_role, invited_by = auth.uid(), status = 'pending',
        responded_at = null, created_at = now(),
        can_publish_rounds = p_role = 'arbiter' and coalesce(p_can_publish, false),
        can_finish_rounds = p_role = 'arbiter' and coalesce(p_can_finish, false)
    where s.id = v_row.id;
    v_notify := true;
  end if;

  perform _audit(p_tournament_id, 'invite_staff', 'staff', v_row.id,
    jsonb_build_object('role', p_role, 'user', v_user, 'notify', v_notify,
                       'can_publish_rounds', p_can_publish, 'can_finish_rounds', p_can_finish));

  return query select v_row.id, v_user, v_notify;
end $function$;
revoke all on function public.invite_staff(uuid, text, public.staff_role, boolean, boolean) from public;
grant execute on function public.invite_staff(uuid, text, public.staff_role, boolean, boolean) to authenticated, service_role;

-- Ajustar as permissões de quem já está na equipe.
create or replace function public.set_staff_round_permissions(p_staff_id uuid, p_can_publish boolean, p_can_finish boolean)
 returns void
 language plpgsql
 security definer
 set search_path to 'public', 'pg_temp'
as $function$
declare
  v_row public.tournament_staff%rowtype;
begin
  select * into v_row from public.tournament_staff where id = p_staff_id for update;
  if not found then raise exception 'STAFF_NOT_FOUND'; end if;
  if not is_tournament_organizer(v_row.tournament_id) then raise exception 'FORBIDDEN'; end if;
  if v_row.role <> 'arbiter' then raise exception 'NOT_ARBITER: organizador já pode tudo'; end if;
  update public.tournament_staff
     set can_publish_rounds = coalesce(p_can_publish, false), can_finish_rounds = coalesce(p_can_finish, false)
   where id = p_staff_id;
  perform _audit(v_row.tournament_id, 'set_staff_round_permissions', 'staff', p_staff_id,
    jsonb_build_object('can_publish_rounds', p_can_publish, 'can_finish_rounds', p_can_finish));
end $function$;
revoke all on function public.set_staff_round_permissions(uuid, boolean, boolean) from public;
grant execute on function public.set_staff_round_permissions(uuid, boolean, boolean) to authenticated, service_role;

-- A lista da equipe passa a trazer as permissões (retorno novo: recria a função).
drop function if exists public.get_tournament_staff(uuid);
create function public.get_tournament_staff(p_tournament_id uuid)
 returns table(id uuid, user_id uuid, role public.staff_role, status text, full_name text, email text,
               can_publish_rounds boolean, can_finish_rounds boolean)
 language sql
 stable security definer
 set search_path to 'public', 'pg_temp'
as $function$
  select s.id, s.user_id, s.role, s.status, up.full_name, up.email, s.can_publish_rounds, s.can_finish_rounds
  from public.tournament_staff s
  join public.user_profiles up on up.id = s.user_id
  where s.tournament_id = p_tournament_id
    and is_tournament_manager(p_tournament_id)
  order by (s.status = 'accepted') desc, s.created_at;
$function$;
revoke all on function public.get_tournament_staff(uuid) from public;
grant execute on function public.get_tournament_staff(uuid) to anon, authenticated, service_role;

-- O que a conta logada pode fazer nas rodadas deste torneio (para a tela esconder o que não vale).
create or replace function public.get_my_round_permissions(p_tournament_id uuid)
 returns table(can_publish boolean, can_finish boolean)
 language sql
 stable security definer
 set search_path to 'public', 'pg_temp'
as $function$
  select can_manage_rounds(p_tournament_id, 'publish'), can_manage_rounds(p_tournament_id, 'finish');
$function$;
revoke all on function public.get_my_round_permissions(uuid) from public;
grant execute on function public.get_my_round_permissions(uuid) to authenticated, service_role;
