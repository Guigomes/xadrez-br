alter table public.user_profiles
  add column if not exists dismissed_area_guides text[] not null default '{}'::text[]
  constraint user_profiles_dismissed_area_guides_check check (
    dismissed_area_guides <@ array['organizer', 'player', 'arbiter', 'teacher']::text[]
    and array_position(dismissed_area_guides, null) is null
    and cardinality(dismissed_area_guides) <= 4
  );

grant update (dismissed_area_guides) on public.user_profiles to authenticated;

-- Um aparelho não sobrescreve guias ocultados em outro.
create or replace function public.dismiss_my_area_guide(p_area text)
returns text[]
language plpgsql security invoker set search_path = ''
as $$
declare
  v_user uuid := auth.uid();
  v_dismissed text[];
begin
  if v_user is null then raise exception 'FORBIDDEN'; end if;
  if p_area is null or p_area not in ('organizer', 'player', 'arbiter', 'teacher') then
    raise exception 'INVALID_AREA';
  end if;

  update public.user_profiles u
     set dismissed_area_guides = array_append(u.dismissed_area_guides, p_area)
   where u.id = v_user and not (p_area = any(u.dismissed_area_guides))
  returning u.dismissed_area_guides into v_dismissed;

  if not found then
    select u.dismissed_area_guides into v_dismissed from public.user_profiles u where u.id = v_user;
    if not found then raise exception 'PROFILE_NOT_FOUND'; end if;
  end if;
  return v_dismissed;
end;
$$;

revoke all on function public.dismiss_my_area_guide(text) from public, anon;
grant execute on function public.dismiss_my_area_guide(text) to authenticated;

-- Só devolve totais das áreas solicitadas, pela sessão atual e sob o RLS existente.
create or replace function public.get_my_account_overview(p_areas text[])
returns jsonb
language plpgsql stable security invoker set search_path = ''
as $$
declare
  v_user uuid := auth.uid();
  v_result jsonb := '{}'::jsonb;
  v_stat jsonb;
begin
  if v_user is null then raise exception 'FORBIDDEN'; end if;

  if 'organizer' = any(p_areas) then
    with managed as (
      select id from public.tournaments where created_by = v_user
      union
      select tournament_id from public.tournament_staff
      where user_id = v_user and role = 'organizer' and status = 'accepted'
    )
    select jsonb_build_object(
      'tournaments', count(*),
      'ongoing', count(*) filter (where public.tournament_display_status(t) = 'ongoing')
    ) into v_stat
      from managed m join public.tournaments t on t.id = m.id;

    v_result := v_result || jsonb_build_object('organizer', v_stat);
  end if;

  if 'player' = any(p_areas) then
    with personal_players as (
      select player_id from public.account_players
      where user_id = v_user and relation <> 'student' and player_id is not null
      union
      select player_id from public.user_player_links
      where user_id = v_user and status = 'verified'
    ), played as (
      select distinct tp.tournament_id from personal_players pp
      join public.tournament_players tp on tp.player_id = pp.player_id
    )
    select jsonb_build_object(
      'players', (select count(*) from public.account_players where user_id = v_user and relation <> 'student'),
      'tournaments', count(*)
        filter (where public.tournament_display_status(t) in ('ongoing', 'finished'))
    ) into v_stat
      from played p join public.tournaments t on t.id = p.tournament_id;

    v_result := v_result || jsonb_build_object('player', v_stat);
  end if;

  if 'arbiter' = any(p_areas) then
    select jsonb_build_object(
      'pending', count(*) filter (where s.status = 'pending'),
      'invitations', count(*),
      'tournaments', count(distinct t.id)
        filter (where s.status = 'accepted' and public.tournament_display_status(t) in ('ongoing', 'finished'))
    ) into v_stat
      from public.tournament_staff s left join public.tournaments t on t.id = s.tournament_id
     where s.user_id = v_user and s.role = 'arbiter';

    v_result := v_result || jsonb_build_object('arbiter', v_stat);
  end if;

  if 'teacher' = any(p_areas) then
    v_result := v_result || jsonb_build_object('teacher', jsonb_build_object(
      'classes', (select count(*) from public.player_groups where owner_id = v_user and kind = 'club'),
      'students', (select count(*) from public.account_players where user_id = v_user and relation = 'student')
    ));
  end if;

  return v_result;
end;
$$;

revoke all on function public.get_my_account_overview(text[]) from public, anon;
grant execute on function public.get_my_account_overview(text[]) to authenticated;
