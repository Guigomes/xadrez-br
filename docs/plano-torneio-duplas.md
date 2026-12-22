# Plano: torneio por equipes de 2 tabuleiros (duplas)

Pedido de 2026-12-21. Formato escolhido: **cada dupla é uma equipe**. Num confronto, o tabuleiro 1 de uma dupla joga contra o tabuleiro 1 da outra, e o tabuleiro 2 contra o tabuleiro 2. Cada jogador continua ligado ao **próprio cadastro** (`players`), e as partidas entram no histórico individual.

O modelo é pensado para equipes de N tabuleiros. A dupla é o caso `team_size = 2`, e a primeira entrega trava em 2.

## Conceitos

- **Equipe** (`tournament_teams`): nome, grupo de emparceiramento, ranking inicial e status. Tem 2 membros, cada um uma participação (`tournament_players`), com ordem de tabuleiro fixa (1 e 2).
- **Confronto** (`team_matches`): equipe A x equipe B numa rodada. Gera 2 partidas em `pairings`, uma por tabuleiro.
- **Cores**: a equipe "de brancas" do confronto joga de brancas no tabuleiro 1 e de pretas no tabuleiro 2 (alternância padrão).
- **Pontuação**:
  - **pontos de tabuleiro** são a soma das partidas (0 a 2 por confronto);
  - **pontos de match**: vitória 2, empate 1, derrota 0. O match é vencido por quem fez mais pontos de tabuleiro (2–0 ou 1,5–0,5); 1–1 é empate.
- **Critério principal**: pontos de match (padrão FIDE para equipes) ou pontos de tabuleiro, configurável por torneio.

## Modelo de dados (migration nova)

- `tournaments.format` (`individual` | `team`, padrão `individual`), `team_size` (2) e `team_primary_score` (`match` | `board`).
- `tournament_teams`: `id`, `tournament_id`, `pairing_group_id`, `category_id`, `name`, `initial_ranking`, `status` (mesmo enum da participação), `joined_at_round`, `slug`.
- `tournament_team_members`: `team_id`, `tournament_player_id` (único), `board_order` (1..N). Gatilho garante no máximo N membros e a mesma equipe e grupo da participação.
- `team_matches`: `id`, `round_id`, `tournament_id`, `match_number`, `white_team_id`, `black_team_id` (nulo = bye da equipe), `bye_kind`, `white_board_points`, `black_board_points`, `white_match_points`, `black_match_points`.
- `pairings.team_match_id` e `pairings.team_board` (1..N). Partidas de torneio individual ficam com esses campos nulos e nada muda para elas.
- `team_standings`: pontos de match, pontos de tabuleiro, vitórias, empates, derrotas, desempates e posição, por equipe (espelho de `standings`).
- Inscrição: `team_registrations` (nome da dupla, categoria, quem enviou) e `tournament_registrations.team_registration_id` + `team_board`. As duas fichas da dupla são aprovadas ou recusadas juntas.

RLS e RPCs seguem o padrão das tabelas atuais: leitura pública só de rodadas `ongoing`/`finished`, escrita só por quem gerencia o torneio. As RPCs existentes (`save_round_draft`, `publish_round`, `finish_round`, `return_round_to_draft`, `recalculate_standings`) ganham ramo de equipe em vez de RPCs paralelas, para não duplicar as regras de autorização.

## Emparceiramento

- **Todos contra todos**: Berger sobre as equipes (`lib/pairing/berger.ts` já funciona com qualquer lista semeada). É o caminho mais simples e entra primeiro.
- **Suíço**: a engine (bbpPairings, Dutch) recebe cada **equipe como um jogador do TRF**:
  - pontuação em pontos de match, com os códigos de sistema de pontos do TRF(bx) (`BBW 2.0`, `BBD 1.0`, `BBL 0.0`);
  - rating da equipe = média dos membros;
  - histórico = confrontos anteriores.
  - A engine evita repetir confronto e equilibra as cores do tabuleiro 1.
  - É a mesma abordagem simplificada que programas de arbitragem usam para suíço de equipes. As regras específicas de cor da FIDE para equipes (C.04.6) ficam fora da primeira versão; documentar isso no regulamento.
- **Bye da equipe** (número ímpar): valor configurável. Padrão sugerido: vitória do match (2 pontos de match) e 1 ponto de tabuleiro por jogador. Precisa da decisão do organizador.
- **Ausência**:
  - um membro ausente faz o tabuleiro dele perder por WO, e o outro joga normalmente;
  - a dupla inteira ausente perde o match por WO;
  - folga solicitada vale para a equipe.
- **Mesas**: cada confronto ocupa 2 mesas físicas. Proposta: número de mesa = número do confronto, e o tabuleiro aparece junto ("Mesa 3 · Tab. 1"). A numeração contínua entre grupos (`board_offset`) e a atribuição de árbitro passam a valer por confronto.

## Resultados e classificação

- O painel de resultados mostra o confronto com as 2 partidas. O árbitro lança cada tabuleiro, e o placar do match é calculado na mesma transação.
- `recalculate_standings`, no ramo de equipe, calcula `team_standings` com desempates de equipe:
  - pontos de match;
  - pontos de tabuleiro;
  - confronto direto;
  - Sonneborn-Berger de equipe (pontos de match do adversário × pontos de tabuleiro feitos contra ele);
  - Buchholz em pontos de match.
  - Ordem configurável, como já é hoje.
- **Classificação por tabuleiro** (opcional, para premiar o melhor tabuleiro 1 e 2): porcentagem de pontos com mínimo de partidas.
- `standings` individual continua sendo gravado para cada jogador. Isso mantém histórico, perfil e relatório funcionando sem mudança.

## Telas

- **Criação do torneio**: escolha "Individual" ou "Por equipes (duplas)", critério principal e valor do bye.
- **Participantes**: lista por dupla (nome da dupla, tabuleiro 1, tabuleiro 2). O organizador cria a dupla escolhendo 2 inscritos ou cadastrando direto. Trocar a ordem de tabuleiro só antes da 1ª rodada publicada.
- **Inscrição pública**: "Inscrever dupla" com nome, tabuleiro 1 e tabuleiro 2 (fichas da conta ou outra pessoa) e categoria. Vagas contam duplas. Alunos do professor: montar duplas a partir da turma.
- **Rodadas e painel de resultados**: cartão por confronto com as 2 mesas e o placar do match.
- **Classificação**: equipes por padrão, com a opção "Por tabuleiro". Categorias valem para a equipe.
- **TV**: lista de confrontos (nome das duplas, 2 linhas de partida, placar) e classificação de equipes.
- **Pódio**: dupla com os 2 nomes e as 2 fotos (respeitando `player_photo_permissions`).
- **Perfil e histórico do jogador**: a partida aparece normalmente, com a dupla e o parceiro como informação extra.

## Exportação TRF

As partidas são individuais e podem ser homologadas como tal. O TRF exportado inclui as linhas `013` (composição das equipes, padrão TRF-16) e a pontuação individual. Validar com a CBX antes de prometer homologação de rating para esse formato.

## Fases

1. **Base e todos contra todos**: migration, criação do torneio por equipes, duplas montadas pelo organizador, Berger, painel de resultados por confronto, `team_standings` e classificação de equipes. Já permite rodar um torneio de duplas pequeno.
2. **Suíço de equipes**: equipe como jogador no TRF com `BBW/BBD`, bye e ausências, testes com fixtures da engine.
3. **Inscrição pública de dupla**, alunos do professor, TV e pódio.
4. **Classificação por tabuleiro**, TRF com `013`, relatório.
5. **N tabuleiros** (3, 4...) e reservas, se houver demanda.

## Testes

- Vitest: cálculo de placar do match, desempates de equipe, serialização do TRF de equipes com `BBW/BBD`, Berger de equipes.
- Fixtures da engine com 6, 7 e 8 duplas por 5 rodadas, conferindo que não repete confronto.
- E2E: criar torneio de duplas, montar 4 duplas, gerar, lançar e encerrar 3 rodadas, conferir a classificação.

## Decisões em aberto

1. Critério principal padrão: pontos de match (sugerido) ou de tabuleiro?
2. Valor do bye da equipe: vitória (2 pontos de match, 2 de tabuleiro), empate, ou configurável com qual padrão?
3. Ordem de tabuleiro fixa no torneio todo (sugerido para duplas) ou escolhida a cada rodada?
4. Numeração de mesa: por confronto ("Mesa 3 · Tab. 1", sugerido) ou mesas físicas corridas (5 e 6)?
5. Categoria da dupla: definida pelo organizador ou calculada pelos membros (por exemplo, idade do mais velho)?
6. Precisa de classificação por tabuleiro já na primeira entrega?
