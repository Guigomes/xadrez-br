-- Configuração do Painel para TV, escolhida pelo organizador na tela "Configurar painel".
-- JSON com display ('alternate' | 'round' | 'standings'), groups ('rotate' ou id do grupo),
-- screenSeconds, rowsPerMinute e edgePauseSeconds. Nulo = valores padrão do site
-- (lib/tournament/tv-settings.ts, que também valida e limita os números ao ler).
-- A TV lê com o cliente anônimo (mesma leitura pública do torneio) e a gravação segue a
-- política de update do torneio (is_tournament_organizer).
alter table public.tournaments add column if not exists tv_settings jsonb;

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'tournaments_tv_settings_object') then
    alter table public.tournaments
      add constraint tournaments_tv_settings_object check (tv_settings is null or jsonb_typeof(tv_settings) = 'object');
  end if;
end $$;

comment on column public.tournaments.tv_settings is
  'Configuração do Painel para TV (modo, grupos, tempos). Nulo = padrão. Ver lib/tournament/tv-settings.ts.';
