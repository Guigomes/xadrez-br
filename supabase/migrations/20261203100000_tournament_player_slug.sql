-- Link amigável do jogador dentro do torneio: /torneios/<torneio>/jogadores/<slug>.
-- O slug sai do nome do jogador na criação da participação e não muda depois
-- (o robô corrige nomes; link compartilhado não pode quebrar). Homônimos no
-- mesmo torneio ganham -2, -3... na ordem de inscrição. O UUID continua valendo.
-- Rollback: drop trigger trg_tp_slug; drop index tournament_players_slug_key;
-- alter table tournament_players drop column slug (links por slug passam a 404).

create or replace function private.slug_base(p_name text)
returns text
language sql
immutable
set search_path = public, pg_temp
as $$
  select coalesce(nullif(trim(both '-' from left(regexp_replace(
    translate(lower(coalesce(p_name, '')), 'áàâãäåéèêëíìîïóòôõöúùûüçñýÿ', 'aaaaaaeeeeiiiiooooouuuucnyy'),
    '[^a-z0-9]+', '-', 'g'), 80)), ''), 'jogador');
$$;

alter table public.tournament_players add column if not exists slug text;

-- Preenche as participações existentes sem disparar os gatilhos de update
-- (updated_at e as regras do nativo não têm a ver com o slug).
alter table public.tournament_players disable trigger trg_tournament_players_updated;
alter table public.tournament_players disable trigger trg_tp_native_group;
alter table public.tournament_players disable trigger trg_tp_native_ranking;

with base as (
  select tp.id, tp.tournament_id, private.slug_base(p.full_name) as base,
    row_number() over (
      partition by tp.tournament_id, private.slug_base(p.full_name)
      order by tp.created_at, tp.initial_ranking nulls last, tp.id
    ) as n
  from public.tournament_players tp
  join public.players p on p.id = tp.player_id
  where tp.slug is null
)
update public.tournament_players tp
set slug = case when base.n = 1 then base.base else base.base || '-' || base.n end
from base
where base.id = tp.id;

alter table public.tournament_players enable trigger trg_tournament_players_updated;
alter table public.tournament_players enable trigger trg_tp_native_group;
alter table public.tournament_players enable trigger trg_tp_native_ranking;

create unique index if not exists tournament_players_slug_key on public.tournament_players (tournament_id, slug);

create or replace function private.set_tournament_player_slug()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_base text;
  v_slug text;
  v_n int := 1;
begin
  if new.slug is not null then
    return new;
  end if;
  select private.slug_base(p.full_name) into v_base from public.players p where p.id = new.player_id;
  v_base := coalesce(v_base, 'jogador');
  -- Inscrições simultâneas no mesmo torneio não disputam o mesmo sufixo.
  perform pg_advisory_xact_lock(hashtextextended('tournament_player_slug:' || new.tournament_id::text, 0));
  v_slug := v_base;
  while exists (
    select 1 from public.tournament_players
    where tournament_id = new.tournament_id and slug = v_slug and id is distinct from new.id
  ) loop
    v_n := v_n + 1;
    v_slug := v_base || '-' || v_n;
  end loop;
  new.slug := v_slug;
  return new;
end;
$$;

revoke all on function private.set_tournament_player_slug() from public, anon, authenticated;
revoke all on function private.slug_base(text) from public, anon, authenticated;

drop trigger if exists trg_tp_slug on public.tournament_players;
create trigger trg_tp_slug
  before insert or update of slug on public.tournament_players
  for each row execute function private.set_tournament_player_slug();

-- Sem NOT NULL de propósito: o gatilho sempre preenche, e assim quem insere
-- (RPCs, robô, app) não precisa mandar o slug.
alter table public.tournament_players alter column slug drop not null;
