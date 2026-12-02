# CLAUDE.md — Gambito Torneios (`chess-viewer`)

Guia para trabalhar neste repositório Next.js, Supabase e Vercel. Confira a implementação e a definição mais recente das funções no banco ao mexer no comportamento de um recurso.

## Modos de torneio

- **`native`**. O site gerencia inscrições, equipe, emparceiramento e resultados.
- **`imported`**. O site exibe o torneio sincronizado pelo `../cron-import`. A importação é restrita ao Dev (`role='admin'`).
- **`app`**. O Gambito Lite (`../gambito-lite`) gerencia o torneio no Android. O site exibe a publicação com os UUIDs do app. O backup em `lite_tournaments` é privado do dono. `lite_publish` grava a publicação e `/api/lite/*` usa autenticação Bearer.
- Recursos de edição do torneio nativo exigem `mode === 'native'`. A visão somente leitura vale para `imported` e `app`.

## Banco, permissões e identidade

- Transições estruturais de inscrição e rodada passam pelas RPCs do Postgres. Preserve as regras de autorização e consistência existentes ao alterar status, participantes, emparceiramentos ou resultados.
- `standings` é a fonte da classificação. Pontos, posições e desempates espelhados em `tournament_players` são atualizados por `sync_player_scores_from_standings`. Em recálculos, atualize os pontos de todos antes de calcular desempates que dependem dos adversários.
- O status exibido vem de `tournament_display_status`, usado nas consultas públicas. `refresh_tournament_statuses` concentra as transições automáticas por data. A interface traduz o status recebido. Mantenha a conclusão exibida de um importado separada do status persistido que controla a sincronização do robô.
- Use RLS nas tabelas sensíveis e os helpers de acesso do banco. Funções `SECURITY DEFINER` fixam `search_path = public, pg_temp`, usam referências qualificadas como `auth.uid()` e preservam as checagens de autorização e permissões de execução ao serem recriadas.
- Rotas de API usam `lib/api/guards.ts` (`requireUser`, `requireAdmin`, `requireTournamentOwner`, `requireCronSecret`) conforme a operação. Verifique o acesso antes de baixar URLs ou processar arquivos. Trate erros internos sem enviar a mensagem bruta do banco ao cliente.
- Contas logadas podem criar torneios e séries, com limites definidos pelo plano. O perfil global distingue admin das demais contas. A conta guarda só o nome (login Google). `is_organizer`, `is_arbiter`, `is_participant` e as colunas de jogador de `user_profiles` (028) não são mais usados pelo site.
- A equipe do torneio é definida em `tournament_staff`. Convites só concedem acesso de gestão após aceite. Use `invite_staff` e `respond_staff_invite`. A atribuição em `board_arbiters` é opcional, por mesa e grupo, e persiste entre rodadas. Em mesa assumida, o árbitro responsável ou um organizador lança o resultado.
- **Jogadores da conta** (`account_players`, migration `20261130120000`): a conta cadastra ela mesma (`relation='self'`, no máximo um) e outras pessoas (`'other'`: filhos, alunos) em `/minha-area/jogadores` (API `/api/me/account-players`). A ficha é privada (RLS do dono) e não cria `players` até a primeira inscrição aprovada. CBX/FIDE já conhecido aponta a ficha para o cadastro global na hora (`match_account_player`, só por ID) e o histórico aparece na Minha área. Boas-vindas "Quem vai jogar?" (`WhoPlaysCard`) no Painel e na Minha área enquanto a conta não tem jogador.
- **Professor** (migration `20261201230000`, [plano](docs/plano-perfil-professor.md)): `user_profiles.is_teacher` liga a área em `/grupos` (escolas `teacher_schools`, grupos Escola/Turma/Particulares). Aluno é ficha `relation='student'`, não exclusiva de um professor; membro de grupo é ficha ou jogador do cadastro. Inscrição aprovada de aluno liga a ficha ao cadastro, mas não cria `user_player_links` para o professor. Limite de alunos distintos só vale com `teacher_billing_enabled`.
- **Inscrição**: o formulário oferece os jogadores da conta (`account_player_id`) ou "Outra pessoa", com opção de salvar na conta (`save_to_account`). O banco confere que a ficha é da conta que envia (`ACCOUNT_PLAYER_NOT_OWNED`). A inscrição não grava mais nada em `user_profiles`. `registrant_choice`: `account_player`, `other` (logado sem ficha: a aprovação não vincula a conta) ou nulo (anônimo ou formulário antigo).
- `user_player_links` liga a conta ao cadastro global do jogador, com `relation` `self`/`other`: uma conta tem no máximo um "eu" verificado e quantos "outros" quiser. A aprovação de inscrição feita pela ficha cria o vínculo verificado. Check-in, foto e relatório exigem vínculo verificado; histórico e avisos de partida valem também para o jogador da ficha. Use a identidade vinculada em vez de inferir pelo nome.
- Inscrições públicas usam `POST /api/registrations`. A rota gera o UUID, insere com o cliente de sessão sem encadear `.select()` e lê via cliente administrativo apenas `id`, `payment_status` e `is_waitlisted` do registro recém-criado. A tabela de inscrições tem dados pessoais e não tem leitura pública.
- O limite de vagas conta participantes ativos e inscrições pendentes fora da fila. A alocação e a promoção FIFO da fila usam o lock do torneio no banco. Check-in usa `set_my_checkin` ou `set_player_checkin`.
- Um torneio publicado não listado é acessível por link, inclusive na TV. `is_public` controla a descoberta nas listas. A leitura pública de rodadas se limita a `ongoing` e `finished`. Preserve a proteção de rascunhos, inscrições e comprovantes.

## Rodadas, resultados e classificação

- A criação define a classificação e inicia com o grupo de emparceiramento Absoluto. A configuração dos grupos fica na aba Emparceiramento. Cada participante nativo precisa de `pairing_group_id`. Em modo personalizado, a publicação exige grupos e categorias devidamente mapeados.
- A classificação absoluta é transversal (`has_absolute_classification`). O grupo Absoluto define quem joga com quem. Categorias de premiação são uma partição, distinta dos grupos de emparceiramento. Exiba seletor de grupos quando houver mais de um. No recorte de uma categoria específica, o cabeçalho já identifica a categoria. No Absoluto e Feminino transversal, mantenha a categoria por jogador.
- Iniciar torneio gera o ranking inicial. A primeira rodada é gerada manualmente, após revisar ausências. Se participantes ou ausências mudarem, preserve o rascunho para revisão e solicite a atualização do emparceiramento antes de publicar. Informe que a atualização substitui trocas manuais.
- No suíço, bye automático vale 1 ponto. A folga solicitada vale ½ ponto apenas na primeira rodada e se habilitada. O pedido de zero é `not_paired` com `bye_kind='requested_zero'`. Use `lib/pairing/requested-bye.ts` na UI, na geração e no TRF. Preserve byes históricos e a regra de entrada tardia.
- Publicar uma rodada não muda o status do torneio. O resultado publicado atualiza a classificação parcial na mesma transação. Pareamentos publicados ficam protegidos contra edição de confrontos. `return_round_to_draft` é restrito à última rodada nativa do grupo e exige confirmação explícita para remover resultados. Preserve mesas, byes e PGNs e mantenha a auditoria.
- O painel de resultados privilegia nomes completos, mesa e alvos de toque. Os controles permanecem disponíveis enquanto a rodada permitir edição, com opção selecionada e vencedor destacados. A prévia do resultado é por mesa e reverte só a gravação que falhou. Encerrar aguarda as gravações pendentes.
- Todos os placares preenchidos não encerram a rodada. Após `finish_round`, a tela abre a preparação da próxima rodada e preserva o grupo, sem gerar emparceiramento automático. Na última rodada, a função pode encerrar o torneio quando todos os grupos previstos estiverem concluídos.
- Desempates de suíços nativos e do app usam a regra de partidas não jogadas implementada em `recalculate_standings`. Rodada pendente não é ausência. Rascunho não pontua. Vitórias e partidas jogadas seguem o tabuleiro, e o progressivo considera as rodadas iniciadas. Evite recalcular importados e históricos em massa.
- No nativo, o rating de mesa segue `rating_kind`, com vazio quando não existe rating do ritmo. Nos importados, use o rating nacional da participação quando disponível e o FIDE específico da participação. `time_control_kind` classifica o ritmo para busca, alertas e estatísticas.
- A exclusão de participante atinge apenas o vínculo no torneio e exige confirmação nominal. Preserve o jogador global, outros torneios e o histórico financeiro. Partidas vinculadas bloqueiam a exclusão. Depois de excluir um recurso, navegue para uma rota válida e mantenha a tela em transição até sair.
- A interface de anexar PGN no nativo fica na aba Rodadas, em mesas jogáveis de rodadas encerradas. A API de PGN exige gestor autorizado e rodada publicada. A leitura dos lances exige login.

### Motor de emparceiramento

- O bbpPairings roda como WASM em Node, com instância por chamada. Preserve os artefatos versionados e use `scripts/build-bbppairings.sh` quando precisar regenerá-los. O build usa `-fexceptions`.
- `lib/pairing/trf/serialize.ts` centraliza TRF(bx). Use `serializeForPairing` para a engine, com `XXC white1|black1`, e `serializeForExport` para a exportação completa. Duplo WO mantém o adversário com cor `-`. O retorno `1` da engine indica ausência de pareamento válido. O TRF exportado requer revisão para homologação.
- Referências: [requisitos](docs/requisitos-torneios-nativos.md), [design técnico](docs/design-tecnico-torneios-nativos.md), [motor WASM](docs/spike-f0-wasm.md) e [QA de WO e byes](docs/qa/correcao-suico-wo-bye-2026-10-28.md).

## TV, pódio e notificações

- O painel da TV usa lista compacta de mesas. Só a área de conteúdo rola. Preserve os modos Só rodada, Só classificação e Alternar, a pausa e a preferência por movimento reduzido.
- A TV recebe invalidação por Broadcast com payload vazio e mantém consulta de segurança. A leitura é anônima e busca apenas rodadas publicadas. Refresh mantém rolagem e seleção. Encerrar a rodada exibe a classificação até a próxima publicação. Uma vitória nova anima uma vez e, no modo Alternar ativo, pode levar primeiro às mesas.
- O pódio é restrito ao Dev, incluindo o modo na TV, o atalho, as medalhas na classificação final e o proxy de fotos. Use a classificação final e os recortes reais de grupo e categoria. Oculte posições vazias. As fotos ficam em bucket privado. Só a conta com vínculo verificado envia (Minha área) e escolhe onde aparecem (`player_photo_permissions`: pódio e perfil público). O proxy do pódio e a rota pública do perfil (`/api/players/[id]/photo`) conferem a permissão. Sem foto, use o peão. Música é local e só toca por ação do usuário.
- O logo Chess And Kids pertence ao torneio original autorizado por ID em `lib/tournament/branding.ts`. Cópias com o mesmo nome não herdam o logo.
- Publicar rodada avisa os inscritos nas notificações do torneio. Lançar resultado avisa apenas seguidores de algum jogador da mesa. Encerrar avisa após a confirmação. Limpar, reabrir e voltar ao rascunho não disparam aviso. Preserve a deduplicação por evento e publicação. Torneios não listados podem notificar.
- Uma linha web de `push_subscriptions` por endpoint pode ter um torneio e uma conta. Desativar um canal preserva o outro e só faz `unsubscribe()` quando o servidor retorna `kept=false`. Alertas de torneio usam `time_control_kind`, combinam torneios públicos e calendário CBX e entregam só novidades.
- Referências: [QA de rodadas e TV](docs/qa/rodadas-tv-transicoes.md), [apresentação da TV](docs/qa/tv-lista-compacta.md), [notificações de rodada](docs/qa/notificacoes-por-evento-2026-10-30.md).

## Importações e séries

- O importador vive em `../cron-import`. O botão do Dev sincroniza no momento da chamada usando `chess-viewer-cron-import`, fixado a um commit no `package.json`, com a mesma trava do robô. Ao atualizar a versão, atualize também o lockfile.
- A descrição de um importado contém `Resultados oficiais:` com um link por site de origem, inclusive quando há vários grupos. Preserve texto escrito pelo organizador. Consulte a [skill de importação](.claude/skills/import-chess-results/SKILL.md).
- O robô guarda EloI e EloN na participação. O `players.rating_std` global conserva o rating nacional mais recente pela data, evitando regressão ao sincronizar torneios antigos.
- A aba Por cidade depende de `show_city_ranking`. Valide municípios contra a lista IBGE e use UF para resolver homônimos. Em séries do Festival da Criança, some pódios das etapas e destaque o pódio do festival. Quando a coluna inteira de uma etapa estiver sem notas na planilha oficial, o cálculo provisório usa o regulamento e fica identificado como pendente de confirmação. Assim que houver valor oficial na coluna, prevalece a planilha. Fontes em `lib/tournament/city-ranking.ts`, `lib/series/city-medals.ts` e `lib/series/official-ranking.ts`.

## Home e convenções de interface

- `MarketingHome` é compartilhada por visitantes e usuários logados. O dashboard do organizador ocupa o lugar do hero e preserva as demais seções. Logados podem voltar à home sem redirecionamento ao último torneio. Use os layouts compartilhados para cabeçalhos e abas.
- O anúncio do Miguel no Reino do Xadrez usa `promo_banner_enabled`. Aparece depois da lista de torneios da home e no fim das páginas públicas elegíveis de torneio. A pausa de 48 horas é compartilhada por navegador e começa quando o cartão entra na tela. Fechar pausa por sete dias. Os filtros atuais excluem TV, inscrição e iPhone/iPad.
- Componentes no layout raiz que dependem de login usam o estado inicial do servidor durante a hidratação. Use `redirectToLogin()` para login e passe `{ href, locale }` ao `redirect` de `@/i18n/navigation`.
- Faça consultas independentes em paralelo. Reaproveite a busca de dados do torneio no mesmo request com `getTournamentPageData` e `cache()`. Use o status e os overrides do servidor em rótulos, cores e ações.

## Cobrança, histórico e suporte

- Mocks da Asaas ficam limitados a ambientes não produtivos. A cobrança e a liberação de benefícios usam a confirmação do servidor. Valores e flags vêm do banco. Preserve o histórico de inscrições pagas, conciliações e repasses.
- A chave Asaas iniciada por `$` usa escape `\$` no `.env.local` para o Next. O cliente remove a barra inicial para suportar scripts com `node --env-file`. Na Vercel, use o valor sem escape. Mantenha credenciais em variáveis de ambiente e os arquivos locais de segredos fora do Git.
- `billing_enabled` é o controle global. `organizer_billing_enabled` e `player_history_billing_enabled` têm ativação independente. Quando habilitado, o limite do Organizador exige assinatura ativa do dono para incluir participantes acima de 20 e isenta torneio de admin ou ação de admin. O histórico consolidado exige assinatura ativa com o benefício correspondente e isenta o Dev. Perfil básico e resultados por torneio seguem suas próprias regras de acesso. Confira as flags do ambiente antes de afirmar disponibilidade. [Organizador](docs/qa/assinatura-organizador.md) · [Jogador+](docs/qa/assinatura-historico-jogadores.md)
- Relatório de desempenho exige conta logada, vínculo verificado, partida com PGN e aceite do responsável quando aplicável. Entregue o PDF por link temporário do bucket privado ao dono ou admin, após confirmar pagamento se houver cobrança. A fila fica em `/admin/relatorios`.
- A conciliação usa o valor pago e o líquido da Asaas e fotografa a taxa de plataforma na inscrição. A taxa reduz o repasse, e a permissão de registrar repasse é do admin. Regras em `lib/finance/settlement.ts`. Os grupos de jogadores são privados do dono e organizam dados já acessíveis à conta.
- O chatbot busca contexto em `docs/kb/` com embeddings e pgvector. `scripts/index-kb.ts` indexa os Markdown. Escalonamento humano mantém a mensagem com `role='assistant'` e registra `is_human` internamente. Perguntas sem resposta e logs de erro são visíveis apenas ao admin. [Plano](docs/plano-chatbot-suporte.md) · [Referência técnica](docs/pendencias-chatbot.md)

## Mudanças, testes e publicação

- **Alteração.** Corrija a causa e prepare a migration quando necessária. Aplicar migrations em ambiente compartilhado e publicar são etapas que dependem do pedido correspondente.
- **Migrations.** Novos arquivos em `supabase/migrations/AAAAMMDDHHMMSS_nome.sql`, idempotentes e com versão única. Use a definição mais recente da função, mantenha seu contrato e seus grants quando aplicável e registre a migration aplicada. Use `node --env-file=.env.local scripts/apply-sql.mjs <arquivo.sql>` e confira o registro com `node --env-file=.env.local scripts/check-migrations.mjs`. `--register-only` vale apenas para SQL comprovadamente aplicado. Os scripts usam `SUPABASE_DB_URL` e a dependência `pg` do projeto.
- **Tipos.** Após mudanças no schema público, regenere `types/database.generated.ts` com `npm run gen-types` e versione junto com a migration. Os tipos de domínio ficam em `types/database.ts`.
- **Testes.** Use `npm run type-check`, `npm run lint` e `npm test`, ou os testes Vitest focados. Para emparceiramento, use `npx vitest run lib/pairing` com as fixtures do motor. Consulte `e2e/` para fluxos de interface. O E2E atual usa o Supabase compartilhado com produção e cria/remove fixtures com credencial privilegiada. Mantenha os testes restritos às próprias fixtures e confirme o ambiente antes de executar testes que escrevem.
- **Homologação.** A branch `homologa` publica preview em `homologa.gambitotorneios.com.br`. O acesso logado usa `LOGIN_ALLOWLIST` e o Asaas usa sandbox. GitHub Actions executa E2E em pull requests para `main`.
- **Produção.** Ao publicar código que lê um schema novo, aplique e verifique primeiro a migration compatível. Faça commit em português e use `main` para produção. GitHub Actions checa tipos, lint e testes antes da Vercel. Confira o resultado do run e do deploy antes de reportar publicação concluída.

Consulte o [README](README.md) para configuração local e [docs/qa](docs/qa/) para roteiros e regressões por recurso. Use este guia para as regras vigentes e os documentos específicos para o contexto de cada mudança.
