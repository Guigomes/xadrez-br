-- Conta um pódio por torneio encerrado com classificação registrada.
-- O arquivo histórico guarda partidas, não colocações oficiais.
create or replace function private_group_performance.get_group_podium_counts(p_group_id uuid, p_days integer)
returns table(player_id uuid, podiums integer)
language plpgsql stable security definer set search_path = pg_catalog, pg_temp as $$
begin
  if auth.uid() is null or not public.is_player_group_owner(p_group_id) then
    raise exception 'FORBIDDEN: grupo de outra conta' using errcode = '42501';
  end if;

  return query
  with roster as (
    select distinct coalesce(m.player_id, ap.player_id) as pid
      from public.player_group_members m
      left join public.account_players ap on ap.id = m.account_player_id
     where m.group_id in (select private.group_scope(p_group_id))
  )
  select r.pid, count(distinct t.id)::integer
    from roster r
    join public.tournament_players tp on tp.player_id = r.pid
    join public.standings s on s.tournament_player_id = tp.id and s.tournament_id = tp.tournament_id
    join public.tournaments t on t.id = tp.tournament_id
   where s.rank between 1 and 3 and s.games_played > 0
     and t.status = 'finished'
     and t.start_date >= current_date - greatest(1, least(coalesce(p_days, 90), 3650))
   group by r.pid;
end;
$$;

revoke all on function private_group_performance.get_group_podium_counts(uuid, integer) from public, anon, authenticated;
grant execute on function private_group_performance.get_group_podium_counts(uuid, integer) to authenticated;

create or replace function public.get_group_podium_counts(p_group_id uuid, p_days integer default 90)
returns table(player_id uuid, podiums integer)
language sql stable security invoker set search_path = pg_catalog, pg_temp as $$
  select * from private_group_performance.get_group_podium_counts(p_group_id, p_days);
$$;

revoke all on function public.get_group_podium_counts(uuid, integer) from public, anon, authenticated;
grant execute on function public.get_group_podium_counts(uuid, integer) to authenticated;
