# Plano Professor — roteiro de QA

Plano `teacher`: **R$ 9,99/mês**, teste gratuito de **30 dias** (`plans.trial_days`, ajustável em `/admin/dev/testes-gratuitos`). Entitlements: `teacher.students` e `groups.players` sem teto, `teacher.batch_registration`, `teacher.tournament_view`. Plano separado do Organizador. Contexto em [plano-perfil-professor.md](../plano-perfil-professor.md).

## Interruptores (banco compartilhado entre homologa e produção)

| Chave | Efeito |
| --- | --- |
| `teacher_billing_enabled` | Liga o limite de 5 alunos, o `PLAN_REQUIRED` da inscrição em lote e da aba "Meus alunos", e a venda do plano em `/planos`. Hoje `false`: tudo livre. |
| `trials_enabled` | Interruptor geral do teste gratuito (todos os planos). Sem ele, o professor só tem a assinatura paga. |
| `plans.is_public` (teacher) | `true` desde `20261202190000`. Sozinho não mostra o plano: a vitrine filtra por `subscriptionSalesAllowed`. |

Ligar `teacher_billing_enabled` só depois que a etapa 6 estiver em produção: com o código antigo, o professor recebe o bloqueio sem ter onde comprar.

```sql
update public.app_settings set value = 'true'::jsonb where key = 'teacher_billing_enabled';
-- rollback não destrutivo (não cancela recorrências na Asaas):
update public.app_settings set value = 'false'::jsonb where key = 'teacher_billing_enabled';
```

## Conta de teste

Conta comum (não admin: admin é isento do limite), e-mail confirmado (exigido pelo teste gratuito), na `LOGIN_ALLOWLIST` da homologa. Asaas em sandbox. Para repetir o teste gratuito, apague a linha da conta em `subscription_trials` pelo painel ou SQL.

## Roteiro

### 1. Declaração (LGPD)

1. Minha conta, cartão "Professor de xadrez", conta com a área desligada: "Sou professor" sem marcar a declaração mostra "Marque a declaração para ligar a área do professor." e não liga.
2. Marcar a declaração e ligar. Conferir `user_profiles.teacher_terms_accepted_at` preenchido.
3. Conta que já era professor antes (aceite nulo): o topo de `/grupos` mostra a declaração com "Concordo". Concordar some com o aviso e grava a data.
4. Desligar e religar a área mantém a data do primeiro aceite até o novo aceite.
5. `/termos` (item 2 e item 4) e `/privacidade` (item 3) trazem o texto do professor, com data de 2 de dezembro de 2026.

### 2. Cobrança desligada (`teacher_billing_enabled=false`)

1. `/planos` não mostra o plano Professor; o cartão em Minha conta não mostra a oferta.
2. `POST /api/subscriptions/create` com `planCode: "teacher"` responde 404 "A contratação deste plano está desativada."
3. Área do professor sem limite; inscrição em lote e aba "Meus alunos" funcionam.

### 3. Cobrança ligada, sem plano

1. `/planos` mostra o cartão Professor: R$ 9,99/mês, "Alunos na área do professor — sem limite", "Inscrição dos alunos em lote", "Seus alunos em cada torneio…", e a nota dos 5 alunos e da declaração.
2. Minha conta mostra a oferta "Plano Professor (R$ 9,99/mês…)" com "Ver o plano".
3. `/grupos` diz "até 5 aluno(s)" com "Conhecer o plano Professor". Incluir o 6º aluno distinto num grupo dá o erro de limite; o mesmo aluno em outro grupo não conta duas vezes.
4. Página de inscrição de um torneio aberto: "Inscrever alunos" mostra o aviso do plano com o link; a inscrição individual continua.
5. Aba "Meus alunos" do torneio e "Dos meus alunos" do organizador mostram o aviso do plano.
6. `POST /api/registrations/batch` responde 403.

### 4. Teste gratuito (com `trials_enabled=true`)

1. `/planos`, cartão Professor: "Testar grátis por 30 dias". Iniciar: "Teste ativo: faltam 30 dias." Sem cota de torneio Premium no texto.
2. Limite some em `/grupos`; inscrição em lote e "Meus alunos" liberados.
3. Iniciar de novo: "Você já usou o teste gratuito deste plano."
4. Lembretes: ajustar `ends_at` para daqui a 6 dias e chamar `/api/internal/trial-reminders` (cron secret). Push e e-mail falam de alunos, inscrição em lote e acompanhamento nos torneios, nunca de torneios Premium.
5. Vencer o teste (`ends_at` no passado): o limite volta só para novos alunos; os já cadastrados continuam nos grupos.

### 5. Assinatura

1. `/planos` > Assinar > CPF > checkout da Asaas sandbox. Antes do pagamento: nada liberado.
2. Pagar no sandbox. Webhook confirma: `subscriptions.status='active'`, `user_profiles.plan_id` = teacher, teste marcado como convertido.
3. Tudo liberado como no teste. Assinar de novo responde 409 "Sua assinatura deste plano já está ativa."
4. Cancelar na Asaas: o acesso volta ao gratuito, sem apagar dados.

## Provas automáticas

- SQL em transação desfeita (`20261202190000`): plano público com preço e teste, uma só assinatura de `set_i_am_teacher` com grants (anon sem execução), chamada antiga só com `p_on` ainda liga, aceite gravado e preservado ao desligar, anônimo recusado, teste do Professor libera limite e lote. 8/8.
- Vitest: `teacher-plan` (venda só com o interruptor, rótulos, textos dos lembretes por plano), `trial`, `player-history-subscription`, `organizer-subscription`.
