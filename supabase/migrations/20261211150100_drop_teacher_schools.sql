-- Segunda parte de 20261211150000_groups_school_hierarchy.sql: com o código novo em produção
-- (escola = grupo do tipo Escola), o cadastro de escolas à parte sai.
drop policy if exists player_groups_own on public.player_groups;
create policy player_groups_own on public.player_groups for all
  using (owner_id = auth.uid())
  with check (owner_id = auth.uid());
alter table public.player_groups drop column if exists school_id;
drop table if exists public.teacher_schools;
