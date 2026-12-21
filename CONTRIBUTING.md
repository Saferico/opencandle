# Contributing to OpenCandle

Thanks for looking. The project is small on purpose, and the rules below are what keep it small.

## Run it and test it

```bash
git clone https://github.com/Saferico/opencandle.git
cd opencandle
npm test        # 62 tests, about half a second, no framework to install
npm start       # http://localhost:8787
```

Node 20 or newer. There is no `npm install` step: the project has zero runtime dependencies and that is a rule, not an accident.

## What a good pull request looks like

- **One feature or fix per pull request.** Small diffs get reviewed; mixed diffs wait.
- **Tests next to the code they cover.** Indicators, the paper ledger, the provider parsers, the security verdicts and the script runner all have suites in `test/`. If you add an indicator, add its test and keep the no-look-ahead property (a prefix of the series must produce identical values).
- **Zero new dependencies.** If a change seems to need one, open an issue first and explain what the standard library cannot do.
- **No build step for the server.** `server.js` runs from source. `build.mjs` exists only to produce the single-file `dist/opencandle.html`, and it is generated from the same sources, never edited by hand.
- **Match the honesty of the README.** If a feature has a limit, say so in the code comment and in the docs. If you change something a number in the README measures, re-measure it and update the number in the same pull request.

## Where things live

| Path | What it is |
| --- | --- |
| `server.js` | HTTP server, static files, candle proxy, SSE relay |
| `lib/providers.js` | Exchange adapters, symbol search, Yahoo for stocks |
| `lib/security.js` | DexScreener, GoPlus and honeypot.is checks, caching, verdict |
| `public/chart.js` | Canvas engine: candles, panes, axes, crosshair, drawings |
| `public/indicators.js` | The 25 indicators, pure functions, shared with the tests |
| `public/paper.js` | The paper-trading ledger, no DOM, shared with the tests |
| `public/app.js` | State, data loading, tools, replay, paper trading, book, alerts |
| `test/` | `node --test` suites |

## Reporting a bug

Open an issue with what you did, what you expected, what happened, and the browser and Node version. If it involves market data, say which provider the header showed (`Binance · BTCUSDT` and so on): the provider chain is often where the answer is.

If the bug is a security problem, do not post a working exploit. Describe the impact and a private channel will be arranged.

## License

Contributions are accepted under the MIT license in [LICENSE](LICENSE).
