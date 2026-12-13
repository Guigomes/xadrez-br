---
title: Como funciona um torneio suíço de xadrez
description: Entenda o sistema suíço: como as rodadas são emparceiradas, por que você não enfrenta todos e como a classificação é formada rodada a rodada.
updated: 2026-12-12
draft: false
order: 1
---

Quem vai ao primeiro torneio de xadrez costuma estranhar uma coisa: com 60, 100 ou 300 inscritos, cada jogador faz só cinco, seis ou sete partidas, e mesmo assim no fim existe um campeão claro. Isso é possível graças ao **sistema suíço**, o formato mais usado em torneios abertos no Brasil e no mundo. Este artigo explica como ele funciona, o que acontece a cada rodada e como ler o emparceiramento e a classificação.

## A ideia central: jogar contra quem está na mesma pontuação

No sistema suíço, ninguém precisa enfrentar todos os outros. A cada rodada, os jogadores são agrupados pela pontuação que já fizeram e enfrentam adversários com pontuação igual ou parecida. Quem venceu as duas primeiras rodadas joga contra outro que também venceu as duas. Quem perdeu as duas joga contra outro que perdeu as duas.

A pontuação é simples:

- **vitória** vale 1 ponto;
- **empate** vale meio ponto para cada lado;
- **derrota** vale zero.

Com o passar das rodadas, os líderes vão se enfrentando entre si e a disputa pelo topo se afunila. Depois de algumas rodadas, sobra no alto da tabela um grupo pequeno, e normalmente um único jogador termina com a maior pontuação.

## Quantas rodadas são necessárias

Uma regra prática: a cada rodada, o grupo de jogadores com 100% de aproveitamento cai mais ou menos pela metade. Com 32 jogadores, depois de cinco rodadas só um teria vencido todas, se não houvesse empates. Por isso torneios com dezenas de participantes costumam ter de cinco a sete rodadas, e torneios grandes, oito ou nove.

Mais rodadas deixam a classificação mais justa, porque cada jogador enfrenta adversários de níveis variados. Menos rodadas cabem num único dia, o que é importante em torneios escolares e eventos de fim de semana. O organizador decide esse número conforme o tempo disponível e o ritmo de jogo.

## Como a primeira rodada é montada

Antes da primeira rodada, os jogadores são ordenados num **ranking inicial**, normalmente pelo rating (a pontuação que mede a força de cada enxadrista); em caso de igualdade, pelo título FIDE e depois pela ordem alfabética. Quem não tem rating costuma ficar depois dos que têm, e o árbitro pode estimar uma força para ele.

Essa lista é dividida ao meio. O primeiro da metade de cima enfrenta o primeiro da metade de baixo, o segundo enfrenta o segundo, e assim por diante. Num torneio com 40 jogadores, o número 1 do ranking joga contra o número 21, o número 2 contra o 22. Por isso é comum ver, na primeira rodada, partidas bem desequilibradas: é proposital, para que os mais fortes não se enfrentem logo de cara.

## As rodadas seguintes

A partir da segunda rodada, o emparceiramento segue três princípios:

1. **Pontuação parecida.** Os jogadores são separados em grupos de mesma pontuação (todos com 2 pontos, todos com 1,5 e assim por diante) e emparceirados dentro do grupo. Se um grupo tem número ímpar, alguém "desce" ou "sobe" para o grupo vizinho.
2. **Nunca repetir confronto.** Dois jogadores não se enfrentam duas vezes no mesmo torneio suíço.
3. **Equilíbrio de cores.** O sistema tenta alternar brancas e pretas. Pelas regras básicas da FIDE, a diferença entre partidas de brancas e de pretas não passa de 2, e ninguém joga três vezes seguidas com a mesma cor (o sistema holandês só abre exceção na última rodada, para quem disputa as primeiras posições). Ao fim do torneio, quase todo mundo terá jogado um número parecido de partidas com cada cor.

Esses princípios às vezes entram em conflito, e as regras oficiais da FIDE definem qual tem prioridade em cada caso. A variante mais usada é o **sistema holandês** (Dutch). Na prática, ninguém monta isso à mão: os árbitros usam programas homologados. No Gambito, o emparceiramento dos torneios organizados no site usa o bbpPairings, uma implementação do sistema holandês.

## E quando sobra um jogador? O bye

Se o número de jogadores presentes numa rodada for ímpar, alguém fica sem adversário. Esse jogador recebe o **bye**: não joga a rodada e ganha um ponto, como se tivesse vencido. Pelas regras da FIDE, o bye vale os pontos de uma vitória, a não ser que o regulamento diga outra coisa. O sistema escolhe para o bye um jogador da parte de baixo da classificação, e quem já recebeu um bye, ou já ganhou uma partida por W.O., não recebe outro.

Existe também a folga pedida: o jogador avisa antes que não poderá jogar uma rodada (por viagem ou compromisso). Nesse caso ele não entra no emparceiramento daquela rodada e recebe a pontuação prevista no regulamento. Pelas regras gerais da FIDE, é zero, a não ser que o regulamento preveja outro valor (meio ponto é comum). Vale conferir o regulamento de cada torneio.

## W.O.: quando alguém não comparece

Se um jogador não aparece para a partida dentro do tempo de tolerância, o adversário vence por **W.O.** (walkover). Muitos regulamentos retiram das rodadas seguintes quem falta sem avisar, para não prejudicar outros jogadores com novos W.O. Se você souber que vai faltar, avise o organizador ou o árbitro o quanto antes.

## Empatou em pontos? Entram os desempates

Como muita gente termina com a mesma pontuação, o regulamento define critérios de **desempate**. Os mais comuns olham para a força dos adversários que cada jogador enfrentou: quem pegou adversários que fizeram mais pontos fica na frente. É o caso do Buchholz e do Sonneborn-Berger, explicados em detalhe no [artigo sobre desempates](/guia/desempates-no-xadrez).

## Como ler o emparceiramento

O emparceiramento de cada rodada é uma lista de **mesas**. Cada linha mostra:

- o número da mesa (só uma referência de organização; as primeiras mesas costumam reunir os líderes);
- o jogador de brancas, à esquerda, e o de pretas, à direita;
- a pontuação de cada um antes da rodada;
- o resultado, quando a partida termina (1-0, ½-½ ou 0-1).

Antes de cada rodada, procure seu nome, veja o número da mesa e com que cor vai jogar. Em torneios grandes, o emparceiramento sai poucos minutos antes da rodada, então vale ficar atento ao telão, ao mural ou ao site do torneio.

## Por que o suíço é tão popular

O sistema suíço resolve três problemas de uma vez:

- **Muita gente, pouco tempo.** Num todos contra todos com 50 jogadores, seriam 49 rodadas. No suíço, sete rodadas resolvem.
- **Partidas equilibradas.** Depois das primeiras rodadas, cada um joga contra adversários de nível próximo ao seu, o que deixa as partidas mais interessantes e educativas.
- **Ninguém é eliminado.** Diferente de um mata-mata, todos jogam todas as rodadas. Quem perde no começo continua jogando, agora contra adversários do seu nível. Para crianças e iniciantes, isso faz toda a diferença.

## Limitações que vale conhecer

O suíço não é perfeito. Como cada um enfrenta só uma parte dos inscritos, dois jogadores com a mesma pontuação podem ter tido caminhos de dificuldade bem diferente; é para isso que existem os desempates. Em torneios com poucos jogadores (menos de dez, por exemplo), o todos contra todos costuma ser mais justo. O artigo [Todos contra todos ou suíço](/guia/todos-contra-todos-ou-suico) ajuda a escolher.

## Resumo

- No sistema suíço, cada rodada junta jogadores com pontuação parecida.
- Ninguém repete adversário e as cores são equilibradas.
- A primeira rodada divide o ranking ao meio: o primeiro de cima enfrenta o primeiro de baixo.
- Número ímpar de jogadores gera um bye de um ponto.
- Pontuações iguais no fim são separadas pelos desempates do regulamento.

Entendendo essas regras, fica muito mais fácil acompanhar um torneio, seja jogando, torcendo por um filho ou organizando o evento.

## Fontes

- [FIDE: Regras básicas dos sistemas suíços (C.04.1)](https://handbook.fide.com/chapter/C0401202507) (em inglês)
- [FIDE: Regras gerais para torneios suíços (C.04.2)](https://handbook.fide.com/chapter/GeneralHandlingRulesForSwissTournaments202602) (em inglês)
- [FIDE: Sistema holandês (C.04.3)](https://handbook.fide.com/chapter/C0403202602) (em inglês)
- [FIDE: Leis do Xadrez, em vigor desde 1º de janeiro de 2023](https://handbook.fide.com/chapter/E012023) (em inglês; [tradução em português](https://arbiters.fide.com/wp-content/uploads/Publications/VariousContributions/20230101-FIDE_Laws_2023-POR.pdf))
