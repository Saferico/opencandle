# OpenCandle

**English** · [العربية](README.ar.md) · [中文](README.zh-CN.md) · [Español](README.es.md) · [日本語](README.ja.md) · [한국어](README.ko.md) · [Português (BR)](README.pt-BR.md)

**Self-hosted candlestick charts, bar replay and paper trading in one local page, with no account, no API key and nothing to install but Node.**

[![version](https://img.shields.io/badge/version-0.7.0-2ea44f)](CHANGELOG.md)
[![docs](https://img.shields.io/badge/docs-saferico.github.io%2Fopencandle-1f6feb)](https://saferico.github.io/opencandle/)
[![CI](https://github.com/Saferico/opencandle/actions/workflows/ci.yml/badge.svg)](https://github.com/Saferico/opencandle/actions/workflows/ci.yml)
![license](https://img.shields.io/badge/license-MIT-2ea44f)
![node](https://img.shields.io/badge/node-%E2%89%A520-339933)
![tests](https://img.shields.io/badge/tests-249%20passing-2ea44f)
![dependencies](https://img.shields.io/badge/dependencies-0-2ea44f)
![PRs](https://img.shields.io/badge/PRs-welcome-2ea44f)

> CI runs Linux and Windows on every push, and macOS on a nightly schedule. Hosted macOS runners are often unavailable, and a job that never started should not paint the branch red.

![OpenCandle running: a BTCUSDT 1h chart with Bollinger Bands, VWAP, RSI and MACD, a trendline and a zone drawn on it, then bar replay started and a paper buy filled at the revealed bar while the paper account panel updates](docs/hero.gif)

[▶ demo.mp4](docs/demo.mp4) · 24.2 s · 1280x800 · H.264 · no audio
[📖 Documentation](https://saferico.github.io/opencandle/) · [⚖ Comparison with the alternatives](docs/COMPARISON.md) · [📦 Releases](https://github.com/Saferico/opencandle/releases)

*Recorded from the running app, frame by frame, not mocked up: indicators on, drawings placed, bar replay started, a paper order filled during the replay.*

## Why this exists

TradingView is excellent and most people start there. But the parts a trader actually uses every day sit behind an account, a plan, and someone else's server. And the thing you need before buying a small token, the contract behind the ticker, is in a different tab, behind a different product.

OpenCandle is the version you keep. One command starts a local server, your browser draws the chart from public exchange candles, and the token's contract checks sit in the same window as the chart you are about to trade off. Nothing leaves your machine except the candle requests themselves.

## Install

```bash
npx @saferico/opencandle
```

Open <http://localhost:8787>. One command, nothing to install first: Node 20 or newer, no `npm install` step, no dependencies to download. The server uses only the Node standard library and the front end is plain ES modules.

From a clone, the same server:

```bash
git clone https://github.com/Saferico/opencandle.git && cd opencandle && npm start
```

**No Node?** Open <https://saferico.github.io/opencandle/opencandle.html>, or download [`dist/opencandle.html`](dist/opencandle.html) (512 KB) and double-click it. That single file is the whole app: it talks to the public exchange APIs directly from the page, with no server, no install and no account.

| Variable | Default | What it does |
| --- | --- | --- |
| `PORT` | `8787` | Port the server listens on |
| `HOST` | `127.0.0.1` | Bind address. Keep it on loopback unless you put your own auth in front |
| `OPENCANDLE_AUDIT_ENGINE` | unset | Command for a local [saferico-audit-mcp](https://github.com/Saferico/saferico-audit-mcp) binary, if you have one |

## What it looks like

| Screenshot | What it shows |
| --- | --- |
| <img src="docs/chart.png" width="420" alt="Chart with overlays, indicators and drawings"> | **The chart.** BTCUSDT 1h from Binance with SMA, EMA, Bollinger Bands and VWAP over the price, RSI and MACD in their own panes, a trendline, a ray, a zone, a measured move and a horizontal level drawn on it, a long paper position marked at its entry, and the crosshair readout in the top left. Everything here is computed in the browser from public candles. |
| <img src="docs/replay.png" width="420" alt="Bar replay with the future hidden and a trade log"> | **Bar replay.** The header badge reads `replay`, the status line reads `bar 691 / 800`, and everything to the right of the last revealed candle is hidden. Two paper orders were filled at revealed bars; the trade log on the right shows each side, size, fill price, fee and the bar it happened on. |
| <img src="docs/paper.png" width="420" alt="Paper account panel with an open position"> | **Paper trading.** A virtual 10,000 USDT account per symbol: equity, cash, open position, average entry, unrealised and realised P&L, fees paid, net P&L. Orders fill at the last visible close with a 0.1% fee per side. |
| <img src="docs/security.png" width="420" alt="Token security panel for PEPEUSDT showing a caution verdict"> | **The token security panel.** PEPEUSDT, verdict `Caution`, and ten checks underneath it (honeypot, buy and sell tax, owner privileges, mint authority, top holders, LP locked, contract verified, pair age, liquidity), each row naming the source that answered. The panel stamps the verdict on the chart itself. |
| <img src="docs/split.png" width="420" alt="Four panes on one screen"> | **Four panes.** BTCUSDT 1h, ETHUSDT 15m, SOLUSDT 4h and BTCUSDT 1d at once, each with its own indicators, drawings, alerts and paper account. The focused pane drives the tool rail, the order buttons and replay. |
| <img src="docs/script.png" width="420" alt="A custom indicator written in the Script tab"> | **Custom indicators.** A nine-line script, `EMA spread (9-21)`, added from the Script tab and drawn in its own pane under the chart, exactly like a built-in one. |
| <img src="docs/book.png" width="420" alt="Order book with ten levels a side"> | **Order book.** Ten levels a side with size bars, best bid and ask and the spread, from the same public provider chain as the candles, refreshed every two seconds while the tab is open. |
| <img src="docs/arabic.png" width="420" alt="The whole interface flipped right to left in Arabic"> | **Arabic.** One click flips the entire interface right to left: layout, panels, tool rail, axis labels and dates. English and Arabic are both remembered in the browser. |

## What is in it

| | Feature | Detail |
| --- | --- | --- |
| 📈 | **Eight chart types** | Candlesticks, Heikin Ashi, OHLC bars, Renko, Point & Figure, line, area and baseline, all on the same timeline so drawings, alerts and replay stay put. |
| 🧮 | **31 indicators and a volume profile** | SMA, EMA, DEMA, TEMA, VWMA, Hull MA, Bollinger, Keltner, Donchian, Ichimoku, Supertrend, Parabolic SAR, VWAP (daily reset), pivot points and ZigZag over the price; RSI, Stochastic RSI, MACD, ATR, Stochastic, ADX/DMI, CCI, Williams %R, OBV, MFI, Aroon, TRIX, Ultimate Oscillator, Chaikin Money Flow, ROC and Momentum in their own panes. A volume-by-price profile of the bars in view, with point of control and 70% value area. Each with its own parameters and colour, computed with no look-ahead. |
| ✏️ | **Fifteen drawing tools** | Trendline, ray, horizontal level, vertical line, rectangle zone, Fibonacci retracement and trend-based Fibonacci extension, Andrews' pitchfork (with Schiff and modified Schiff), measured move, arrow, ellipse, text note, freehand, parallel channel and a long/short position box that shows target, stop, both in percent and the risk:reward ratio, with a draggable stop. Saved per symbol and timeframe in your browser. |
| ⏯️ | **Bar and tick replay** | Step through history one bar at a time with the future hidden, or replay the actual trades the exchange still serves (8,000 aggregate trades per load) one trade at a time, applied to the forming candle. |
| 💰 | **Paper trading** | 10,000 USDT per symbol, market, limit and stop orders, stop loss and take profit on an order or on the open position, and a trailing stop that follows the best price and only moves forward, all drawn on the chart. Pending orders fill when a later bar touches them (at the open on a gap), live, in bar replay and in tick replay. 0.1% fee per side, one net position, no leverage, a trade log and a reset that asks twice. An "All paper accounts" view values every account at the latest price. There is no code path that could place a real order. |
| 🧪 | **Strategy backtester** | Six built-in strategies (MA cross, RSI mean reversion, MACD cross, Bollinger reversion, Donchian breakout, Supertrend) or your own `signals()` script, with fee, slippage, position size, shorts, stop loss, take profit and a trailing stop. A signal on a close fills at the next bar's open. Net profit against buy & hold, max drawdown, win rate, profit factor, Sharpe, exposure, an equity curve, every trade marked on the chart, CSV export, and a grid optimizer over two parameters. |
| 🧭 | **Robust backtests** | Walk-forward: optimize on the first part of the history, then test the winner on the part it never saw, with a degradation score. Monte Carlo: 1,000 reshuffles of the trades for a range of final equity, drawdown and the chance of ending at a loss. Run the same strategy on the 30 most traded pairs or the watchlist in one click and see where it beats buy & hold. |
| 📨 | **Alerts with the tab closed** | Server alerts live in the Node process, are checked every minute against the public candles and go to Telegram, Discord, Slack or any HTTPS webhook. Free, no account, nothing but the alert text leaves your machine, and the page never gets a bot token back. |
| 🕯️ | **Patterns and levels** | 17 candlestick patterns (engulfing, hammer, stars, soldiers, crows, harami, tweezers...) marked on the bar they formed, and support and resistance found from confirmed swing points, clustered by ATR and weighted by touches. Both use only bars that had closed, so they are honest in replay. |
| 🔒 | **Sandboxed scripts** | Custom indicators and strategies run in a Web Worker with no page, storage or network, and are stopped after 1.5 s, so a bad script cannot freeze the tab or read your accounts. |
| 🔎 | **Screener** | The 30 most traded USDT pairs (stablecoins and leveraged tokens left out) or your watchlist, on any timeframe: price, change, RSI, volume against its average, ATR %, trend, and filters for oversold, overbought, MACD crosses, 20-bar breakouts, golden and death crosses and volume spikes, market breadth for the list, and a return-correlation heatmap of up to 20 symbols. Click a row to open it. |
| 🛡️ | **Token security panel** | DexScreener, GoPlus and honeypot.is, asked about the contract behind the ticker, matched to the chart by price rather than by ticker alone. Four possible verdicts, `unknown` never filled in with a guess. |
| 🖼️ | **Share card** | One click writes a 1200×630 PNG of the chart as it stands, with the verdict printed on it. |
| 📤 | **Export and workspaces** | Drawings as JSON, trades and backtests as CSV, and the whole workspace (settings, drawings, alerts, watchlist, scripts, paper accounts) in one file you can import in another browser. Imported scripts arrive switched off until you read them. |
| 📐 | **Log scale and app install** | A logarithmic price axis for long histories, and an installable app (PWA) whose window opens without a network. |
| 🔔 | **Alerts** | A price level, an indicator level, or the price crossing a drawing (horizontal level, trendline, ray, channel zone or pitchfork, from the bell in the Objects tab), with a toast and a desktop notification, live or during replay. |
| ⌨️ | **Keyboard-first** | One key per drawing tool (`T`, `R`, `H`, `V`, `B`, `F`, `G`, `K`, `M`, `A`, `E`, `X`, `P`, `C`, `L`), `Delete` to remove, `Ctrl+Z` / `Ctrl+Shift+Z` to undo and redo drawings, `Esc` to cancel, arrows to pan, wheel to zoom, `?` for the full list. A countdown under the last price shows the time left in the forming bar. |
| 📡 | **Live updates** | Server-Sent Events: the server holds the exchange socket and relays each closed or forming candle, so the browser never talks to an exchange directly. |
| 🔗 | **Linked panes** | Up to four panes on different symbols or timeframes share one crosshair time and one zoom: scroll or zoom one and the others follow to the same stretch of time. One button turns it off. |
| 📱 | **Phone layout and LAN access** | On a phone the tool rail becomes a strip under the chart, panes stack and scroll, and the panels slide over the full width. Bind the server to your LAN with `HOST=0.0.0.0` and it asks for a token before it serves anything ([guide](docs/GUIDE.md#running-on-your-lan)). |
| 🗂️ | **Watchlist and compare** | The symbols you care about with live price and 24h change, plus a compare overlay that switches the price axis to percent. |

## Measured numbers

Every number below was measured on the code in this repository, on the machine named under the table. Nothing here is an estimate.

| What | Number | How it was measured |
| --- | --- | --- |
| Server cold start | **71.8 ms** (median of 5) | `node server.js` in an empty process; the timer stops when `/api/meta` first answers `200` |
| 1,000 candles over HTTP | **127 ms**, 82.7 KB | `GET /api/candles?symbol=BTCUSDT&interval=1h&limit=1000` from localhost, median of 5 warm requests; the first, cold request took 639 ms |
| Page load to a drawn chart | **274 ms** (median of 5) | headless Chrome, timer from navigation start until the provider label (`Binance · BTCUSDT`) appears in the header, so data has arrived and the chart has drawn |
| All 31 indicators, 1,000 bars | **2.17 ms** | one pass of `computeIndicator` over every indicator on the same 1,000 bars, median of 20 passes, in Node |
| Slowest single indicator | **Stochastic RSI, 0.76 ms** | same run; next are pivot points at 0.68 ms and Ichimoku at 0.34 ms |
| Test suite | **249 tests, 3,241 ms** | `npm test`, the Node test runner's own timing |
| Single-file build | **544,936 bytes** | `stat dist/opencandle.html`, produced by `npm run build` |
| Code | **12,278 lines of JS**, 605 CSS, 382 HTML, 3,743 of tests | `wc -l` over `public/`, `lib/`, `server.js` and `build.mjs`; tests counted separately |
| Runtime dependencies | **0** | `package.json` has no `dependencies` and no `devDependencies`; there is no `npm install` step |

Machine: one vCPU on an Intel Xeon 6975P-C, 2 GB RAM, Linux, Node 22.24.0. The two network numbers depend on the exchange answering, not on the app: from a different network they will be different, and from this network Binance answers `451`, so the request was served by the next provider in the chain.

Every row above is reproduced by `node scripts/measure.mjs`, which prints this table; the page-load row needs a Chrome or Chromium binary, and the others need nothing but Node.

## How it works

The diagram below is generated from the module tree by `docs/gen-architecture.mjs`: the nodes are the files in this repository and the arrows are the imports that actually exist between them. The same graph, with a line count per module, is in [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).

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

## Architecture

One process, no dependencies, no build step for the server. The browser owns the pixels; the server owns the network.

```
server.js              HTTP server, static files, candle proxy, SSE live relay
├── lib/providers.js   Binance → OKX → Bybit → Gate.io → Kraken → Coinbase adapters, symbol search, Yahoo for stocks
├── lib/security.js    DexScreener + GoPlus + honeypot.is checks, five-minute cache, verdict
└── lib/audit-mcp.js   optional local saferico-audit-mcp engine over stdio, never downloaded

public/index.html      the whole UI
├── public/chart.js    canvas engine: candles, panes, axes, crosshair, drawings
├── public/indicators.js  31 indicators, pure functions, shared with the tests
├── public/paper.js    paper-trading ledger, no DOM, shared with the tests
├── public/scripts.js  the custom-indicator runner and its examples
├── public/data.js     one data shape over the server proxy or a direct exchange call
├── public/i18n.js     English and Arabic strings
└── public/app.js      state, data loading, tools, replay, paper trading, book, alerts, split

build.mjs              bundles the above into dist/opencandle.html for the no-Node case
test/                  node --test suites over indicators, ledger, providers, security, scripts
```

Three rules hold the design together:

1. **The market data path is the server's job.** The browser asks for candles in one shape, and the server decides which public exchange answers. That is why the app keeps working from a country where one exchange is blocked, and why the page never needs a CORS header from an exchange.
2. **The maths has no DOM.** Indicators and the paper ledger are plain modules, so the browser and the test suite run exactly the same code. Every indicator returns `null` while warming up and value `i` only ever reads values `0..i`; a test asserts that a prefix of the series produces identical values, so no indicator can quietly read the future.
3. **The single file is generated, not maintained.** `npm run build` inlines the same sources, so the file you download and the server you run cannot drift apart.

## What this is not

An honest list, because "TradingView alternative" carries more weight than one repository should.

- **The security panel is a first pass, not an audit.** It covers the chains the three APIs cover, it is only as fresh as its five-minute cache, and a clean verdict is not a promise. A token with no pair on DexScreener cannot be checked at all.
- **Paper only.** No exchange keys, no signed requests, no real orders.
- **No accounts and no cloud sync.** Drawings and paper accounts live in your browser's `localStorage`; clearing site data clears them.
- **Four panes at most**, with no linked crosshair and no synchronised zoom between them.
- **A basic order book, not a DOM ladder.** Ten levels a side, no heat map, no tape.
- **31 indicators and a small script runner, not a marketplace.** No Pine-like language, no community library.
- **Tick replay covers only the recent past.** 8,000 aggregate trades per load is minutes to hours depending on the pair, not years.
- **Stocks and FX work through Yahoo's public endpoint**, which is unofficial and rate-limits per IP. The single-file build stays crypto-only, because a page opened from disk cannot read Yahoo cross-origin.
- **No mobile layout** beyond a collapsible sidebar.

## Roadmap

Nothing below is claimed as done. This is the order the gaps above would be closed in; the full list, including what is deliberately not planned, is in [ROADMAP.md](ROADMAP.md).

- [ ] Linked crosshair and synchronised zoom across the four panes
- [ ] Parallel channels and pitchforks in the drawing rail
- [ ] A mobile layout, not just a collapsible sidebar
- [ ] A saved-drawings export that can be re-imported on another machine
- [ ] More aggregate-trade history for tick replay, from a provider that serves it
- [ ] Optional authentication for people who want to bind the server to a LAN address

A longer guide, with the quickstart, a worked example, the FAQ and troubleshooting, is in [docs/GUIDE.md](docs/GUIDE.md) and rendered at <https://saferico.github.io/opencandle/quickstart.html>.

## Documentation

The documentation is the markdown in this repository, rendered at <https://saferico.github.io/opencandle/>. `node docs/gen-site.mjs` builds it from these same files, so the site cannot drift from the repository, and CI fails if the committed `site/` is out of date.

| Page | What is in it |
| --- | --- |
| [Overview](https://saferico.github.io/opencandle/) | This page |
| [Quickstart](docs/GUIDE.md) | Install, the first two minutes, a worked replay example, the FAQ, troubleshooting |
| [Architecture](docs/ARCHITECTURE.md) | The module map and line counts, generated from the import statements |
| [Comparison](docs/COMPARISON.md) | The alternatives, with a source for every claim |
| [Roadmap](ROADMAP.md) | What is next, and what is deliberately not planned |
| [Changelog](CHANGELOG.md) | Every release and what changed in it |
| [Contributing](CONTRIBUTING.md) | How to send a change that fits the project |
| [Security](SECURITY.md) | Supported versions, scope, and how to report privately |
| [Code of conduct](CODE_OF_CONDUCT.md) | Contributor Covenant 2.1 |

## Contributing

The suite is the contract:

```bash
npm test
```

249 tests, no framework to install, about three seconds (three tests start a real server, one a real worker thread). If you add an indicator, add its test next to the others and keep the no-look-ahead property. If you touch a provider, a parser or a verdict, there is a test that will tell you what you broke.

House rules: zero runtime dependencies (the standard library only), no build step for the server, one feature per pull request, and the README's numbers get re-measured in the same pull request if you change what they measure. See [CONTRIBUTING.md](CONTRIBUTING.md).

The documentation site in `site/` is generated: edit the markdown, run `npm run site`, and commit the output with the change. `node scripts/measure.mjs` re-measures the table above.

## Community

- **Docs:** <https://saferico.github.io/opencandle/> is the documentation, generated from this repository.
- **Issues:** <https://github.com/Saferico/opencandle/issues> is the place to report a bug, ask a question or propose a feature. There is no Discord, no chat room and no mailing list: this project does not claim a community it does not have.
- **Releases:** <https://github.com/Saferico/opencandle/releases> has every version with its notes, and the changelog explains what changed in each.
- **Contributing:** [CONTRIBUTING.md](CONTRIBUTING.md) has the rules, and [CODE_OF_CONDUCT.md](CODE_OF_CONDUCT.md) (Contributor Covenant 2.1) applies to every issue and pull request.
- **Security:** do not open a public issue for a vulnerability. [SECURITY.md](SECURITY.md) has the private reporting link and the scope.

## License

MIT. See [LICENSE](LICENSE). Copyright (c) 2026 SaferICO.

---

**Before you trade a token, check the contract.** A clean chart says nothing about the code behind it. [SaferICO](https://saferico.com) reviews token and protocol contracts for the flaws that drain wallets.
