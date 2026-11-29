-- Aprovar inscrição feita por pai, professor ou clube logado na própria conta dava
-- "duplicate key value violates unique constraint idx_user_player_one_verified"
-- (2026-11-29, Festival do Sorvete: o Prof. Vilela inscreveu 4 alunos pela conta dele).
--
-- link_approved_registration_player (migration 079) vincula a conta de quem enviou a
-- inscrição ao jogador inscrito como "esta conta é este jogador" (verified). Uma conta
-- só pode ser UM jogador (idx_user_player_one_verified), então a 2ª inscrição aprovada
-- da mesma conta para outra pessoa quebrava a aprovação inteira.
--
-- Agora o vínculo só é criado quando a conta ainda não é de nenhum outro jogador. A
-- inscrição feita para outra pessoa é aprovada normalmente, sem vincular a conta a ela
-- (identidade não se infere de quem preencheu o formulário).
create or replace function public.link_approved_registration_player()
returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if new.status = 'approved' and new.user_id is not null and new.player_id is not null then
    if exists (
      select 1 from user_player_links
      where user_id = new.user_id and status = 'verified' and player_id <> new.player_id
    ) then
      return new;
    end if;
    insert into user_player_links(user_id, player_id, status, evidence_tournament_id, reviewed_by, reviewed_at)
    values(new.user_id, new.player_id, 'verified', new.tournament_id, new.approved_by, now())
    on conflict(user_id, player_id) do update set status='verified', reviewed_by=excluded.reviewed_by, reviewed_at=now();
  end if;
  return new;
end $$;
