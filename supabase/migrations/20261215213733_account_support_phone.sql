-- Contato informado voluntariamente para suporte; não reutilizar o telefone das inscrições.
alter table public.user_profiles
  add column if not exists support_phone text
  constraint user_profiles_support_phone_check check (support_phone ~ '^[+][1-9][0-9]{7,14}$');

-- A leitura segue profiles_select_own (própria conta ou Dev) e a escrita, profiles_update_own.
grant update (support_phone) on public.user_profiles to authenticated;
