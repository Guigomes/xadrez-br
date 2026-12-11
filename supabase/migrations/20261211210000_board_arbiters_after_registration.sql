-- Atribuição de mesas aos árbitros só depois de encerradas as inscrições
-- (status registration_closed ou ongoing). Antes disso a lista de participantes,
-- e portanto o número de mesas de cada grupo, ainda muda.
-- Mantém o contrato, as checagens e os grants de assign_board_arbiter (021);
-- só acrescenta a checagem de status. Desatribuir continua livre.

create or replace function public.assign_board_arbiter(p_group_id uuid, p_board_number smallint, p_user_id uuid)
 returns void
 language plpgsql
 security definer
 set search_path to 'public', 'pg_temp'
as $function$
declare
  v_t uuid;
  v_existing uuid;
  v_status text;
begin
  select tournament_id into v_t from pairing_groups where id = p_group_id;
  if v_t is null then raise exception 'GROUP_NOT_FOUND'; end if;
  if not is_tournament_manager(v_t) then raise exception 'FORBIDDEN'; end if;

  select status into v_status from tournaments where id = v_t;
  if v_status not in ('registration_closed', 'ongoing') then
    raise exception 'REGISTRATION_NOT_CLOSED: atribua as mesas depois de encerrar as inscrições';
  end if;

  -- alvo precisa ser staff aceito (ou owner) do torneio
  if not (
    exists (select 1 from tournament_staff s
            where s.tournament_id = v_t and s.user_id = p_user_id and s.status = 'accepted')
    or exists (select 1 from tournaments t where t.id = v_t and t.created_by = p_user_id)
  ) then
    raise exception 'NOT_STAFF: usuário não faz parte do staff deste torneio';
  end if;

  select user_id into v_existing from board_arbiters
  where pairing_group_id = p_group_id and board_number = p_board_number;

  if not is_tournament_organizer(v_t) then
    -- árbitro: só auto-atribuição em mesa livre
    if p_user_id <> auth.uid() then raise exception 'FORBIDDEN: árbitro só assume mesa para si'; end if;
    if v_existing is not null then raise exception 'BOARD_TAKEN: mesa já tem árbitro'; end if;
  end if;

  insert into board_arbiters (tournament_id, pairing_group_id, board_number, user_id, assigned_by)
  values (v_t, p_group_id, p_board_number, p_user_id,
          case when p_user_id = auth.uid() then null else auth.uid() end)
  on conflict (pairing_group_id, board_number)
  do update set user_id = excluded.user_id, assigned_by = excluded.assigned_by, created_at = now();

  perform _audit(v_t, 'assign_board', 'board', null,
    jsonb_build_object('group', p_group_id, 'board', p_board_number, 'arbiter', p_user_id));
end $function$;
