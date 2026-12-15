-- O resumo tem sua própria preferência, preservando os guias já dispensados.
alter table public.user_profiles
  drop constraint if exists user_profiles_dismissed_area_guides_check,
  add constraint user_profiles_dismissed_area_guides_check check (
    dismissed_area_guides <@ array['organizer', 'player', 'arbiter', 'teacher', 'overview']::text[]
    and array_position(dismissed_area_guides, null) is null
    and cardinality(dismissed_area_guides) <= 5
  );

create or replace function public.dismiss_my_area_guide(p_area text)
returns text[]
language plpgsql security invoker set search_path = ''
as $$
declare
  v_user uuid := auth.uid();
  v_dismissed text[];
begin
  if v_user is null then raise exception 'FORBIDDEN'; end if;
  if p_area is null or p_area not in ('organizer', 'player', 'arbiter', 'teacher', 'overview') then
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
