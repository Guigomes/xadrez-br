# Plano — Torneio Premium e teste gratuito de 30 dias

Status (2026-12-01): **implementado no código, migration ainda NÃO aplicada**, teste desligado (`trials_enabled=false`).
Decisões do dono em 2026-12-01; cota padrão = 1 torneio Premium; provedor de e-mail = Resend.

Entregue: migration `20261201200000_premium_tournaments_and_trials.sql` (validada em transação desfeita, 24 cenários), RPCs
`upgrade_tournament_to_premium` e `start_my_trial`, opção Premium na criação, upgrade na aba Inscrições/Participantes, selo Premium,
botão "Testar grátis" em /planos, painel do Dev (`/admin/dev/testes-gratuitos`), lembretes (`/api/internal/trial-reminders` +
chamada no worker cron-import), e-mail pelo Resend e descadastro (`/api/email/unsubscribe`), conversão no webhook do Asaas,
textos (termos, base do chatbot).

Falta para ligar: aplicar a migration, `RESEND_API_KEY` (e `EMAIL_FROM` opcional) na Vercel, publicar o worker, reindexar a base
do chatbot, teste em sandbox e então `trials_enabled=true` (primeiro na homologa). O script PGlite
`scripts/test-organizer-subscription.mjs` ainda descreve a regra antiga (assinatura do dono no gatilho) e precisa ser atualizado.

## Decisões

1. **Modelo B**: o teste não pede cartão. É controlado pelo Gambito; depois dele vale a cobrança normal (checkout Asaas existente).
2. **Quais planos têm teste é parametrizável** (por plano, pelo Dev), não fixo no código.
3. **Premium é uma propriedade do torneio.** É definida na criação. Depois pode haver *upgrade* (padrão para Premium), nunca *downgrade*.
4. **Torneio Premium criado no teste continua Premium para sempre**, mas o teste dá uma **cota** de torneios Premium (parametrizável, padrão 1) dentro dos 30 dias.
5. **Quem paga o Premium é a assinatura do Organizador.** Com assinatura ativa a conta cria ou faz upgrade sem limite. Se a assinatura cair, os torneios já Premium continuam; novos não.
6. **Torneios existentes com mais de 20 participantes, e os de contas Dev, entram como Premium por herança**, sem custo, para nada quebrar.
7. **Lembretes por e-mail e por push.**

## Modelo de dados

- `tournaments.is_premium boolean not null default false`, `premium_since timestamptz`, `premium_source text` (`subscription`, `trial`, `grandfathered`, `admin`).
- **Sem downgrade no banco**: gatilho recusa `is_premium true -> false` (também para service role). Só uma RPC explícita do Dev, auditada, poderia reverter um caso excepcional.
- `plans.trial_days int null` (nulo = plano sem teste) e `plans.trial_premium_quota int` (cota de torneios Premium no teste).
- `subscription_trials`: `user_id`, `plan_id`, `started_at`, `ends_at`, `premium_used int`, `converted_at`, `canceled_at`. Único por (`user_id`, `plan_id`): um teste por plano e por conta.
- `trial_notifications`: (`trial_id`, `kind`, `channel`) único, para nunca avisar duas vezes; `kind` = `d7`, `d3`, `d1`, `ended`.
- `app_settings.trials_enabled` como interruptor geral (padrão `false` até a entrega).
- Auditoria: `_audit` em início de teste, uso de cota, upgrade, conversão e fim.

## Regra de acesso (ponto central)

Uma função única decide se a conta pode criar ou promover torneio Premium:

> assinatura `active` com `organizer.large_tournaments` **ou** teste com `ends_at > now()` e `premium_used < trial_premium_quota`.

- Hoje a regra "tem direito" está duplicada (gatilho dos 20 participantes, guard do histórico, TypeScript). Primeiro passo é centralizar, sem mudar comportamento.
- O gatilho `enforce_organizer_player_limit` passa a olhar `tournaments.is_premium` (e não mais a assinatura do dono): `is_premium` ou até 20 participantes. Isso evita bloquear torneio já Premium quando a assinatura cai.
- O fim do teste é uma comparação de data: **não há job de expiração**.
- Jogador+ (histórico completo) é recurso da conta, não do torneio: o teste vale pela janela de `trial_days`, sem cota.

## Fluxos

- **Criação**: opção "Torneio Premium" com explicação, desligada por padrão. Se ligada e a conta não tem direito, mostra o convite para testar ou assinar.
- **Upgrade**: RPC `upgrade_tournament_to_premium(tournament_id)`: dono ou gestor, conta com direito, grava `premium_since`/`premium_source`, consome cota se vier do teste. Idempotente.
- **Iniciar teste**: `POST /api/subscriptions/trial` (conta registrada, não anônima, plano com `trial_days`, sem teste anterior do plano, sem assinatura ativa, `trials_enabled`).
- **Conversão**: ao assinar, o webhook do Asaas já existente marca `converted_at`. Quem assina no meio do teste não perde nada.
- **Fim do teste**: torneios Premium continuam; novas criações voltam ao convite de assinar. Nada é apagado.

## Lembretes: e-mail e push

- **Quando**: 7, 3 e 1 dia antes do fim e no dia seguinte ao fim (com como assinar). Para o teste de 30 dias, isso é dias 23, 27, 29 e 31. Gatilho por `ends_at`, deduplicado em `trial_notifications`.
- **Push**: já existe (`sendUserNotification`, Web Push e Firebase).
- **E-mail**: **não existe provedor hoje**. É preciso escolher um (sugestão: Resend), validar o domínio `gambitotorneios.com.br` (SPF, DKIM, DMARC) e guardar a chave só em variável de ambiente. Sem a verificação do domínio, o e-mail cai em spam.
- **Conteúdo**: nome do plano, data de fim, o que acontece depois (torneios Premium continuam), botão para assinar. Texto simples, sem anexos.
- **Descadastro**: link de cancelar lembretes por e-mail (preferência por conta). O push respeita o canal já desativado pelo usuário.
- **Agendamento**: mesmo padrão dos alertas de torneio. O worker `cron-import` chama uma rota interna com o segredo de cron (`requireCronSecret`), que se auto-limita a uma execução por dia. Rota: `/api/internal/trial-reminders`.

## Painel do Dev

- Lista de testes: ativos, perto do fim, convertidos, vencidos, com a cota usada.
- Ação para estender o prazo ou a cota de uma conta (campanhas), sempre auditada.
- Edição de `trial_days` e `trial_premium_quota` por plano.

## Abuso

- Um teste por conta e por plano; só e-mail verificado; contas anônimas recusadas.
- Cota de Premium limita o vazamento de receita, já que Premium não tem downgrade.
- Ao assinar, travar por CPF/CNPJ já ajuda a barrar repetição (já é coletado no checkout).
- Acompanhar no painel contas com muitos testes de e-mails parecidos.

## Textos e documentação

- Termos de uso e `/planos`: o que o teste inclui, que não pede cartão, o que acontece ao acabar, que torneio Premium não volta ao padrão.
- Base do chatbot (`docs/kb/`): novo documento sobre Premium e teste. Reindexar depois.
- QA: `docs/qa/` com roteiro do teste, cota, upgrade e fim do teste.

## Testes

- Vitest: função de acesso (assinatura, teste vigente, teste vencido, cota esgotada), bloqueio de downgrade, upgrade idempotente, lembretes sem duplicidade.
- SQL isolado (PGlite), como `scripts/test-organizer-subscription.mjs`: gatilho de downgrade, gatilho dos 20 participantes com `is_premium`, herança.
- Sandbox do Asaas: assinar no meio do teste e conferir conversão (precisa do webhook do sandbox corrigido).
- Corrida de duas criações Premium no limite da cota: validar em ambiente separado.

## Ordem de entrega

1. Função única de acesso, sem mudar comportamento visível.
2. Migration: `is_premium` + herança (torneios >20 e contas Dev) + gatilho sem downgrade + gatilho dos 20 usando `is_premium`.
3. Criação e upgrade Premium (UI + RPC), ainda sem teste. Aqui a assinatura passa a ser lida no momento da criação ou do upgrade.
4. Tabelas e API do teste, atrás de `trials_enabled=false`.
5. Painel do Dev e parametrização por plano.
6. Provedor de e-mail, rota de lembretes e agendamento.
7. Textos, termos, chatbot e QA. Ligar `trials_enabled` por último, primeiro na homologa.

## Reversão

- `trials_enabled=false` esconde o teste e bloqueia novos. Testes em andamento continuam até o fim.
- Torneios Premium ficam Premium (regra sem downgrade). Nenhuma cobrança é cancelada automaticamente.

## Pontos a confirmar antes de implementar

- Cota padrão de torneios Premium no teste (1?) e duração por plano (30?).
- Provedor de e-mail e remetente (ex.: `avisos@gambitotorneios.com.br`).
- O que exatamente o Premium libera além de passar de 20 participantes (a lista de recursos fica parametrizável por plano).
- Conta de equipe: o teste e a cota valem só para o dono do torneio.
