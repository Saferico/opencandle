# Changelog

All notable changes to OpenCandle. The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and the version numbers match the badge in the README and the git tags.

## [0.7.0] - 2026-12-24

Stops that follow the price, a countdown to the bar close, the other two pitchforks and a shortcut sheet that cannot go stale. 249 tests (7 new).

### Added

- **Trailing stop** (Paper tab): a stop a chosen percent away from the best price since it was set, kept with any take profit. It is raised after each bar from that bar's high (lowered from its low for a short) and the new level only applies from the next bar, so a stop never fires on a low the bar made before its high. Repeated updates of the forming bar use the level from before it. Saved with the account; a fixed stop turns it off. `PaperAccount.setTrailingStop()`.
- **Trailing stop in the backtester** (`trailingStopPct`): the same rule, alongside or instead of a fixed stop (the tighter one wins), checked at the open for gaps.
- **Bar-close countdown** on the price axis, under the last price, for the forming bar only (not in replay), redrawn once a second while the tab is visible.
- **Schiff and modified Schiff pitchforks**: a button in the Objects tab switches a pitchfork between Andrews, Schiff (pivot halfway in price between the first two points) and modified Schiff (halfway in price and time). Alerts follow the variant.
- **Keyboard shortcut sheet** (`?` or the `?` button): every tool key with its name, built from the tool list itself, plus the other shortcuts. Esc or a click outside closes it.

### Fixed

- The old shortcut card listed eleven tools and missed the channel, position, pitchfork and Fibonacci extension keys; it is replaced by the generated sheet.

## [0.6.0] - 2026-12-24

Several panes that move as one, two drawing tools that need three points, a layout for phones, and a token for running on your LAN. 242 tests (19 new).

### Added

- **Linked panes** (Link button, on by default): the active pane's visible time window is applied to every other pane, whatever its symbol or timeframe, after a scroll, a zoom or a load, and its crosshair time shows as a dotted line in the others. `windowForTimes()` in `public/chart.js` does the mapping and keeps at least 25 bars in view.
- **Andrews' pitchfork** (`K`): pivot, then two swings; the median runs through the midpoint of the swings and the tines run parallel through them, all extended to the right edge. A drawing alert on a pitchfork fires on any of its three lines.
- **Trend-based Fibonacci extension** (`G`): the move from the first point to the second, projected from the third at 0, 61.8, 100, 127.2, 161.8, 200 and 261.8%.
- Three-point drawings are placed with three clicks, or a drag for the first leg and a click for the third, and every point can be dragged afterwards.
- **Phone layout** (below 640 px): the tool rail is a scrolling strip under the chart, panes stack and scroll at a usable height, the bottom bar scrolls on one line, the panels open full width with a close button, and tap targets are at least 36 px.
- **LAN access with a token**: with `HOST` set to anything but loopback, the server makes a random token at start (or uses `OPENCANDLE_TOKEN`, 16 characters or more) and prints a one-time sign-in link. The link sets an HttpOnly, SameSite=Strict cookie; scripts can send `Authorization: Bearer`. Comparisons are constant-time, failed tries are limited to 10 a minute per address, and `/api/*` answers 401 JSON without a token. Loopback behaves exactly as before. See "Running on your LAN" in the guide.

### Fixed

- Tests that start the server no longer inherit an `OPENCANDLE_TOKEN` from the shell running them.

## [0.5.0] - 2026-12-22

Alerts that reach you with the tab closed, safer custom scripts, and the chart reading patterns and levels for you. 223 tests (54 new).

### Added

- **Server alerts** (Alerts tab): stored by the Node process in `~/.opencandle/alerts.json` (mode 600, or `OPENCANDLE_DATA`), checked every minute against the public candles, sent once to Telegram, Discord, Slack or any HTTPS webhook. "Rises to", "falls to" and "crosses". The page only ever sees which channels are set, never a token. Writes need the app's own header and origin, so another website cannot add alerts or change where they go.
- **Sandboxed scripts**: custom indicators and strategies run in a Web Worker with network, storage and messaging globals removed, are stopped after 1.5 s, and their results are re-checked on the page. The worker file is served with a `default-src 'none'` CSP. `runBacktest` accepts precomputed `signals`.
- **Candlestick patterns** (Patterns button): 17 patterns marked on their bar, scaled by ATR so tiny bars don't count, never using a bar that had not closed.
- **Support and resistance** (S/R button): confirmed swing highs and lows clustered by 0.6 × ATR, weighted by touches and recency.
- **Screener**: market breadth for the scanned list and a return-correlation heatmap of up to 20 symbols.
- **All paper accounts**: every paper account in the browser, valued at the latest price, with the total.

### Fixed

- The installed app (service worker) now caches every module, and a test fails if a new one is left out.

## [0.4.0] - 2026-12-22

Backtests you can trust a little more, alerts on drawings, and the quality-of-life pieces a daily charting tool needs. 169 tests (41 new).

### Added

- **Walk-forward test** (Backtest tab): the optimizer picks settings on the first part of the history (70% by default), then those settings run on the rest they never saw, with a degradation score (out-of-sample growth rate over in-sample). `runBacktest` gains a `startIndex` option for it.
- **Monte Carlo**: 1,000 seeded reshuffles of the last backtest's trades, with the 5 / 50 / 95% final equity, median and 1-in-20 drawdown, and the chance of ending at a loss.
- **Run on many symbols**: the same strategy and settings on the top 30 pairs or the watchlist, ranked, with how many beat buy & hold.
- **Drawing alerts**: the bell in the Objects tab alerts when the price crosses a horizontal level, a trendline or ray (extended), a channel or a zone edge.
- **Undo and redo** for drawings: `Ctrl+Z`, `Ctrl+Shift+Z` or `Ctrl+Y`, 50 steps per pane.
- **Log price scale** (Log button in the bottom bar), with ticks evenly spaced in log space.
- **Workspace export and import**: every saved setting, drawing, alert, watchlist, script and paper account in one JSON file. Import asks with a second click and brings custom scripts in switched off, because a script is code.
- **Bybit and Gate.io** in the public data chain: Binance → OKX → Bybit → Gate.io → Kraken → Coinbase.
- **Installable app (PWA)**: a manifest and a network-first service worker for the app's own files. Market data is never cached.

### Fixed

- Ctrl and Cmd shortcuts no longer switch drawing tools (Ctrl+C used to pick a tool).
- Indicator and drawing alerts no longer draw a stray line at no price.

## [0.3.0] - 2026-12-22

The features people reach for TradingView, FX Replay or OpenTerminalUI to get, now in the same local page. 128 tests (54 new), and a jsdom run of the single-file build clicks through every new panel.

### Added

- **Strategy backtester** (Backtest tab). Six built-in strategies (MA cross, RSI mean reversion, MACD cross, Bollinger reversion, Donchian breakout, Supertrend) or a custom `signals(data, helpers)` script. Fee, slippage, position size, shorts, stop loss and take profit. Signals on a close fill at the next bar's open; a bar touching both stop and target counts as the stop. Net profit against buy & hold, max drawdown, win rate, profit factor, average and largest trades, Sharpe, exposure, an equity curve, every trade drawn on the chart, CSV export, and a grid optimizer over two parameters. In bar replay it only sees the revealed bars.
- **Pending paper orders.** Limit and stop orders, stop loss and take profit on an order or on the open position, drawn on the chart and listed with a cancel button. They fill when a later bar touches them, at the open when it gaps through, live, in bar replay and in tick replay.
- **Screener** (Screener tab). The 30 most traded USDT pairs on Binance (stablecoins and leveraged tokens left out) or the watchlist, on 15m to 1d: price, change, RSI, volume against its 20-bar average, ATR %, trend, with filters for oversold, overbought, MACD crosses, 20-bar breakouts, golden and death crosses and volume spikes. New endpoint `/api/top`.
- **Indicators:** Stochastic RSI, pivot points (session picked to fit the timeframe), ZigZag, VWMA, DEMA and TEMA. **Volume profile** of the bars in view, with point of control and the 70% value area (button in the bottom bar).
- **Drawing tools:** parallel channel (`C`) and a long/short position box (`L`) with target, stop, both in percent and the risk:reward ratio; drag the stop handle to change it.

### Changed

- `build.mjs` refuses to build when app.js imports a module it would leave out of the single file.
- Saved paper accounts with missing or broken numbers load as a fresh account instead of breaking the page.

## [0.2.0] - 2026-12-22

A review release: every item below was reproduced before it was fixed, and each fix has a regression test in `test/fixes.test.js` (74 tests in total, up from 62).

### Security

- The token security panel escaped nothing it printed. A token named with HTML on DexScreener could run script in the page. Every value that reaches the page from an exchange, a scanner, the local engine, saved settings or your own text is now escaped.
- The server answers only to `localhost` / `127.0.0.1` Host headers when bound to loopback, which closes DNS rebinding, and sends `nosniff`, `DENY` framing and `no-referrer` on every response.
- Only well-formed contract addresses (0x + 40 hex, or a Solana mint) are sent to GoPlus, honeypot.is and the local engine, URL-encoded.
- The security and engine caches are now bounded instead of growing for as long as the server runs.

### Fixed

- **Bar replay no longer leaks the future.** Indicators, custom scripts and indicator alerts are computed on the revealed bars only; before, Ichimoku's lagging line showed the next 26 closes during replay.
- Alerts crossed during replay are shown but stay armed for the live market, instead of being used up by a bar from last week.
- Replay stays on the pane it started on when another pane is clicked; tick replay stops cleanly when the symbol or interval changes.
- A slow answer for the previous symbol can no longer land on the chart of the symbol picked after it, and a security report for the old symbol is no longer stamped on the new one.
- Saved two- and four-pane layouts reload as two and four panes.
- Clicking a pane that holds an ellipse threw an error and froze panning on that pane.
- Paper trading: a losing short can now be partly covered (only full covers worked).
- Parabolic SAR follows Wilder's rule that it may not move inside the previous two bars; before, it flipped on strong trend bars.
- VWAP resets each UTC day instead of depending on how much history happened to be loaded.
- MFI on flat or volumeless data is unknown instead of 100 (overbought); ADX shows its first value one bar earlier.
- Point & Figure no longer fills a box the price never reached, and draws marks at the box size it was built with.
- Sub-cent tokens keep four significant digits (0.00000001234 instead of 0.0000000), and a flat tiny-price series is no longer squashed into a ±1 range.
- Security verdict: missing GoPlus fields, Solana-shaped GoPlus answers and a failed honeypot.is simulation now read as unknown, never as ok. The report no longer crashes when only honeypot.is gives a tax.
- A watchlist that mixes stocks and coins quotes both; before, the stocks were dropped.
- Bare coin tickers (SOL, DOGE, LINK...) open the coin instead of a stock with the same ticker.
- Stocks get a live feed (polled every 30 s) instead of an error stream the browser retried every 3 s.
- Proxy error pages show as `HTTP 502` instead of a JSON parse error; a scan with the local engine is given 135 s instead of 20 s.
- Bad `limit` values are clamped instead of being forwarded to the exchange; the order book does not poll while the tab is hidden.
- Windows: an engine on PATH as `.cmd` now starts; `OPENCANDLE_AUDIT_ENGINE` accepts a JSON array for paths with spaces.

### Changed

- `docs/COMPARISON.md` adds OpenTerminalUI, Freqtrade, OpenCharts and TradingView's replay limits, with sources.

## [0.1.0] - 2026-12-21

First tagged release. The repository has 43 commits behind this tag; the list below is what a reader of the README would notice, not a transcript of every commit.

### Added

- Candlestick workbench that runs as one local page: eight chart types, 25 indicators, eleven drawing tools, price alerts, a watchlist and a compare overlay.
- Bar replay with the future hidden, and tick replay from the exchange's aggregate trades applied to the forming candle.
- Paper trading: 10,000 USDT per symbol, market orders at the last visible close, 0.1% fee per side, a trade log and a reset that asks twice.
- Token security panel: DexScreener, GoPlus and honeypot.is, matched to the chart by price rather than by ticker alone.
- Server-Sent Events for live candles, and a provider chain that falls through Binance → OKX → Kraken → Coinbase.
- A single-file build (`dist/opencandle.html`) for people without Node, generated from the same sources.
- English and Arabic, with the whole interface flipping right to left.
- A README in seven languages, a hero recording from the running app, a measured-numbers table with the method next to every figure, and an architecture page generated from the module tree.

### Changed

- The README's screenshots are now captures of the running app rather than rendered HTML, and every number in it was measured on this tree.

### Fixed

- The security panel no longer vouches for the wrong token when two tokens share a ticker.
- Readouts no longer keep stale values when a symbol fails to load, and no longer lie during replay.
- The share card keeps its axis inside the frame; chain names are shown cleanly.

[0.5.0]: https://github.com/Saferico/opencandle/compare/v0.1.0...main
[0.4.0]: https://github.com/Saferico/opencandle/commit/6d3d7aa
[0.3.0]: https://github.com/Saferico/opencandle/commit/9229494
[0.2.0]: https://github.com/Saferico/opencandle/commit/49ff178
[0.1.0]: https://github.com/Saferico/opencandle/releases/tag/v0.1.0
