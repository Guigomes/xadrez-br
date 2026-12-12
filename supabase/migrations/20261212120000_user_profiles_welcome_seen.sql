-- Popup de boas-vindas no primeiro login (components/onboarding/welcome-modal.tsx).
-- welcome_seen_at nulo = a conta ainda não viu o popup. Contas que já existiam
-- quando esta migration roda são marcadas como vistas para não receberem o popup.
alter table public.user_profiles
  add column if not exists welcome_seen_at timestamptz;

update public.user_profiles
   set welcome_seen_at = coalesce(created_at, now())
 where welcome_seen_at is null;

-- A própria conta marca que viu (policy profiles_update_own já restringe à linha dela).
grant update (welcome_seen_at) on public.user_profiles to authenticated;
