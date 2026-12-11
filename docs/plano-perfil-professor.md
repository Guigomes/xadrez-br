# Plano — Perfil de professor

**2026-12-11:** escola deixou de ser cadastro à parte. Tudo é grupo: Escola (reúne turmas, sem aluno direto), Turma (solta ou dentro de uma escola) e Particulares; migrations `20261211150000` e `20261211150100`. As referências a `teacher_schools` abaixo são históricas.

Status (2026-12-02): **etapas 1 a 4 em produção; etapas 5 e 6 na homologa** (migrations `20261201230000_teacher_profile.sql`, `20261202090000_teacher_tournament_view.sql`, `20261202150000_teacher_batch_registration.sql` e `20261202190000_teacher_plan_launch.sql` aplicadas, testadas em transação desfeita). Falta ligar a cobrança (`teacher_billing_enabled`) junto com a publicação em produção. Decisões do dono em 2026-12-01.

Entregue: `is_teacher` + `set_i_am_teacher`; ficha de aluno (`account_players.relation='student'`, `registrant_choice='student'`, aprovação liga a ficha ao cadastro sem criar `user_player_links`); `teacher_schools`; grupos com escola e membros por ficha; limite de alunos distintos (`private.teacher_students_limit`, só com `app_settings.teacher_billing_enabled=true`, hoje `false`); plano `teacher` oculto (`is_public=false`); área em `/grupos` (escolas, grupos por escola, incluir de "Meus alunos", "Novo aluno" ou cadastro); interruptor em Minha conta; link "Área do professor" no menu; base do chatbot `docs/kb/area-do-professor.md` (falta reindexar). Alunos não aparecem em Minha área > Jogadores.

Etapa 6: plano `teacher` público (R$ 9,99/mês, teste de 30 dias); venda em `/planos` e checkout só com `teacher_billing_enabled` (`subscriptionSalesAllowed`); oferta em Minha conta e na Área do professor; declaração LGPD ao ligar a área (`set_i_am_teacher(p_on, p_accept_terms)`, `user_profiles.teacher_terms_accepted_at`; quem ligou antes confirma no topo de `/grupos`); Termos e Privacidade atualizados; lembretes do teste com texto do plano; QA em `docs/qa/assinatura-professor.md`. O teste gratuito depende também do interruptor geral `trials_enabled` (hoje `false`).

Etapa 5: `get_my_students_for_tournament(p_tournament_id)` (alunos com os dados da inscrição e a situação no torneio: `participant`, `registered`, `waitlisted`; `PLAN_REQUIRED` com a cobrança ligada e sem plano) e `ensure_student_player(p_account_player_id)` (ficha sem cadastro ganha o do mesmo CBX/FIDE ou um novo). Participante: "Inscrever alunos" na página de inscrição, `POST /api/registrations/batch` (uma inscrição por aluno com os dados do banco, comprovante por aluno, pula quem já está; recusa torneio com pagamento online). Organizador: "Dos meus alunos" na aba Inscrições, inclui direto como participante pelo mesmo caminho do "Inscrever participante".

Etapa 4: `get_my_students_in_tournament(p_tournament_id)` (alunos dos grupos e fichas de aluno da conta que jogam o torneio, com grupos, pontos, colocação no grupo de emparceiramento e última rodada publicada; `PLAN_REQUIRED` se a cobrança do Professor estiver ligada e a conta sem plano/teste) e `can_use_teacher_tournament_view()`. Tela: aba "Meus alunos" no torneio (`/torneios/[slug]/meus-alunos`, só para quem é professor) e interruptor "Só meus alunos" nas mesas da rodada e na classificação (aparece quando há aluno no recorte).

## Decisões

1. Quem se declara professor (no cadastro ou depois, em Minha conta) recebe a oferta do **plano Professor**, pago, com teste gratuito parametrizável (mesma infraestrutura do Premium: `plans.trial_days`, `subscription_trials`, lembretes).
2. **Aproveitar a tela de Grupos** (`/grupos`, hoje escondida e sem nenhum dado) como a área do professor.
3. **Aluno não é exclusivo de um professor.** O mesmo jogador pode ser aluno particular de um professor, aluno de escola de outro e continuar na conta da família.
4. **O professor só agrupa e visualiza.** Inscrição aprovada feita pelo professor **não** cria vínculo da conta dele com o jogador: sem check-in, foto ou relatório por ele. Esses direitos seguem com o jogador e a família.
5. **Gratuito: até 5 alunos** (somando os grupos). Acima disso, plano Professor.
6. **Professor e Organizador são planos separados**, cada um com preço e teste próprios; quem é os dois assina os dois.

## Conceitos

- **Aluno** = ficha da conta do professor (`account_players`, `relation='other'`), privada do professor. Liga-se ao cadastro global (`players`) pelo CBX/FIDE (`match_account_player`) ou na primeira inscrição aprovada. Outro professor pode ter a sua própria ficha da mesma pessoa: a ligação é pelo cadastro global, sem dono único.
- **Escola** = local onde o professor dá aula (nome, cidade, UF), privada dele.
- **Grupo** = turma, escola ou "Particulares". Um aluno pode estar em vários grupos.

## Modelo de dados

- `user_profiles.is_teacher boolean not null default false` e `teacher_since timestamptz`.
- `teacher_schools`: `id`, `owner_id`, `name`, `city`, `state`, `created_at`. RLS do dono.
- `player_groups` (existente, vazia): adicionar `school_id` (opcional, FK `teacher_schools`). Tipos atuais `club`, `school`, `coach` continuam; na tela do professor aparecem como Escola, Turma e Particulares.
- `player_group_members` (existente, vazia): passar a aceitar ficha. Novo `id` como chave, `account_player_id` (FK `account_players`, da própria conta) e `player_id` opcional; exatamente um dos dois preenchido; únicos parciais por grupo. Quando a ficha ganhar `player_id`, a visão usa o cadastro global pela ficha (não duplica).
- Limite: o gatilho atual `enforce_group_players_limit` (entitlement `groups.players`, 5 no gratuito) passa a contar **alunos distintos** (ficha ou jogador) somando os grupos da conta.
- Plano `teacher` em `plans` (R$ 9,99/mês, `trial_days` 30 parametrizável) com entitlements: `groups.players` sem teto, `teacher.batch_registration`, `teacher.tournament_view`.
- `tournament_registrations.registrant_choice`: novo valor `student`. A aprovação **não** cria `user_player_links` para a conta que inscreveu (decisão 4), mas cria ou confirma o `player_id` da ficha.

## Telas e fluxos

- **Declarar-se professor**: pergunta "Você é professor de xadrez?" no cartão de boas-vindas (`WhoPlaysCard`) e um interruptor em Minha conta. Marcar mostra a oferta do plano Professor e o link para a área.
- **Área do professor** (`/grupos`, com link no menu para quem é professor):
  - Escolas: cadastrar, editar, arquivar.
  - Grupos: por escola, turma ou "Particulares"; adicionar alunos já cadastrados, criar ficha nova (nome, ano de nascimento, sexo, cidade/UF, CBX/FIDE opcionais) ou buscar no cadastro global.
  - Visão geral por grupo (já existe na tela): ranking interno, atividade recente, partidas com lances para revisar, anotações privadas por aluno.
- **Inscrever alunos como participante** (página de inscrição do torneio): "Inscrever alunos", escolhe um grupo inteiro ou marca nomes. Cria uma inscrição por aluno, com as mesmas regras do torneio (vagas, fila, taxa, comprovante, CBX obrigatório). Aluno já inscrito ou já participante é pulado e listado. API `POST /api/registrations/batch`, mesma validação da inscrição individual.
- **Inscrever alunos como organizador** (aba Inscrições, "Inscrever participante"): opção "Dos meus alunos" com seleção em lote; cria os participantes direto, com grupo de emparceiramento e categoria derivados como hoje. Ficha sem cadastro global ganha o cadastro nesse momento.
- **Visão por torneio**:
  - "Meus alunos neste torneio": mesa e adversário da rodada atual, resultados, pontos e colocação, separados por grupo.
  - Filtro "Só meus alunos" nas mesas e na classificação do torneio (para professor logado com alunos).
  - Funciona em nativos e importados: a ligação é pelo cadastro global do jogador.

## Cobrança

- Gratuito: até 5 alunos, com a visão geral.
- Plano Professor: alunos sem limite, inscrição em lote e visão por torneio. Teste gratuito pelo mesmo mecanismo do Premium (cota não se aplica).
- O plano Organizador não inclui o Professor e vice-versa.

## Privacidade (LGPD)

- O professor cadastra dados de alunos, muitas vezes menores. Termos: o professor declara ter autorização dos responsáveis e usa os dados só para organizar suas turmas.
- Fichas, escolas, grupos e anotações são privados da conta do professor (RLS do dono). Outro professor não vê nada disso.
- O professor não ganha acesso a dado que já não seja visível para qualquer conta logada (perfil e resultados públicos); nada da ficha da família aparece para ele.

## Testes

- SQL em transação desfeita: aluno em dois grupos, mesmo jogador em dois professores, limite de 5 alunos distintos, membro por ficha e por jogador, RLS entre professores.
- Vitest: inscrição em lote (pula duplicados, respeita vagas e fila), aprovação de `student` sem vínculo da conta, filtro "Só meus alunos".
- Roteiro em `docs/qa/` com conta de teste.

## Ordem de entrega

1. Migration: `is_teacher`, `teacher_schools`, grupos com ficha, limite por aluno distinto, plano `teacher` (sem preço, desligado).
2. Área do professor em `/grupos`: escolas, grupos, alunos por ficha, link no menu.
3. Declarar-se professor (boas-vindas e Minha conta) e oferta do plano.
4. Visão por torneio e filtro "Só meus alunos".
5. Inscrição em lote como participante (`student`) e como organizador.
6. Preço, teste gratuito e textos (termos, base do chatbot, QA).

## Confirmado em 2026-12-01

- Plano Professor: **R$ 9,99 por mês**. Dias de teste não definidos: começa com 30 (parametrizável no painel do Dev, como os outros planos).
- Torneio com comprovante de pagamento: na inscrição em lote, **um comprovante por aluno** (cada inscrição segue o fluxo individual).
- Nomes na tela: "Escola", "Turma" e "Particulares" aprovados.
- Quem já tem conta declara-se professor pelo interruptor em Minha conta (o cartão de boas-vindas aparece só para conta nova).
