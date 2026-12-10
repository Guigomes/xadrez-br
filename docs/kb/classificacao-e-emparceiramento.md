---
title: Classificação e Emparceiramento — a diferença entre os dois
audience: organizador
slug: classificacao-e-emparceiramento
---

Essas duas palavras parecem sinônimas mas resolvem problemas diferentes, e
confundir uma com a outra é o erro mais comum na hora de configurar um
torneio.

## Classificação — quem disputa prêmio com quem

Classificação é o **ranking de premiação**. Cada jogador cai numa faixa (ou
só no "Absoluto", se nenhuma faixa for configurada). Ela é montada respondendo
quatro perguntas, na aba de criação do torneio (ou depois, na aba Editar):

- Tem classificação separada por idade? (ex: Sub-9, Sub-11, Sub-17...)
- Tem classificação separada por rating? (ex: até 1200, até 1600...)
- Tem classificação feminina?
- Tem classificação absoluta?

As três primeiras criam **faixas**. A quarta é diferente: a classificação
absoluta é o ranking que **atravessa todas as faixas** — todo jogador do grupo
aparece nele, independente da faixa em que caiu. Respondendo "sim" (o padrão),
a página de classificação mostra a aba "Absoluto" junto das faixas;
respondendo "não", mostra só as faixas. A pergunta só aparece quando existe
pelo menos uma faixa: sem nenhuma, o absoluto é a única classificação do
torneio e não faz sentido desligá-lo.

> Atenção ao nome repetido: "Absoluto" aqui é a **classificação** transversal.
> Mais abaixo, "Absoluto" aparece como nome do **grupo de emparceiramento**
> padrão. São coisas diferentes — uma é premiação, a outra é quem joga contra
> quem.

Essas dimensões se cruzam: idade + feminina gera, por exemplo, "Sub-17" e
"Sub-17 Feminino" como classificações separadas — não uma "Feminino" avulsa
misturada com os meninos daquela faixa. Só feminina marcada (sem idade)
gera uma única "Feminino" geral.

Rating **não é pedido no formulário de inscrição** — se o torneio usa
classificação por rating, o organizador precisa preencher o rating de cada
jogador manualmente na aba Participantes, senão ninguém cai nas faixas de
rating.

Depois de marcar as opções, o botão "Salvar classificações" cria de fato as
faixas no banco. A cada inscrição aprovada, o sistema classifica o
jogador automaticamente pelos dados dele (ano de nascimento, rating, sexo). A
resposta sobre a classificação absoluta é a exceção: ela vale na hora do
clique, sem precisar do botão de salvar.

## Emparceiramento — quem joga contra quem

Emparceiramento é o **pareamento**, ou seja, quem enfrenta quem no
tabuleiro a cada rodada. Tem aba própria, separada de Classificação, e
oferece quatro opções:

- **Absoluto** ("Não — todos juntos"): um grupo único, todo mundo joga no
  mesmo torneio. As classificações continuam valendo pra premiação, só o
  pareamento é junto.
- **Por idade**: um grupo por faixa de idade — cada faixa vira um torneio
  separado, com rodadas próprias. As demais classificações (rating,
  feminina) viram recorte de premiação dentro de cada grupo.
- **Por rating**: mesma lógica, um grupo por faixa de rating.
- **Personalizado**: o organizador cria os grupos manualmente e mapeia cada
  classificação a um grupo. É a opção mais flexível, mas também a única que
  não gera nada sozinha — group e mapeamento precisam ser feitos na mão
  antes de publicar.

Todo torneio nasce com emparceiramento **Absoluto** (grupo "Absoluto")
automaticamente na criação — trocar pra por idade/rating/personalizado é
uma decisão que se toma depois, na aba Emparceiramento, a qualquer momento.

## Regras por grupo: sistema, rodadas e desempate

Na aba Emparceiramento, o bloco **Regras por grupo** deixa cada grupo com regras
próprias. O que o grupo não define segue o torneio.

- **Sistema**: suíço ou todos contra todos. Dá pra ter, por exemplo, o Sub-7 em todos
  contra todos e as outras categorias em suíço. O sistema só muda antes de publicar a
  1ª rodada do grupo; trocar apaga o rascunho de rodada que já existir no grupo.
- **Rodadas**: no suíço, cada grupo pode ter menos (ou mais) rodadas que o torneio. Não
  dá pra baixar abaixo da última rodada já publicada. No todos contra todos o número sai
  do total de enxadristas do grupo (5 enxadristas = 5 rodadas com uma folga por rodada;
  6 enxadristas = 5 rodadas) e fica fixo ao gerar a 1ª rodada. Depois de publicada, o
  grupo não recebe enxadrista novo.
- **Desempate**: "Desempate próprio deste grupo" escolhe a ordem só daquele grupo. Ao
  passar um grupo para todos contra todos, o desempate vira Sonneborn-Berger e vitórias
  (dá pra mudar). Mudar o desempate reordena a classificação na hora.

O torneio só encerra sozinho quando todos os grupos terminam as próprias rodadas. A página
pública mostra "5 a 7 rodadas" quando os grupos têm números diferentes e "Suíço e todos
contra todos (por grupo)" quando os sistemas se misturam.

## Por que o torneio às vezes não deixa publicar

Se o emparceiramento estiver em "Personalizado" e não tiver nenhum grupo
criado, ou tiver classificação sem grupo mapeado, o botão "Publicar" fica
desabilitado com um aviso. Isso existe porque um torneio nativo não aceita
participante sem grupo definido — sem essa trava, a primeira inscrição
aprovada daria erro.
