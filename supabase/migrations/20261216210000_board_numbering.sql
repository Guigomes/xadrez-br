-- Numeração das mesas em torneios com vários grupos de emparceiramento.
--   per_group  : cada grupo começa na mesa 1 (comportamento de sempre).
--   continuous : a numeração segue entre os grupos (grupo 1 = 1..n, grupo 2 = n+1..).
-- O número gravado em pairings.board_number e board_arbiters.board_number já é o número final
-- (grupo.board_offset + posição no grupo), então toda tela que mostra a mesa reflete a escolha.
-- Só muda antes da primeira rodada; a RPC refaz os deslocamentos e leva junto as atribuições
-- de árbitros já feitas.

alter table public.tournaments
  add column if not exists board_numbering text not null default 'per_group';
alter table public.tournaments drop constraint if exists tournaments_board_numbering_check;
alter table public.tournaments
  add constraint tournaments_board_numbering_check check (board_numbering in ('per_group', 'continuous'));

alter table public.pairing_groups
  add column if not exists board_offset integer not null default 0;
alter table public.pairing_groups drop constraint if exists pairing_groups_board_offset_check;
alter table public.pairing_groups
  add constraint pairing_groups_board_offset_check check (board_offset >= 0);

create or replace function public.set_board_numbering(p_tournament_id uuid, p_mode text, p_group_order uuid[])
 returns void
 language plpgsql
 security definer
 set search_path to 'public', 'pg_temp'
as $function$
declare
  v_mode text := p_mode;
  v_total int;
  v_listed int;
  v_gid uuid;
  v_old int;
  v_new int;
  v_next int := 0;
  v_boards int;
begin
  if v_mode not in ('per_group', 'continuous') then raise exception 'INVALID_MODE'; end if;
  if not is_tournament_organizer(p_tournament_id) then raise exception 'FORBIDDEN'; end if;
  if exists (select 1 from rounds where tournament_id = p_tournament_id) then
    raise exception 'BOARDS_LOCKED: a numeração das mesas não muda depois de gerar a primeira rodada';
  end if;

  select count(*) into v_total from pairing_groups where tournament_id = p_tournament_id;
  select count(*) into v_listed from pairing_groups
   where tournament_id = p_tournament_id and id = any (coalesce(p_group_order, '{}'::uuid[]));
  if v_total <> v_listed or coalesce(array_length(p_group_order, 1), 0) <> v_total then
    raise exception 'GROUPS_MISMATCH: a ordem precisa listar todos os grupos do torneio';
  end if;

  foreach v_gid in array p_group_order loop
    select board_offset into v_old from pairing_groups where id = v_gid;
    v_new := case when v_mode = 'continuous' then v_next else 0 end;
    -- mesas do grupo = metade dos enxadristas ativos (o bye não ocupa mesa)
    select count(*) / 2 into v_boards from tournament_players
     where pairing_group_id = v_gid and status = 'active';
    v_next := v_next + v_boards;

    if v_new <> v_old then
      -- Atribuições de árbitro acompanham o novo número. Passam por uma faixa livre (+20000)
      -- para a chave única (grupo, mesa) nunca colidir no meio da troca.
      update board_arbiters set board_number = board_number + 20000 where pairing_group_id = v_gid;
      update board_arbiters set board_number = board_number - 20000 - v_old + v_new where pairing_group_id = v_gid;
      update pairing_groups set board_offset = v_new where id = v_gid;
    end if;
  end loop;

  update tournaments set board_numbering = v_mode where id = p_tournament_id;
  perform _audit(p_tournament_id, 'set_board_numbering', 'tournament', p_tournament_id,
    jsonb_build_object('mode', v_mode));
end $function$;

revoke all on function public.set_board_numbering(uuid, text, uuid[]) from public;
grant execute on function public.set_board_numbering(uuid, text, uuid[]) to authenticated, service_role;
