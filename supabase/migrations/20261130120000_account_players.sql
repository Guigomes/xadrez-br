-- Jogadores da conta (2026-11-30, pedido do dono).
--
-- Antes: a conta guardava UMA ficha de jogador em user_profiles (birth_year, cbx_id...,
-- migration 028), a inscrição gravava de volta nela os dados de quem foi inscrito (o pai
-- que inscrevia o filho virava o filho) e o vínculo conta↔jogador era um só por conta
-- (idx_user_player_one_verified), o que quebrou a aprovação quando um professor inscreveu
-- 4 alunos pela conta dele (20261129230000).
--
-- Agora: a conta (login Google, só o nome) cadastra quantos jogadores quiser — ela mesma
-- ("self", no máximo um) e outras pessoas, filhos ou alunos ("other"). A ficha fica em
-- account_players, PRIVADA da conta: não cria linha em players (lista pública) até a
-- primeira inscrição aprovada. Se o CBX/FIDE informado já existe em players, a ficha
-- aponta para ele na hora e o histórico aparece (decisão do dono: o histórico já é público
-- na CBX e no chess-results). Ações que dão poder sobre o jogador (check-in, foto,
-- relatório) continuam exigindo vínculo VERIFICADO em user_player_links, que só nasce
-- quando um organizador aprova uma inscrição daquele jogador feita pela conta.
--
-- Compatível com o código antigo: inscrição sem registrant_choice (formulário antigo)
-- segue a regra anterior do gatilho de vínculo.

-- 1) Ficha dos jogadores da conta -----------------------------------------------------
create table if not exists public.account_players (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  relation text not null default 'other' check (relation in ('self', 'other')),
  full_name text not null check (length(trim(full_name)) between 2 and 160),
  birth_year smallint check (birth_year between 1900 and 2100),
  sex character(1) check (sex in ('m', 'w')),
  city text,
  state text,
  club_or_school text,
  federation text,
  cbx_id text,
  fide_id text,
  -- Cadastro global (players) desta pessoa: pelo CBX/FIDE na hora, ou pela 1ª aprovação.
  player_id uuid references public.players(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index if not exists idx_account_players_one_self
  on public.account_players(user_id) where relation = 'self';
create unique index if not exists idx_account_players_user_player
  on public.account_players(user_id, player_id) where player_id is not null;
create index if not exists idx_account_players_user on public.account_players(user_id);
create index if not exists idx_account_players_player on public.account_players(player_id) where player_id is not null;

drop trigger if exists trg_account_players_updated_at on public.account_players;
create trigger trg_account_players_updated_at before update on public.account_players
  for each row execute procedure set_updated_at();

alter table public.account_players enable row level security;
drop policy if exists "account players: owner reads" on public.account_players;
create policy "account players: owner reads" on public.account_players for select to authenticated
  using ((select auth.uid()) = user_id);
drop policy if exists "account players: owner inserts" on public.account_players;
create policy "account players: owner inserts" on public.account_players for insert to authenticated
  with check ((select auth.uid()) = user_id);
drop policy if exists "account players: owner updates" on public.account_players;
create policy "account players: owner updates" on public.account_players for update to authenticated
  using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
drop policy if exists "account players: owner deletes" on public.account_players;
create policy "account players: owner deletes" on public.account_players for delete to authenticated
  using ((select auth.uid()) = user_id);
grant select, insert, update, delete on public.account_players to authenticated;

-- CBX/FIDE informado e já conhecido: aponta para o cadastro global (só por ID, nunca por
-- nome). Trocar o ID refaz a busca; apagar os dois IDs não desfaz um vínculo já feito.
create or replace function public.match_account_player()
returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
declare v_player uuid;
begin
  new.cbx_id := nullif(trim(new.cbx_id), '');
  new.fide_id := nullif(trim(new.fide_id), '');
  if tg_op = 'UPDATE' and new.cbx_id is not distinct from old.cbx_id and new.fide_id is not distinct from old.fide_id then
    return new;
  end if;
  if new.cbx_id is not null then
    select id into v_player from players where cbx_id = new.cbx_id order by created_at limit 1;
  end if;
  if v_player is null and new.fide_id is not null then
    select id into v_player from players where fide_id = new.fide_id order by created_at limit 1;
  end if;
  if v_player is not null and not exists (
    select 1 from account_players a where a.user_id = new.user_id and a.player_id = v_player and a.id <> new.id
  ) then
    new.player_id := v_player;
  end if;
  return new;
end $$;
drop trigger if exists trg_match_account_player on public.account_players;
create trigger trg_match_account_player before insert or update of cbx_id, fide_id on public.account_players
  for each row execute procedure match_account_player();

-- 2) Vínculo conta↔jogador: uma conta pode ter vários jogadores verificados ---------------
alter table public.user_player_links add column if not exists relation text not null default 'self'
  check (relation in ('self', 'other'));
drop index if exists public.idx_user_player_one_verified;
create unique index if not exists idx_user_player_one_verified_self
  on public.user_player_links(user_id) where status = 'verified' and relation = 'self';

-- 3) Inscrição: de qual jogador da conta ela veio ---------------------------------------
alter table public.tournament_registrations
  add column if not exists account_player_id uuid references public.account_players(id) on delete set null;
-- 'account_player' = escolheu um jogador da conta; 'other' = outra pessoa, sem vínculo.
-- Nulo = formulário antigo (regra antiga do gatilho de vínculo).
alter table public.tournament_registrations
  add column if not exists registrant_choice text check (registrant_choice in ('account_player', 'other'));
create index if not exists idx_registrations_account_player
  on public.tournament_registrations(account_player_id) where account_player_id is not null;

-- O jogador escolhido tem que ser da conta que envia (o cliente não escolhe o de outra).
create or replace function public.check_registration_account_player()
returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if new.account_player_id is not null and not exists (
    select 1 from account_players where id = new.account_player_id and user_id = new.user_id
  ) then
    raise exception 'ACCOUNT_PLAYER_NOT_OWNED';
  end if;
  if new.account_player_id is not null then
    new.registrant_choice := 'account_player';
  end if;
  return new;
end $$;
-- Depois do set_registration_user (trg_registration_user), que preenche user_id.
drop trigger if exists trg_registration_zz_account_player on public.tournament_registrations;
create trigger trg_registration_zz_account_player before insert on public.tournament_registrations
  for each row execute procedure check_registration_account_player();

-- 4) Aprovação cria o vínculo verificado do jogador escolhido ---------------------------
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

-- 5) Fichas das contas que já existem --------------------------------------------------
-- "Eu": jogador verificado da conta (dados do cadastro global) ou a ficha antiga de
-- user_profiles de quem marcou "Eu jogo torneios".
insert into public.account_players (user_id, relation, full_name, birth_year, sex, city, state, club_or_school,
                                    federation, cbx_id, fide_id, player_id)
select distinct on (l.user_id) l.user_id, 'self', p.full_name, p.birth_year, p.sex, p.city, p.state, p.club_or_school,
       p.federation, p.cbx_id, p.fide_id, p.id
from public.user_player_links l
join public.players p on p.id = l.player_id
where l.status = 'verified'
  and not exists (select 1 from public.account_players a where a.user_id = l.user_id and a.relation = 'self')
order by l.user_id, l.created_at;

insert into public.account_players (user_id, relation, full_name, birth_year, city, state, club_or_school,
                                    federation, cbx_id, fide_id)
select up.id, 'self', up.full_name, up.birth_year::smallint, up.city, up.state, up.club_or_school,
       up.federation, up.cbx_id, up.fide_id
from public.user_profiles up
where up.is_participant
  and coalesce(trim(up.full_name), '') <> ''
  and not exists (select 1 from public.account_players a where a.user_id = up.id and a.relation = 'self');

-- "Outras pessoas": quem a conta já inscreveu em torneios e não é a própria conta.
insert into public.account_players (user_id, relation, full_name, birth_year, sex, city, state, club_or_school,
                                    federation, cbx_id, fide_id, player_id)
select distinct on (r.user_id, coalesce(r.player_id::text, lower(trim(r.full_name))))
       r.user_id, 'other', trim(r.full_name), r.birth_year::smallint, r.sex, r.city, r.state, r.club_or_school,
       r.federation, nullif(trim(r.cbx_id), ''), nullif(trim(r.fide_id), ''), r.player_id
from public.tournament_registrations r
where r.user_id is not null
  and r.status in ('pending', 'approved')
  and not exists (
    select 1 from public.account_players a
    where a.user_id = r.user_id
      and (a.player_id = r.player_id or lower(trim(a.full_name)) = lower(trim(r.full_name)))
  )
order by r.user_id, coalesce(r.player_id::text, lower(trim(r.full_name))), r.created_at desc;
