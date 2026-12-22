# How OpenCandle compares

OpenCandle is a self-hosted charting and paper-trading app: one Node process, no dependencies, candles from a
public exchange API, a virtual account per symbol. The three tools below are what people usually reach for instead.

Every cell about another product comes from that product's own documentation, fetched on 21 December 2026 and
linked under **Sources**. Where the vendor's page does not say something, the cell says so instead of guessing.

| | **OpenCandle** | TradingView Advanced Charts [1] | Lightweight Charts [2] | KLineChart [3] |
|---|---|---|---|---|
| Licence | MIT (this repo) | Proprietary | Apache 2.0 | Apache 2.0 |
| Source code provided | Yes | No, "our source code is not provided" | Yes | Yes |
| Runs on your own server | Yes, `node server.js` | Yes, you host it | It is a library you embed | It is a library you embed |
| Who may license it | Anyone | Registered companies only: "We can only sign an agreement with a registered legal entity", not for "personal use, hobbies, studies, or testing" | Anyone | Anyone |
| Cost | Free | "Free: With TradingView logo" for companies; Trading Platform tier: "Contact us for further pricing details" | Free | Free |
| Market data included | Yes, public Binance klines | No: "TradingView isn't a data vendor, so we can't provide raw data feeds" | No, you supply the data | No, you supply the data |
| Paper account and order fills | Yes, virtual balance per symbol, 0.1% fee per side | Not described on the library pages | Not described: its own page describes charts | Not described: its own page describes charts |
| Bar replay | Yes, hides the future and fills at revealed bars | Not described on the library pages | Not described | Not described |
| Drawing tools | 11 tools (trendline, ray, zone, measured move, text and more) | Not described on the library pages | Not described | Not described |
| Package size | One process, 0 runtime dependencies | 670 KB component (Advanced Charts) | 35 KB | "Zero dependencies" |

## Where OpenCandle is worse

- **Indicator coverage.** OpenCandle ships 25 indicators. TradingView's Advanced Charts is a mature commercial
  product with a far larger feature surface; if you need exotic studies, it wins.
- **Drawings and UX polish.** TradingView's tools are the reference implementation; ours are a smaller set.
- **Broker and order routing.** The Trading Platform tier integrates a broker's order management. OpenCandle is
  paper only, by design, and has no broker connection at all.
- **Data vendors.** We read public exchange candles. TradingView's libraries plug into a data provider you pay for;
  that route gives you consolidated, licensed feeds we do not have.
- **Support and longevity.** One maintainer here versus a company with a support organisation and a release cadence.
- **Mobile.** KLineChart advertises mobile support; OpenCandle is a desktop-first web app.

## Other free and self-hosted tools

Fetched on 22 December 2026 from each project's own page. A blank in the source is written as "not described".

| | **OpenCandle** | OpenTerminalUI [4] | Freqtrade + FreqUI [5] | OpenCharts [6] | TradingView plans [7] |
|---|---|---|---|---|---|
| What it is | Charting, replay and paper trading in one page | Research terminal for equities, derivatives and quant work | Crypto trading bot with a web UI | Desktop charting app | Hosted charting |
| Licence | MIT | MIT | Open source | Not named on the page | Proprietary |
| Install | `npm start`, or open one HTML file | Docker, or Python 3.11+ and Node 20+, an installer that creates secrets and an admin login | Python 3.12+, Docker recommended | Windows .exe only | Account in the browser |
| Paper trading | Yes, per symbol, 0.1% fee | Yes, with slippage and cost analysis | Dry-run of a bot strategy | Not described | Not described on the pricing page |
| Bar replay | Yes, bar and tick, future hidden | Listed, no detail | Not described | Not described | 6 months of 1-minute data on Essential ($12.95/mo), 1 year on Plus; tick replay 7 days, Ultimate only |
| Strategy backtest | Yes, 6 built-in strategies or a script, optimizer, next-bar-open fills | Yes | Yes, its core job (Python strategies) | Not described | Yes, strategies written in Pine Script, with a report of metrics and trades [8] |
| Limit / stop orders, SL / TP | Yes, in paper trading and replay | Paper orders with risk limits | Not described for dry-run | Not described | Strategy orders on the chart; paper trading not described on the fetched pages |
| Out-of-sample test / Monte Carlo | Yes, walk-forward with a degradation score, and 1,000-run Monte Carlo | Not described | Not described on the README | Not described | Forward testing on live data [8] |
| Screener | Yes, top 30 pairs or watchlist, 10 filters | Yes, broader, equities | Not described | Not described | Not described on the fetched pages |
| Alerts with the browser closed | Yes, from the local server to Telegram, Discord, Slack or a webhook | Alerts listed, delivery not described | Telegram control is its own feature | Desktop notifications | Webhook alerts, which need two-factor sign-in on the account [9] |
| Custom scripts isolated from your data | Yes, Web Worker, no storage or network, 1.5 s limit | Not described | Python on your machine | PineScript import, isolation not described | Pine Script runs on TradingView's servers |
| Candlestick patterns / auto support and resistance | Yes, 17 patterns and clustered levels, no look-ahead | Not described | Not described | Not described | Not described on the fetched pages |
| Token contract checks next to the chart | Yes (DexScreener, GoPlus, honeypot.is) | No (filings analysis instead) | No | No | No |
| Needs a key or account to start | No | No, optional keys add data | Exchange config for live trading | Exchange key for depth or orders | Yes |

What this means in practice: OpenTerminalUI is the closest open-source rival and goes further on equities,
screening and backtesting, but it is a multi-service install with an admin login. Freqtrade is for running
bots, not for reading a chart by hand. OpenCandle's lane is the one nobody else covers: zero install, zero
dependencies, bar and tick replay, a backtester and a screener for free, and the contract behind the ticker
checked in the same window.

## Sources

1. TradingView, "Free Charting Library" comparison and FAQ (licence table, personal-use and registered-company
   answers, "source code is not provided", "isn't a data vendor"): https://www.tradingview.com/free-charting-libraries/
2. tradingview/lightweight-charts README, Apache 2.0, "Performant financial charts built with HTML5 canvas":
   https://github.com/tradingview/lightweight-charts
3. klinecharts/KLineChart README, Apache 2.0, "Lightweight k-line chart that can be highly customized. Zero
   dependencies. Support mobile.": https://github.com/klinecharts/KLineChart
4. Hitheshkaranth/OpenTerminalUI README (MIT, paper portfolios, data sources, optional keys, install):
   https://github.com/Hitheshkaranth/OpenTerminalUI
5. freqtrade/freqtrade README ("a free and open source crypto trading bot written in Python", dry-run, Python >= 3.12):
   https://github.com/freqtrade/freqtrade
6. cu3j3n18/OpenCharts README (Windows installer, 20+ indicators, exchange API key for depth and orders):
   https://github.com/cu3j3n18/OpenCharts
7. TradingView, "How much data is available for Bar Replay?" and pricing page (Essential $12.95/mo billed annually,
   1 chart per tab on Basic): https://www.tradingview.com/support/solutions/43000692816 and https://www.tradingview.com/pricing/
8. TradingView, "What are strategies, backtesting and forward testing?" ("Strategies are specific scripts, written in Pine Script language", Strategy Report with Metrics and List of Trades):
   https://www.tradingview.com/support/solutions/43000562362-what-are-strategies-backtesting-and-forward-testing/
9. TradingView, "How to configure webhook alerts" ("webhook alerts are only allowed when 2-factor authentication is enabled"):
   https://www.tradingview.com/support/solutions/43000529348-how-to-configure-webhook-alerts/
