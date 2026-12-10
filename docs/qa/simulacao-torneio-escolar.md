# Simulação de torneio escolar com dois árbitros

Roteiro para repetir, pela interface, um torneio completo com categorias por idade,
inscrição manual e árbitros dividindo as mesas. A mesma sequência está automatizada em
[`e2e/simulacao-torneio.spec.ts`](../../e2e/simulacao-torneio.spec.ts).

## Cenário

- Categorias Sub-7, Sub-9, Sub-11, Sub-13, Sub-15 e Sub-17, cada uma com o próprio
  emparceiramento (suíço, 5 rodadas).
- 8 enxadristas por categoria (48 no total), cadastrados à mão pelo organizador.
- Dois árbitros. Em cada categoria, mesas 1 e 2 com o árbitro A e mesas 3 e 4 com o B.
- Torneio não listado: abre só por link.

## Rodar a versão automática

Fica fora da suíte normal de E2E e só roda com `SIM_TORNEIO=1`. Usa o banco do
`.env.local`, hoje o mesmo da produção. Abre três navegadores invisíveis ao mesmo tempo:
organizador, árbitro A e árbitro B (`--headed` para ver as janelas).

Rode contra uma versão de produção local, não contra o `next dev`. No `next dev` cada tela
compila na primeira visita e, com três navegadores, uma rodada de uma categoria levou de 6
a 13 minutos. Com `next start`, cerca de 1 minuto.

1. Gerar e subir a versão local, com o login por e-mail liberado (deixe este terminal aberto):

```powershell
$env:NEXT_PUBLIC_EMAIL_LOGIN='true'; npx next build; npx next start -p 3000
```

2. Em outro terminal, rodar a simulação (o Playwright reaproveita o servidor da porta 3000):

```powershell
$env:SIM_TORNEIO='1'; $env:E2E_BROWSER_CHANNEL='msedge'; npx playwright test e2e/simulacao-torneio.spec.ts --reporter=line
```

- Leva uns 45 minutos: 10 para inscrever os 48 e cerca de 1 por rodada de cada categoria.
  O log mostra cada passo com o tempo, o endereço do torneio e a tag da simulação
  (ex.: `12101005`).
- Se parar no meio, rode de novo com `$env:SIM_TAG='<tag>'`: retoma de onde parou
  (reaproveita contas, torneio, inscritos, equipe e rodadas já encerradas).
- Contas criadas: `xbr.sim.<tag>.org…`, `xbr.sim.<tag>.arbitro-a…` e
  `xbr.sim.<tag>.arbitro-b…` (@gmail.com fictício), com a senha de teste dos E2E
  (`e2e/utils/test-user.ts`).
- Enxadristas: `Sim <tag> Sub-N Enxadrista 01..08`.
- Capturas de tela em `test-results/simulacao/`.
- Nada é apagado no fim. Para apagar uma simulação:

```powershell
$env:SIM_APAGAR='<tag>'; npx playwright test e2e/simulacao-torneio.spec.ts -g "apagar"
```

Variáveis opcionais: `SIM_TAG` (tag fixa) e `SIM_DATA` (data de início, padrão
`2026-12-20`; o ano define a idade de cada enxadrista).

## Passo a passo manual

### 1. Contas

Três contas: organizador, árbitro A e árbitro B. Use três navegadores ou janelas anônimas,
uma por conta.

### 2. Criar o torneio (organizador)

1. Painel, **Novo torneio**.
2. Classificação: "Por idade?" **Sim**; marque Sub-7, Sub-9, Sub-11, Sub-13, Sub-15 e
   Sub-17. A prévia mostra 6 classificações.
3. Nome, **Número de rodadas** 5, cidade, UF, organizador, ritmo e data de início.
4. Inscrição gratuita: **Sim**.
5. Desmarque **Torneio público** (fica só por link).
6. **Criar torneio**. Abre a aba Emparceiramento; feche o aviso com **Entendi**.

### 3. Emparceiramento por idade

1. Escolha **Por idade** e clique em **Salvar emparceiramento** (aparece "✓ Salvo").
2. Confira: um grupo por categoria (Sub-7 … Sub-17), sem o grupo Absoluto.

### 4. Inscrever os enxadristas

Aba **Inscrições**, botão **+ Inscrever participante**, 8 vezes por categoria:

- Nome completo.
- Ano de nascimento dentro da faixa (torneio em 2026: Sub-7 nascidos em 2019–2020,
  Sub-9 em 2017–2018, Sub-11 em 2015–2016, Sub-13 em 2013–2014, Sub-15 em 2011–2012,
  Sub-17 em 2009–2010).
- Classificação: a sugerida pelo ano; confira se é a categoria certa.
- **Adicionar**.

Na aba **Enxadristas**, cada categoria deve ter 8.

### 5. Equipe

1. Organizador, aba **Equipe**: digite o e-mail do árbitro A, papel **Árbitro**,
   **Convidar**. Repita com o B.
2. Cada árbitro entra na própria conta, abre o **Painel** e clica em **Aceitar** no
   card "Convites para equipe".
3. De volta à Equipe, os dois aparecem como Árbitro.

### 6. Iniciar o torneio

Na visão geral do torneio no painel: **Publicar**, **Abrir inscrições**,
**Encerrar inscrições** (confirme) e **Iniciar torneio** (confirme).

### 7. Rodadas (repita para as rodadas 1 a 5, em cada categoria)

Organizador, aba **Rodadas**, escolha a categoria:

1. **Gerar rodada N de 5**, confira as 4 mesas e clique em **Publicar rodada**.
2. Abra **Lançar resultados**.
3. Só na rodada 1: em cada mesa, no seletor **atribuir…**, escolha o árbitro A nas mesas
   1 e 2 e o árbitro B nas mesas 3 e 4. A atribuição vale para as próximas rodadas da
   mesma categoria.

Árbitros, cada um no seu navegador, na mesma tela de resultados:

4. As mesas dele aparecem como "⚖️ Sua mesa", com os botões Brancas, Empate e Pretas.
5. As mesas do colega aparecem sem botões, com o aviso "Mesa atendida por…".
6. Lança o resultado das próprias mesas.

Organizador:

7. Recarrega a tela, confere 4/4 e clica em **Encerrar rodada**.

Ao encerrar a 5ª rodada de todas as categorias, o torneio passa a "Encerrado".

### 8. Conferência

- A classificação pública (`/torneios/<slug>/classificacao`) mostra as 6 categorias.
- Em cada categoria, a soma dos pontos é 20 (4 partidas × 5 rodadas).
- Nenhum enxadrista enfrentou o mesmo adversário duas vezes.
- O árbitro não conseguiu lançar mesa do colega. Organizador lança em qualquer mesa.
