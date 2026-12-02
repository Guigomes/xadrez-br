-- Onde a foto do jogador pode aparecer, escolhido pela conta vinculada a ele.
-- O arquivo continua no bucket privado player-photos; esta tabela só guarda a
-- autorização. Sem linha = não aparece em lugar nenhum.
-- Escrita só pelo servidor (service_role, rota /api/me/players/[id]/photo).
-- Leitura pública só das linhas com perfil público autorizado.
-- Rollback: drop table public.player_photo_permissions (as fotos ficam no bucket).
create table if not exists public.player_photo_permissions (
  player_id uuid primary key references public.players(id) on delete cascade,
  show_on_podium boolean not null default false,
  show_on_profile boolean not null default false,
  photo_updated_at timestamptz,
  updated_by uuid references auth.users(id) on delete set null,
  updated_at timestamptz not null default now()
);

alter table public.player_photo_permissions enable row level security;
revoke all on public.player_photo_permissions from anon, authenticated;
grant select on public.player_photo_permissions to anon, authenticated;

drop policy if exists "player_photo_permissions: perfil público" on public.player_photo_permissions;
create policy "player_photo_permissions: perfil público" on public.player_photo_permissions
  for select to anon, authenticated using (show_on_profile);

-- Fotos já associadas pelo Dev só apareciam no pódio da TV: mantém o pódio, sem perfil público.
insert into public.player_photo_permissions (player_id, show_on_podium, show_on_profile, photo_updated_at)
select p.id, true, false, o.updated_at
from storage.objects o
join public.players p on p.id::text = split_part(o.name, '/', 1)
where o.bucket_id = 'player-photos' and o.name like '%/photo.webp'
on conflict (player_id) do nothing;
