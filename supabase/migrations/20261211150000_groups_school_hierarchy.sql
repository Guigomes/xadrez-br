-- Escola vira um tipo de grupo que reúne turmas (pedido de 2026-12-11).
-- Antes: teacher_schools (cadastro à parte) + player_groups.kind 'school'/'club'/'coach' + school_id,
-- e "Escola" aparecia como cadastro e como tipo de grupo ao mesmo tempo.
-- Agora uma entidade só, player_groups:
--   kind 'school' = Escola: tem cidade/UF, reúne turmas, não tem aluno direto;
--   kind 'club'   = Turma: solta ou dentro de uma escola (parent_id);
--   kind 'coach'  = Particulares: sempre solto.
-- Um nível só: escola contém turmas; turma não contém grupo e escola não fica dentro de nada.
-- A página da escola soma os alunos das turmas (get_group_overview/_group_member_games).

alter table public.player_groups
  add column if not exists parent_id uuid references public.player_groups(id) on delete set null,
  add column if not exists city text check (city is null or length(city) <= 80),
  add column if not exists state text check (state is null or length(state) = 2);
create index if not exists idx_player_groups_parent on public.player_groups(parent_id) where parent_id is not null;

-- Dados: cada escola cadastrada vira um grupo Escola; os grupos ligados a ela passam a ser turmas
-- dentro dele; grupo do tipo Escola com alunos vira Turma (escola não tem aluno direto).
do $$
declare
  s record;
  v_new uuid;
begin
  if to_regclass('public.teacher_schools') is null then return; end if;
  for s in execute 'select id, owner_id, name, city, state from public.teacher_schools order by created_at' loop
    insert into public.player_groups (owner_id, name, kind, city, state)
    values (s.owner_id, left(s.name, 80), 'school', nullif(trim(s.city), ''), nullif(upper(trim(s.state)), ''))
    returning id into v_new;
    execute 'update public.player_groups set parent_id = $1, kind = case when kind = ''coach'' then ''coach'' else ''club'' end where school_id = $2'
      using v_new, s.id;
  end loop;
  -- Particulares nunca fica dentro de escola.
  update public.player_groups set parent_id = null where kind = 'coach' and parent_id is not null;
end $$;
update public.player_groups g set kind = 'club'
 where g.kind = 'school' and exists (select 1 from public.player_group_members m where m.group_id = g.id);

-- teacher_schools e player_groups.school_id ficam até o código novo estar em produção
-- (o código antigo ainda lê os dois); saem em 20261211150100_drop_teacher_schools.sql.

-- Regras da hierarquia (o banco é quem garante; a tela só ajuda).
create or replace function private.guard_player_group()
returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_parent public.player_groups%rowtype;
begin
  if new.parent_id is not null then
    if new.parent_id = new.id then
      raise exception 'GROUP_PARENT_INVALID' using errcode = '23514';
    end if;
    select * into v_parent from public.player_groups where id = new.parent_id;
    if not found or v_parent.owner_id <> new.owner_id or v_parent.kind <> 'school' then
      raise exception 'GROUP_PARENT_INVALID: só uma escola da mesma conta reúne turmas' using errcode = '23514';
    end if;
    if new.kind <> 'club' then
      raise exception 'GROUP_PARENT_INVALID: só turma fica dentro de escola' using errcode = '23514';
    end if;
  end if;
  if new.kind <> 'school' and (new.city is not null or new.state is not null) then
    new.city := null;
    new.state := null;
  end if;
  if tg_op = 'UPDATE' and new.kind is distinct from old.kind then
    if old.kind = 'school' and exists (select 1 from public.player_groups c where c.parent_id = new.id) then
      raise exception 'SCHOOL_HAS_CLASSES: tire as turmas da escola antes de mudar o tipo' using errcode = '23514';
    end if;
    if new.kind = 'school' and exists (select 1 from public.player_group_members m where m.group_id = new.id) then
      raise exception 'SCHOOL_HAS_NO_MEMBERS: escola não tem aluno direto' using errcode = '23514';
    end if;
  end if;
  return new;
end $$;
drop trigger if exists trg_player_group_guard on public.player_groups;
create trigger trg_player_group_guard before insert or update on public.player_groups
  for each row execute function private.guard_player_group();

-- Aluno entra numa turma ou em Particulares, nunca direto na escola.
create or replace function private.check_group_member()
returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_owner uuid;
  v_kind text;
  v_key text;
begin
  select owner_id, kind into v_owner, v_kind from public.player_groups where id = new.group_id;
  if v_kind = 'school' then
    raise exception 'SCHOOL_HAS_NO_MEMBERS: inclua o aluno numa turma da escola' using errcode = '23514';
  end if;
  if new.account_player_id is not null and not exists (
    select 1 from public.account_players where id = new.account_player_id and user_id = v_owner
  ) then
    raise exception 'ACCOUNT_PLAYER_NOT_OWNED' using errcode = '42501';
  end if;
  v_key := private.group_member_key(new.player_id, new.account_player_id);
  if exists (
    select 1 from public.player_group_members m
     where m.group_id = new.group_id and m.id <> new.id
       and private.group_member_key(m.player_id, m.account_player_id) = v_key
  ) then
    raise exception 'ALREADY_MEMBER' using errcode = '23505';
  end if;
  return new;
end $$;

-- O grupo e, se for escola, as turmas dela.
create or replace function private.group_scope(p_group_id uuid)
returns setof uuid language sql stable security definer set search_path = public, pg_temp as $$
  select p_group_id
  union all
  select g.id from public.player_groups g where g.parent_id = p_group_id;
$$;

CREATE OR REPLACE FUNCTION public._group_member_games(p_group_id uuid, p_since date)
 RETURNS TABLE(player_id uuid, source text, game_id uuid, tournament_id uuid, tournament_slug text, tournament_name text, start_date date, round_number smallint, color text, opponent_name text, opponent_rating smallint, result game_result, points numeric, has_pgn boolean)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
  with mem as (
    select distinct coalesce(m.player_id, ap.player_id) as player_id
      from public.player_group_members m
      left join public.account_players ap on ap.id = m.account_player_id
     where m.group_id in (select private.group_scope(p_group_id)) and coalesce(m.player_id, ap.player_id) is not null
  )
  select m.player_id, 'live', p.id, t.id, t.slug, t.name, t.start_date, r.round_number,
         case when p.white_tp_id = me.id then 'white' else 'black' end,
         opl.full_name, opl.rating_std, p.result,
         case when p.white_tp_id = me.id then p.white_points else p.black_points end,
         exists (select 1 from pairing_pgns pg where pg.pairing_id = p.id)
    from mem m
    join tournament_players me on me.player_id = m.player_id
    join tournaments t on t.id = me.tournament_id and t.status <> 'draft' and t.start_date >= p_since
    join pairings p on p.tournament_id = me.tournament_id and (p.white_tp_id = me.id or p.black_tp_id = me.id) and not p.is_bye
    join rounds r on r.id = p.round_id and r.status <> 'draft'
    left join tournament_players opp on opp.id = case when p.white_tp_id = me.id then p.black_tp_id else p.white_tp_id end
    left join players opl on opl.id = opp.player_id
   where p.result in ('1-0', '0-1', '1/2-1/2')
  union all
  select m.player_id, 'history', hg.id, ht.id, ht.slug, ht.name, ht.start_date, hg.round,
         case when hg.white_player_id = m.player_id then 'white' else 'black' end,
         case when hg.white_player_id = m.player_id then hg.black_name else hg.white_name end,
         case when hg.white_player_id = m.player_id then hg.black_rating else hg.white_rating end,
         hg.result,
         case
           when hg.result = '1/2-1/2' then 0.5
           when (hg.result = '1-0') = (hg.white_player_id = m.player_id) then 1
           else 0
         end::numeric,
         exists (select 1 from history_game_pgns hp where hp.game_id = hg.id)
    from mem m
    join history_games hg on hg.white_player_id = m.player_id or hg.black_player_id = m.player_id
    join history_tournaments ht on ht.id = hg.tournament_id and ht.start_date >= p_since
   where hg.result in ('1-0', '0-1', '1/2-1/2');
$function$;

CREATE OR REPLACE FUNCTION public.get_group_overview(p_group_id uuid, p_days integer DEFAULT 90)
 RETURNS TABLE(member_id uuid, account_player_id uuid, player_id uuid, full_name text, title text, cbx_id text, state text, birth_year smallint, rating_std smallint, rating_rpd smallint, rating_blz smallint, note text, games integer, points numeric, pgn_games integer, last_tournament_name text, last_tournament_date date)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
begin
  if not public.is_player_group_owner(p_group_id) then
    raise exception 'FORBIDDEN: grupo de outra conta' using errcode = '42501';
  end if;
  return query
  with mem as (
    -- Escola: alunos das turmas dela, cada um uma vez (o mesmo aluno pode estar em duas turmas).
    select distinct on (coalesce(coalesce(m.player_id, ap.player_id)::text, 'ap:' || m.account_player_id::text))
           m.id, m.account_player_id, coalesce(m.player_id, ap.player_id) as pid,
           case when m.group_id = p_group_id then m.note end as note,
           ap.full_name as ap_name, ap.cbx_id as ap_cbx, ap.state as ap_state, ap.birth_year as ap_birth
      from player_group_members m
      left join account_players ap on ap.id = m.account_player_id
     where m.group_id in (select private.group_scope(p_group_id))
     order by coalesce(coalesce(m.player_id, ap.player_id)::text, 'ap:' || m.account_player_id::text), m.added_at
  ),
  g as (select * from public._group_member_games(p_group_id, current_date - greatest(1, least(p_days, 3650)))),
  agg as (
    select g.player_id, count(*)::int n, sum(g.points) pts, count(*) filter (where g.has_pgn)::int pgn
      from g group by g.player_id
  ),
  last_t as (
    select distinct on (g.player_id) g.player_id, g.tournament_name, g.start_date
      from g order by g.player_id, g.start_date desc
  )
  select mem.id, mem.account_player_id, mem.pid,
         coalesce(pl.full_name, mem.ap_name)::text, pl.title::text, coalesce(pl.cbx_id, mem.ap_cbx)::text,
         coalesce(pl.state, mem.ap_state)::text, coalesce(pl.birth_year, mem.ap_birth)::smallint,
         pl.rating_std::smallint, pl.rating_rpd::smallint, pl.rating_blz::smallint, mem.note,
         coalesce(agg.n, 0), coalesce(agg.pts, 0), coalesce(agg.pgn, 0),
         last_t.tournament_name, last_t.start_date
    from mem
    left join players pl on pl.id = mem.pid
    left join agg on agg.player_id = mem.pid
    left join last_t on last_t.player_id = mem.pid
   order by pl.rating_std desc nulls last, coalesce(pl.full_name, mem.ap_name);
end $function$;

revoke all on function public._group_member_games(uuid, date) from public, anon, authenticated;
grant execute on function public._group_member_games(uuid, date) to service_role;
