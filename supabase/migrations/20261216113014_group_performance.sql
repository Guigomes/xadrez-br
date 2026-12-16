-- Totais por aluno, sem o limite da listagem de partidas recentes.
create schema private_group_performance;
revoke all on schema private_group_performance from public, anon, authenticated;
grant usage on schema private_group_performance to authenticated;

create function private_group_performance.get_group_performance(p_group_id uuid, p_days integer)
returns table(member_id uuid, player_id uuid, full_name text, tournaments integer, games integer,
              wins integer, draws integer, losses integer)
language plpgsql stable security definer set search_path = pg_catalog, pg_temp as $$
begin
  if auth.uid() is null or not public.is_player_group_owner(p_group_id) then
    raise exception 'FORBIDDEN: grupo de outra conta' using errcode = '42501';
  end if;

  return query
  with roster as (
    -- Escola: o mesmo aluno pode constar em mais de uma turma.
    select distinct on (coalesce(coalesce(m.player_id, ap.player_id)::text, 'ap:' || m.account_player_id::text))
           m.id, coalesce(m.player_id, ap.player_id) as pid, ap.full_name as account_name
      from public.player_group_members m
      left join public.account_players ap on ap.id = m.account_player_id
     where m.group_id in (select private.group_scope(p_group_id))
     order by coalesce(coalesce(m.player_id, ap.player_id)::text, 'ap:' || m.account_player_id::text), m.added_at, m.id
  ), totals as (
    -- A fonte distingue o ID de um torneio Gambito do ID de um torneio no histórico.
    select g.player_id as pid, count(distinct (g.source, g.tournament_id))::int as tournament_count,
           count(*)::int as game_count,
           count(*) filter (where (g.result = '1-0' and g.color = 'white') or
                                  (g.result = '0-1' and g.color = 'black'))::int as win_count,
           count(*) filter (where g.result = '1/2-1/2')::int as draw_count
      from public._group_member_games(p_group_id, current_date - greatest(1, least(coalesce(p_days, 90), 3650))) g
     group by g.player_id
  )
  select r.id, r.pid, coalesce(p.full_name, r.account_name)::text,
         coalesce(t.tournament_count, 0), coalesce(t.game_count, 0),
         coalesce(t.win_count, 0), coalesce(t.draw_count, 0),
         coalesce(t.game_count - t.win_count - t.draw_count, 0)
    from roster r
    left join public.players p on p.id = r.pid
    left join totals t on t.pid = r.pid
   order by coalesce(t.game_count, 0) desc, coalesce(p.full_name, r.account_name), r.id;
end;
$$;

revoke all on function private_group_performance.get_group_performance(uuid, integer) from public, anon, authenticated;
grant execute on function private_group_performance.get_group_performance(uuid, integer) to authenticated;

create function public.get_group_performance(p_group_id uuid, p_days integer default 90)
returns table(member_id uuid, player_id uuid, full_name text, tournaments integer, games integer,
              wins integer, draws integer, losses integer)
language sql stable security invoker set search_path = pg_catalog, pg_temp as $$
  select * from private_group_performance.get_group_performance(p_group_id, p_days);
$$;

revoke all on function public.get_group_performance(uuid, integer) from public, anon, authenticated;
grant execute on function public.get_group_performance(uuid, integer) to authenticated;
