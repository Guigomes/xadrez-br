-- Perfil de professor, etapa 6 (docs/plano-perfil-professor.md): lançamento do plano Professor.
-- * Plano 'teacher' público (R$ 9,99/mês, teste de 30 dias). A venda só abre com
--   app_settings.teacher_billing_enabled = true (lido pelo site em subscriptionSalesAllowed).
--   Este arquivo NÃO liga a cobrança: ligar é decisão do dono, junto com a publicação em produção.
-- * Aceite dos termos do professor (LGPD): ao ligar a área, o professor declara ter autorização
--   dos responsáveis pelos alunos. Guardado em user_profiles.teacher_terms_accepted_at.
--   O banco não exige o aceite (telas antigas chamam set_i_am_teacher só com p_on); a tela exige.
--
-- Idempotente. Rollback não destrutivo: update plans set is_public = false where code = 'teacher'.

update public.plans
   set is_public = true,
       price_cents = 999,
       billing_interval = 'month',
       trial_days = coalesce(trial_days, 30),
       updated_at = now()
 where code = 'teacher';

alter table public.user_profiles
  add column if not exists teacher_terms_accepted_at timestamptz;

drop function if exists public.set_i_am_teacher(boolean);

create or replace function public.set_i_am_teacher(p_on boolean, p_accept_terms boolean default false)
returns void language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if auth.uid() is null or coalesce((auth.jwt()->>'is_anonymous')::boolean, false) then
    raise exception 'NOT_AUTHENTICATED' using errcode = '42501';
  end if;
  update public.user_profiles
     set is_teacher = p_on,
         teacher_since = case when p_on then coalesce(teacher_since, now()) else teacher_since end,
         teacher_terms_accepted_at = case when p_on and p_accept_terms then now() else teacher_terms_accepted_at end
   where id = auth.uid();
end $$;

revoke all on function public.set_i_am_teacher(boolean, boolean) from public, anon;
grant execute on function public.set_i_am_teacher(boolean, boolean) to authenticated;
