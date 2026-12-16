# Plano: revisão de interface e ajustes de torneio (2026-12-16)

Pedido do dono, em 13 itens. Agrupados em 5 entregas, cada uma testada e publicada
na `homologa` antes da seguinte. Nada vai para a `main` sem ordem.

## Padrão de referência (Meus enxadristas e Área do professor)

O que essas telas têm e as outras vão seguir:

- **Cabeçalho** `AccountAreaHeader`: título, uma frase falando com a pessoa e a ação
  principal no próprio cabeçalho ("+ Cadastrar enxadrista").
- **Lista primeiro.** O formulário só abre quando a pessoa pede (botão do cabeçalho
  ou "Editar" no cartão), no lugar do cartão.
- **Cartões** `card account-area-card p-4 sm:p-5`, título `font-semibold`, dados em
  uma linha de apoio (`text-sm text-gray-500`), ações à direita no desktop e abaixo
  no celular, com alvo de toque de 44 px (`max-sm:min-h-11`).
- **Ícones** de ação no traço dos ícones das abas do torneio (`tournament-tab-icon`),
  com nome ao passar o mouse e confirmação igual. Sem emoji como ícone de ação.
- **Estado vazio** em cartão, com um próximo passo concreto.
- **Erro** na faixa vermelha padrão (`bg-red-50 ... text-red-600`).

No painel do torneio (abas Relatório e Árbitros) o cabeçalho do torneio já existe.
Ali o padrão entra sem o mascote: título da seção, frase curta e ação principal
na mesma linha, seguidos dos cartões.

## Entrega 1 — Navegação

1. **Painel Dev no menu principal.** Item "Dev" no menu do topo (desktop e celular),
   só para `role='admin'`. Sai de Meus torneios o menu "Ferramentas administrativas";
   Estatísticas vira um atalho dentro do Painel Dev.
   Arquivos: `components/layout/header.tsx`, `app/[locale]/admin/page.tsx`,
   `app/[locale]/admin/dev/page.tsx`.
2. **Meus enxadristas no menu principal** quando a conta tiver ao menos uma ficha
   (`account_players`, sem contar alunos). Contagem por consulta leve com a sessão
   (RLS do dono), em cache do React Query; some quando a última ficha é removida.
   Arquivos: `header.tsx`, `lib/account-interests.ts` (atalhos), hook novo.

## Entrega 2 — Perfil e histórico do enxadrista

3. **Cartões antes das listas.** No perfil (`player-profile-view.tsx`), a ordem passa a
   ser: dados do enxadrista e ratings, cartões de números (torneios, partidas, vitórias,
   empates, derrotas, com lances, aproveitamento), detalhe aberto pelo cartão, e só
   depois Últimos torneios, Partidas por torneio, Adversários e Estatísticas avançadas.
   Os cartões saem de `PlayerHistoryView` para um componente próprio usado acima.
4. **Rolagem até o que abriu.** Ao tocar num cartão (Vitórias, Com lances…), em
   "Ver estatísticas avançadas", "ver torneios/ver partidas" e num adversário, a página
   rola com animação até o bloco aberto. Helper único que respeita
   `prefers-reduced-motion` (sem animação, pula direto) e compensa o cabeçalho fixo
   (`scroll-mt-20`, já usado). O foco vai para o título do bloco, para leitor de tela.
5. **Nomes nunca truncados nas tabelas de partidas.** Trocar `truncate` por quebra de
   linha (`break-words`) e montar a linha em grade fixa
   (`rodada | cor | nome (quebra) | rating | lances | resultado`), para o resultado
   ficar sempre na mesma coluna à direita e o nome ocupar quantas linhas precisar.
   Onde: `player-history-view.tsx` (por torneio, adversários, detalhe),
   `history-tournament-view.tsx`, página do jogador no torneio e resultados do árbitro.
   Varredura completa dos `truncate` em nomes de enxadristas, incluindo as tabelas
   Por cidade e Por país; regra registrada no CLAUDE.md ("nunca truncar nomes").

## Entrega 3 — Foto no cadastro do enxadrista

6. **Foto no formulário da ficha** (cadastro e edição em Meus enxadristas), em vez do
   bloco separado "Gerenciar fotos dos enxadristas vinculados", que sai.
7. **Mostrar a foto sempre ao responsável** (cartão da ficha e formulário), e no perfil
   público e no pódio só com a autorização marcada (regra atual, mantida).

Ponto técnico: hoje a foto pertence ao cadastro global (`players`) e exige vínculo
verificado, que só nasce na primeira inscrição aprovada. Uma ficha nova ainda não tem
cadastro global. Ver a decisão D1 abaixo.

## Entrega 4 — Torneio: emparceiramento, TRF e início

8. **Aba Emparceiramento só com classificação separada.** Sem nenhuma classificação
   além da absoluta (sem categorias, sem feminino) e com grupo único, a aba some, como
   já acontece com outras abas sem uso. A rota continua acessível pelo endereço.
9. **Quando a classificação ganha separação** (Editar → Classificação), a aba aparece e,
   na primeira visita, abre um modal explicando para que ela serve (mesmo mecanismo do
   `CreatedModal`, com "não mostrar de novo").
10. **Depois de salvar o emparceiramento com mais de um grupo**, aparece abaixo a
    pergunta "Todos os grupos usam o mesmo sistema e o mesmo número de rodadas?":
    - **Sim**: um único seletor (Suíço ou Todos contra todos) e um número de rodadas,
      aplicados a todos os grupos (grava no torneio e limpa as exceções dos grupos).
    - **Não**: o cartão atual `GroupRules`, um bloco por grupo para personalizar.
    A resposta é deduzida do estado salvo: se algum grupo já tem regra própria, abre
    em "Não". As travas do banco (sistema só muda sem rodada publicada) continuam.
11. **Exportar TRF só com o torneio encerrado.** Hoje aparece após a primeira rodada
    encerrada (`native-rounds.tsx`). Passa a depender de `status === 'finished'`.
    A rota de exportação também passa a recusar torneio não encerrado.
12. **Aviso de rodadas ao iniciar o torneio, sem bloquear.** No diálogo de "Iniciar
    torneio", conferir cada grupo com os participantes ativos (sem ausências):
    - Suíço com rodadas ≥ participantes: aviso forte ("não há adversários novos para
      todas as rodadas; o emparceiramento vai falhar"), sugerindo o máximo de n−1
      rodadas ou Todos contra todos.
    - Suíço com rodadas acima de metade dos participantes: aviso leve ("as últimas
      rodadas podem não ter emparceiramento válido"), sugerindo reduzir.
    - Todos contra todos: só informa quantas rodadas serão (n−1 ou n).
    Botões: "Ajustar rodadas" (leva às regras do grupo) e "Iniciar mesmo assim".
    Regra numa função pura testada (`lib/pairing/rounds-check.ts`), reaproveitável no
    aviso da aba Rodadas quando a geração falhar por `NO_VALID_PAIRING`.

## Entrega 5 — Revisão de telas no padrão

13. **Aba Árbitros** (`admin/torneios/[slug]/equipe`): lista da equipe primeiro; o
    formulário de convite sai do topo e abre pelo botão "Convidar árbitro" da linha do
    título. Cartões da equipe no padrão (nome, papel, situação do convite, ações com
    ícone). "Mesas por árbitro" vira cartão próprio abaixo da lista.
14. **Aba Relatório** (`admin/torneios/[slug]/relatorio`): sem repetir o nome do torneio
    (já está no cabeçalho do painel); título "Relatório", frase curta e ações
    (imprimir/baixar) na mesma linha. Números em cartões no topo; depois resultados,
    enxadristas, pódio, inscrições, repasse e categorias, todos em cartões no padrão.
15. **Meus alunos** (`grupos/alunos`): `AccountAreaHeader` com "+ Cadastrar aluno" no
    cabeçalho (como Meus enxadristas), lista primeiro, formulário sob demanda, cartões
    `account-area-card` e o link "← Área do professor" no lugar das abas duplicadas.

## Testes

- Vitest: regra de rodadas (item 12), ordenação e helper de rolagem quando couber.
- Tipos, lint e suíte completa a cada entrega.
- Conferência no navegador na homologa: celular e desktop, tema escuro, nome longo
  (40+ caracteres) nas tabelas de partidas.

## Decisões pendentes

- **D1 (foto na ficha):** guardar a foto na própria ficha (`account_players`) até ela
  ganhar cadastro global, e copiar para o enxadrista na primeira inscrição aprovada.
  Exige migration (coluna de autorização na ficha e caminho novo no bucket privado).
  Alternativa sem migration: o campo de foto aparece no formulário só para fichas já
  ligadas a um cadastro do Gambito; nas outras, uma frase explica quando fica liberado.
