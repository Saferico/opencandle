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

## Sources

1. TradingView, "Free Charting Library" comparison and FAQ (licence table, personal-use and registered-company
   answers, "source code is not provided", "isn't a data vendor"): https://www.tradingview.com/free-charting-libraries/
2. tradingview/lightweight-charts README, Apache 2.0, "Performant financial charts built with HTML5 canvas":
   https://github.com/tradingview/lightweight-charts
3. klinecharts/KLineChart README, Apache 2.0, "Lightweight k-line chart that can be highly customized. Zero
   dependencies. Support mobile.": https://github.com/klinecharts/KLineChart
