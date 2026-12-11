-- Criação simplificada do torneio (pedido de 2026-12-11): cidade, UF e organizador
-- passam a ser opcionais e a data de início pode ficar "a definir".
--
-- Data a definir: start_date continua obrigatória (12 funções e boa parte das telas
-- dependem dela) e guarda a data de criação como provisória; start_date_pending = true
-- diz que ela não vale. As telas não mostram a data; as transições automáticas por data
-- ignoram o torneio; "Iniciar torneio" (status -> ongoing) grava a data do dia.

alter table public.tournaments
  add column if not exists start_date_pending boolean not null default false;

alter table public.tournaments alter column city drop not null;
alter table public.tournaments alter column state drop not null;
alter table public.tournaments alter column organizer_name drop not null;

-- Fim das inscrições só se compara com uma data de início que vale.
alter table public.tournaments drop constraint if exists tournaments_registration_before_start_chk;
alter table public.tournaments add constraint tournaments_registration_before_start_chk
  check (registration_end_date is null or start_date_pending or registration_end_date <= start_date);

-- Ao iniciar o torneio sem data, a data de início vira o dia de hoje (fuso de Brasília).
create or replace function private.fill_pending_start_date()
returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if new.start_date_pending and new.status in ('ongoing', 'finished')
     and old.status is distinct from new.status then
    new.start_date := public.today_brt();
    new.start_date_pending := false;
    if new.end_date is not null and new.end_date < new.start_date then
      new.end_date := null;
    end if;
    if new.registration_end_date is not null and new.registration_end_date > new.start_date then
      new.registration_end_date := new.start_date;
    end if;
    if new.registration_start_date is not null and new.registration_start_date > new.start_date then
      new.registration_start_date := new.start_date;
    end if;
  end if;
  return new;
end $$;
drop trigger if exists trg_tournament_fill_pending_start on public.tournaments;
create trigger trg_tournament_fill_pending_start before update of status on public.tournaments
  for each row execute function private.fill_pending_start_date();

-- Transições por data ignoram torneio com data a definir (start_date nula para next_status_by_date).
CREATE OR REPLACE FUNCTION public.refresh_tournament_statuses(p_tournament_id uuid DEFAULT NULL::uuid)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  v_row record;
  v_gid uuid;
  v_count integer := 0;
begin
  for v_row in
    with updated as (
      update public.tournaments t
         set status = public.next_status_by_date(t.status, case when t.start_date_pending then null else t.start_date end, t.registration_end_date,
                                                 t.registration_closes_by_date, t.start_time, t.created_at)
       where (p_tournament_id is null or t.id = p_tournament_id)
         and public.next_status_by_date(t.status, case when t.start_date_pending then null else t.start_date end, t.registration_end_date,
                                        t.registration_closes_by_date, t.start_time, t.created_at) <> t.status
      returning t.id, t.status, t.mode
    )
    select * from updated
  loop
    v_count := v_count + 1;
    -- Nativo que entra em andamento ganha o ranking inicial (antes feito na leitura).
    if v_row.status = 'ongoing' and v_row.mode = 'native' then
      for v_gid in select g.id from public.pairing_groups g where g.tournament_id = v_row.id loop
        if not exists (select 1 from public.rounds r where r.pairing_group_id = v_gid and r.status <> 'draft') then
          perform public._generate_initial_ranking(v_gid);
        end if;
      end loop;
    end if;
  end loop;
  return v_count;
end;
$function$;

CREATE OR REPLACE FUNCTION public.tournament_display_status(t tournaments)
 RETURNS tournament_status
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  v_status public.tournament_status := public.next_status_by_date(
    t.status, case when t.start_date_pending then null else t.start_date end, t.registration_end_date, t.registration_closes_by_date, t.start_time, t.created_at);
  v_last_round integer;
begin
  if t.mode = 'imported' and v_status = 'ongoing' then
    select max(r.round_number) into v_last_round
      from public.rounds r
     where r.tournament_id = t.id and r.status <> 'draft';
    if v_last_round is not null
       and not exists (select 1 from public.pairings p where p.tournament_id = t.id and p.result = '*')
       and (v_last_round >= t.rounds_count or t.end_date < public.today_brt()) then
      return 'finished';
    end if;
  end if;
  return v_status;
end;
$function$;
