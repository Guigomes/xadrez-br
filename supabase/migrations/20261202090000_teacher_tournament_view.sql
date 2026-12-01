-- Perfil de professor, etapa 4: "Meus alunos neste torneio" e filtro "Só meus alunos".
-- Aluno = membro de grupo do professor (por jogador ou por ficha) ou ficha de aluno da conta,
-- ligado ao torneio pelo cadastro global (tournament_players.player_id). Vale para nativo e importado.
-- Recurso do plano Professor (teacher.tournament_view); livre enquanto teacher_billing_enabled = false.

create or replace function private.teacher_can(p_user uuid, p_key text)
returns boolean language sql stable security definer set search_path = public, pg_temp as $$
  select p_user is not null and (
    (select role from public.user_profiles where id = p_user) = 'admin'
    or not coalesce((select value = 'true'::jsonb from public.app_settings where key = 'teacher_billing_enabled'), false)
    or private.has_teacher_plan(p_user, p_key)
  );
$$;

revoke all on function private.teacher_can(uuid, text) from public, anon, authenticated;

create or replace function public.can_use_teacher_tournament_view()
returns boolean language sql stable security definer set search_path = public, pg_temp as $$
  select private.teacher_can(auth.uid(), 'teacher.tournament_view');
$$;

revoke all on function public.can_use_teacher_tournament_view() from public, anon;
grant execute on function public.can_use_teacher_tournament_view() to authenticated;

-- Alunos do professor logado que jogam o torneio, com grupos, pontos, colocação no grupo de
-- emparceiramento e a última rodada publicada (mesa, cor, adversário, resultado).
create or replace function public.get_my_students_in_tournament(p_tournament_id uuid)
returns table (
  tp_id uuid, player_id uuid, full_name text, title text, rating integer,
  group_names text[], pairing_group_id uuid, pairing_group_name text,
  points numeric, rank integer, games_played integer,
  round_number integer, round_status text, board_number integer, color text, is_bye boolean,
  opponent_tp_id uuid, opponent_name text, opponent_rating integer, result text
)
language plpgsql stable security definer set search_path = public, pg_temp as $$
declare
  v_user uuid := auth.uid();
begin
  if v_user is null then
    raise exception 'AUTH_REQUIRED' using errcode = '42501';
  end if;
  if not private.teacher_can(v_user, 'teacher.tournament_view') then
    raise exception 'PLAN_REQUIRED: visão por torneio é do plano Professor' using errcode = '42501';
  end if;
  if not exists (select 1 from tournaments t where t.id = p_tournament_id and t.status <> 'draft') then
    return;
  end if;

  return query
  with students as (
    select coalesce(m.player_id, ap.player_id) as pid, g.name as group_name
      from player_group_members m
      join player_groups g on g.id = m.group_id and g.owner_id = v_user
      left join account_players ap on ap.id = m.account_player_id
     where coalesce(m.player_id, ap.player_id) is not null
    union
    select ap.player_id, null::text
      from account_players ap
     where ap.user_id = v_user and ap.relation = 'student' and ap.player_id is not null
  ),
  mine as (
    select s.pid,
           coalesce(array_agg(distinct s.group_name order by s.group_name) filter (where s.group_name is not null), '{}') as groups
      from students s group by s.pid
  ),
  tp as (
    select t.id, t.player_id, t.pairing_group_id, mine.groups
      from tournament_players t join mine on mine.pid = t.player_id
     where t.tournament_id = p_tournament_id
  ),
  st as (
    select s.tp_id, s.points, s.rank, s.games_played, s.pairing_group_name
      from public.get_tournament_standings(p_tournament_id) s
     where s.tp_id in (select id from tp)
  ),
  last_pairing as (
    select distinct on (tp.id) tp.id as tp_id, r.round_number, r.status::text as round_status,
           p.board_number, p.is_bye, p.result::text as result,
           case when p.white_tp_id = tp.id then 'white' else 'black' end as color,
           case when p.white_tp_id = tp.id then p.black_tp_id else p.white_tp_id end as opp_tp
      from tp
      join pairings p on p.tournament_id = p_tournament_id and (p.white_tp_id = tp.id or p.black_tp_id = tp.id)
      join rounds r on r.id = p.round_id and r.status <> 'draft'
     order by tp.id, r.round_number desc
  )
  select tp.id, tp.player_id, pl.full_name::text, pl.title::text,
         coalesce(pl.rating_std, pl.rating_rpd, pl.rating_blz)::integer,
         tp.groups, tp.pairing_group_id, coalesce(st.pairing_group_name, pg.name)::text,
         st.points, st.rank::integer, st.games_played::integer,
         lp.round_number::integer, lp.round_status, lp.board_number::integer,
         case when lp.is_bye then null else lp.color end, lp.is_bye,
         lp.opp_tp, opl.full_name::text, coalesce(opl.rating_std, opl.rating_rpd, opl.rating_blz)::integer,
         lp.result
    from tp
    join players pl on pl.id = tp.player_id
    left join pairing_groups pg on pg.id = tp.pairing_group_id
    left join st on st.tp_id = tp.id
    left join last_pairing lp on lp.tp_id = tp.id
    left join tournament_players otp on otp.id = lp.opp_tp
    left join players opl on opl.id = otp.player_id
   order by st.rank nulls last, pl.full_name;
end $$;

revoke all on function public.get_my_students_in_tournament(uuid) from public, anon;
grant execute on function public.get_my_students_in_tournament(uuid) to authenticated;
