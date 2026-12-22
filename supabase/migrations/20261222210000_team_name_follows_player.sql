-- O nome automático da dupla ("Primeiro e Primeiro", montado em
-- components/teams/teams-manager.tsx) acompanha a edição do nome do enxadrista.
-- Fica no banco porque o cadastro do jogador é global e editado por mais de um
-- caminho. Nome escolhido à mão (diferente do automático anterior) não muda.
create or replace function public.sync_team_name_from_player()
returns trigger language plpgsql security definer
set search_path = public, pg_temp as $$
declare
  v_old_first text := split_part(btrim(old.full_name), ' ', 1);
  v_new_first text := split_part(btrim(new.full_name), ' ', 1);
  v_team record;
begin
  if v_old_first = '' or v_new_first = '' or v_old_first = v_new_first then return null; end if;

  for v_team in
    select tt.id, tt.name, m.member_order,
           split_part(btrim(op.full_name), ' ', 1) as partner_first
    from public.tournament_players tp
    join public.tournament_team_members m on m.tournament_player_id = tp.id
    join public.tournament_teams tt on tt.id = m.team_id
    join public.tournament_team_members om on om.team_id = tt.id and om.member_order <> m.member_order
    join public.tournament_players otp on otp.id = om.tournament_player_id
    join public.players op on op.id = otp.player_id
    where tp.player_id = new.id
  loop
    if lower(btrim(v_team.name)) = lower(case when v_team.member_order = 1
         then v_old_first || ' e ' || v_team.partner_first
         else v_team.partner_first || ' e ' || v_old_first end) then
      begin
        update public.tournament_teams
        set name = case when v_team.member_order = 1
              then v_new_first || ' e ' || v_team.partner_first
              else v_team.partner_first || ' e ' || v_new_first end
        where id = v_team.id;
      exception when unique_violation or check_violation then
        -- Outra dupla do torneio já usa o nome (ou ele passa de 80 letras):
        -- a edição do enxadrista vale e a dupla mantém o nome atual.
        null;
      end;
    end if;
  end loop;
  return null;
end $$;

revoke all on function public.sync_team_name_from_player() from public, anon, authenticated;

drop trigger if exists players_sync_team_name on public.players;
create trigger players_sync_team_name
  after update of full_name on public.players
  for each row when (old.full_name is distinct from new.full_name)
  execute function public.sync_team_name_from_player();
