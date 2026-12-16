-- Súmula eletrônica (app Gambito Torneios em tablet, uma por mesa) e transmissão ao vivo.
-- Plano: ../gambito-lite/docs/plano-sumula-eletronica.md
--
-- Tudo aqui é lido e gravado só pelas rotas da API (cliente administrativo), depois das
-- checagens de acesso: o tablet se identifica por uma credencial própria (guardada só com hash)
-- e o organizador pela sessão + is_tournament_manager. Por isso RLS ligado e nenhuma política.

-- Transmissão por torneio: null = desligada; 'logged_in' = só contas logadas; 'public' = todos.
alter table public.tournaments add column if not exists live_scoresheets text;
alter table public.tournaments drop constraint if exists tournaments_live_scoresheets_check;
alter table public.tournaments add constraint tournaments_live_scoresheets_check
  check (live_scoresheets is null or live_scoresheets in ('logged_in', 'public'));
alter table public.tournaments add column if not exists live_delay_minutes smallint not null default 0;
alter table public.tournaments drop constraint if exists tournaments_live_delay_minutes_check;
alter table public.tournaments add constraint tournaments_live_delay_minutes_check
  check (live_delay_minutes between 0 and 60);

-- Código curto que o organizador mostra e o tablet digita para entrar no torneio.
create table if not exists public.scoresheet_enroll_codes (
  code_hash     text primary key,
  tournament_id uuid not null references public.tournaments(id) on delete cascade,
  created_by    uuid references auth.users(id) on delete set null,
  expires_at    timestamptz not null,
  created_at    timestamptz not null default now()
);
create index if not exists idx_scoresheet_enroll_codes_tournament on public.scoresheet_enroll_codes (tournament_id);

-- Tablet cadastrado num torneio, ligado a uma mesa de um grupo (vale entre rodadas).
create table if not exists public.scoresheet_devices (
  id               uuid primary key default gen_random_uuid(),
  tournament_id    uuid not null references public.tournaments(id) on delete cascade,
  secret_hash      text not null unique,
  label            text,
  pairing_group_id uuid references public.pairing_groups(id) on delete set null,
  board_number     smallint check (board_number is null or board_number > 0),
  battery_pct      smallint check (battery_pct is null or battery_pct between 0 and 100),
  charging         boolean,
  app_version      text,
  screen_state     text,
  last_seen_at     timestamptz,
  revoked_at       timestamptz,
  created_at       timestamptz not null default now()
);
create index if not exists idx_scoresheet_devices_tournament on public.scoresheet_devices (tournament_id);
-- Uma mesa, um tablet ativo.
create unique index if not exists uq_scoresheet_devices_board
  on public.scoresheet_devices (pairing_group_id, board_number)
  where revoked_at is null and board_number is not null;

-- Estado atual de cada partida transmitida. `plies` = [{san, fen, draw}] (fen só com as peças);
-- `ply_times` = quando cada meio-lance chegou (ms), para aplicar o atraso da transmissão.
create table if not exists public.live_games (
  pairing_id      uuid primary key references public.pairings(id) on delete cascade,
  tournament_id   uuid not null references public.tournaments(id) on delete cascade,
  device_id       uuid references public.scoresheet_devices(id) on delete set null,
  plies           jsonb not null default '[]'::jsonb,
  ply_times       jsonb not null default '[]'::jsonb,
  version         integer not null default 0,
  status          text not null default 'playing' check (status in ('playing', 'finished')),
  proposed_result text check (proposed_result is null or proposed_result in ('1-0', '0-1', '1/2-1/2')),
  updated_at      timestamptz not null default now()
);
create index if not exists idx_live_games_tournament on public.live_games (tournament_id);

-- Registro de tudo o que foi feito na súmula (FIDE C.02.03, 5.2.5).
create table if not exists public.live_game_events (
  id         bigserial primary key,
  pairing_id uuid not null references public.pairings(id) on delete cascade,
  device_id  uuid references public.scoresheet_devices(id) on delete set null,
  seq        integer not null,
  kind       text not null,
  payload    jsonb not null default '{}'::jsonb,
  client_at  timestamptz,
  server_at  timestamptz not null default now()
);
create unique index if not exists uq_live_game_events_seq on public.live_game_events (device_id, pairing_id, seq);
create index if not exists idx_live_game_events_pairing on public.live_game_events (pairing_id);

alter table public.scoresheet_enroll_codes enable row level security;
alter table public.scoresheet_devices enable row level security;
alter table public.live_games enable row level security;
alter table public.live_game_events enable row level security;
revoke all on public.scoresheet_enroll_codes, public.scoresheet_devices, public.live_games, public.live_game_events from anon, authenticated;
revoke all on sequence public.live_game_events_id_seq from anon, authenticated;

-- Aviso de "mudou" para quem acompanha (mesmo modelo da TV: payload vazio, o cliente consulta).
create or replace function public.scoresheet_live_signal(p_tournament_id uuid)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  perform realtime.send('{}'::jsonb, 'changed', 'tournament-live:' || p_tournament_id::text, false);
end;
$$;
revoke all on function public.scoresheet_live_signal(uuid) from public, anon, authenticated;
grant execute on function public.scoresheet_live_signal(uuid) to service_role;
