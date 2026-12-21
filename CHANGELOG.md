# Changelog

All notable changes to OpenCandle. The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and the version numbers match the badge in the README and the git tags.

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

[0.1.0]: https://github.com/Saferico/opencandle/releases/tag/v0.1.0
