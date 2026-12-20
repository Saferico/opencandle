# OpenCandle

A self-hosted charting workbench for crypto markets: candlestick charts, eight indicators, drawing tools, bar-by-bar replay and paper trading. It runs on your machine from one command, with no account, no API key and no paid data plan.

![OpenCandle with Bollinger Bands, VWAP, RSI and MACD, a trendline, a ray, a rectangle zone, a measured move, a horizontal level, an alert, and an open paper position](docs/chart.png)

Everything in that screenshot is computed in your browser from public exchange candles: the SMA, EMA, Bollinger Bands and VWAP overlays, the RSI and MACD panes, the volume histogram, the three drawings and the crosshair readout. The sidebar lists the other indicators, and the header lists the eight timeframes.

## Run it

```bash
git clone https://github.com/Saferico/opencandle.git
cd opencandle
npm start
```

Open <http://localhost:8787>. That is the whole setup. Node 20 or newer, no `npm install` step, no dependencies to download: the server uses only the Node standard library and the front end is plain ES modules.

Useful environment variables:

| Variable | Default | What it does |
| --- | --- | --- |
| `PORT` | `8787` | Port the server listens on |
| `HOST` | `127.0.0.1` | Bind address. Keep it on loopback unless you put your own auth in front |

## What it does

- **Candlestick, line or area charts** with pan, zoom, crosshair, price axis, time axis, last-price marker and a volume pane. Switch the type from the header; it is remembered. Type any spot symbol (`BTCUSDT`, `ETHUSDT`, `SOLUSDT`, `btc/usdt`, or just `ETH`) and pick one of eight timeframes: 1m, 5m, 15m, 30m, 1h, 4h, 1d, 1w.
- **Eight indicators**, computed client-side from the loaded candles with no look-ahead: SMA, EMA, Bollinger Bands, VWAP, RSI, MACD, ATR, Stochastic. Each one has editable parameters and can be switched on and off.
- **Custom indicators**: write a small JavaScript function in the Script tab and it is drawn like a built-in one, on the price scale or in its own pane. Three worked examples ship with it.
- **Keyboard-first**: one key per drawing tool (T, R, H, V, B, F, M, A, E, X, P), Delete to remove, Esc to cancel, arrows to pan, wheel to zoom. The `?` button lists them.
- **Eleven drawing tools**: trendline, ray, horizontal level, vertical line, rectangle zone, Fibonacci retracement, measured move, arrow, ellipse, text note and freehand. Click to place, drag an endpoint or the body to adjust, press Delete to remove, and every drawing is saved per symbol and timeframe in your browser.
- **Bar replay**: step through history one bar at a time with the future hidden. Play at 650ms per bar, step forward and back, and place paper trades as the bars print.
- **Tick replay**: replay the actual trades Binance still serves for the pair (8,000 aggregate trades per load, roughly 20 minutes on BTCUSDT), one trade at a time, applied to the forming candle. High, low, close and volume move with each trade and paper orders fill at the trade price, not the bar close.
- **Paper trading**: a virtual balance of 10,000, market buy and sell at the last visible close, live position, average entry, unrealised and realised P&L, fees, a trade log and a reset that asks twice.
- **One, two or four panes**: a grid where every pane has its own symbol, its own timeframe, its own drawings and its own paper account. The focused pane drives the tool rail, the order buttons, the alerts and the replay; its bar is highlighted.
- **Order book**: live depth from the same public source as the candles, ten levels a side with size bars, best bid, best ask and the spread, refreshed every two seconds while the Book tab is open.
- **Price alerts**: set a level above or below the current price, see it drawn on the chart, and get a toast and a desktop notification when it is crossed. Alerts fire on the last price, live or during replay, and stay in your browser.
- **Live updates** over Server-Sent Events. The server holds a WebSocket to the exchange (or polls when a provider has no socket) and relays each closed or forming candle to the page, so the browser never talks to an exchange directly.

### Replay and paper trading

![Bar replay running with the future hidden, a paper position and the P&L panel](docs/replay.png)

The bar counter reads `bar 728 / 800`, the badge in the header says `replay`, and everything to the right of the last revealed candle is hidden. Orders fill at that revealed close, so a replay session is a fair test: no looking ahead, no fills at prices you could not have seen.

Each entry in the trade log carries its side, size, fill price, fee, realised P&L, resulting position and the replay bar it happened on, and every fill is marked on the chart at the bar and price it happened.

### Panes

![Four panes: BTCUSDT on 1h, 4h and 1d, ETHUSDT on 15m, each with its own drawings and paper account](docs/split.png)

Pick 1, 2 or 4 panes from the header. Each pane keeps its own symbol, timeframe, drawings and paper account; the focused pane (highlighted border) is the one the tool rail, the Buy/Sell buttons, the alerts panel and replay act on. Click any pane to focus it.

### Order book

![The order book tab with ten levels a side, size bars and the spread](docs/book.png)

Ten levels a side from the same public provider chain as the candles, with size bars, best bid and ask and the spread, refreshed every two seconds while the tab is open.

## Indicators

| Indicator | Type | Default | Notes |
| --- | --- | --- | --- |
| SMA | overlay | 50 | Simple moving average |
| EMA | overlay | 21 | Seeded with the SMA of the first window, then smoothed with `2 / (period + 1)` |
| Bollinger Bands | overlay | 20, 2 | Middle is the SMA, bands are ±2 population standard deviations |
| VWAP | overlay | anchored to the first bar in view | Typical price `(H + L + C) / 3` weighted by volume; re-anchors as you pan, the way an anchored VWAP is normally read |
| RSI | pane | 14 | Wilder smoothing, 30/70 guides |
| MACD | pane | 12 / 26 / 9 | EMA difference, signal line, histogram |
| ATR | pane | 14 | Wilder true range |
| Stochastic | pane | 14, %K 3, %D 3 | Close against the period high/low range, 20/80 guides |

Indicator maths lives in [`public/indicators.js`](public/indicators.js) and is covered by tests. Every function returns an array the same length as the input, with `null` while it is still warming up, and value `i` only ever uses values `0..i`. A test asserts that a prefix of the series produces identical values, so no indicator can quietly read the future.

## Custom indicators

Open the Script tab, paste a script, name it, choose whether it draws over the price or in its own pane, and press Add. Scripts are stored in your browser and recomputed on every load, the same way the built-in indicators are.

A script defines `function calc(data, helpers)` and returns either an array of numbers (one line, same length as the candles) or `{ pane: true, lines: [{ values, color }] }` for a pane with several lines. `data` holds `open`, `high`, `low`, `close`, `volume` and `time` arrays; `helpers` holds `sma`, `ema`, `rsi`, `macd`, `stdev`, `bollinger`, `vwap`, `atr` and `stochastic`. Return `null` where an indicator has not warmed up.

![The Script tab with three custom indicators drawn in their own panes](docs/script.png)

**Example 1: EMA spread (own pane).** Positive when the fast EMA is above the slow one.

```js
function calc(data, { ema }) {
  const fast = ema(data.close, 9);
  const slow = ema(data.close, 21);
  const values = data.close.map((_, i) => (fast[i] == null || slow[i] == null ? null : fast[i] - slow[i]));
  return { pane: true, lines: [{ values, color: '#38bdf8' }] };
}
```

**Example 2: body strength (own pane).** Where the close sits inside the candle body, from -100 to 100.

```js
function calc(data) {
  const values = data.close.map((c, i) => {
    const body = data.close[i] - data.open[i];
    const range = data.high[i] - data.low[i];
    if (!range) return null;
    return (body / range) * 100;
  });
  return { pane: true, lines: [{ values, color: '#38bdf8' }] };
}
```

**Example 3: Bollinger %B (own pane).** 0 at the lower band, 100 at the upper.

```js
function calc(data, { bollinger }) {
  const { upper, lower } = bollinger(data.close, 20, 2);
  const values = data.close.map((c, i) => {
    if (upper[i] == null || lower[i] == null) return null;
    const span = upper[i] - lower[i];
    return span === 0 ? null : ((c - lower[i]) / span) * 100;
  });
  return { pane: true, lines: [{ values, color: '#ff9f43' }] };
}
```

An overlay shares the price axis, so return price-like values for one. If a script's values are nowhere near the price, OpenCandle moves it to its own pane instead of flattening the candles.

Scripts are plain JavaScript running in your own page with the same access as the rest of the app. That is fine for indicators you write yourself; it is not a security sandbox for code you found somewhere.

## Market data

No key, no account, no signup. The server tries providers in order and reports which one answered in the header (`Binance · BTCUSDT`):

1. **Binance** public market data: `data-api.binance.vision` (Binance's public data host), falling back to `api.binance.com`. Live candles come from the Binance WebSocket kline stream.
2. **OKX** public REST.
3. **Kraken** public REST.
4. **Coinbase** public REST.

The fallbacks exist because exchange APIs are geo-blocked in some countries: from a US network Binance answers `451`, and the same request from a European network works. The app keeps working either way and tells you which source served the data. If a provider has no WebSocket, the server polls it every five seconds instead.

Candles are normalised to `{ t, o, h, l, c, v }` with millisecond timestamps and base-asset volume in [`lib/providers.js`](lib/providers.js).

## Paper trading rules

The ledger is [`public/paper.js`](public/paper.js), a plain module with no DOM dependencies, so the browser and the test suite run exactly the same code.

- Starting balance 10,000 USDT, stored per symbol in `localStorage`. Switching symbols loads that symbol's account.
- Fills happen at the last visible close (the revealed bar during replay). No slippage model.
- 0.1% fee per side, charged on notional and tracked separately.
- One net position per symbol. Buying when short covers the short first and opens a new long with the remainder at the fill price; selling does the mirror.
- No leverage. A buy cannot spend more than your free cash, and a short cannot open more notional than your equity. Rejected orders leave the account untouched.
- Equity is cash plus the market value of the open position, so `equity - starting balance` is your real net P&L, fees included.
- Reset clears the position, the fees and the trade log after a second click.

## Tests

```bash
npm test
```

38 tests, run with the Node test runner, no test framework to install:

- `test/indicators.test.js`: moving averages, Wilder RSI against the classic worked example, MACD on flat and rising series, Bollinger width and standard deviation, VWAP weighting, ATR, Stochastic, the no-look-ahead property, and the parameter plumbing.
- `test/paper.test.js`: average entry on adds, partial closes, long-to-short flips, shorts, fees, equity and net P&L, rejected orders that must not mutate state, `maxBuyable`, reset, and a save/restore round trip.
- `test/scripts.test.js`: the custom-indicator runner (a returned array, a multi-line pane, helpers, NaN gaps, and every failure mode reported instead of thrown).
- `test/providers.test.js`: aggregate-trade parsing, symbol normalisation (`btc/usdt`, `ETH-USD`, `sol`, `ethbtc`), each provider's candle parser including its ordering quirks, order-book normalisation (sorted sides, spread, mid, junk rows dropped), and loud failures for a bad symbol or interval.

## What this is not

An honest list, because "TradingView alternative" carries more weight than one repository should:

- **A basic order book, not a DOM ladder.** Ten levels a side from the public REST book, no per-level heat map, no tape.
- **Eleven drawing tools, no more.** No parallel channels, pitchforks, brush packs or saved template sets.
- **Eight indicators, not hundreds.** No community scripts, no Pine-like language.
- **Tick replay covers only the recent past.** Binance serves 8,000 aggregate trades per load, so a tick replay is minutes to hours depending on the pair, not years.
- **Paper only.** No exchange keys, no signed requests, no real orders. There is no code path that could place one.
- **No accounts or cloud sync.** Drawings and paper accounts live in your browser's `localStorage`; clearing site data clears them. Nothing is sent anywhere except the candle requests to public exchange endpoints.
- **Four panes at most**, and no linking or syncing between them: no shared crosshair, no synchronised zoom.
- **No mobile layout beyond a collapsible sidebar.**
- **Heuristic VWAP anchor.** VWAP anchors to the first visible bar, not to a session boundary, because crypto has no session.

## Security and privacy

- The server binds to `127.0.0.1` by default. If you set `HOST=0.0.0.0`, put your own authentication or a reverse proxy in front of it: the app itself has no login.
- No secrets are read, stored or transmitted. There is no `.env`, no token, no account.
- The only outbound requests are candle and symbol lookups to the public exchange endpoints listed above.
- Data is served read-only from `public/`, with path traversal rejected.

## Layout

```
server.js              HTTP server, static files, candle proxy, SSE live relay
lib/providers.js       Binance, OKX, Kraken and Coinbase adapters + symbol search
public/index.html      The whole UI
public/style.css       Dark theme
public/chart.js        Canvas engine: candles, panes, axes, crosshair, drawings
public/indicators.js   Indicator maths (shared with the tests)
public/paper.js        Paper-trading ledger (shared with the tests)
public/scripts.js      The custom-indicator runner and its examples (shared with the tests)
public/app.js          State, data loading, tools, replay, paper trading, book, alerts, split
test/                  node --test suites
```

## Licence

MIT. See [LICENSE](LICENSE).

---

**Before you trade a token, check the contract.** A clean chart says nothing about the code behind it. [SaferICO](https://saferico.com) reviews token and protocol contracts for the flaws that drain wallets.
