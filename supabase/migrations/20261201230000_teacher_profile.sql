-- ============================================================
-- Perfil de professor (docs/plano-perfil-professor.md), etapa 1
-- ============================================================
-- * user_profiles.is_teacher / teacher_since + RPC set_i_am_teacher.
-- * Aluno = ficha da conta (account_players.relation = 'student'). Não é exclusivo:
--   outro professor tem a própria ficha da mesma pessoa, ligada ao mesmo cadastro global.
-- * Inscrição aprovada de ficha de aluno liga a ficha ao cadastro global, mas NÃO cria
--   user_player_links para a conta do professor (sem check-in, foto ou relatório por ele).
-- * teacher_schools: escolas do professor, privadas do dono.
-- * player_groups.school_id; player_group_members aceita ficha (account_player_id) ou
--   jogador do cadastro (player_id), exatamente um dos dois.
-- * Limite de alunos distintos somando os grupos: 5 no gratuito, sem teto com o plano
--   Professor (assinatura ou teste). Só vale com app_settings.teacher_billing_enabled.
-- * Plano 'teacher' (R$ 9,99/mês, teste de 30 dias), oculto até a entrega (is_public=false).
--
-- Idempotente.

-- ---------- Conta: "sou professor" ----------
alter table public.user_profiles
  add column if not exists is_teacher boolean not null default false,
  add column if not exists teacher_since timestamptz;

create or replace function public.set_i_am_teacher(p_on boolean)
returns void language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if auth.uid() is null or coalesce((auth.jwt()->>'is_anonymous')::boolean, false) then
    raise exception 'NOT_AUTHENTICATED' using errcode = '42501';
  end if;
  update public.user_profiles
     set is_teacher = p_on,
         teacher_since = case when p_on then coalesce(teacher_since, now()) else teacher_since end
   where id = auth.uid();
end $$;

revoke all on function public.set_i_am_teacher(boolean) from public, anon;
grant execute on function public.set_i_am_teacher(boolean) to authenticated;

-- ---------- Ficha de aluno ----------
alter table public.account_players drop constraint if exists account_players_relation_check;
alter table public.account_players add constraint account_players_relation_check
  check (relation in ('self', 'other', 'student'));

alter table public.tournament_registrations drop constraint if exists tournament_registrations_registrant_choice_check;
alter table public.tournament_registrations add constraint tournament_registrations_registrant_choice_check
  check (registrant_choice in ('account_player', 'other', 'student'));

create or replace function public.check_registration_account_player()
returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
declare v_relation text;
begin
  if new.account_player_id is null then return new; end if;
  select relation into v_relation from account_players
   where id = new.account_player_id and user_id = new.user_id;
  if not found then
    raise exception 'ACCOUNT_PLAYER_NOT_OWNED';
  end if;
  new.registrant_choice := case when v_relation = 'student' then 'student' else 'account_player' end;
  return new;
end $$;

create or replace function public.link_approved_registration_player()
returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_ap account_players%rowtype;
  v_relation text;
begin
  if new.status <> 'approved' or new.user_id is null or new.player_id is null then
    return new;
  end if;

  if new.account_player_id is not null then
    select * into v_ap from account_players where id = new.account_player_id;
    if not found then return new; end if;
    -- A ficha passa a apontar para o cadastro global (se outra ficha da conta já não aponta).
    if v_ap.player_id is null and not exists (
      select 1 from account_players where user_id = v_ap.user_id and player_id = new.player_id
    ) then
      update account_players set player_id = new.player_id where id = v_ap.id;
    end if;
    -- Aluno: o professor só agrupa e acompanha; a conta dele não ganha vínculo com o jogador.
    if v_ap.relation = 'student' then
      return new;
    end if;
    v_relation := v_ap.relation;
    -- "Eu" é um só: se a conta já é verificada como outro jogador, este entra como "outra pessoa".
    if v_relation = 'self' and exists (
      select 1 from user_player_links
      where user_id = v_ap.user_id and status = 'verified' and relation = 'self' and player_id <> new.player_id
    ) then
      v_relation := 'other';
    end if;
    insert into user_player_links(user_id, player_id, status, relation, evidence_tournament_id, reviewed_by, reviewed_at)
    values (v_ap.user_id, new.player_id, 'verified', v_relation, new.tournament_id, new.approved_by, now())
    on conflict (user_id, player_id) do update
      set status = 'verified', relation = excluded.relation, reviewed_by = excluded.reviewed_by, reviewed_at = now();
    return new;
  end if;

  -- "Outra pessoa" sem salvar na conta: não vincula.
  if new.registrant_choice = 'other' then
    return new;
  end if;

  -- Formulário antigo: a conta vira este jogador, se ainda não é outro (regra de 20261129230000).
  if exists (
    select 1 from user_player_links
    where user_id = new.user_id and status = 'verified' and relation = 'self' and player_id <> new.player_id
  ) then
    return new;
  end if;
  insert into user_player_links(user_id, player_id, status, relation, evidence_tournament_id, reviewed_by, reviewed_at)
  values (new.user_id, new.player_id, 'verified', 'self', new.tournament_id, new.approved_by, now())
  on conflict (user_id, player_id) do update
    set status = 'verified', reviewed_by = excluded.reviewed_by, reviewed_at = now();
  return new;
end $$;

-- ---------- Escolas ----------
create table if not exists public.teacher_schools (
  id          uuid primary key default gen_random_uuid(),
  owner_id    uuid not null references public.user_profiles(id) on delete cascade,
  name        text not null check (length(trim(name)) between 1 and 120),
  city        text check (city is null or length(city) <= 80),
  state       text check (state is null or state ~ '^[A-Z]{2}$'),
  archived_at timestamptz,
  created_at  timestamptz not null default now()
);

create index if not exists idx_teacher_schools_owner on public.teacher_schools(owner_id);
alter table public.teacher_schools enable row level security;

drop policy if exists teacher_schools_own on public.teacher_schools;
create policy teacher_schools_own on public.teacher_schools for all
  using (owner_id = auth.uid()) with check (owner_id = auth.uid());

-- ---------- Grupos: escola e membros por ficha ----------
alter table public.player_groups
  add column if not exists school_id uuid references public.teacher_schools(id) on delete set null;

drop policy if exists player_groups_own on public.player_groups;
create policy player_groups_own on public.player_groups for all
  using (owner_id = auth.uid())
  with check (
    owner_id = auth.uid()
    and (school_id is null or exists (
      select 1 from public.teacher_schools s where s.id = school_id and s.owner_id = auth.uid()
    ))
  );

alter table public.player_group_members add column if not exists id uuid not null default gen_random_uuid();
alter table public.player_group_members
  add column if not exists account_player_id uuid references public.account_players(id) on delete cascade;

do $$
begin
  if exists (
    select 1 from pg_constraint
     where conrelid = 'public.player_group_members'::regclass and contype = 'p'
       and pg_get_constraintdef(oid) like '%group_id%'
  ) then
    alter table public.player_group_members drop constraint player_group_members_pkey;
    alter table public.player_group_members add constraint player_group_members_pkey primary key (id);
  end if;
end $$;

alter table public.player_group_members alter column player_id drop not null;
alter table public.player_group_members drop constraint if exists player_group_members_one_ref;
alter table public.player_group_members add constraint player_group_members_one_ref
  check (num_nonnulls(player_id, account_player_id) = 1);

create unique index if not exists idx_player_group_members_group_player
  on public.player_group_members(group_id, player_id) where player_id is not null;
create unique index if not exists idx_player_group_members_group_account_player
  on public.player_group_members(group_id, account_player_id) where account_player_id is not null;
create index if not exists idx_player_group_members_account_player
  on public.player_group_members(account_player_id) where account_player_id is not null;

-- Chave do aluno: o cadastro global quando existe (direto ou pela ficha); senão, a ficha.
create or replace function private.group_member_key(p_player_id uuid, p_account_player_id uuid)
returns text language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce(
    p_player_id::text,
    (select ap.player_id::text from public.account_players ap where ap.id = p_account_player_id),
    'ap:' || p_account_player_id::text
  );
$$;

revoke all on function private.group_member_key(uuid, uuid) from public, anon, authenticated;

-- A ficha tem de ser da conta dona do grupo; o mesmo aluno não entra duas vezes no grupo.
create or replace function private.check_group_member()
returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_owner uuid;
  v_key text;
begin
  select owner_id into v_owner from public.player_groups where id = new.group_id;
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

drop trigger if exists trg_group_member_check on public.player_group_members;
create trigger trg_group_member_check before insert or update of player_id, account_player_id on public.player_group_members
  for each row execute function private.check_group_member();

-- ---------- Plano Professor ----------
insert into public.plans (code, name, description, price_cents, currency, billing_interval, is_public, sort_order, trial_days, trial_premium_quota)
values ('teacher', 'Professor', 'Alunos sem limite, inscrição em lote e acompanhamento dos alunos em cada torneio.',
        999, 'BRL', 'month', false, 1, 30, 0)
on conflict (code) do nothing;

insert into public.plan_entitlements (plan_id, key, enabled, limit_int)
select t.id, e.key, e.enabled, e.limit_int
  from public.plans t
  join public.plan_entitlements e on e.plan_id = (select id from public.plans where code = 'free')
 where t.code = 'teacher'
on conflict (plan_id, key) do nothing;

insert into public.plan_entitlements (plan_id, key, enabled, limit_int)
select p.id, k.key, true, null
  from public.plans p
  cross join (values ('teacher.students'), ('teacher.batch_registration'), ('teacher.tournament_view')) as k(key)
 where p.code = 'teacher'
on conflict (plan_id, key) do update set enabled = true, limit_int = null;

update public.plan_entitlements e set limit_int = null
  from public.plans p
 where p.id = e.plan_id and p.code = 'teacher' and e.key = 'groups.players';

insert into public.app_settings (key, value) values ('teacher_billing_enabled', 'false'::jsonb)
on conflict (key) do nothing;

-- Quem tem o plano Professor (assinatura ativa ou teste vigente) para o recurso pedido.
create or replace function private.has_teacher_plan(p_user uuid, p_key text default 'teacher.students')
returns boolean language sql stable security definer set search_path = public, pg_temp as $$
  select exists (
      select 1 from public.subscriptions s
      join public.plan_entitlements e on e.plan_id = s.plan_id and e.key = p_key and e.enabled
       where s.user_id = p_user and s.status = 'active'
    )
    or (
      coalesce((select value = 'true'::jsonb from public.app_settings where key = 'trials_enabled'), false)
      and exists (
        select 1 from public.subscription_trials st
        join public.plan_entitlements e on e.plan_id = st.plan_id and e.key = p_key and e.enabled
         where st.user_id = p_user and st.ends_at > now()
      )
    );
$$;

revoke all on function private.has_teacher_plan(uuid, text) from public, anon, authenticated;

-- Teto de alunos distintos da conta (null = sem teto).
create or replace function private.teacher_students_limit(p_owner uuid)
returns integer language sql stable security definer set search_path = public, pg_temp as $$
  select case
    when (select role from public.user_profiles where id = p_owner) = 'admin' then null
    when not coalesce((select value = 'true'::jsonb from public.app_settings where key = 'teacher_billing_enabled'), false) then null
    when private.has_teacher_plan(p_owner) then null
    else coalesce((
      select e.limit_int from public.plan_entitlements e join public.plans p on p.id = e.plan_id
       where p.code = 'free' and e.key = 'groups.players'), 5)
  end;
$$;

revoke all on function private.teacher_students_limit(uuid) from public, anon, authenticated;

create or replace function public.my_teacher_students_limit()
returns integer language sql stable security definer set search_path = public, pg_temp as $$
  select private.teacher_students_limit(auth.uid());
$$;

revoke all on function public.my_teacher_students_limit() from public, anon;
grant execute on function public.my_teacher_students_limit() to authenticated;

-- Limite contando alunos distintos (ficha ou jogador). Serviço passa.
create or replace function public.enforce_group_players_limit()
returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_limit integer;
  v_owner uuid;
  v_count integer;
  v_key text;
begin
  if auth.uid() is null then return new; end if;
  select owner_id into v_owner from player_groups where id = new.group_id;
  v_limit := private.teacher_students_limit(v_owner);
  if v_limit is null then return new; end if;
  v_key := private.group_member_key(new.player_id, new.account_player_id);
  select count(distinct private.group_member_key(m.player_id, m.account_player_id)) into v_count
    from player_group_members m join player_groups g on g.id = m.group_id
   where g.owner_id = v_owner
     and private.group_member_key(m.player_id, m.account_player_id) <> v_key;
  if v_count >= v_limit then
    raise exception 'PLAN_LIMIT: o plano gratuito permite % aluno(s) somando os grupos', v_limit using errcode = '23514';
  end if;
  return new;
end $$;

-- ---------- Painel do grupo com fichas ----------
-- Membros efetivos: o cadastro global, direto ou pela ficha. Ficha sem cadastro não tem partidas.
create or replace function public._group_member_games(p_group_id uuid, p_since date)
returns table (
  player_id uuid, source text, game_id uuid, tournament_id uuid, tournament_slug text, tournament_name text,
  start_date date, round_number smallint, color text, opponent_name text, opponent_rating smallint,
  result game_result, points numeric, has_pgn boolean
)
language sql stable security definer set search_path = public, pg_temp as $$
  with mem as (
    select distinct coalesce(m.player_id, ap.player_id) as player_id
      from public.player_group_members m
      left join public.account_players ap on ap.id = m.account_player_id
     where m.group_id = p_group_id and coalesce(m.player_id, ap.player_id) is not null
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
$$;

revoke all on function public._group_member_games(uuid, date) from public, anon, authenticated;

drop function if exists public.get_group_overview(uuid, integer);
create function public.get_group_overview(p_group_id uuid, p_days integer default 90)
returns table (
  member_id uuid, account_player_id uuid,
  player_id uuid, full_name text, title text, cbx_id text, state text, birth_year smallint,
  rating_std smallint, rating_rpd smallint, rating_blz smallint, note text,
  games integer, points numeric, pgn_games integer,
  last_tournament_name text, last_tournament_date date
)
language plpgsql stable security definer set search_path = public, pg_temp as $$
begin
  if not public.is_player_group_owner(p_group_id) then
    raise exception 'FORBIDDEN: grupo de outra conta' using errcode = '42501';
  end if;
  return query
  with mem as (
    select m.id, m.account_player_id, coalesce(m.player_id, ap.player_id) as pid, m.note,
           ap.full_name as ap_name, ap.cbx_id as ap_cbx, ap.state as ap_state, ap.birth_year as ap_birth
      from player_group_members m
      left join account_players ap on ap.id = m.account_player_id
     where m.group_id = p_group_id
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
end $$;

revoke all on function public.get_group_overview(uuid, integer) from public, anon;
grant execute on function public.get_group_overview(uuid, integer) to authenticated;
