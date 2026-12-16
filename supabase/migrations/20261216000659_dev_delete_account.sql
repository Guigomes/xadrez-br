-- A RPC pública mantém os privilégios do chamador. A implementação com acesso a
-- Auth fica em schema não exposto e revalida a sessão e a função de Dev no banco.
create schema if not exists private_account_admin;
revoke all on schema private_account_admin from public, anon, authenticated;
grant usage on schema private_account_admin to authenticated;

create or replace function private_account_admin.delete_account(
  p_email text,
  p_target_id uuid,
  p_confirmation text
)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, pg_temp
as $$
declare
  v_actor uuid := auth.uid();
  v_email text := lower(btrim(coalesce(p_email, '')));
  v_matches uuid[];
  v_id uuid;
  v_name text;
  v_role text;
  v_blockers text[] := array[]::text[];
  v_preview jsonb;
begin
  if v_actor is null or not exists (
    select 1 from auth.sessions s
      where s.user_id = v_actor and s.id::text = (auth.jwt() ->> 'session_id')
  ) or not exists (select 1 from public.user_profiles p where p.id = v_actor and p.role = 'admin') then
    raise exception using errcode = '42501', message = 'DEV_ONLY';
  end if;

  if length(v_email) > 254 or v_email !~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$' then
    return jsonb_build_object('status', 'invalid_email');
  end if;
  if (p_target_id is not null or p_confirmation is not null)
     and (p_target_id is null or lower(btrim(coalesce(p_confirmation, ''))) <> v_email) then
    return jsonb_build_object('status', 'confirmation_required');
  end if;

  select array_agg(m.id) into v_matches
  from (select u.id from auth.users u where lower(u.email) = v_email and u.deleted_at is null limit 2) m;
  if coalesce(cardinality(v_matches), 0) = 0 then
    return jsonb_build_object('status', 'not_found');
  elsif cardinality(v_matches) > 1 then
    return jsonb_build_object('status', 'ambiguous');
  end if;
  v_id := v_matches[1];

  if p_target_id is not null then
    if p_target_id <> v_id then return jsonb_build_object('status', 'stale'); end if;
    -- A conta pode ter mudado desde a busca. Trave a identidade e o perfil antes
    -- de ler os vínculos de novo; criadores, pagamentos e sessões novos usam FKs.
    perform 1 from auth.users u where u.id = v_id and lower(u.email) = v_email and u.deleted_at is null for update;
    if not found then return jsonb_build_object('status', 'stale'); end if;
    select p.full_name, p.role::text into v_name, v_role from public.user_profiles p where p.id = v_id for update;
  else
    select p.full_name, p.role::text into v_name, v_role from public.user_profiles p where p.id = v_id;
  end if;

  if v_id = v_actor or v_role = 'admin' then
    v_blockers := array_append(v_blockers, 'protected_account');
  end if;
  if exists (select 1 from public.tournaments t where t.created_by = v_id)
     or exists (select 1 from public.tournament_series s where s.created_by = v_id)
     or exists (select 1 from public.lite_tournaments l where l.owner_id = v_id) then
    v_blockers := array_append(v_blockers, 'tournaments');
  end if;
  if exists (
    select 1 from public.tournament_registrations r
    where r.user_id = v_id or lower(r.email) = v_email
       or r.account_player_id in (select ap.id from public.account_players ap where ap.user_id = v_id)
  ) then
    v_blockers := array_append(v_blockers, 'registrations');
  end if;
  if exists (select 1 from public.subscriptions s where s.user_id = v_id)
     or exists (select 1 from public.tournament_payouts t where t.created_by = v_id)
     or exists (select 1 from public.report_orders r where r.user_id = v_id
        and (r.asaas_payment_id is not null or r.payment_status in ('paid', 'refunded'))) then
    v_blockers := array_append(v_blockers, 'financial');
  end if;
  if exists (select 1 from public.players p where p.created_by = v_id)
     or exists (select 1 from public.requested_byes b where b.created_by = v_id)
     or exists (select 1 from public.lite_result_submissions l where l.arbiter_user_id = v_id or lower(l.arbiter_email) = v_email)
     or exists (select 1 from public.lite_tournament_arbiters l where lower(l.email) = v_email) then
    v_blockers := array_append(v_blockers, 'shared_records');
  end if;
  if exists (select 1 from storage.objects o where o.owner_id = v_id::text or o.owner = v_id)
     or exists (select 1 from public.player_photo_permissions p where p.updated_by = v_id)
     or exists (select 1 from public.report_orders r where r.user_id = v_id and r.delivery_path is not null) then
    v_blockers := array_append(v_blockers, 'files');
  end if;

  if p_target_id is null or cardinality(v_blockers) > 0 then
    v_preview := jsonb_build_object(
      'status', case when cardinality(v_blockers) > 0 then 'blocked' else 'ready' end,
      'id', v_id, 'email', v_email, 'name', v_name, 'blockers', v_blockers,
      'counts', jsonb_build_object(
        'players', (select count(*) from public.account_players ap where ap.user_id = v_id),
        'groups', (select count(*) from public.player_groups g where g.owner_id = v_id),
        'conversations', (select count(*) from public.chat_sessions c where c.user_id = v_id),
        'notifications', (select count(*) from public.push_subscriptions p where p.user_id = v_id)
          + (select count(*) from public.app_push_tokens p where p.user_id = v_id)
          + (select count(*) from public.admin_fcm_tokens p where p.user_id = v_id)
      )
    );
    return v_preview;
  end if;

  -- Não confunda a inscrição de alertas públicos do navegador com a da conta.
  update public.push_subscriptions set user_id = null where user_id = v_id and tournament_id is not null;
  delete from public.app_push_tokens where user_id = v_id;
  delete from public.site_access_events where user_id = v_id;
  delete from public.promo_clicks where user_id = v_id;
  delete from public.error_logs where user_id = v_id;
  delete from public.unanswered_questions q where q.user_id = v_id
    or q.session_id in (select c.id from public.chat_sessions c where c.user_id = v_id);

  -- Respeite os registros compartilhados; remova só a atribuição administrativa.
  update public.audit_log set actor = null where actor = v_id;
  update public.board_arbiters set assigned_by = null where assigned_by = v_id;
  update public.tournament_staff set invited_by = null where invited_by = v_id;

  -- Hard delete de Auth: a cascata remove identidade, sessões, perfil e os
  -- dados privados da conta. Os triggers financeiros continuam valendo. Qualquer
  -- erro reverte toda a operação; não se apaga objeto do Storage via SQL.
  delete from auth.users u where u.id = v_id and lower(u.email) = v_email;
  if not found then raise exception using errcode = 'P0001', message = 'ACCOUNT_CHANGED'; end if;
  raise log 'Gambito: hard delete de conta executado por Dev %', v_actor;
  return jsonb_build_object('status', 'deleted');
end;
$$;

revoke all on function private_account_admin.delete_account(text, uuid, text) from public, anon, authenticated;
grant execute on function private_account_admin.delete_account(text, uuid, text) to authenticated;

create or replace function public.dev_delete_account(
  p_email text,
  p_target_id uuid default null,
  p_confirmation text default null
)
returns jsonb
language sql
security invoker
set search_path = pg_catalog, pg_temp
as $$
  select private_account_admin.delete_account(p_email, p_target_id, p_confirmation);
$$;

revoke all on function public.dev_delete_account(text, uuid, text) from public, anon, authenticated;
grant execute on function public.dev_delete_account(text, uuid, text) to authenticated;
