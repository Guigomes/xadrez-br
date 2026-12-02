-- Filtro por data na lista pública de torneios: p_date_from / p_date_to (inclusivos)
-- trazem os torneios que têm algum dia dentro do período (start_date <= até e
-- end_date >= de; sem end_date vale o próprio start_date). Nulos = sem limite, então
-- os chamadores atuais (home, agenda, chatbot) seguem iguais. O resto da função é o
-- da 20261201150000. Troca a assinatura: drop + create na mesma transação;
-- permissões padrão (execute para todos), como antes.
-- Rollback: drop da nova assinatura e rodar de novo a definição da 20261201150000.

drop function if exists public.search_tournaments(text, text, public.tournament_status, integer, integer);

create function public.search_tournaments(
  p_query text default null::text,
  p_state text default null::text,
  p_status public.tournament_status default null::public.tournament_status,
  p_limit integer default 20,
  p_offset integer default 0,
  p_date_from date default null::date,
  p_date_to date default null::date)
returns table(id uuid, slug text, name text, city text, state text, start_date date, end_date date,
              registration_end_date date, registration_closes_by_date boolean, status public.tournament_status,
              tournament_type public.tournament_type, rounds_count smallint, organizer_name text,
              time_control text, time_control_kind public.time_control_kind, player_count bigint)
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  -- Só leitura: o status vem de tournament_display_status (mesma regra da página).
  return query
  with visible as (
    select t.*, public.tournament_display_status(t) as display_status
      from public.tournaments t
     where t.is_public = true
       and t.status <> 'draft'
       and (p_query is null or t.name ilike '%' || p_query || '%' or t.city ilike '%' || p_query || '%')
       and (p_state is null or lower(t.state) = lower(p_state))
       and (p_date_from is null or coalesce(t.end_date, t.start_date) >= p_date_from)
       and (p_date_to is null or t.start_date <= p_date_to)
  )
  select
    v.id, v.slug, v.name, v.city, v.state,
    v.start_date, v.end_date, v.registration_end_date, v.registration_closes_by_date,
    v.display_status, v.tournament_type,
    v.rounds_count, v.organizer_name, v.time_control, v.time_control_kind,
    (select count(*) from public.tournament_players tp where tp.tournament_id = v.id and tp.status = 'active')
  from visible v
  where (p_status is null or v.display_status = p_status)
  order by
    case v.display_status
      when 'ongoing' then 0
      when 'registration_closed' then 1
      when 'registration' then 2
      when 'published' then 3
      else 4
    end,
    case when v.display_status in ('registration_closed', 'registration', 'published') then v.start_date end asc,
    v.start_date desc,
    v.name
  limit p_limit offset p_offset;
end;
$$;

notify pgrst, 'reload schema';
