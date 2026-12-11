# Cobrança pausada (2026-12-11)

A pedido do dono, até a cobrança voltar a ser trabalhada a plataforma é toda gratuita e aberta, sem
menção a planos ou assinaturas:

- `lib/billing/visibility.ts` (`BILLING_UI_VISIBLE = false`) esconde o menu e a página Planos (que
  redireciona para a home), a opção e o selo de Torneio Premium, as ofertas e avisos de plano
  (Professor, Organizador, Enxadrista+) e os parágrafos de planos dos Termos de Uso.
- As flags do banco (`billing_enabled`, `organizer_billing_enabled`, `player_history_billing_enabled`,
  `teacher_billing_enabled`, `trials_enabled`) estão desligadas: todos os recursos ficam liberados.
- Os textos da base de ajuda sobre planos foram tirados de `docs/kb/` e guardados aqui, para não
  entrarem no chatbot.

Para religar: voltar estes textos para `docs/kb/`, os parágrafos dos Termos, trocar a constante para
`true`, ligar as flags e reindexar a base (`scripts/index-kb.ts`).

Parágrafos tirados dos Termos de Uso (seção 4):

```html
      <p>
        Torneios com mais de 20 participantes precisam ser Premium. O torneio é Premium ou não ao ser criado e
        pode ser promovido depois, mas um torneio Premium não volta ao padrão. Alguns planos oferecem teste gratuito,
        sem cartão, uma vez por conta e por plano; a cobrança só começa se você assinar. Os torneios Premium criados
        no teste continuam Premium depois dele. Avisamos sobre o fim do teste por notificação e por e-mail, e você
        pode deixar de receber os e-mails pelo link que vem neles.
      </p>
      <p>
        O plano Professor libera alunos sem limite na área do professor, inscrição dos alunos em lote e o
        acompanhamento dos alunos em cada torneio. Sem o plano, a área acompanha até 5 alunos; ao fim do teste ou
        da assinatura, os alunos, grupos e anotações já cadastrados continuam salvos.
      </p>
```
