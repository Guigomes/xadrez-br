-- Enxadrista incluído direto pelo organizador ("+ Inscrever participante", "Dos meus alunos",
-- aba Participantes) também aparece na aba Inscrições, como inscrição já aprovada.
--
-- record_direct_registration(tp, ficha) grava a inscrição aprovada ligada ao participante, com os
-- dados do cadastro do enxadrista. Os gatilhos de inserção de tournament_registrations (vaga,
-- ID CBX, comprovante, pagamento online, dono da inscrição e da ficha) valem para quem se inscreve
-- pelo link; para esta gravação eles saem pela marca da transação app.direct_registration, que só
-- esta função liga (o cliente não tem como definir essa configuração).
--
-- Definições atuais dos gatilhos, só com a checagem da marca no início. Grants preservados
-- (create or replace mantém o dono e as permissões).

-- allocate_registration_capacity (owner postgres, acl =X/postgres,postgres=X/postgres,anon=X/postgres,authenticated=X/postgres,service_role=X/postgres)
CREATE OR REPLACE FUNCTION public.allocate_registration_capacity()
 RETURNS trigger
 LANGUAGE plpgsql
AS $function$
declare
  v_t tournaments%rowtype;
  v_reserved integer;
begin
  -- Inscrição gravada por record_direct_registration (organizador incluiu o enxadrista direto):
  -- já aprovada, sem vaga, comprovante, pagamento ou dono a conferir.
  if current_setting('app.direct_registration', true) = 'on' then return new; end if;
  select * into v_t from tournaments where id = new.tournament_id for update;
  if v_t.max_participants is null then
    new.is_waitlisted := false;
    new.waitlisted_at := null;
    return new;
  end if;

  select
    (select count(*) from tournament_players tp where tp.tournament_id = new.tournament_id and tp.status = 'active')
    +
    (select count(*) from tournament_registrations r where r.tournament_id = new.tournament_id
      and r.status = 'pending' and not r.is_waitlisted)
  into v_reserved;

  if v_reserved >= v_t.max_participants then
    if not v_t.waitlist_enabled then
      raise exception 'TOURNAMENT_FULL: limite de participantes atingido' using errcode = 'P0001';
    end if;
    new.is_waitlisted := true;
    new.waitlisted_at := now();
  else
    new.is_waitlisted := false;
    new.waitlisted_at := null;
  end if;
  return new;
end $function$;

-- check_registration_account_player (owner postgres, acl =X/postgres,postgres=X/postgres,anon=X/postgres,authenticated=X/postgres,service_role=X/postgres)
CREATE OR REPLACE FUNCTION public.check_registration_account_player()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare v_relation text;
begin
  -- Inscrição gravada por record_direct_registration (organizador incluiu o enxadrista direto):
  -- já aprovada, sem vaga, comprovante, pagamento ou dono a conferir.
  if current_setting('app.direct_registration', true) = 'on' then return new; end if;
  if new.account_player_id is null then return new; end if;
  select relation into v_relation from account_players
   where id = new.account_player_id and user_id = new.user_id;
  if not found then
    raise exception 'ACCOUNT_PLAYER_NOT_OWNED';
  end if;
  new.registrant_choice := case when v_relation = 'student' then 'student' else 'account_player' end;
  return new;
end $function$;

-- enforce_cbx_id_required (owner postgres, acl =X/postgres,postgres=X/postgres,anon=X/postgres,authenticated=X/postgres,service_role=X/postgres)
CREATE OR REPLACE FUNCTION public.enforce_cbx_id_required()
 RETURNS trigger
 LANGUAGE plpgsql
AS $function$
begin
  -- Inscrição gravada por record_direct_registration (organizador incluiu o enxadrista direto):
  -- já aprovada, sem vaga, comprovante, pagamento ou dono a conferir.
  if current_setting('app.direct_registration', true) = 'on' then return new; end if;
  if (new.cbx_id is null or btrim(new.cbx_id) = '') and exists (
    select 1 from tournaments t
    where t.id = new.tournament_id and t.require_cbx_id = true
  ) then
    raise exception 'CBX_ID_REQUIRED: este torneio exige ID CBX na inscrição'
      using errcode = '23514';
  end if;
  return new;
end $function$;

-- enforce_payment_receipt_required (owner postgres, acl =X/postgres,postgres=X/postgres,anon=X/postgres,authenticated=X/postgres,service_role=X/postgres)
CREATE OR REPLACE FUNCTION public.enforce_payment_receipt_required()
 RETURNS trigger
 LANGUAGE plpgsql
AS $function$
begin
  -- Inscrição gravada por record_direct_registration (organizador incluiu o enxadrista direto):
  -- já aprovada, sem vaga, comprovante, pagamento ou dono a conferir.
  if current_setting('app.direct_registration', true) = 'on' then return new; end if;
  if new.payment_receipt_path is null and exists (
    select 1 from tournaments t
    where t.id = new.tournament_id
      and t.require_payment_receipt = true
      and t.is_free = false
  ) then
    raise exception 'PAYMENT_RECEIPT_REQUIRED: este torneio exige comprovante de pagamento na inscrição'
      using errcode = '23514';
  end if;
  return new;
end $function$;

-- enforce_registration_payment_status (owner postgres, acl =X/postgres,postgres=X/postgres,anon=X/postgres,authenticated=X/postgres,service_role=X/postgres)
CREATE OR REPLACE FUNCTION public.enforce_registration_payment_status()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare v_t tournaments%rowtype;
begin
  -- Inscrição gravada por record_direct_registration (organizador incluiu o enxadrista direto):
  -- já aprovada, sem vaga, comprovante, pagamento ou dono a conferir.
  if current_setting('app.direct_registration', true) = 'on' then return new; end if;
  select * into v_t from tournaments where id = new.tournament_id;
  new.asaas_customer_id := null;
  new.asaas_payment_id := null;
  new.asaas_invoice_url := null;
  if new.is_waitlisted then
    new.payment_status := 'not_required';
  elsif v_t.accept_online_payment and not v_t.is_free and public.registration_payment_enabled() then
    if v_t.registration_fee_cents is null or v_t.registration_fee_cents <= 0 then
      raise exception 'REGISTRATION_FEE_NOT_SET' using errcode = '23514';
    end if;
    if nullif(trim(new.cpf_cnpj), '') is null then raise exception 'CPF_CNPJ_REQUIRED' using errcode = '23514'; end if;
    if nullif(trim(new.email), '') is null then raise exception 'EMAIL_REQUIRED' using errcode = '23514'; end if;
    new.payment_status := 'pending';
  else
    new.payment_status := 'not_required';
  end if;
  return new;
end $function$;

-- set_registration_user (owner postgres, acl =X/postgres,postgres=X/postgres,anon=X/postgres,authenticated=X/postgres,service_role=X/postgres)
CREATE OR REPLACE FUNCTION public.set_registration_user()
 RETURNS trigger
 LANGUAGE plpgsql
AS $function$
begin
  -- Inscrição gravada por record_direct_registration (organizador incluiu o enxadrista direto):
  -- já aprovada, sem vaga, comprovante, pagamento ou dono a conferir.
  if current_setting('app.direct_registration', true) = 'on' then return new; end if;
  new.user_id := auth.uid();
  return new;
end $function$;

create or replace function public.record_direct_registration(p_tournament_player_id uuid, p_account_player_id uuid default null)
 returns uuid
 language plpgsql
 security definer
 set search_path to 'public', 'pg_temp'
as $function$
declare
  v_tp tournament_players%rowtype;
  v_p players%rowtype;
  v_relation text;
  v_id uuid;
begin
  select * into v_tp from tournament_players where id = p_tournament_player_id;
  if not found then raise exception 'PLAYER_NOT_FOUND'; end if;
  if not is_tournament_manager(v_tp.tournament_id) then raise exception 'FORBIDDEN'; end if;

  select id into v_id from tournament_registrations where tournament_player_id = v_tp.id limit 1;
  if v_id is not null then return v_id; end if;

  -- Ficha (aluno ou enxadrista da conta) só vale se for de quem está incluindo.
  if p_account_player_id is not null then
    select relation into v_relation from account_players where id = p_account_player_id and user_id = auth.uid();
    if not found then p_account_player_id := null; end if;
  end if;

  select * into v_p from players where id = v_tp.player_id;

  perform set_config('app.direct_registration', 'on', true);
  insert into tournament_registrations (
    tournament_id, pairing_group_id, category_id, full_name, birth_year, sex, city, state, federation,
    fide_id, cbx_id, rating_std, club_or_school, status, player_id, tournament_player_id,
    approved_by, approved_at, payment_status, is_waitlisted, user_id, account_player_id, registrant_choice
  ) values (
    v_tp.tournament_id, v_tp.pairing_group_id, v_tp.category_id, v_p.full_name, v_p.birth_year, v_p.sex,
    v_p.city, v_p.state, coalesce(v_p.federation, 'BRA'), v_p.fide_id, v_p.cbx_id, v_p.rating_std,
    v_p.club_or_school, 'approved', v_p.id, v_tp.id, auth.uid(), now(), 'not_required', false,
    case when p_account_player_id is not null then auth.uid() end, p_account_player_id,
    case when p_account_player_id is null then null when v_relation = 'student' then 'student' else 'account_player' end
  ) returning id into v_id;
  perform set_config('app.direct_registration', 'off', true);

  return v_id;
end $function$;

revoke all on function public.record_direct_registration(uuid, uuid) from public, anon;
grant execute on function public.record_direct_registration(uuid, uuid) to authenticated;

-- Participantes já incluídos direto em torneios que ainda não começaram ganham a inscrição aprovada.
do $$
declare r record;
begin
  perform set_config('app.direct_registration', 'on', true);
  for r in
    select tp.id as tp_id, tp.tournament_id, tp.pairing_group_id, tp.category_id, t.created_by,
           p.id as player_id, p.full_name, p.birth_year, p.sex, p.city, p.state, p.federation,
           p.fide_id, p.cbx_id, p.rating_std, p.club_or_school
    from tournament_players tp
    join tournaments t on t.id = tp.tournament_id
    join players p on p.id = tp.player_id
    where t.mode = 'native'
      and t.status in ('draft', 'published', 'registration', 'registration_closed')
      and not exists (select 1 from tournament_registrations x where x.tournament_player_id = tp.id)
  loop
    insert into tournament_registrations (
      tournament_id, pairing_group_id, category_id, full_name, birth_year, sex, city, state, federation,
      fide_id, cbx_id, rating_std, club_or_school, status, player_id, tournament_player_id,
      approved_by, approved_at, payment_status, is_waitlisted
    ) values (
      r.tournament_id, r.pairing_group_id, r.category_id, r.full_name, r.birth_year, r.sex, r.city, r.state,
      coalesce(r.federation, 'BRA'), r.fide_id, r.cbx_id, r.rating_std, r.club_or_school, 'approved',
      r.player_id, r.tp_id, r.created_by, now(), 'not_required', false
    );
  end loop;
  perform set_config('app.direct_registration', 'off', true);
end $$;
