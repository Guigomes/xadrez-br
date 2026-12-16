-- Foto do enxadrista no cadastro da ficha (Meus enxadristas / Meus alunos).
--
-- A ficha (account_players) ainda pode não ter cadastro global (players): a foto
-- fica no bucket privado player-photos em account-players/<ficha>/photo.webp e as
-- escolhas de onde aparece ficam na própria ficha. Quando a ficha ganha o cadastro
-- global (primeira inscrição aprovada ou ID CBX/FIDE), o gatilho abaixo leva a
-- autorização para player_photo_permissions apontando para o arquivo da ficha
-- (source_account_player_id), sem copiar bytes. Se o jogador já tem foto própria,
-- nada muda: a foto existente vence.
--
-- Rollback: drop trigger trg_account_player_photo on public.account_players;
--   drop function public.account_player_photo_sync();
--   alter table public.player_photo_permissions drop column source_account_player_id;
--   alter table public.account_players drop column photo_updated_at,
--     drop column photo_show_on_podium, drop column photo_show_on_profile;

alter table public.account_players
  add column if not exists photo_updated_at timestamptz,
  add column if not exists photo_show_on_podium boolean not null default false,
  add column if not exists photo_show_on_profile boolean not null default false;

-- Arquivo da foto do jogador: nulo = player-photos/<player>/photo.webp;
-- preenchido = player-photos/account-players/<ficha>/photo.webp.
alter table public.player_photo_permissions
  add column if not exists source_account_player_id uuid
    references public.account_players(id) on delete cascade;

create or replace function public.account_player_photo_sync()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if new.player_id is null or new.photo_updated_at is null then
    return new;
  end if;

  -- Ficha recém-ligada ao cadastro global: leva a foto se o jogador ainda não tem uma.
  if tg_op = 'INSERT' or old.player_id is distinct from new.player_id then
    insert into public.player_photo_permissions
      (player_id, show_on_podium, show_on_profile, photo_updated_at, source_account_player_id, updated_by, updated_at)
    values
      (new.player_id, new.photo_show_on_podium, new.photo_show_on_profile, new.photo_updated_at, new.id, new.user_id, now())
    on conflict (player_id) do nothing;
  end if;

  -- Foto ou escolhas mudaram na ficha que já é a fonte da foto do jogador.
  update public.player_photo_permissions
     set show_on_podium = new.photo_show_on_podium,
         show_on_profile = new.photo_show_on_profile,
         photo_updated_at = new.photo_updated_at,
         updated_by = new.user_id,
         updated_at = now()
   where player_id = new.player_id
     and source_account_player_id = new.id
     and (show_on_podium, show_on_profile, photo_updated_at)
         is distinct from (new.photo_show_on_podium, new.photo_show_on_profile, new.photo_updated_at);

  return new;
end;
$$;

revoke all on function public.account_player_photo_sync() from public, anon, authenticated;

drop trigger if exists trg_account_player_photo on public.account_players;
create trigger trg_account_player_photo
  after insert or update of player_id, photo_updated_at, photo_show_on_podium, photo_show_on_profile
  on public.account_players
  for each row execute function public.account_player_photo_sync();

-- A leitura pública (perfil autorizado) não precisa saber de qual ficha veio a foto.
revoke select on public.player_photo_permissions from anon, authenticated;
grant select (player_id, show_on_podium, show_on_profile, photo_updated_at, updated_at)
  on public.player_photo_permissions to anon, authenticated;
