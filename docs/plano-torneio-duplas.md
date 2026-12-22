# Plano: torneio por equipes de 2 tabuleiros (duplas)

Pedido de 2026-12-21. Formato escolhido: **cada dupla é uma equipe**, e cada confronto entre duplas tem 2 partidas. Quem enfrenta quem **alterna a cada rodada**, decidido pelo sistema (ver Cruzamento). Cada jogador continua ligado ao **próprio cadastro** (`players`), e as partidas entram no histórico individual.

Torneio de duplas é sempre **Absoluto**: sem categorias, sem classificação feminina e com um único grupo de emparceiramento. Não há classificação individual; a classificação é só das duplas (as partidas continuam no histórico de cada jogador).

O modelo é pensado para equipes de N tabuleiros. A dupla é o caso `team_size = 2`, e a primeira entrega trava em 2.

## Conceitos

- **Equipe** (`tournament_teams`): nome, grupo de emparceiramento, ranking inicial e status. Tem 2 membros, cada um uma participação (`tournament_players`), com uma ordem de cadastro (1 e 2) usada só para montar o cruzamento.
- **Confronto** (`team_matches`): equipe A x equipe B numa rodada. Gera 2 partidas em `pairings`, uma por tabuleiro.
- **Cruzamento** (sempre ligado, decisão de 2026-12-21): rodadas ímpares são diretas (A1×B1 e A2×B2) e rodadas pares são cruzadas (A1×B2 e A2×B1). Como a regra vale para todos os confrontos da rodada, todas as duplas cruzam nas mesmas rodadas, e cada jogador enfrenta tanto o membro 1 quanto o membro 2 das outras duplas em quantidades iguais (±1). A dupla não escolhe nada, o que evita escalação estratégica. Não é o padrão FIDE para equipes (ordem fixa); registrar isso no regulamento do torneio.
- **Cores**: em cada confronto, cada dupla tem uma partida de brancas e uma de pretas. Entre os dois arranjos possíveis, o sistema escolhe o que melhor alterna as cores de cada jogador em relação às rodadas anteriores (o mesmo critério da alternância individual).
- **Pontuação**:
  - **pontos de tabuleiro** são a soma das partidas (0 a 2 por confronto);
  - **pontos de match**: vitória 2, empate 1, derrota 0. O match é vencido por quem fez mais pontos de tabuleiro (2–0 ou 1,5–0,5); 1–1 é empate.
- **Critério principal** (decidido: configurável por torneio, padrão pontos de match): pontos de match (padrão FIDE para equipes) ou pontos de tabuleiro. O outro vira o primeiro desempate. Pode mudar até a 1ª rodada publicada; depois disso, mudar exige recalcular e não altera emparceiramentos já feitos.

## Modelo de dados (migration nova)

- `tournaments.format` (`individual` | `team`, padrão `individual`), `team_size` (2) e `team_primary_score` (`match` | `board`).
- `tournament_teams`: `id`, `tournament_id`, `pairing_group_id`, `name`, `initial_ranking`, `status` (mesmo enum da participação), `joined_at_round`, `slug`.
- `tournament_team_members`: `team_id`, `tournament_player_id` (único), `member_order` (1..N). Gatilho garante no máximo N membros e a mesma equipe e grupo da participação.
- `team_matches`: `id`, `round_id`, `tournament_id`, `match_number`, `team_a_id`, `team_b_id` (nulo = bye da equipe), `crossed` (boolean, derivado da paridade da rodada e gravado para auditoria), `bye_kind`, `a_board_points`, `b_board_points`, `a_match_points`, `b_match_points`.
- `pairings.team_match_id` e `pairings.team_board` (1..N). Partidas de torneio individual ficam com esses campos nulos e nada muda para elas.
- `team_standings`: pontos de match, pontos de tabuleiro, vitórias, empates, derrotas, desempates e posição, por equipe (espelho de `standings`).
- Inscrição: `team_registrations` (nome da dupla, quem enviou) e `tournament_registrations.team_registration_id` + `team_board`. As duas fichas da dupla são aprovadas ou recusadas juntas.

RLS e RPCs seguem o padrão das tabelas atuais: leitura pública só de rodadas `ongoing`/`finished`, escrita só por quem gerencia o torneio. As RPCs existentes (`save_round_draft`, `publish_round`, `finish_round`, `return_round_to_draft`, `recalculate_standings`) ganham ramo de equipe em vez de RPCs paralelas, para não duplicar as regras de autorização.

## Emparceiramento

- **Todos contra todos**: Berger sobre as equipes (`lib/pairing/berger.ts` já funciona com qualquer lista semeada). É o caminho mais simples e entra primeiro.
- **Suíço**: a engine (bbpPairings, Dutch) recebe cada **equipe como um jogador do TRF**:
  - pontuação em pontos de match, com os códigos de sistema de pontos do TRF(bx) (`BBW 2.0`, `BBD 1.0`, `BBU 2.0`); testado: sem essas linhas o bbpPairings recusa a pontuação 2/1/0;
  - com pontos de tabuleiro como critério principal, o suíço **agrupa por pontos de match** e só a classificação usa pontos de tabuleiro (o motor só entende vitória/empate/derrota). A criação avisa isso;
  - ordem das equipes para o motor = ranking inicial (média de rating, `seed_tournament_teams`), renumerado 1..n;
  - histórico = confrontos anteriores; a equipe "de brancas" para o motor é a que tem o branco na mesa de número menor do confronto (sempre a `team_a`).
  - A engine evita repetir confronto e folga. A cor que ela dá à equipe é só um rótulo: cada equipe joga uma partida de brancas e uma de pretas, e quem de cada equipe fica de brancas sai do histórico de cada jogador (regra de Cores acima).
  - Limitação (implementado em 2026-12-22): nas rodadas cruzadas a preferência de cor de cada jogador não cabe no modelo do motor (os dois membros 1 têm a mesma cor), então três cores iguais seguidas podem acontecer; o equilíbrio de brancas e pretas de cada jogador fica em até 2. Com rodadas demais (por exemplo 6 duplas em 4 rodadas) pode não existir emparceiramento sem repetir confronto; o aviso de rodadas ao iniciar conta duplas.
  - Código: `lib/teams/swiss.ts` (estado TRF das equipes) e `lib/teams/service.ts` (motor e montagem da rodada).
  - É a mesma abordagem simplificada que programas de arbitragem usam para suíço de equipes. As regras específicas de cor da FIDE para equipes (C.04.6) ficam fora da primeira versão; documentar isso no regulamento.
- **Bye da equipe** (número ímpar; decidido em 2026-12-21): conta como **vitória**, 2 pontos de match e 2 de tabuleiro (cada jogador recebe o bye de 1 ponto na própria partida, como no suíço individual). No suíço, a escolha de quem fica de folga segue a engine (nunca a mesma equipe duas vezes).
- **Ausência**:
  - um membro ausente faz o tabuleiro dele perder por WO, e o outro joga normalmente;
  - a dupla inteira ausente perde o match por WO;
  - folga solicitada vale para a equipe.
- **Mesas** (decidido: numeração corrida): cada confronto ocupa 2 mesas físicas seguidas. O confronto k fica nas mesas 2k−1 e 2k (confronto 1 nas mesas 1 e 2, confronto 2 nas 3 e 4). `pairings.board_number` guarda a mesa física, então a atribuição de árbitros, a TV e o lançamento de resultado continuam funcionando por mesa. A tela agrupa as duas ("Confronto 2 · mesas 3 e 4"). A numeração contínua entre grupos (`board_offset`) e a atribuição de árbitro passam a valer por confronto.

## Resultados e classificação

- O painel de resultados mostra o confronto com as 2 partidas. O árbitro lança cada tabuleiro, e o placar do match é calculado na mesma transação.
- `recalculate_standings`, no ramo de equipe, calcula `team_standings` com desempates de equipe:
  - pontos de match;
  - pontos de tabuleiro;
  - confronto direto;
  - Sonneborn-Berger de equipe (pontos de match do adversário × pontos de tabuleiro feitos contra ele);
  - Buchholz em pontos de match.
  - Ordem configurável, como já é hoje.
- `standings` individual continua sendo gravado para cada jogador, só para histórico, perfil e relatório. Não aparece como classificação do torneio.

## Telas

- **Criação do torneio**: escolha "Individual" ou "Duplas". Em Duplas, somem as opções de categorias, classificação feminina e grupos de emparceiramento (fica só o Absoluto), e aparece o critério principal.
- **Participantes**: lista por dupla (nome da dupla e os 2 jogadores). O organizador cria a dupla escolhendo 2 inscritos ou cadastrando direto. Trocar membro só antes da 1ª rodada publicada.
- **Inscrição pública**: "Inscrever dupla" com nome e os 2 jogadores (fichas da conta ou outra pessoa). Vagas contam duplas. Alunos do professor: montar duplas a partir da turma.
- **Rodadas e painel de resultados**: cartão por confronto com as 2 partidas (já mostrando quem enfrenta quem naquela rodada) e o placar do match.
- **Classificação**: só das duplas.
- **TV**: lista de confrontos (nome das duplas, 2 linhas de partida, placar) e classificação de equipes.
- **Pódio**: dupla com os 2 nomes e as 2 fotos (respeitando `player_photo_permissions`).
- **Perfil e histórico do jogador**: a partida aparece normalmente, com a dupla e o parceiro como informação extra.

## Exportação TRF

As partidas são individuais e podem ser homologadas como tal. O TRF exportado inclui as linhas `013` (composição das equipes, padrão TRF-16) e a pontuação individual. Validar com a CBX antes de prometer homologação de rating para esse formato.

## Fases

1. **Base e todos contra todos** (feito em 2026-12-21): migration, criação do torneio por equipes, duplas montadas pelo organizador, Berger, painel de resultados por confronto, `team_standings` e classificação de equipes. Já permite rodar um torneio de duplas pequeno.
2. **Suíço de equipes** (feito em 2026-12-22): equipe como jogador no TRF com `BBW/BBD/BBU`, bye valendo vitória, testes com o motor de verdade (6 a 13 duplas).
3. **TV e pódio** (feito em 2026-12-22): mesas agrupadas por confronto com placar, classificação das duplas, pódio de duplas com os dois membros e suas fotos, medalhas na classificação final. Falta: **inscrição pública de dupla** e alunos do professor.
4. TRF com `013`, relatório.
5. **N tabuleiros** (3, 4...), reservas, categorias e classificação individual, se houver demanda.

## Testes

- Vitest: cruzamento por paridade e escolha de cores, cálculo de placar do match, desempates de equipe, serialização do TRF de equipes com `BBW/BBD`, Berger de equipes.
- Fixtures da engine com 6, 7 e 8 duplas por 5 rodadas, conferindo que não repete confronto.
- E2E: criar torneio de duplas, montar 4 duplas, gerar, lançar e encerrar 3 rodadas, conferir a classificação.

## Decisões (2026-12-21)

1. Cruzamento alterna sempre: rodadas ímpares diretas, pares cruzadas. Sem opção de ordem fixa.
2. Critério principal configurável por torneio, padrão pontos de match.
3. Dupla de folga conta vitória: 2 pontos de match e 2 de tabuleiro.
4. Torneio de duplas é só Absoluto: sem categorias e um único grupo de emparceiramento.
5. Mesas com numeração corrida (confronto k nas mesas 2k−1 e 2k).
6. Sem classificação individual.
