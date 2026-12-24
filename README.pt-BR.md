# OpenCandle

[English](README.md) · [العربية](README.ar.md) · [中文](README.zh-CN.md) · [Español](README.es.md) · [日本語](README.ja.md) · [한국어](README.ko.md) · **Português (BR)**

_This translation may lag the English [README](README.md): the measurements, the changelog and the [documentation site](https://saferico.github.io/opencandle/) are maintained in English._

**Gráficos de candles, replay de barras e paper trading num só página local, auto-hospedada. Sem conta, sem chave de API e nada para instalar além do Node.**

[![version](https://img.shields.io/badge/version-0.7.0-2ea44f)](CHANGELOG.md)
![license](https://img.shields.io/badge/license-MIT-2ea44f)
![node](https://img.shields.io/badge/node-%E2%89%A520-339933)
![tests](https://img.shields.io/badge/tests-249%20passing-2ea44f)
![dependencies](https://img.shields.io/badge/dependencies-0-2ea44f)
![PRs](https://img.shields.io/badge/PRs-welcome-2ea44f)

![OpenCandle rodando: um gráfico BTCUSDT de 1h com Bandas de Bollinger, VWAP, RSI e MACD, uma linha de tendência e uma zona desenhadas, depois o replay iniciado e uma compra em papel executada na barra revelada enquanto o painel da conta em papel se atualiza](docs/hero.gif)

[▶ demo.mp4](docs/demo.mp4) · 24.2 s · 1280x800 · H.264 · no audio
[⚖ Comparação com as alternativas](docs/COMPARISON.md)

*Gravado do app rodando, quadro a quadro, não é maquete: indicadores ligados, desenhos colocados, replay iniciado, uma ordem em papel executada durante o replay.*

## Por que isto existe

O TradingView é excelente e a maioria das pessoas começa por lá. Mas as partes que um trader usa todo dia ficam atrás de uma conta, de um plano e do servidor de outra pessoa. E o que você precisa antes de comprar um token pequeno, o contrato por trás do ticker, está em outra aba, dentro de outro produto.

O OpenCandle é a versão que fica com você. Um comando sobe um servidor local, o navegador desenha o gráfico a partir de candles públicos das exchanges, e as checagens do contrato daquele token ficam na mesma janela do gráfico pelo qual você vai operar. Nada sai da sua máquina além dos pedidos de candles.

## Instalação

```bash
npx @saferico/opencandle
```

Abra <http://localhost:8787>. Um comando, sem nada para instalar antes: Node 20 ou superior, sem etapa de `npm install`, sem dependência para baixar. O servidor usa só a biblioteca padrão do Node e o front end é ES modules puros.

De um clone, o mesmo servidor:

```bash
git clone https://github.com/Saferico/opencandle.git && cd opencandle && npm start
```

**Sem Node?** Baixe [`dist/opencandle.html`](dist/opencandle.html) (512 KB) e dê dois cliques. Esse arquivo único é o app inteiro: ele fala direto com as APIs públicas das exchanges, sem servidor, sem instalação e sem conta.

| Variável | Padrão | O que faz |
| --- | --- | --- |
| `PORT` | `8787` | Porta em que o servidor escuta |
| `HOST` | `127.0.0.1` | Endereço de bind. Mantenha no loopback a menos que você coloque sua própria autenticação na frente |
| `OPENCANDLE_AUDIT_ENGINE` | não definido | Comando para um binário local do [saferico-audit-mcp](https://github.com/Saferico/saferico-audit-mcp), se você tiver um |

## Como é

| Captura | O que mostra |
| --- | --- |
| <img src="docs/chart.png" width="420" alt="Gráfico com overlays, indicadores e desenhos"> | **O gráfico.** BTCUSDT de 1h da Binance com SMA, EMA, Bandas de Bollinger e VWAP sobre o preço, RSI e MACD em painéis próprios, uma linha de tendência, um raio, uma zona, um measured move e um nível horizontal desenhados, uma posição long em papel marcada na entrada e a leitura do crosshair no canto superior esquerdo. Tudo aqui é calculado no navegador a partir de candles públicos. |
| <img src="docs/replay.png" width="420" alt="Replay de barras com o futuro escondido e o log de trades"> | **Replay de barras.** O selo do cabeçalho diz `replay`, a linha de status diz `bar 691 / 800` e tudo à direita do último candle revelado está escondido. Duas ordens em papel foram executadas em barras reveladas; o log à direita mostra lado, tamanho, preço de execução, taxa e a barra em que aconteceu. |
| <img src="docs/paper.png" width="420" alt="Painel da conta em papel com posição aberta"> | **Paper trading.** Uma conta virtual de 10.000 USDT por símbolo: patrimônio, caixa, posição aberta, entrada média, P&L não realizado e realizado, taxas pagas, P&L líquido. Ordens executam no último fechamento visível com 0,1% de taxa por lado. |
| <img src="docs/security.png" width="420" alt="Painel de segurança do token para PEPEUSDT com veredito de cautela"> | **O painel de segurança do token.** PEPEUSDT, veredito `Caution` e dez checagens abaixo (honeypot, taxa de compra e venda, privilégios do dono, autoridade de mint, maiores detentores, LP travado, contrato verificado, idade do par, liquidez), cada linha nomeando a fonte que respondeu. O painel carimba o veredito no próprio gráfico. |
| <img src="docs/split.png" width="420" alt="Quatro painéis numa tela"> | **Quatro painéis.** BTCUSDT 1h, ETHUSDT 15m, SOLUSDT 4h e BTCUSDT 1d ao mesmo tempo, cada um com seus indicadores, desenhos, alertas e conta em papel. O painel em foco comanda a barra de ferramentas, os botões de ordem e o replay. |
| <img src="docs/script.png" width="420" alt="Um indicador personalizado escrito na aba Script"> | **Indicadores personalizados.** Um script de nove linhas, `EMA spread (9-21)`, adicionado pela aba Script e desenhado no próprio painel abaixo do gráfico, exatamente como um indicador embutido. |
| <img src="docs/book.png" width="420" alt="Livro de ofertas com dez níveis de cada lado"> | **Livro de ofertas.** Dez níveis de cada lado com barras de tamanho, melhor compra e venda e o spread, da mesma cadeia de provedores públicos dos candles, atualizado a cada dois segundos enquanto a aba está aberta. |
| <img src="docs/arabic.png" width="420" alt="A interface inteira invertida da direita para a esquerda em árabe"> | **Árabe.** Um clique inverte a interface inteira da direita para a esquerda: layout, painéis, barra de ferramentas, rótulos dos eixos e datas. Inglês e árabe ficam guardados no navegador. |

## O que tem dentro

| | Recurso | Detalhe |
| --- | --- | --- |
| 📈 | **Oito tipos de gráfico** | Candles, Heikin Ashi, barras OHLC, Renko, Point & Figure, linha, área e baseline, todos na mesma linha do tempo para desenhos, alertas e replay ficarem no lugar. |
| 🧮 | **31 indicadores** | SMA, EMA, Hull MA, Bollinger, Keltner, Donchian, Ichimoku, Supertrend, Parabolic SAR e VWAP sobre o preço; RSI, MACD, ATR, Estocástico, ADX/DMI, CCI, Williams %R, OBV, MFI, Aroon, TRIX, Ultimate Oscillator, Chaikin Money Flow, ROC e Momentum em painéis próprios. Cada um com seus parâmetros e cor, calculado sem olhar o futuro. |
| ✏️ | **Onze ferramentas de desenho** | Linha de tendência, raio, nível horizontal, linha vertical, zona retangular, retração de Fibonacci, measured move, seta, elipse, nota de texto e mão livre. Salvas por símbolo e período no navegador. |
| ⏯️ | **Replay de barras e de ticks** | Avance pelo histórico uma barra por vez com o futuro escondido, ou reproduza os trades reais que a exchange ainda serve (8.000 trades agregados por carga) um a um, aplicados ao candle em formação. |
| 💰 | **Paper trading** | 10.000 USDT por símbolo, ordens a mercado no último fechamento visível, 0,1% de taxa por lado, uma posição líquida, sem alavancagem, um log de trades e um reset que pede confirmação duas vezes. Não existe caminho de código que possa enviar uma ordem real. |
| 🛡️ | **Painel de segurança do token** | DexScreener, GoPlus e honeypot.is, perguntados sobre o contrato por trás do ticker, casados com o gráfico por preço e não só pelo ticker. Quatro vereditos possíveis, e `unknown` nunca é preenchido com um palpite. |
| 🖼️ | **Cartão para compartilhar** | Um clique escreve um PNG de 1200×630 do gráfico como está, com o veredito impresso nele. |
| 📤 | **Exportação** | Desenhos em JSON, trades em CSV. |
| 🔔 | **Alertas de preço** | Um nível acima ou abaixo do preço atual, desenhado no gráfico, com um toast e uma notificação do sistema quando é cruzado, ao vivo ou durante o replay. |
| ⌨️ | **Teclado primeiro** | Uma tecla por ferramenta de desenho (`T`, `R`, `H`, `V`, `B`, `F`, `M`, `A`, `E`, `X`, `P`), `Delete` para remover, `Esc` para cancelar, setas para mover, roda para ampliar. |
| 📡 | **Atualizações ao vivo** | Server-Sent Events: o servidor segura o socket da exchange e repassa cada candle fechado ou em formação, então o navegador nunca fala direto com uma exchange. |
| 🗂️ | **Lista de acompanhamento e comparação** | Os símbolos que te interessam com preço ao vivo e variação de 24h, mais um overlay de comparação que troca o eixo de preço para percentual. |

### Novidades na 0.7.0

- **Stop móvel (trailing stop):** no paper trading e no backtest; segue o melhor preço pela porcentagem que você escolher, nunca volta e só anda depois que o candle fecha.
- **Contagem regressiva do candle:** o tempo até o fechamento do candle atual, abaixo do preço no eixo.
- **Schiff e Schiff modificada:** duas variantes da forquilha, trocadas pela lista de objetos.
- **Lista de atalhos:** `?` mostra todos os atalhos de teclado, gerados a partir das próprias ferramentas.

### Novidades na 0.6.0

- **Painéis vinculados:** até quatro painéis com ativos ou tempos gráficos diferentes compartilham a hora do cursor e o zoom; mova um e os outros acompanham.
- **Forquilha de Andrews e extensão de Fibonacci:** duas ferramentas de três pontos, e a forquilha aceita alerta.
- **Layout para celular:** a barra de ferramentas vai para baixo do gráfico, os painéis se empilham e os menus ocupam a largura toda.
- **Acesso na rede local com token:** com `HOST=0.0.0.0` o servidor pede um token antes de servir qualquer coisa.

### Novidades na 0.5.0

- **Alertas com a aba fechada:** o servidor confere os alertas a cada minuto e envia para Telegram, Discord, Slack ou qualquer webhook HTTPS, de graça e sem conta.
- **Padrões de candle e níveis:** 17 padrões (engolfo, martelo, estrelas, soldados...) e suporte e resistência automáticos a partir de topos e fundos confirmados.
- **Scripts isolados:** seus indicadores e estratégias rodam num Web Worker sem acesso à página, ao armazenamento ou à rede, e param após 1,5 s.
- **Screener ampliado:** amplitude do mercado e mapa de correlação de até 20 símbolos, e **visão de todas as contas de papel** pelo preço atual.

### Novidades na 0.4.0

- **Backtests mais robustos:** walk-forward (otimiza no início do histórico e testa a melhor configuração no resto), Monte Carlo com 1.000 reordenações das operações e a mesma estratégia nos 30 pares mais negociados ou na sua lista de uma vez.
- **Alertas em desenhos:** quando o preço cruza uma linha horizontal, uma tendência, um canal ou uma zona.
- **Desfazer e refazer** desenhos com Ctrl+Z e Ctrl+Shift+Z, e **escala logarítmica**.
- **Exportar e importar o espaço de trabalho** inteiro em um arquivo; scripts importados chegam desligados.
- **Mais fontes de dados:** Bybit e Gate.io na cadeia de reserva, e **instalável como app (PWA)**.

### Novidades na 0.3.0

- **Backtester de estratégias:** seis estratégias prontas (cruzamento de médias, reversão RSI, cruzamento MACD, reversão Bollinger, rompimento Donchian, Supertrend) ou seu próprio script `signals()`, com taxa, slippage, tamanho de posição, vendas a descoberto, stop loss e take profit. Um sinal no fechamento é executado na abertura do candle seguinte. Lucro líquido contra comprar e segurar, drawdown máximo, taxa de acerto, profit factor, Sharpe, curva de capital, cada operação no gráfico, exportação CSV e um otimizador de dois parâmetros.
- **Ordens pendentes:** limite e stop, stop loss e take profit na ordem ou na posição aberta, desenhados no gráfico e executados ao vivo e no replay.
- **Screener:** os 30 pares mais negociados ou sua lista, com RSI, variação, volume relativo, ATR, tendência e filtros prontos.
- **Indicadores novos:** Stochastic RSI, pivôs, ZigZag, VWMA, DEMA, TEMA e perfil de volume com POC e área de valor.
- **Desenhos novos:** canal paralelo e caixa de posição comprada/vendida com alvo, stop e relação risco/retorno.

## Números medidos

Cada número abaixo foi medido no código deste repositório, na máquina indicada sob a tabela. Nada aqui é estimativa.

| O quê | Número | Como foi medido |
| --- | --- | --- |
| Início a frio do servidor | **81 ms** (mediana de 5) | `node server.js` num processo vazio; o cronômetro para quando `/api/meta` responde `200` pela primeira vez |
| 1.000 candles por HTTP | **132 ms**, 84,7 KB | `GET /api/candles?symbol=BTCUSDT&interval=1h&limit=1000` do localhost, mediana de 5 requisições mornas; a primeira, fria, levou 647 ms |
| Carregar a página até o gráfico desenhado | **776 ms** (mediana de 5) | Chrome headless, do início da navegação até o rótulo do provedor (`Binance · BTCUSDT`) aparecer no cabeçalho, ou seja, dados chegaram e o gráfico desenhou |
| Os 31 indicadores, 1.000 barras | **3,0 ms** | uma passagem de `computeIndicator` sobre todos os indicadores nas mesmas 1.000 barras, mediana de 20 passagens, no Node |
| Indicador mais lento | **Ichimoku, 0,50 ms** | mesma execução; depois ADX/DMI com 0,46 ms e Keltner com 0,32 ms |
| Suíte de testes | **249 testes, 3241 ms** | `npm test`, a própria medição do test runner do Node |
| Build de arquivo único | **276.828 bytes** | `stat dist/opencandle.html`, gerado por `npm run build` |
| Código | **6.978 linhas de JS**, 531 de CSS, 256 de HTML, 804 de testes | `wc -l` sobre `public/`, `lib/`, `server.js` e `build.mjs`; testes contados à parte |
| Dependências de execução | **0** | `package.json` não tem `dependencies` nem `devDependencies`; não existe etapa de `npm install` |

Máquina: uma vCPU Intel Xeon Platinum 8375C, 2 GB de RAM, Linux, Node 22.24.0. Os dois números de rede dependem de a exchange responder, não do app: em outra rede serão diferentes, e numa rede dos Estados Unidos a Binance responde `451` e a cadeia de provedores cai para OKX, Kraken ou Coinbase.

## Como funciona

O diagrama abaixo é gerado a partir da árvore de módulos por `docs/gen-architecture.mjs`: os nós são os arquivos deste repositório e as setas são as importações que existem de verdade entre eles. O mesmo grafo, com o número de linhas por módulo, está em [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).

```mermaid
flowchart TD
  subgraph lib["lib"]
    lib_audit_mcp_js["audit-mcp.js"]
    lib_providers_js["providers.js"]
    lib_security_js["security.js"]
  end
  subgraph public["public"]
    public_app_js["app.js"]
    public_backtest_js["backtest.js"]
    public_chart_js["chart.js"]
    public_data_js["data.js"]
    public_i18n_js["i18n.js"]
    public_indicators_js["indicators.js"]
    public_paper_js["paper.js"]
    public_screener_js["screener.js"]
    public_scripts_js["scripts.js"]
    public_sw_js["sw.js"]
    public_workspace_js["workspace.js"]
  end
  subgraph root["root"]
    build_mjs["build.mjs"]
    server_js["server.js"]
  end
  lib_security_js --> lib_audit_mcp_js
  public_app_js --> public_chart_js
  public_app_js --> public_indicators_js
  public_app_js --> public_paper_js
  public_app_js --> public_scripts_js
  public_app_js --> public_data_js
  public_app_js --> public_backtest_js
  public_app_js --> public_screener_js
  public_app_js --> public_workspace_js
  public_app_js --> public_i18n_js
  public_backtest_js --> public_indicators_js
  public_backtest_js --> public_scripts_js
  public_chart_js --> public_indicators_js
  public_data_js --> lib_providers_js
  public_data_js --> lib_security_js
  public_screener_js --> public_indicators_js
  public_scripts_js --> public_indicators_js
  server_js --> lib_security_js
  server_js --> lib_providers_js
```

## Arquitetura

Um processo, sem dependências, sem etapa de build para o servidor. O navegador cuida dos pixels; o servidor cuida da rede.

```
server.js              servidor HTTP, arquivos estáticos, proxy de candles, relay ao vivo por SSE
├── lib/providers.js   adaptadores Binance → OKX → Kraken → Coinbase, busca de símbolos, Yahoo para ações
├── lib/security.js    checagens DexScreener + GoPlus + honeypot.is, cache de cinco minutos, veredito
└── lib/audit-mcp.js   motor local opcional saferico-audit-mcp por stdio, nunca baixado

public/index.html      a interface inteira
├── public/chart.js    motor de canvas: candles, painéis, eixos, crosshair, desenhos
├── public/indicators.js  31 indicadores, funções puras, compartilhados com os testes
├── public/paper.js    livro de paper trading, sem DOM, compartilhado com os testes
├── public/scripts.js  o executor de indicadores personalizados e seus exemplos
├── public/data.js     uma forma de dados sobre o proxy do servidor ou a chamada direta à exchange
├── public/i18n.js     strings em inglês e árabe
└── public/app.js      estado, carregamento de dados, ferramentas, replay, paper, livro, alertas, split

build.mjs              empacota o acima em dist/opencandle.html para o caso sem Node
test/                  suítes node --test sobre indicadores, livro, provedores, segurança, scripts
```

Três regras sustentam o desenho:

1. **O caminho dos dados de mercado é trabalho do servidor.** O navegador pede candles numa forma só, e o servidor decide qual exchange pública responde. É por isso que o app continua funcionando num país onde uma exchange é bloqueada, e por isso a página nunca precisa de um cabeçalho CORS de exchange.
2. **A matemática não tem DOM.** Indicadores e o livro de paper são módulos puros, então o navegador e a suíte rodam exatamente o mesmo código. Todo indicador devolve `null` enquanto aquece e o valor `i` só lê valores `0..i`; um teste garante que um prefixo da série produz valores idênticos, então nenhum indicador pode ler o futuro sem ser notado.
3. **O arquivo único é gerado, não mantido.** `npm run build` embute os mesmos fontes, então o arquivo que você baixa e o servidor que você roda não podem divergir.

## O que isto não é

Uma lista honesta, porque "alternativa ao TradingView" carrega mais peso do que um repositório deveria.

- **O painel de segurança é um primeiro passo, não uma auditoria.** Cobre as chains que as três APIs cobrem, só está tão fresco quanto o cache de cinco minutos, e um veredito limpo não é promessa. Um token sem par no DexScreener não pode ser checado de forma alguma.
- **Só papel.** Sem chaves de exchange, sem requisições assinadas, sem ordens reais.
- **Sem contas e sem sincronização na nuvem.** Desenhos e contas em papel vivem no `localStorage` do seu navegador; limpar os dados do site limpa eles.
- **No máximo quatro painéis**, sem crosshair vinculado e sem zoom sincronizado entre eles.
- **Um livro de ofertas básico, não uma escada de DOM.** Dez níveis por lado, sem mapa de calor, sem fita.
- **31 indicadores e um pequeno executor de scripts, não um marketplace.** Sem linguagem tipo Pine, sem biblioteca da comunidade.
- **O replay de ticks cobre só o passado recente.** 8.000 trades agregados por carga são minutos a horas dependendo do par, não anos.
- **Ações e FX funcionam pelo endpoint público do Yahoo**, que é não oficial e limita por IP. O build de arquivo único fica só em cripto, porque uma página aberta do disco não consegue ler o Yahoo entre origens.
- **Sem layout para celular** além de uma barra lateral recolhível.

## Roteiro

Nada abaixo é declarado pronto. É a ordem em que as lacunas acima seriam fechadas.

- [ ] Crosshair vinculado e zoom sincronizado entre os quatro painéis
- [ ] Canais paralelos e pitchforks na barra de desenho
- [ ] Um layout para celular, não só uma barra lateral recolhível
- [ ] Uma exportação de desenhos que possa ser reimportada em outra máquina
- [ ] Mais histórico de trades agregados para o replay de ticks, de um provedor que sirva isso
- [ ] Autenticação opcional para quem quer prender o servidor a um endereço de LAN

Um guia mais longo — início rápido, um exemplo trabalhado, as perguntas frequentes e a solução de problemas — está em [docs/GUIDE.md](docs/GUIDE.md).

## Contribuindo

A suíte é o contrato:

```bash
npm test
```

249 testes, sem framework para instalar, cerca de três segundos. Se você adicionar um indicador, adicione o teste dele ao lado dos outros e mantenha a propriedade de não olhar o futuro. Se mexer num provedor, num parser ou num veredito, existe um teste que vai dizer o que você quebrou.

Regras da casa: zero dependências de execução (só a biblioteca padrão), sem etapa de build para o servidor, uma funcionalidade por pull request, e os números deste README são medidos de novo no mesmo pull request se você mudar o que eles medem. Veja [CONTRIBUTING.md](CONTRIBUTING.md).

## Comunidade

- **Issues:** <https://github.com/Saferico/opencandle/issues> é o lugar para reportar um bug, fazer uma pergunta ou propor uma funcionalidade. Não há Discord, nem sala de chat, nem lista de e-mail: este projeto não reivindica uma comunidade que não tem.
- **Segurança:** se você encontrar um jeito de fazer o app fazer algo que não deveria, abra uma issue descrevendo o impacto sem um exploit funcional, e um canal privado será combinado.

## Licença

MIT. Veja [LICENSE](LICENSE). Copyright (c) 2026 SaferICO.

---

**Antes de operar um token, confira o contrato.** Um gráfico limpo não diz nada sobre o código por trás dele. A [SaferICO](https://saferico.com) revisa contratos de tokens e protocolos procurando as falhas que esvaziam carteiras.
