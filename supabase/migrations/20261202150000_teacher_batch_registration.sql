-- Perfil de professor, etapa 5: inscrição em lote dos alunos (docs/plano-perfil-professor.md).
-- * get_my_students_for_tournament: alunos do professor (fichas de aluno e membros dos grupos,
--   por ficha ou por jogador do cadastro) com os dados da inscrição e a situação no torneio
--   (já participa, já inscrito, na fila). Base da inscrição em lote como participante
--   (POST /api/registrations/batch) e da opção "Dos meus alunos" do organizador.
-- * ensure_student_player: ficha do professor sem cadastro global ganha o cadastro (CBX, FIDE
--   ou jogador novo), para o organizador incluir o aluno direto como participante.
-- Recurso do plano Professor (teacher.batch_registration); livre enquanto
-- teacher_billing_enabled = false.
--
-- Idempotente.

create or replace function public.can_use_teacher_batch_registration()
returns boolean language sql stable security definer set search_path = public, pg_temp as $$
  select private.teacher_can(auth.uid(), 'teacher.batch_registration');
$$;

revoke all on function public.can_use_teacher_batch_registration() from public, anon;
grant execute on function public.can_use_teacher_batch_registration() to authenticated;

-- situation: 'participant' (já está no torneio), 'waitlisted' (inscrição na fila),
-- 'registered' (inscrição pendente ou aprovada, de qualquer conta) ou null (livre).
create or replace function public.get_my_students_for_tournament(p_tournament_id uuid)
returns table (
  account_player_id uuid, player_id uuid, full_name text, birth_year integer, sex text,
  city text, state text, club_or_school text, federation text, cbx_id text, fide_id text,
  group_names text[], situation text
)
language plpgsql stable security definer set search_path = public, pg_temp as $$
declare
  v_user uuid := auth.uid();
begin
  if v_user is null then
    raise exception 'AUTH_REQUIRED' using errcode = '42501';
  end if;
  if not private.teacher_can(v_user, 'teacher.batch_registration') then
    raise exception 'PLAN_REQUIRED: inscrição em lote é do plano Professor' using errcode = '42501';
  end if;
  if not exists (
    select 1 from tournaments t
     where t.id = p_tournament_id and (t.status <> 'draft' or public.is_tournament_organizer(t.id))
  ) then
    return;
  end if;

  return query
  with member_rows as (
    select private.group_member_key(m.player_id, m.account_player_id) as k,
           g.name as group_name, m.account_player_id as ap_id, m.player_id as pid
      from player_group_members m
      join player_groups g on g.id = m.group_id and g.owner_id = v_user
  ),
  fichas as (
    select ap.*, coalesce(ap.player_id::text, 'ap:' || ap.id::text) as k
      from account_players ap
     where ap.user_id = v_user
       and (ap.relation = 'student' or ap.id in (select mr.ap_id from member_rows mr where mr.ap_id is not null))
  ),
  students as (
    (select distinct on (f.k) f.k, f.id as ap_id, f.player_id as pid, f.full_name, f.birth_year::integer as birth_year,
            f.sex::text as sex, f.city, f.state, f.club_or_school, f.federation, f.cbx_id, f.fide_id
       from fichas f
      order by f.k, (f.relation = 'student') desc, f.created_at)
    union all
    select m.k, null::uuid, p.id, p.full_name, p.birth_year::integer, p.sex::text, p.city, p.state,
           p.club_or_school, p.federation, p.cbx_id, p.fide_id
      from (select distinct mr.k, mr.pid from member_rows mr where mr.pid is not null) m
      join players p on p.id = m.pid
     where not exists (select 1 from fichas f where f.k = m.k)
  ),
  grp as (
    select mr.k, array_agg(distinct mr.group_name order by mr.group_name) as names
      from member_rows mr group by mr.k
  )
  select s.ap_id, s.pid, s.full_name, s.birth_year, s.sex, s.city, s.state, s.club_or_school,
         s.federation, s.cbx_id, s.fide_id, coalesce(g.names, '{}'::text[]),
         case
           when s.pid is not null and exists (
             select 1 from tournament_players tp where tp.tournament_id = p_tournament_id and tp.player_id = s.pid
           ) then 'participant'
           else (
             select case when bool_or(r.is_waitlisted and r.status = 'pending') then 'waitlisted' else 'registered' end
               from tournament_registrations r
              where r.tournament_id = p_tournament_id and r.status <> 'rejected'
                and (r.account_player_id = s.ap_id
                     or r.player_id = s.pid
                     or (nullif(s.cbx_id, '') is not null and r.cbx_id = s.cbx_id)
                     or (nullif(s.fide_id, '') is not null and r.fide_id = s.fide_id))
             having count(*) > 0
           )
         end
    from students s
    left join grp g on g.k = s.k
   order by s.full_name;
end $$;

revoke all on function public.get_my_students_for_tournament(uuid) from public, anon;
grant execute on function public.get_my_students_for_tournament(uuid) to authenticated;

-- Cadastro global da ficha da própria conta: o que ela já aponta, o do mesmo CBX/FIDE ou um novo.
create or replace function public.ensure_student_player(p_account_player_id uuid)
returns uuid language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_ap account_players%rowtype;
  v_pid uuid;
begin
  if auth.uid() is null or coalesce((auth.jwt()->>'is_anonymous')::boolean, false) then
    raise exception 'AUTH_REQUIRED' using errcode = '42501';
  end if;
  select * into v_ap from account_players where id = p_account_player_id and user_id = auth.uid() for update;
  if not found then
    raise exception 'ACCOUNT_PLAYER_NOT_OWNED' using errcode = '42501';
  end if;
  if v_ap.player_id is not null then
    return v_ap.player_id;
  end if;

  if nullif(v_ap.cbx_id, '') is not null then
    select id into v_pid from players where cbx_id = v_ap.cbx_id and not is_test order by updated_at desc limit 1;
  end if;
  if v_pid is null and nullif(v_ap.fide_id, '') is not null then
    select id into v_pid from players where fide_id = v_ap.fide_id and not is_test order by updated_at desc limit 1;
  end if;
  if v_pid is null then
    insert into players (full_name, birth_year, sex, city, state, club_or_school, federation, cbx_id, fide_id)
    values (trim(v_ap.full_name), v_ap.birth_year, v_ap.sex, v_ap.city, v_ap.state, v_ap.club_or_school,
            coalesce(v_ap.federation, 'BRA'), nullif(v_ap.cbx_id, ''), nullif(v_ap.fide_id, ''))
    returning id into v_pid;
  end if;

  -- Outra ficha da conta já aponta para esse cadastro: esta fica como está (índice único).
  if not exists (select 1 from account_players where user_id = v_ap.user_id and player_id = v_pid) then
    update account_players set player_id = v_pid where id = v_ap.id;
  end if;
  return v_pid;
end $$;

revoke all on function public.ensure_student_player(uuid) from public, anon;
grant execute on function public.ensure_student_player(uuid) to authenticated;
