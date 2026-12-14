-- NULL mantém a navegação antiga. Um array vazio é uma escolha explícita.
alter table public.user_profiles
  add column if not exists account_interests text[]
  constraint user_profiles_account_interests_check check (
    account_interests <@ array['organizer', 'player', 'arbiter', 'teacher']::text[]
    and array_position(account_interests, null) is null
    and cardinality(account_interests) <= 4
  );

-- A policy profiles_update_own já limita a escrita à própria conta.
grant update (account_interests) on public.user_profiles to authenticated;
