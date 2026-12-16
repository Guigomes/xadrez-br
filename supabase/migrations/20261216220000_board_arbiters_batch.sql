-- Atribuição de mesas em lote numa só chamada e numa só transação.
-- Antes a tela chamava assign_board_arbiter/unassign_board_arbiter uma vez por mesa, em fila:
-- em torneio grande eram centenas de idas e voltas. As regras são as mesmas das duas funções
-- (organizador atribui a qualquer pessoa da equipe; árbitro só pega mesa livre para si e só solta
-- a própria; atribuir só com as inscrições encerradas). Tudo ou nada: um erro desfaz o lote.
-- Itens: [{"group_id": uuid, "board": n, "user_id": uuid | null}]  (user_id nulo libera a mesa).

create or replace function public.set_board_arbiters(p_tournament_id uuid, p_items jsonb)
 returns integer
 language plpgsql
 security definer
 set search_path to 'public', 'pg_temp'
as $function$
declare
  v_item jsonb;
  v_group uuid;
  v_board smallint;
  v_user uuid;
  v_existing uuid;
  v_status text;
  v_uid uuid := auth.uid();
  v_is_org boolean;
  v_count integer := 0;
  v_staff_ok uuid[] := '{}';
begin
  if p_items is null or jsonb_typeof(p_items) <> 'array' then raise exception 'INVALID_ITEMS'; end if;
  if jsonb_array_length(p_items) > 3000 then raise exception 'TOO_MANY_ITEMS'; end if;
  if not is_tournament_manager(p_tournament_id) then raise exception 'FORBIDDEN'; end if;
  v_is_org := is_tournament_organizer(p_tournament_id);
  select status into v_status from tournaments where id = p_tournament_id;

  for v_item in select value from jsonb_array_elements(p_items) loop
    v_group := (v_item->>'group_id')::uuid;
    v_board := (v_item->>'board')::smallint;
    v_user := nullif(v_item->>'user_id', '')::uuid;
    if not exists (select 1 from pairing_groups where id = v_group and tournament_id = p_tournament_id) then
      raise exception 'GROUP_NOT_FOUND';
    end if;
    select user_id into v_existing from board_arbiters where pairing_group_id = v_group and board_number = v_board;

    if v_user is null then
      if v_existing is null then continue; end if;
      if v_existing <> v_uid and not v_is_org then
        raise exception 'FORBIDDEN: só o árbitro atribuído ou um organizador podem liberar a mesa %', v_board;
      end if;
      delete from board_arbiters where pairing_group_id = v_group and board_number = v_board;
      v_count := v_count + 1;
      continue;
    end if;

    if v_status not in ('registration_closed', 'ongoing') then
      raise exception 'REGISTRATION_NOT_CLOSED: atribua as mesas depois de encerrar as inscrições';
    end if;
    if not (v_user = any (v_staff_ok)) then
      if not (
        exists (select 1 from tournament_staff s
                where s.tournament_id = p_tournament_id and s.user_id = v_user and s.status = 'accepted')
        or exists (select 1 from tournaments t where t.id = p_tournament_id and t.created_by = v_user)
      ) then
        raise exception 'NOT_STAFF: usuário não faz parte do staff deste torneio';
      end if;
      v_staff_ok := v_staff_ok || v_user;
    end if;
    if not v_is_org then
      if v_user <> v_uid then raise exception 'FORBIDDEN: árbitro só assume mesa para si'; end if;
      if v_existing is not null and v_existing <> v_uid then raise exception 'BOARD_TAKEN: a mesa % já tem árbitro', v_board; end if;
    end if;
    if v_existing = v_user then continue; end if;

    insert into board_arbiters (tournament_id, pairing_group_id, board_number, user_id, assigned_by)
    values (p_tournament_id, v_group, v_board, v_user, case when v_user = v_uid then null else v_uid end)
    on conflict (pairing_group_id, board_number)
    do update set user_id = excluded.user_id, assigned_by = excluded.assigned_by, created_at = now();
    v_count := v_count + 1;
  end loop;

  if v_count > 0 then
    perform _audit(p_tournament_id, 'set_board_arbiters', 'board', null, jsonb_build_object('changed', v_count));
  end if;
  return v_count;
end $function$;

revoke all on function public.set_board_arbiters(uuid, jsonb) from public;
grant execute on function public.set_board_arbiters(uuid, jsonb) to authenticated, service_role;
