-- Torneio Premium (por torneio) e teste gratuito (sem cartão). Plano: docs/plano-teste-gratuito-premium.md.
--
-- 1. Premium é do torneio: definido na criação, com upgrade depois e NUNCA downgrade (gatilho).
-- 2. O limite de 20 participantes passa a olhar o torneio (is_premium), não a assinatura do dono.
--    Dono com assinatura ativa que bate no 21º vira Premium automaticamente (é um upgrade);
--    o teste gratuito NÃO consome cota sozinho: o upgrade é explícito.
-- 3. Teste gratuito: plans.trial_days (nulo = sem teste), uma cota de torneios Premium por teste.
--    Um teste por conta e por plano. Interruptor geral app_settings.trials_enabled (padrão false).
-- 4. Herança: torneios nativos de contas Dev e os com mais de 20 participantes entram Premium.
-- Rollback não destrutivo: trials_enabled=false esconde o teste; torneios Premium seguem Premium.

alter table public.tournaments
  add column if not exists is_premium boolean not null default false,
  add column if not exists premium_since timestamptz,
  add column if not exists premium_source text
    check (premium_source in ('subscription', 'trial', 'grandfathered', 'admin', 'free'));

comment on column public.tournaments.is_premium is
  'Premium é decidido na criação e pode subir depois (upgrade); nunca volta ao padrão (gatilho tournament_premium_guard).';

alter table public.plans
  add column if not exists trial_days integer check (trial_days is null or trial_days between 1 and 365),
  add column if not exists trial_premium_quota integer not null default 1 check (trial_premium_quota >= 0);

comment on column public.plans.trial_days is 'Dias de teste gratuito sem cartão; nulo = o plano não tem teste.';
comment on column public.plans.trial_premium_quota is 'Torneios Premium que o teste deste plano permite criar ou promover.';

alter table public.user_profiles add column if not exists trial_email_opt_out boolean not null default false;

create table if not exists public.subscription_trials (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  plan_id uuid not null references public.plans(id),
  started_at timestamptz not null default now(),
  ends_at timestamptz not null,
  premium_quota integer not null default 1 check (premium_quota >= 0),
  premium_used integer not null default 0 check (premium_used >= 0),
  converted_at timestamptz,
  created_at timestamptz not null default now(),
  unique (user_id, plan_id)
);
create index if not exists idx_subscription_trials_ends on public.subscription_trials (ends_at);

create table if not exists public.trial_notifications (
  trial_id uuid not null references public.subscription_trials(id) on delete cascade,
  kind text not null check (kind in ('d7', 'd3', 'd1', 'ended')),
  channel text not null check (channel in ('push', 'email')),
  sent_at timestamptz not null default now(),
  primary key (trial_id, kind, channel)
);

alter table public.subscription_trials enable row level security;
alter table public.trial_notifications enable row level security;
drop policy if exists "trials: owner or admin reads" on public.subscription_trials;
create policy "trials: owner or admin reads" on public.subscription_trials for select to authenticated
  using (user_id = (select auth.uid()) or (select public.auth_user_role()) = 'admin');
-- Sem policy de escrita: só as funções abaixo (security definer) e o service role gravam.

insert into public.app_settings (key, value) values ('trials_enabled', 'false'::jsonb)
on conflict (key) do nothing;

update public.plans set trial_days = 30, trial_premium_quota = 1
where code in ('organizer', 'player') and trial_days is null;

-- Herança (antes do gatilho existir): nada quebra para quem já usa.
update public.tournaments t
set is_premium = true,
    premium_since = coalesce(t.created_at, now()),
    premium_source = case when exists (select 1 from public.user_profiles u where u.id = t.created_by and u.role = 'admin')
      then 'admin' else 'grandfathered' end
where t.mode = 'native' and not t.is_premium and (
  exists (select 1 from public.user_profiles u where u.id = t.created_by and u.role = 'admin')
  or (select count(*) from public.tournament_players tp where tp.tournament_id = t.id) > 20
);

create schema if not exists private;

-- Mesma regra do histórico completo, agora também durante o teste vigente.
create or replace function private.can_view_full_player_history()
returns boolean language sql stable security definer set search_path = public, pg_temp as $$
  select auth.uid() is not null
    and not coalesce((auth.jwt()->>'is_anonymous')::boolean, false)
    and (
      coalesce(public.auth_user_role() = 'admin', false)
      or not coalesce((select value = 'true'::jsonb from public.app_settings where key = 'player_history_billing_enabled'), false)
      or exists (
        select 1 from public.subscriptions s
        join public.plan_entitlements e on e.plan_id = s.plan_id and e.key = 'player.full_history' and e.enabled
        where s.user_id = auth.uid() and s.status = 'active'
      )
      or (
        coalesce((select value = 'true'::jsonb from public.app_settings where key = 'trials_enabled'), false)
        and exists (
          select 1 from public.subscription_trials st
          join public.plan_entitlements e on e.plan_id = st.plan_id and e.key = 'player.full_history' and e.enabled
          where st.user_id = auth.uid() and st.ends_at > now()
        )
      )
    );
$$;
revoke all on function private.can_view_full_player_history() from public, anon, authenticated;

-- Quem pode tornar um torneio Premium: devolve a origem ou nulo. No teste, consome a cota.
create or replace function private.claim_premium(p_owner uuid, p_consume_trial boolean default true)
returns text language plpgsql security definer set search_path = public, pg_temp as $$
declare v_trial uuid;
begin
  if p_owner is null then return null; end if;
  if not coalesce((select value = 'true'::jsonb from public.app_settings where key = 'organizer_billing_enabled'), false) then
    return 'free';
  end if;
  if exists (select 1 from public.user_profiles u where u.id = p_owner and u.role = 'admin') then return 'admin'; end if;
  if exists (
    select 1 from public.subscriptions s
    join public.plan_entitlements e on e.plan_id = s.plan_id and e.key = 'organizer.large_tournaments' and e.enabled
    where s.user_id = p_owner and s.status = 'active'
  ) then return 'subscription'; end if;
  if not p_consume_trial then return null; end if;
  if coalesce((select value = 'true'::jsonb from public.app_settings where key = 'trials_enabled'), false) then
    update public.subscription_trials st set premium_used = st.premium_used + 1
    where st.id = (
      select t.id from public.subscription_trials t
      join public.plan_entitlements e on e.plan_id = t.plan_id and e.key = 'organizer.large_tournaments' and e.enabled
      where t.user_id = p_owner and t.ends_at > now() and t.premium_used < t.premium_quota
      order by t.ends_at limit 1 for update of t
    )
    returning st.id into v_trial;
    if v_trial is not null then return 'trial'; end if;
  end if;
  return null;
end $$;
revoke all on function private.claim_premium(uuid, boolean) from public, anon, authenticated;

create or replace function private.tournament_premium_guard()
returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
declare v_src text;
begin
  if tg_op = 'UPDATE' and old.is_premium and not new.is_premium then
    raise exception 'PREMIUM_DOWNGRADE_NOT_ALLOWED: um torneio Premium não volta ao padrão' using errcode = 'P0001';
  end if;
  if tg_op = 'UPDATE' and old.is_premium then
    new.premium_since := old.premium_since;
    new.premium_source := old.premium_source;
    return new;
  end if;
  if new.is_premium then
    if new.mode <> 'native' then
      new.is_premium := false; new.premium_since := null; new.premium_source := null;
      return new;
    end if;
    -- Sem sessão (service role, scripts) não há conta para cobrar: marca como administrativo.
    v_src := case when auth.uid() is null then 'admin' else private.claim_premium(coalesce(new.created_by, auth.uid())) end;
    if v_src is null then
      raise exception 'PREMIUM_REQUIRED: torneio Premium exige assinatura ativa do organizador ou um teste gratuito com cota disponível'
        using errcode = 'P0001';
    end if;
    new.premium_since := coalesce(new.premium_since, now());
    new.premium_source := v_src;
  else
    new.premium_since := null; new.premium_source := null;
  end if;
  return new;
end $$;
revoke all on function private.tournament_premium_guard() from public, anon, authenticated;
drop trigger if exists trg_tournament_premium_guard on public.tournaments;
create trigger trg_tournament_premium_guard before insert or update of is_premium on public.tournaments
  for each row execute function private.tournament_premium_guard();

-- Limite de 20 participantes por torneio: Premium passa; assinante vira Premium sozinho no 21º.
create or replace function private.enforce_organizer_player_limit()
returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_owner uuid;
  v_premium boolean;
  v_owner_role public.user_role;
  v_count integer;
begin
  if not coalesce((select value = 'true'::jsonb from public.app_settings where key = 'organizer_billing_enabled'), false) then
    return new;
  end if;
  if tg_op = 'UPDATE' and new.tournament_id = old.tournament_id then return new; end if;

  -- Serializa as inclusões do mesmo torneio (aprovações, inserções em lote, service role).
  select t.created_by, t.is_premium into v_owner, v_premium from public.tournaments t
    where t.id = new.tournament_id for update;
  if not found then return new; end if;
  if v_premium then return new; end if;
  select u.role into v_owner_role from public.user_profiles u where u.id = v_owner;
  if v_owner_role = 'admin' or public.auth_user_role() = 'admin' then return new; end if;

  -- Todo o elenco, de todos os grupos, inclusive retirados. Inscrição pendente não conta.
  select count(*) into v_count from public.tournament_players tp where tp.tournament_id = new.tournament_id;
  if v_count < 20 then return new; end if;

  -- Assinatura ativa do dono: o upgrade é automático (sem consumir cota de teste).
  if private.claim_premium(v_owner, false) = 'subscription' then
    update public.tournaments set is_premium = true where id = new.tournament_id;
    return new;
  end if;
  raise exception 'ORGANIZER_SUBSCRIPTION_REQUIRED: torneios com mais de 20 jogadores precisam ser Premium. Torne o torneio Premium (assinatura do organizador ou teste gratuito) em Planos.'
    using errcode = 'P0001';
end $$;
revoke all on function private.enforce_organizer_player_limit() from public, anon, authenticated;

-- Upgrade explícito: dono ou gestor, com direito do dono. Idempotente.
create or replace function public.upgrade_tournament_to_premium(p_tournament_id uuid)
returns text language plpgsql security definer set search_path = public, pg_temp as $$
declare v_t public.tournaments%rowtype;
begin
  if auth.uid() is null or coalesce((auth.jwt()->>'is_anonymous')::boolean, false) then
    raise exception 'FORBIDDEN: entre com a sua conta';
  end if;
  select * into v_t from public.tournaments where id = p_tournament_id for update;
  if not found then raise exception 'TOURNAMENT_NOT_FOUND'; end if;
  if not public.is_tournament_manager(p_tournament_id) then raise exception 'FORBIDDEN'; end if;
  if v_t.mode <> 'native' then raise exception 'NOT_NATIVE: Premium vale apenas para torneios nativos'; end if;
  if v_t.is_premium then return v_t.premium_source; end if;
  update public.tournaments set is_premium = true where id = p_tournament_id;
  select premium_source into v_t.premium_source from public.tournaments where id = p_tournament_id;
  perform public._audit(p_tournament_id, 'upgrade_to_premium', 'tournament', p_tournament_id,
    jsonb_build_object('source', v_t.premium_source));
  return v_t.premium_source;
end $$;
revoke all on function public.upgrade_tournament_to_premium(uuid) from public, anon;
grant execute on function public.upgrade_tournament_to_premium(uuid) to authenticated, service_role;

-- Início do teste gratuito (sem cartão): um por conta e por plano.
create or replace function public.start_my_trial(p_plan_code text)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_uid uuid := auth.uid();
  v_plan public.plans%rowtype;
  v_trial public.subscription_trials%rowtype;
begin
  if v_uid is null or coalesce((auth.jwt()->>'is_anonymous')::boolean, false) then
    raise exception 'FORBIDDEN: entre com a sua conta';
  end if;
  if not coalesce((select value = 'true'::jsonb from public.app_settings where key = 'trials_enabled'), false) then
    raise exception 'TRIALS_DISABLED: o teste gratuito não está disponível';
  end if;
  if not exists (select 1 from auth.users u where u.id = v_uid and u.email_confirmed_at is not null) then
    raise exception 'EMAIL_NOT_CONFIRMED: confirme o e-mail da conta para testar';
  end if;
  select * into v_plan from public.plans where code = p_plan_code and is_public;
  if not found or v_plan.trial_days is null then
    raise exception 'TRIAL_NOT_AVAILABLE: este plano não tem teste gratuito';
  end if;
  if exists (select 1 from public.subscription_trials where user_id = v_uid and plan_id = v_plan.id) then
    raise exception 'TRIAL_ALREADY_USED: você já usou o teste gratuito deste plano';
  end if;
  if exists (select 1 from public.subscriptions where user_id = v_uid and plan_id = v_plan.id and status = 'active') then
    raise exception 'ALREADY_SUBSCRIBED: este plano já está ativo na sua conta';
  end if;
  insert into public.subscription_trials (user_id, plan_id, ends_at, premium_quota)
  values (v_uid, v_plan.id, now() + make_interval(days => v_plan.trial_days), v_plan.trial_premium_quota)
  returning * into v_trial;
  return jsonb_build_object('plan', v_plan.code, 'started_at', v_trial.started_at, 'ends_at', v_trial.ends_at,
    'premium_quota', v_trial.premium_quota, 'premium_used', v_trial.premium_used);
end $$;
revoke all on function public.start_my_trial(text) from public, anon;
grant execute on function public.start_my_trial(text) to authenticated, service_role;
