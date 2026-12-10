-- Sistema de emparceiramento, rodadas e desempate por grupo de emparceiramento.
--
-- Até aqui o sistema (suíço ou todos contra todos) e a ordem de desempate eram do
-- torneio inteiro; só o número de rodadas podia variar por grupo (rounds_count,
-- migration 015). Agora cada grupo pode ter o próprio sistema e o próprio desempate.
-- Vazio (null) segue o torneio, então nada muda nos torneios existentes.
--
-- Regras:
-- - o sistema do grupo só muda enquanto o grupo não tem rodada publicada; trocar
--   apaga os rascunhos do grupo (foram gerados pelo outro sistema);
-- - o número de rodadas do grupo não pode ficar abaixo da última rodada publicada;
-- - grupo em todos contra todos não recebe jogador novo depois de publicar a 1ª
--   rodada (a tabela de Berger é fixa). O número de rodadas desse grupo é gravado
--   pela geração das rodadas (n-1 jogadores pares, n ímpares);
-- - recalculate_standings aplica a regra FIDE de partidas não jogadas só aos grupos
--   suíços e ordena cada grupo pela ordem de desempate do grupo (ou do torneio).

alter table public.pairing_groups
  add column if not exists pairing_system public.tournament_type,
  add column if not exists tiebreak_order text[];

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'pairing_groups_pairing_system_check') then
    alter table public.pairing_groups add constraint pairing_groups_pairing_system_check
      check (pairing_system is null or pairing_system in ('swiss', 'round_robin'));
  end if;
  if not exists (select 1 from pg_constraint where conname = 'pairing_groups_tiebreak_order_check') then
    alter table public.pairing_groups add constraint pairing_groups_tiebreak_order_check
      check (tiebreak_order is null or tiebreak_order <@ array['buchholz', 'buchholz_cut1', 'sonneborn_berger', 'wins', 'progressive']);
  end if;
end $$;

comment on column public.pairing_groups.pairing_system is
  'Sistema do grupo (swiss ou round_robin). Null segue tournaments.tournament_type.';
comment on column public.pairing_groups.tiebreak_order is
  'Ordem de desempate do grupo. Null segue tournaments.tiebreak_order.';

-- Travas na edição do grupo -------------------------------------------------

create or replace function private.guard_pairing_group_update()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_last_published int;
begin
  select max(r.round_number) into v_last_published
    from public.rounds r
   where r.pairing_group_id = new.id and r.status <> 'draft';

  if new.pairing_system is distinct from old.pairing_system and v_last_published is not null then
    raise exception 'GROUP_SYSTEM_LOCKED: o grupo % já tem rodada publicada; o sistema não pode mudar', old.name
      using errcode = '22023';
  end if;

  if new.rounds_count is distinct from old.rounds_count and v_last_published is not null
     and coalesce(new.rounds_count, (select t.rounds_count from public.tournaments t where t.id = new.tournament_id))
         < v_last_published then
    raise exception 'GROUP_ROUNDS_BELOW_PUBLISHED: o grupo % já publicou a rodada %', old.name, v_last_published
      using errcode = '22023';
  end if;
  return new;
end $$;

create or replace function private.drop_drafts_on_system_change()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  -- Rascunho gerado pelo sistema anterior não vale mais: some, e a próxima geração
  -- usa o sistema novo. Só chega aqui sem rodada publicada (trava acima).
  delete from public.pairings p using public.rounds r
   where p.round_id = r.id and r.pairing_group_id = new.id and r.status = 'draft';
  delete from public.rounds r where r.pairing_group_id = new.id and r.status = 'draft';
  return null;
end $$;

drop trigger if exists trg_pairing_group_guard on public.pairing_groups;
create trigger trg_pairing_group_guard
  before update of pairing_system, rounds_count on public.pairing_groups
  for each row execute function private.guard_pairing_group_update();

drop trigger if exists trg_pairing_group_system_drafts on public.pairing_groups;
create trigger trg_pairing_group_system_drafts
  after update of pairing_system on public.pairing_groups
  for each row when (old.pairing_system is distinct from new.pairing_system)
  execute function private.drop_drafts_on_system_change();

-- Todos contra todos: elenco fixo depois da 1ª rodada publicada ---------------

create or replace function private.enforce_round_robin_roster()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if new.pairing_group_id is null then return new; end if;
  if tg_op = 'UPDATE' and new.pairing_group_id is not distinct from old.pairing_group_id then return new; end if;
  if exists (
    select 1
      from public.pairing_groups pg
      join public.tournaments t on t.id = pg.tournament_id
     where pg.id = new.pairing_group_id
       and t.mode = 'native'
       and coalesce(pg.pairing_system, t.tournament_type) = 'round_robin'
       and exists (select 1 from public.rounds r where r.pairing_group_id = pg.id and r.status <> 'draft')
  ) then
    raise exception 'ROUND_ROBIN_STARTED: o grupo é todos contra todos e já começou; não entra enxadrista novo'
      using errcode = '22023';
  end if;
  return new;
end $$;

drop trigger if exists trg_tp_round_robin_roster on public.tournament_players;
create trigger trg_tp_round_robin_roster
  before insert or update of pairing_group_id on public.tournament_players
  for each row execute function private.enforce_round_robin_roster();

-- Classificação: regra FIDE e desempate por grupo ------------------------------

CREATE OR REPLACE FUNCTION public.recalculate_standings(p_tournament_id uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  v_t public.tournaments%rowtype;
  v_group record;
  v_order_sql text;
begin
  select * into v_t from public.tournaments where id = p_tournament_id;
  if not found or v_t.mode = 'imported' then return; end if;

  -- Results in different groups can change concurrently. Serialize the whole
  -- standings snapshot, not just the group currently launching a result.
  perform pg_advisory_xact_lock(hashtextextended('standings:' || p_tournament_id::text, 42));

  with participants as materialized (
    select tp.id as tp_id, tp.pairing_group_id,
           coalesce(pg.rounds_count, v_t.rounds_count) as total_rounds,
           -- FIDE unplayed-round rules apply to Swiss groups only.
           coalesce(pg.pairing_system, v_t.tournament_type) = 'swiss' as fide_swiss
      from public.tournament_players tp
      left join public.pairing_groups pg on pg.id = tp.pairing_group_id
     where tp.tournament_id = p_tournament_id
    -- Absent and withdrawn participants retain their complete history.
  ), horizons as (
    select p.pairing_group_id,
           coalesce(max(r.round_number) filter (where r.status in ('ongoing', 'finished')), 0) as last_round
      from (select distinct pairing_group_id from participants) p
      left join public.rounds r
        on r.tournament_id = p_tournament_id
       and r.pairing_group_id is not distinct from p.pairing_group_id
     group by p.pairing_group_id
  ), entries as materialized (
    select side.tp_id, side.opponent_id, r.round_number, p.result,
           p.is_bye, p.bye_kind, coalesce(side.points, 0) as points
      from public.pairings p
      join public.rounds r on r.id = p.round_id
      cross join lateral (values
        (p.white_tp_id, p.black_tp_id, p.white_points),
        (p.black_tp_id, p.white_tp_id, p.black_points)
      ) side(tp_id, opponent_id, points)
     where p.tournament_id = p_tournament_id
       and r.status in ('ongoing', 'finished')
       and side.tp_id is not null
  ), grid as (
    select p.tp_id, p.total_rounds, p.fide_swiss, n.round_number, e.opponent_id,
           e.result, e.is_bye, e.bye_kind,
           coalesce(e.points, 0) as points,
           coalesce(e.result in ('1-0', '0-1', '1/2-1/2') and not e.is_bye, false) as played,
           case when e.result is not null then e.result <> '*'
                else coalesce(r.status::text, 'finished') = 'finished' end as known
      from participants p
      join horizons h on h.pairing_group_id is not distinct from p.pairing_group_id
      cross join lateral generate_series(1, h.last_round) n(round_number)
      left join public.rounds r
        on r.tournament_id = p_tournament_id
       and r.pairing_group_id is not distinct from p.pairing_group_id
       and r.round_number = n.round_number
      left join entries e on e.tp_id = p.tp_id and e.round_number = n.round_number
  ), classified as (
    select g.*,
           known and not played and (
             result is null
             or (is_bye and coalesce(bye_kind::text, 'pairing') not in ('pairing', 'round_robin'))
           ) as requested,
           known and result in ('forfeit_white', 'forfeit_black', 'double_forfeit') as forfeited
      from grid g
  ), voluntary as (
    select c.*, requested or (forfeited and points = 0) as vur
      from classified c
  ), timeline as materialized (
    select v.*,
           sum(case when known then points else 0 end) over (
             partition by tp_id order by round_number rows unbounded preceding
           ) as cumulative,
           count(*) filter (where known and not vur) over (
             partition by tp_id order by round_number
             rows between 1 following and unbounded following
           ) as later_available
      from voluntary v
  ), totals as materialized (
    select tp_id,
           sum(case when known then points else 0 end) as points,
           count(*) filter (where played)::smallint as games_played,
           count(*) filter (where played and points = 1)::smallint as wins,
           count(*) filter (where played and points = 0.5)::smallint as draws,
           count(*) filter (where played and points = 0)::smallint as losses,
           sum(cumulative) as progressive,
           -- Art 16.3: terminal requested byes become draws only in the score
           -- used for opponents' tie-breaks, never in the player's real score.
           sum(case when requested and later_available = 0 then 0.5
                    when known then points else 0 end) as adjusted
      from timeline group by tp_id
  ), contributions as (
    select r.tp_id, r.points, r.known, r.vur, r.fide_swiss,
           r.known and (r.fide_swiss or r.opponent_id is not null) as eligible,
           case
             when not r.known then 0
             when not r.fide_swiss then coalesce(opp.points, 0)
             when r.played then coalesce(opp.adjusted, 0)
             -- Art 16.4.1: the dummy for a forfeit is capped by the
             -- scheduled opponent's adjusted score.
             when r.forfeited then least(own.points, opp.adjusted)
             -- Art 16.4.2: other unplayed rounds are capped at 50% of the
             -- group's scheduled rounds, including during interim standings.
             else least(own.points, r.total_rounds * 0.5)
           end as bh
      from timeline r
      join totals own on own.tp_id = r.tp_id
      left join totals opp on opp.tp_id = r.opponent_id
  ), tiebreaks as (
    select tp_id, sum(bh) as buchholz,
           sum(bh) - coalesce(
             -- Art 16.5: with a voluntary unplayed round, cut its lowest
             -- contribution rather than a lower contribution from a played game.
             min(bh) filter (where eligible and fide_swiss and vur),
             min(bh) filter (where eligible), 0
           ) as buchholz_cut1,
           sum(bh * points) as sonneborn_berger
      from contributions group by tp_id
  )
  insert into public.standings (
    tournament_id, tournament_player_id, points, games_played, wins, draws, losses,
    buchholz, buchholz_cut1, sonneborn_berger, progressive, updated_at
  )
  select p_tournament_id, p.tp_id, coalesce(s.points, 0), coalesce(s.games_played, 0),
         coalesce(s.wins, 0), coalesce(s.draws, 0), coalesce(s.losses, 0),
         coalesce(tb.buchholz, 0), coalesce(tb.buchholz_cut1, 0),
         coalesce(tb.sonneborn_berger, 0), coalesce(s.progressive, 0), now()
    from participants p
    left join totals s on s.tp_id = p.tp_id
    left join tiebreaks tb on tb.tp_id = p.tp_id
  on conflict (tournament_id, tournament_player_id) do update set
    points = excluded.points, games_played = excluded.games_played,
    wins = excluded.wins, draws = excluded.draws, losses = excluded.losses,
    buchholz = excluded.buchholz, buchholz_cut1 = excluded.buchholz_cut1,
    sonneborn_berger = excluded.sonneborn_berger, progressive = excluded.progressive,
    updated_at = excluded.updated_at;

  -- Rank inside each pairing group with that group's tie-break order (or the
  -- tournament's). Participants without a group use the tournament's order.
  for v_group in
    select pg.id, coalesce(pg.tiebreak_order, v_t.tiebreak_order) as tiebreaks
      from public.pairing_groups pg where pg.tournament_id = p_tournament_id
    union all
    select null::uuid, v_t.tiebreak_order
  loop
    select string_agg(col, ', ' order by ord) into v_order_sql
      from (
        select ord, case tb
          when 'buchholz' then 's.buchholz desc nulls last'
          when 'buchholz_cut1' then 's.buchholz_cut1 desc nulls last'
          when 'sonneborn_berger' then 's.sonneborn_berger desc nulls last'
          -- Existing key wins has always stored over-the-board wins (FIDE WON),
          -- not WIN, which would also include full-point byes and forfeit wins.
          when 'wins' then 's.wins desc nulls last'
          when 'progressive' then 's.progressive desc nulls last'
        end as col
        from unnest(v_group.tiebreaks) with ordinality as keys(tb, ord)
      ) allowed where col is not null;
    v_order_sql := coalesce(v_order_sql,
      's.buchholz desc nulls last, s.buchholz_cut1 desc nulls last, s.sonneborn_berger desc nulls last');

    execute format(
      $rank$with ranked as (
        select s.tournament_player_id, row_number() over (
          order by s.points desc, %s, tp.initial_ranking nulls last, tp.id
        ) as new_rank
        from public.standings s
        join public.tournament_players tp on tp.id = s.tournament_player_id
        where s.tournament_id = $1
          and tp.pairing_group_id is not distinct from $2
      )
      update public.standings s set rank = r.new_rank from ranked r
       where s.tournament_player_id = r.tournament_player_id
         and s.tournament_id = $1$rank$, v_order_sql
    ) using p_tournament_id, v_group.id;
  end loop;
  perform public.sync_player_scores_from_standings(p_tournament_id);
end;
$function$;

-- O sistema do torneio vale para os grupos sem sistema próprio: também não muda
-- depois que algum desses grupos publicou rodada.
create or replace function private.guard_tournament_type_update()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if new.mode = 'native' and exists (
    select 1 from public.pairing_groups pg
     where pg.tournament_id = new.id and pg.pairing_system is null
       and exists (select 1 from public.rounds r where r.pairing_group_id = pg.id and r.status <> 'draft')
  ) then
    raise exception 'TOURNAMENT_SYSTEM_LOCKED: já há rodada publicada; mude o sistema de cada grupo na aba Emparceiramento'
      using errcode = '22023';
  end if;
  return new;
end $$;

drop trigger if exists trg_tournament_type_guard on public.tournaments;
create trigger trg_tournament_type_guard
  before update of tournament_type on public.tournaments
  for each row when (old.tournament_type is distinct from new.tournament_type)
  execute function private.guard_tournament_type_update();
