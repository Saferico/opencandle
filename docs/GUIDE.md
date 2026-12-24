# Using OpenCandle

Quickstart, a worked example on a live chart, the questions that come up, and what to do when something looks wrong.

- [Quickstart](#quickstart)
- [A worked example: replay a day, then trade it in paper](#a-worked-example-replay-a-day-then-trade-it-in-paper)
- [Running on your LAN](#running-on-your-lan)
- [FAQ](#faq)
- [Troubleshooting](#troubleshooting)

## Quickstart

```bash
npx @saferico/opencandle
```

Open <http://localhost:8787>. Node 20 or newer, no `npm install` step, no dependencies. From a clone, the same server: `git clone https://github.com/Saferico/opencandle.git && cd opencandle && npm start`. Without Node, open `dist/opencandle.html` directly: it is the whole app in one file and talks to the public exchange APIs from the page.

First two minutes:

1. Type a symbol in the header (`BTCUSDT`) and pick an interval.
2. Press `B` for a Bollinger overlay, then click **RSI** in the indicator rail to put it in its own pane.
3. Press `T` and drag on the chart to draw a trendline. Drawings are saved per symbol and timeframe in your browser.
4. Click **Replay** to hide the future and step forward one bar at a time.
5. Click **Buy** during a replay: the paper account fills at the last visible close, with a 0.1% fee.

| Variable | Default | What it does |
| --- | --- | --- |
| `PORT` | `8787` | Port the server listens on |
| `HOST` | `127.0.0.1` | Bind address. Any address other than loopback turns the access token on, see [Running on your LAN](#running-on-your-lan) |
| `OPENCANDLE_TOKEN` | unset | Access token, 16 characters or more. Unset on a LAN bind, a new one is made at each start |
| `OPENCANDLE_AUDIT_ENGINE` | unset | Command for a local saferico-audit-mcp binary, if you have one |

## A worked example: replay a day, then trade it in paper

The point of replay is that the chart cannot see the future, so a decision is a decision.

1. **Set up.** `BTCUSDT`, 1h, with an EMA and RSI on. Note the last price on the right edge.
2. **Start the replay.** The header badge changes to `replay` and the status line reads `bar 691 / 800`. Everything to the right of the last revealed candle is gone, including the price axis labels beyond it.
3. **Step forward.** Each step reveals one bar. The paper account is unchanged until you act.
4. **Take a trade.** Click **Buy**. The order fills at the revealed bar's close, the position appears on the chart marked at its entry, and the trade log records side, size, fill price, fee and the bar it happened on.
5. **Keep going.** Step through the rest of the session. Equity, unrealised P&L and the fee total update as bars reveal; nothing you do can peek at what comes next.
6. **Check yourself.** The paper panel is the honest part: average entry, realised and unrealised P&L, fees paid, net. If the strategy only worked because you could see the future, this is where it shows.

The same account, the same ledger and the same replay exist per symbol, so a four-pane layout replays four symbols independently.

## Running on your LAN

To open the charts from a phone or another computer at home, bind to every interface:

```bash
HOST=0.0.0.0 npm start
```

On loopback (the default) there is no login. On any other address every request needs an access token, and the console prints one link per LAN address, such as `http://192.168.1.20:8787/auth?token=...`. Open it once on each device: it sets a 30-day `HttpOnly` cookie and drops the token from the address bar. Without the cookie, pages show a small sign-in form and `/api/*` answers `401`. Scripts can send `Authorization: Bearer <token>` instead.

The printed token changes on every start. To keep one, set your own (16 characters or more), for example `OPENCANDLE_TOKEN=$(node -e "console.log(require('crypto').randomBytes(32).toString('base64url'))")`. With it set, the console prints the sign-in address without the token. Ten wrong tries from one address within a minute get `429` for the rest of that minute.

Traffic is plain http, so the token and the cookie cross the network unencrypted. Use this only on a network you trust, never on public Wi-Fi or a port open to the internet; for that, put a TLS reverse proxy with its own login in front.

## FAQ

**Does anything leave my machine?**
Only the candle and order-book requests to the public exchange APIs, and the token security lookups when you open that panel. There is no account, no telemetry and no analytics.

**Where are my drawings and paper accounts kept?**
In your browser's `localStorage`, per symbol and timeframe. Clearing site data clears them; there is no cloud sync and no export beyond the JSON and CSV buttons.

**Can it place a real order?**
No. There is no exchange key, no signed request and no code path that could send an order. Paper only.

**Which exchange answers?**
The server picks from Binance, OKX, Bybit, Gate.io, Kraken and Coinbase in that order. From a network where Binance returns 451, the chain falls through to the next one, which is why the app keeps working.

**Why does the token security panel say `unknown`?**
Because the three sources it asks (DexScreener, GoPlus, honeypot.is) did not answer for that contract, or there is no pair to match. `unknown` is never filled in with a guess.

**Is the security panel an audit?**
No. It is a first pass over public data with a five-minute cache, and a clean verdict is not a promise. It covers the chains those APIs cover.

**How do I get the single file build?**
`npm run build` writes `dist/opencandle.html` from the same sources the server serves, so the file and the server cannot drift. The file is crypto-only: a page opened from disk cannot read Yahoo cross-origin, so stocks and FX work only through the server.

**Which keys do what?**
`T` trendline, `R` ray, `H` horizontal, `V` vertical, `B` rectangle zone, `F` Fibonacci, `M` measured move, `A` arrow, `E` ellipse, `X` text, `P` freehand. `Delete` removes the selected drawing, `Esc` cancels, arrows pan, the wheel zooms.

## Troubleshooting

**The chart is empty and the provider label says "no data".**
The symbol or the interval is not served by any provider in the chain, or the network is blocking all four. Try `BTCUSDT` on 1h to separate the two.

**Prices stop updating.**
Live updates use Server-Sent Events. A proxy that buffers responses will hold them; the server sends a comment line to keep the connection warm, and a hard refresh re-establishes it.

**Binance returns 451.**
Geographic restriction. Nothing is broken: the chain falls through to OKX, Bybit, Gate.io, Kraken or Coinbase, and the header shows which one answered.

**Drawings disappeared.**
They are stored per symbol and timeframe in `localStorage`. Switching symbol or interval hides them by design; clearing site data deletes them.

**Replay shows bars I have already seen.**
Reload the page and start the replay again; the revealed-bar count lives in the page, not on the server.

**The single file does not load stocks.**
Expected: a page opened from disk cannot read Yahoo cross-origin. Run the server for stocks and FX.

**A compare symbol shows a flat line.**
The two symbols have no overlapping history at that interval; the app says so rather than drawing a line between two points.
