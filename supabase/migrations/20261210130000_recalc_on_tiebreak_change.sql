-- Mudar a ordem de desempate (do grupo ou do torneio) reordena a classificação na
-- hora. Antes, a nova ordem só valia no próximo resultado lançado.

create or replace function private.recalc_standings_after_tiebreak_change()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_tournament_id uuid;
begin
  -- new.tournament_id não existe na linha de tournaments: lê o campo pelo jsonb.
  v_tournament_id := case when tg_table_name = 'tournaments' then new.id
                          else (to_jsonb(new) ->> 'tournament_id')::uuid end;
  if exists (select 1 from public.standings s where s.tournament_id = v_tournament_id) then
    perform public.recalculate_standings(v_tournament_id);
  end if;
  return null;
end $$;

drop trigger if exists trg_pairing_group_tiebreak_recalc on public.pairing_groups;
create trigger trg_pairing_group_tiebreak_recalc
  after update of tiebreak_order on public.pairing_groups
  for each row when (old.tiebreak_order is distinct from new.tiebreak_order)
  execute function private.recalc_standings_after_tiebreak_change();

drop trigger if exists trg_tournament_tiebreak_recalc on public.tournaments;
create trigger trg_tournament_tiebreak_recalc
  after update of tiebreak_order on public.tournaments
  for each row when (old.tiebreak_order is distinct from new.tiebreak_order and new.mode <> 'imported')
  execute function private.recalc_standings_after_tiebreak_change();
