-- Torneio por equipes de 2 tabuleiros (duplas), fase 1: todos contra todos.
-- Plano: docs/plano-torneio-duplas.md.
--
-- Cada dupla (tournament_teams) tem 2 participações (tournament_players), que
-- seguem jogando partidas individuais em `pairings` (histórico, perfil e
-- relatório continuam iguais). O confronto entre duplas (team_matches) agrupa
-- as 2 partidas da rodada; o placar do confronto e a classificação das duplas
-- são calculados a partir dessas partidas. Torneio de duplas é sempre
-- Absoluto: um grupo de emparceiramento, sem categorias.

-- 1. Formato do torneio -------------------------------------------------------
alter table public.tournaments
  add column if not exists format text not null default 'individual'
    check (format in ('individual', 'team'));
alter table public.tournaments
  add column if not exists team_size smallint not null default 2
    check (team_size = 2);
alter table public.tournaments
  add column if not exists team_primary_score text not null default 'match'
    check (team_primary_score in ('match', 'board'));

comment on column public.tournaments.format is
  'individual (padrão) ou team (duplas: equipes de team_size tabuleiros).';
comment on column public.tournaments.team_primary_score is
  'Critério principal da classificação de equipes: match (pontos de confronto 2/1/0) ou board (soma das partidas). O outro é o primeiro desempate.';

-- 2. Duplas -------------------------------------------------------------------
create table if not exists public.tournament_teams (
  id uuid primary key default gen_random_uuid(),
  tournament_id uuid not null references public.tournaments(id) on delete cascade,
  pairing_group_id uuid references public.pairing_groups(id) on delete set null,
  name text not null check (length(btrim(name)) between 1 and 80),
  initial_ranking integer,
  status public.player_tournament_status not null default 'active',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index if not exists tournament_teams_name_uniq
  on public.tournament_teams (tournament_id, lower(btrim(name)));
create index if not exists tournament_teams_group_idx on public.tournament_teams (pairing_group_id);

create table if not exists public.tournament_team_members (
  team_id uuid not null references public.tournament_teams(id) on delete cascade,
  tournament_player_id uuid not null unique references public.tournament_players(id) on delete cascade,
  member_order smallint not null check (member_order between 1 and 2),
  created_at timestamptz not null default now(),
  primary key (team_id, member_order)
);

-- 3. Confrontos -----------------------------------------------------------------
create table if not exists public.team_matches (
  id uuid primary key default gen_random_uuid(),
  tournament_id uuid not null references public.tournaments(id) on delete cascade,
  round_id uuid not null references public.rounds(id) on delete cascade,
  match_number smallint not null,
  team_a_id uuid not null references public.tournament_teams(id) on delete cascade,
  team_b_id uuid references public.tournament_teams(id) on delete cascade,
  crossed boolean not null default false,
  created_at timestamptz not null default now(),
  unique (round_id, match_number)
);
create index if not exists team_matches_tournament_idx on public.team_matches (tournament_id);
create index if not exists team_matches_team_a_idx on public.team_matches (team_a_id);
create index if not exists team_matches_team_b_idx on public.team_matches (team_b_id);

comment on column public.team_matches.team_b_id is 'Nulo = dupla de folga (vale vitória: 2 pontos de confronto e 2 de partida).';
comment on column public.team_matches.crossed is
  'Rodada par: A1×B2 e A2×B1. Rodada ímpar: A1×B1 e A2×B2 (gravado para auditoria).';

alter table public.pairings
  add column if not exists team_match_id uuid references public.team_matches(id) on delete set null;
alter table public.pairings
  add column if not exists team_game smallint check (team_game between 1 and 2);
create index if not exists pairings_team_match_idx on public.pairings (team_match_id);

-- 4. Regras das duplas ----------------------------------------------------------
-- Membro é participação do mesmo torneio (que precisa ser de duplas) e a
-- composição trava depois da 1ª rodada publicada.
create or replace function public.guard_tournament_team_member()
returns trigger language plpgsql security definer
set search_path = public, pg_temp as $$
declare
  v_team public.tournament_teams%rowtype;
  v_tp_tournament uuid;
begin
  -- Exclusão em cascata (torneio, participação ou dupla apagados) sempre passa.
  if tg_op = 'DELETE' and pg_trigger_depth() > 1 then return old; end if;
  if tg_op = 'DELETE' then
    select * into v_team from public.tournament_teams where id = old.team_id;
    if found and exists (
      select 1 from public.rounds r where r.tournament_id = v_team.tournament_id and r.status <> 'draft'
    ) then
      raise exception 'TEAM_LOCKED: a dupla não pode mudar depois da 1ª rodada publicada';
    end if;
    return old;
  end if;

  select * into v_team from public.tournament_teams where id = new.team_id;
  if not found then raise exception 'TEAM_NOT_FOUND'; end if;
  if not exists (select 1 from public.tournaments t where t.id = v_team.tournament_id and t.format = 'team') then
    raise exception 'NOT_TEAM_TOURNAMENT: o torneio não é de duplas';
  end if;
  select tournament_id into v_tp_tournament from public.tournament_players where id = new.tournament_player_id;
  if v_tp_tournament is distinct from v_team.tournament_id then
    raise exception 'INVALID_MEMBER: o enxadrista não é deste torneio';
  end if;
  if exists (
    select 1 from public.rounds r where r.tournament_id = v_team.tournament_id and r.status <> 'draft'
  ) then
    raise exception 'TEAM_LOCKED: a dupla não pode mudar depois da 1ª rodada publicada';
  end if;
  return new;
end $$;

drop trigger if exists tournament_team_members_guard on public.tournament_team_members;
create trigger tournament_team_members_guard
  before insert or update or delete on public.tournament_team_members
  for each row execute function public.guard_tournament_team_member();

create or replace function public.guard_tournament_team()
returns trigger language plpgsql security definer
set search_path = public, pg_temp as $$
declare
  v_tournament uuid := coalesce(new.tournament_id, old.tournament_id);
begin
  -- Exclusão em cascata (torneio apagado) sempre passa.
  if tg_op = 'DELETE' and pg_trigger_depth() > 1 then return old; end if;
  if tg_op = 'INSERT' and not exists (
    select 1 from public.tournaments t where t.id = new.tournament_id and t.format = 'team'
  ) then
    raise exception 'NOT_TEAM_TOURNAMENT: o torneio não é de duplas';
  end if;
  -- Nome pode mudar a qualquer hora; o resto trava com rodada publicada.
  if exists (select 1 from public.rounds r where r.tournament_id = v_tournament and r.status <> 'draft') then
    if tg_op = 'DELETE' or tg_op = 'INSERT'
       or new.initial_ranking is distinct from old.initial_ranking
       or new.pairing_group_id is distinct from old.pairing_group_id then
      raise exception 'TEAM_LOCKED: as duplas não podem mudar depois da 1ª rodada publicada';
    end if;
  end if;
  if tg_op = 'DELETE' then return old; end if;
  new.updated_at := now();
  return new;
end $$;

drop trigger if exists tournament_teams_guard on public.tournament_teams;
create trigger tournament_teams_guard
  before insert or update or delete on public.tournament_teams
  for each row execute function public.guard_tournament_team();

-- 5. RLS ------------------------------------------------------------------------
alter table public.tournament_teams enable row level security;
alter table public.tournament_team_members enable row level security;
alter table public.team_matches enable row level security;

drop policy if exists "tournament_teams_select" on public.tournament_teams;
create policy "tournament_teams_select" on public.tournament_teams for select using (
  exists (
    select 1 from public.tournaments t
    where t.id = tournament_teams.tournament_id
      and (t.status <> 'draft' or t.created_by = (select auth.uid())
           or (select auth_user_role()) = 'admin' or is_tournament_manager(t.id))
  )
);
drop policy if exists "tournament_teams_write" on public.tournament_teams;
create policy "tournament_teams_write" on public.tournament_teams for all
  using (is_tournament_organizer(tournament_id))
  with check (is_tournament_organizer(tournament_id));

drop policy if exists "tournament_team_members_select" on public.tournament_team_members;
create policy "tournament_team_members_select" on public.tournament_team_members for select using (
  exists (
    select 1 from public.tournament_teams tt join public.tournaments t on t.id = tt.tournament_id
    where tt.id = tournament_team_members.team_id
      and (t.status <> 'draft' or t.created_by = (select auth.uid())
           or (select auth_user_role()) = 'admin' or is_tournament_manager(t.id))
  )
);
drop policy if exists "tournament_team_members_write" on public.tournament_team_members;
create policy "tournament_team_members_write" on public.tournament_team_members for all
  using (exists (select 1 from public.tournament_teams tt where tt.id = team_id and is_tournament_organizer(tt.tournament_id)))
  with check (exists (select 1 from public.tournament_teams tt where tt.id = team_id and is_tournament_organizer(tt.tournament_id)));

-- Confrontos: mesma visibilidade das partidas; escrita só pela RPC.
drop policy if exists "team_matches_select" on public.team_matches;
create policy "team_matches_select" on public.team_matches for select using (
  exists (
    select 1 from public.rounds r
    where r.id = team_matches.round_id
      and (r.status <> 'draft' or is_tournament_manager(r.tournament_id))
  ) and exists (
    select 1 from public.tournaments t
    where t.id = team_matches.tournament_id
      and (t.status <> 'draft' or t.created_by = (select auth.uid())
           or (select auth_user_role()) = 'admin' or is_tournament_manager(t.id))
  )
);

grant select on public.tournament_teams, public.tournament_team_members, public.team_matches to anon, authenticated;
grant insert, update, delete on public.tournament_teams, public.tournament_team_members to authenticated;

-- 6. Ranking inicial das duplas -------------------------------------------------
-- Pela média de rating do ritmo do torneio (sem rating conta 0), depois nome.
-- Só preenche quem está sem ranking e nunca depois da 1ª rodada publicada.
create or replace function public.seed_tournament_teams(p_tournament_id uuid)
returns void language plpgsql security definer
set search_path = public, pg_temp as $$
declare
  v_kind text;
begin
  if not can_manage_rounds(p_tournament_id, 'publish') then raise exception 'FORBIDDEN'; end if;
  select rating_kind::text into v_kind from public.tournaments where id = p_tournament_id and format = 'team';
  if not found then raise exception 'NOT_TEAM_TOURNAMENT: o torneio não é de duplas'; end if;
  if not exists (select 1 from public.tournament_teams where tournament_id = p_tournament_id and initial_ranking is null) then
    return;
  end if;
  if exists (select 1 from public.rounds r where r.tournament_id = p_tournament_id and r.status <> 'draft') then
    raise exception 'TEAM_LOCKED: as duplas não podem mudar depois da 1ª rodada publicada';
  end if;

  with avg_rating as (
    select tt.id, tt.name, tt.created_at,
      avg(coalesce(case v_kind when 'rpd' then p.rating_rpd when 'blz' then p.rating_blz else p.rating_std end, 0)) as rating
    from public.tournament_teams tt
    left join public.tournament_team_members m on m.team_id = tt.id
    left join public.tournament_players tp on tp.id = m.tournament_player_id
    left join public.players p on p.id = tp.player_id
    where tt.tournament_id = p_tournament_id
    group by tt.id, tt.name, tt.created_at
  ), ranked as (
    select id, row_number() over (order by rating desc, lower(name), created_at, id) as rn from avg_rating
  )
  update public.tournament_teams tt set initial_ranking = ranked.rn
  from ranked where ranked.id = tt.id;
end $$;

revoke all on function public.seed_tournament_teams(uuid) from public;
grant execute on function public.seed_tournament_teams(uuid) to authenticated, service_role;

-- 7. Rascunho de rodada com confrontos ------------------------------------------
-- Reaproveita save_round_draft (autorização, validações, auditoria) e liga cada
-- partida ao confronto. Tudo na mesma transação.
create or replace function public.save_team_round_draft(
  p_group_id uuid, p_round_number integer, p_pairings jsonb, p_matches jsonb
)
returns uuid language plpgsql security definer
set search_path = public, pg_temp as $$
declare
  v_tournament uuid;
  v_round_id uuid;
  v_match jsonb;
  v_match_id uuid;
begin
  select g.tournament_id into v_tournament
  from public.pairing_groups g join public.tournaments t on t.id = g.tournament_id
  where g.id = p_group_id and t.format = 'team';
  if not found then raise exception 'NOT_TEAM_TOURNAMENT: o torneio não é de duplas'; end if;
  if p_matches is null or jsonb_typeof(p_matches) <> 'array' or jsonb_array_length(p_matches) = 0 then
    raise exception 'INVALID_MATCHES';
  end if;

  v_round_id := public.save_round_draft(p_group_id, p_round_number, p_pairings);

  delete from public.team_matches where round_id = v_round_id;

  for v_match in select * from jsonb_array_elements(p_matches) loop
    if not exists (
      select 1 from public.tournament_teams
      where id = (v_match->>'team_a')::uuid and tournament_id = v_tournament
    ) or (
      nullif(v_match->>'team_b', '') is not null and not exists (
        select 1 from public.tournament_teams
        where id = (v_match->>'team_b')::uuid and tournament_id = v_tournament
      )
    ) then
      raise exception 'INVALID_MATCHES: dupla de outro torneio';
    end if;

    insert into public.team_matches (tournament_id, round_id, match_number, team_a_id, team_b_id, crossed)
    values (
      v_tournament, v_round_id, (v_match->>'match_number')::smallint,
      (v_match->>'team_a')::uuid, nullif(v_match->>'team_b', '')::uuid,
      coalesce((v_match->>'crossed')::boolean, false)
    )
    returning id into v_match_id;

    update public.pairings p set team_match_id = v_match_id, team_game = g.game
    from jsonb_to_recordset(v_match->'games') as g(game smallint, white_tp uuid)
    where p.round_id = v_round_id and p.white_tp_id = g.white_tp;
  end loop;

  if exists (select 1 from public.pairings where round_id = v_round_id and team_match_id is null) then
    raise exception 'INVALID_MATCHES: partida sem confronto';
  end if;

  return v_round_id;
end $$;

revoke all on function public.save_team_round_draft(uuid, integer, jsonb, jsonb) from public;
grant execute on function public.save_team_round_draft(uuid, integer, jsonb, jsonb) to authenticated, service_role;
