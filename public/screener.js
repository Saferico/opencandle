// A screener: the same handful of numbers for every symbol in a list, and a few
// ready-made filters on them. Pure functions over candles, so it runs in the
// browser, in the single-file build and under `node --test` alike.

import { sma, ema, rsi, macd, atr, donchian } from './indicators.js';

const last = (values) => {
  for (let i = values.length - 1; i >= 0; i--) if (values[i] != null) return values[i];
  return null;
};
const at = (values, i) => (i >= 0 && i < values.length ? values[i] : null);

/**
 * The numbers the screener shows for one symbol, all from the last closed or
 * forming bar of `candles`. Anything that needs more history than there is
 * comes back null instead of a guess.
 */
export function screenMetrics(candles) {
  if (!Array.isArray(candles) || candles.length < 2) return null;
  const closes = candles.map((c) => c.c);
  const n = candles.length;
  const lastBar = candles[n - 1];
  const prev = candles[n - 2];
  const r = rsi(closes, 14);
  const m = macd(closes, 12, 26, 9);
  const sma50 = sma(closes, 50);
  const sma200 = sma(closes, 200);
  const ema20 = ema(closes, 20);
  const a = atr(candles, 14);
  const dc = donchian(candles, 20);
  const vols = candles.map((c) => c.v || 0);
  const vAvg = sma(vols, 20);

  const macdNow = at(m.line, n - 1);
  const sigNow = at(m.signal, n - 1);
  const macdPrev = at(m.line, n - 2);
  const sigPrev = at(m.signal, n - 2);
  const s50 = at(sma50, n - 1);
  const s200 = at(sma200, n - 1);
  const s50p = at(sma50, n - 2);
  const s200p = at(sma200, n - 2);
  // Breakout against the channel of the bars before this one, so the bar does not count itself.
  const upperBefore = at(dc.upper, n - 2);
  const lowerBefore = at(dc.lower, n - 2);
  const volAvgBefore = at(vAvg, n - 2);
  const atrNow = last(a);

  return {
    price: lastBar.c,
    changePct: prev.c ? ((lastBar.c - prev.c) / prev.c) * 100 : null,
    rsi: at(r, n - 1),
    macdCross: macdNow != null && sigNow != null && macdPrev != null && sigPrev != null
      ? macdPrev <= sigPrev && macdNow > sigNow
        ? 'up'
        : macdPrev >= sigPrev && macdNow < sigNow
          ? 'down'
          : null
      : null,
    aboveSma200: s200 == null ? null : lastBar.c > s200,
    trend: s50 == null || s200 == null ? null : s50 > s200 ? 'up' : 'down',
    goldenCross: s50 != null && s200 != null && s50p != null && s200p != null ? s50p <= s200p && s50 > s200 : null,
    deathCross: s50 != null && s200 != null && s50p != null && s200p != null ? s50p >= s200p && s50 < s200 : null,
    aboveEma20: at(ema20, n - 1) == null ? null : lastBar.c > at(ema20, n - 1),
    breakoutUp: upperBefore == null ? null : lastBar.c > upperBefore,
    breakoutDown: lowerBefore == null ? null : lastBar.c < lowerBefore,
    volumeRatio: volAvgBefore ? (lastBar.v || 0) / volAvgBefore : null,
    atrPct: atrNow != null && lastBar.c ? (atrNow / lastBar.c) * 100 : null,
  };
}

/** Ready-made filters. Each one is a plain predicate over screenMetrics(). */
export const SCREENS = {
  all: { label: 'Everything', test: () => true },
  oversold: { label: 'RSI below 30 (oversold)', test: (m) => m.rsi != null && m.rsi < 30 },
  overbought: { label: 'RSI above 70 (overbought)', test: (m) => m.rsi != null && m.rsi > 70 },
  macdUp: { label: 'MACD crossed up on the last bar', test: (m) => m.macdCross === 'up' },
  macdDown: { label: 'MACD crossed down on the last bar', test: (m) => m.macdCross === 'down' },
  breakoutUp: { label: 'Close above the 20-bar high', test: (m) => m.breakoutUp === true },
  breakoutDown: { label: 'Close below the 20-bar low', test: (m) => m.breakoutDown === true },
  golden: { label: 'Golden cross (SMA 50 over 200)', test: (m) => m.goldenCross === true },
  death: { label: 'Death cross (SMA 50 under 200)', test: (m) => m.deathCross === true },
  uptrend: { label: 'Uptrend (price over SMA 200, SMA 50 over 200)', test: (m) => m.aboveSma200 === true && m.trend === 'up' },
  volume: { label: 'Volume at least 2x its 20-bar average', test: (m) => m.volumeRatio != null && m.volumeRatio >= 2 },
};

/** Apply a screen to [{ symbol, metrics }] rows and sort by a metric key. */
export function applyScreen(rows, screenId = 'all', sortKey = 'changePct', descending = true) {
  const screen = SCREENS[screenId] || SCREENS.all;
  const kept = rows.filter((row) => row && row.metrics && screen.test(row.metrics));
  const value = (row) => {
    const v = row.metrics[sortKey];
    return typeof v === 'number' && Number.isFinite(v) ? v : null;
  };
  kept.sort((a, b) => {
    const va = value(a);
    const vb = value(b);
    if (va == null && vb == null) return a.symbol.localeCompare(b.symbol);
    if (va == null) return 1;
    if (vb == null) return -1;
    return descending ? vb - va : va - vb;
  });
  return kept;
}

/** Run `task` over `items` with at most `limit` in flight, keeping the input order. */
export async function mapLimit(items, limit, task) {
  const out = new Array(items.length);
  let next = 0;
  const worker = async () => {
    while (next < items.length) {
      const i = next++;
      try {
        out[i] = await task(items[i], i);
      } catch (err) {
        out[i] = { error: err };
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
  return out;
}
