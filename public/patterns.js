// Chart analytics that sit on top of the indicators: candlestick patterns,
// support/resistance levels, cross-symbol correlation and market breadth.
// Pure functions, no DOM, no network. Candles are { t, o, h, l, c, v } in
// ascending time order. Nothing here looks ahead: a result attached to bar i
// is computed from bars 0..i only.

import { sma, atr } from './indicators.js';

const finite = (x) => typeof x === 'number' && Number.isFinite(x);

/**
 * Per-bar "typical size" used to judge whether a body or a shadow is big.
 * ATR(period) once it has warmed up; before that, the mean high-low range of
 * bars 0..i (still no look-ahead). A value of 0 means "flat market, no pattern".
 */
function referenceSize(candles, period) {
  const a = atr(candles, period);
  const out = new Array(candles.length).fill(0);
  let rangeSum = 0;
  for (let i = 0; i < candles.length; i++) {
    rangeSum += candles[i].h - candles[i].l;
    out[i] = a[i] != null && a[i] > 0 ? a[i] : rangeSum / (i + 1);
  }
  return out;
}

// ------------------------------------------------------------ candle patterns
//
// Thresholds (ref = ATR(atrPeriod) at that bar, see referenceSize):
//   body   = |c - o|, range = h - l, upper = h - max(o, c), lower = min(o, c) - l
//   "visible" bar     : range >= 0.5 * ref                  (tiny bars never count)
//   doji              : visible, body <= 0.1 * range
//   small body        : 0.1 * range < body <= 0.35 * range  (hammer family; doji excluded)
//   long body         : body >= 0.6 * range and body >= 0.5 * ref
//   hammer / hanging man      : small body, lower >= 2 * body, upper <= 0.1 * range
//   inverted hammer / star    : small body, upper >= 2 * body, lower <= 0.1 * range
//   tweezer match     : |low1 - low2| (or highs) <= 0.05 * ref, long first body, visible second bar
//
// Prior trend at bar j (needs j >= 4): with move = close[j] - close[j-4]
// (the last 5 closes) and s = SMA(10) of closes at j,
//   up   when move >= +0.5 * ref[j] and close[j] > s
//   down when move <= -0.5 * ref[j] and close[j] < s
// (while SMA(10) is still warming up only the 5-close move is used).
// Single-bar patterns read the trend at i - 1, two-bar patterns at their first
// bar (i - 1), three-bar patterns at their first bar (i - 2): that bar is
// itself part of the move being reversed.
//
// Reversal patterns require the matching prior trend. Doji, three white
// soldiers and three black crows do not.
//
// Strength (1..3): single-bar shapes and harami/tweezers start at 1, engulfing,
// piercing and dark cloud at 2, stars/soldiers/crows at 3. +1 for a hammer-family
// bar whose colour agrees with its bias, a harami whose inside bar is a doji
// (harami cross), an engulfing bar that also engulfs the prior high and low,
// tweezers whose second bar also has a long body. Capped at 3.

const PATTERN_ORDER = [
  'doji', 'hammer', 'hangingMan', 'invertedHammer', 'shootingStar',
  'bullishEngulfing', 'bearishEngulfing', 'piercingLine', 'darkCloudCover',
  'bullishHarami', 'bearishHarami', 'tweezerBottom', 'tweezerTop',
  'morningStar', 'eveningStar', 'threeWhiteSoldiers', 'threeBlackCrows',
];

export const PATTERN_NAMES = Object.freeze([...PATTERN_ORDER]);

export function candlePatterns(candles, { atrPeriod = 14 } = {}) {
  if (!Array.isArray(candles) || candles.length === 0) return [];
  const n = candles.length;
  const ref = referenceSize(candles, atrPeriod);
  const closes = candles.map((k) => k.c);
  const s10 = sma(closes, 10);

  const body = (k) => Math.abs(k.c - k.o);
  const range = (k) => k.h - k.l;
  const upper = (k) => k.h - Math.max(k.o, k.c);
  const lower = (k) => Math.min(k.o, k.c) - k.l;
  const bull = (k) => k.c > k.o;
  const bear = (k) => k.c < k.o;
  const visible = (i) => ref[i] > 0 && range(candles[i]) >= 0.5 * ref[i];
  const isDoji = (i) => visible(i) && body(candles[i]) <= 0.1 * range(candles[i]);
  const smallBody = (i) => {
    const k = candles[i];
    return visible(i) && body(k) > 0.1 * range(k) && body(k) <= 0.35 * range(k);
  };
  const longBody = (i) => {
    const k = candles[i];
    return ref[i] > 0 && range(k) > 0 && body(k) >= 0.6 * range(k) && body(k) >= 0.5 * ref[i];
  };
  const trend = (j) => {
    if (j < 4 || !(ref[j] > 0)) return null;
    const move = closes[j] - closes[j - 4];
    const s = s10[j];
    if (move >= 0.5 * ref[j] && (s == null || closes[j] > s)) return 'up';
    if (move <= -0.5 * ref[j] && (s == null || closes[j] < s)) return 'down';
    return null;
  };

  const out = [];
  for (let i = 0; i < n; i++) {
    const found = [];
    const add = (name, bias, strength) => found.push({ index: i, name, bias, strength: Math.max(1, Math.min(3, strength)) });
    const k = candles[i];
    if (![k.o, k.h, k.l, k.c].every(finite)) continue;

    // --- single bar
    if (isDoji(i)) add('doji', 'neutral', 1);
    if (smallBody(i)) {
      const tr = trend(i - 1);
      if (lower(k) >= 2 * body(k) && upper(k) <= 0.1 * range(k)) {
        if (tr === 'down') add('hammer', 'bull', 1 + (bull(k) ? 1 : 0));
        if (tr === 'up') add('hangingMan', 'bear', 1 + (bear(k) ? 1 : 0));
      }
      if (upper(k) >= 2 * body(k) && lower(k) <= 0.1 * range(k)) {
        if (tr === 'down') add('invertedHammer', 'bull', 1 + (bull(k) ? 1 : 0));
        if (tr === 'up') add('shootingStar', 'bear', 1 + (bear(k) ? 1 : 0));
      }
    }

    // --- two bars
    if (i >= 1) {
      const p = candles[i - 1];
      const tr = trend(i - 1);
      const pTop = Math.max(p.o, p.c);
      const pBot = Math.min(p.o, p.c);
      const top = Math.max(k.o, k.c);
      const bot = Math.min(k.o, k.c);
      const fullEngulf = k.h >= p.h && k.l <= p.l;

      // Engulfing: the second body covers the first (equal edges allowed, as
      // 24/7 markets usually open at the prior close) and is strictly larger.
      if (tr === 'down' && bear(p) && bull(k) && longBody(i) && k.o <= p.c && k.c >= p.o && body(k) > body(p)) {
        add('bullishEngulfing', 'bull', 2 + (fullEngulf ? 1 : 0));
      }
      if (tr === 'up' && bull(p) && bear(k) && longBody(i) && k.o >= p.c && k.c <= p.o && body(k) > body(p)) {
        add('bearishEngulfing', 'bear', 2 + (fullEngulf ? 1 : 0));
      }
      // Piercing line / dark cloud: long first bar, second opens at or beyond
      // its close and closes past the midpoint of its body without engulfing it.
      const pMid = (p.o + p.c) / 2;
      if (tr === 'down' && bear(p) && longBody(i - 1) && bull(k) && k.o <= p.c && k.c > pMid && k.c < p.o) {
        add('piercingLine', 'bull', 2);
      }
      if (tr === 'up' && bull(p) && longBody(i - 1) && bear(k) && k.o >= p.c && k.c < pMid && k.c > p.o) {
        add('darkCloudCover', 'bear', 2);
      }
      // Harami: long first body, second body inside it and at most half its size.
      const inside = top <= pTop && bot >= pBot && body(k) <= 0.5 * body(p) && visible(i);
      if (inside && longBody(i - 1)) {
        const cross = body(k) <= 0.1 * range(k) ? 1 : 0;
        if (tr === 'down' && bear(p)) add('bullishHarami', 'bull', 1 + cross);
        if (tr === 'up' && bull(p)) add('bearishHarami', 'bear', 1 + cross);
      }
      // Tweezers: matching extremes, a long first bar with the trend, the
      // second bar against it.
      const tol = 0.05 * ref[i];
      if (visible(i) && longBody(i - 1)) {
        const bothLong = longBody(i) ? 1 : 0;
        if (tr === 'down' && bear(p) && bull(k) && Math.abs(p.l - k.l) <= tol) add('tweezerBottom', 'bull', 1 + bothLong);
        if (tr === 'up' && bull(p) && bear(k) && Math.abs(p.h - k.h) <= tol) add('tweezerTop', 'bear', 1 + bothLong);
      }
    }

    // --- three bars
    if (i >= 2) {
      const a = candles[i - 2];
      const b = candles[i - 1];
      const tr = trend(i - 2);
      const aMid = (a.o + a.c) / 2;
      const bSmall = body(b) <= 0.3 * body(a);
      // Morning star: long bearish bar, small "star" whose body does not rise
      // above the first close, then a bullish close above the first body's middle.
      if (tr === 'down' && bear(a) && longBody(i - 2) && bSmall && Math.min(b.o, b.c) <= a.c &&
          bull(k) && k.c > aMid && body(k) >= 0.5 * ref[i]) {
        add('morningStar', 'bull', 3);
      }
      if (tr === 'up' && bull(a) && longBody(i - 2) && bSmall && Math.max(b.o, b.c) >= a.c &&
          bear(k) && k.c < aMid && body(k) >= 0.5 * ref[i]) {
        add('eveningStar', 'bear', 3);
      }
      // Soldiers / crows: three long bodies in one direction, each opening
      // inside the previous body and closing beyond the previous close, each
      // closing near its extreme (shadow on the closing side <= 0.25 * range).
      const three = [a, b, k];
      const longs = longBody(i - 2) && longBody(i - 1) && longBody(i);
      if (longs && three.every(bull) &&
          b.o >= a.o && b.o <= a.c && k.o >= b.o && k.o <= b.c && b.c > a.c && k.c > b.c &&
          three.every((x) => upper(x) <= 0.25 * range(x))) {
        add('threeWhiteSoldiers', 'bull', 3);
      }
      if (longs && three.every(bear) &&
          b.o <= a.o && b.o >= a.c && k.o <= b.o && k.o >= b.c && b.c < a.c && k.c < b.c &&
          three.every((x) => lower(x) <= 0.25 * range(x))) {
        add('threeBlackCrows', 'bear', 3);
      }
    }

    found.sort((x, y) => PATTERN_ORDER.indexOf(x.name) - PATTERN_ORDER.indexOf(y.name));
    out.push(...found);
  }
  return out;
}

// ------------------------------------------------------ support / resistance

/**
 * Swing highs and lows. A swing high at i has a high strictly above the
 * `pivotWindow` bars before it and at or above the `pivotWindow` bars after it
 * (the asymmetry keeps a flat top from producing two pivots); lows mirror it.
 * A pivot at i is only known once bar i + pivotWindow has closed, so each one
 * carries confirmedAt = i + pivotWindow and pivots that are not yet confirmed
 * are never returned.
 */
export function swingPivots(candles, { pivotWindow = 3, from = 0 } = {}) {
  const w = Math.max(1, Math.floor(pivotWindow));
  const out = [];
  if (!Array.isArray(candles)) return out;
  const n = candles.length;
  for (let i = Math.max(0, from) + w; i + w < n; i++) {
    const k = candles[i];
    let hi = finite(k.h);
    let lo = finite(k.l);
    for (let j = 1; j <= w && (hi || lo); j++) {
      const before = candles[i - j];
      const after = candles[i + j];
      if (hi && !(k.h > before.h && k.h >= after.h)) hi = false;
      if (lo && !(k.l < before.l && k.l <= after.l)) lo = false;
    }
    if (hi) out.push({ index: i, price: k.h, type: 'high', confirmedAt: i + w });
    if (lo) out.push({ index: i, price: k.l, type: 'low', confirmedAt: i + w });
  }
  return out;
}

/**
 * Horizontal levels from clustered swing points.
 *  - only the last `lookback` bars are read; indices returned are into `candles`
 *  - tolerance: tolerancePct percent of the last close when given (0.5 = 0.5 %),
 *    otherwise 0.6 * ATR(14) at the last bar (mean bar range while ATR warms up)
 *  - pivots (highs and lows together, since a broken level flips role) are sorted
 *    by price and grouped greedily: a pivot joins the current cluster while it is
 *    within tolerance of that cluster's running mean
 *  - price = mean of the touches, touches = pivots in the cluster
 *  - strength = touches * (1 + recency), recency = position of the latest touch in
 *    the window (0 oldest .. 1 newest); rounded to 3 decimals
 *  - kind: price below the last close = support, otherwise resistance
 *  - the top `maxLevels` by strength are returned, sorted by price descending
 */
export function supportResistance(candles, { lookback = 300, pivotWindow = 3, tolerancePct = null, maxLevels = 8 } = {}) {
  if (!Array.isArray(candles) || candles.length === 0) return [];
  const n = candles.length;
  const start = Math.max(0, n - Math.max(1, Math.floor(lookback)));
  const win = candles.slice(start);
  const last = win[win.length - 1];
  if (!finite(last.c)) return [];

  let tol;
  if (tolerancePct != null && finite(tolerancePct) && tolerancePct > 0) {
    tol = Math.abs(last.c) * tolerancePct / 100;
  } else {
    tol = 0.6 * referenceSize(win, 14)[win.length - 1];
  }
  if (!(tol > 0)) tol = Math.abs(last.c) * 1e-4 || 1e-9;

  const pivots = swingPivots(win, { pivotWindow }).map((p) => ({ ...p, index: p.index + start, confirmedAt: p.confirmedAt + start }));
  if (pivots.length === 0) return [];
  pivots.sort((x, y) => x.price - y.price || x.index - y.index);

  const clusters = [];
  let cur = null;
  for (const p of pivots) {
    if (cur && Math.abs(p.price - cur.sum / cur.items.length) <= tol) {
      cur.items.push(p);
      cur.sum += p.price;
    } else {
      cur = { items: [p], sum: p.price };
      clusters.push(cur);
    }
  }

  const span = Math.max(1, n - 1 - start);
  const levels = clusters.map((cl) => {
    const touches = cl.items.length;
    const price = cl.sum / touches;
    const firstIndex = Math.min(...cl.items.map((p) => p.index));
    const lastIndex = Math.max(...cl.items.map((p) => p.index));
    const confirmedAt = Math.max(...cl.items.map((p) => p.confirmedAt));
    const recency = (lastIndex - start) / span;
    return {
      price,
      kind: price < last.c ? 'support' : 'resistance',
      touches,
      firstIndex,
      lastIndex,
      confirmedAt,
      strength: Math.round(touches * (1 + recency) * 1000) / 1000,
    };
  });

  levels.sort((x, y) => y.strength - x.strength || y.touches - x.touches || y.lastIndex - x.lastIndex);
  return levels.slice(0, Math.max(0, Math.floor(maxLevels))).sort((x, y) => y.price - x.price);
}

// ---------------------------------------------------------------- correlation

function pearson(x, y) {
  const n = x.length;
  if (n < 2) return null;
  let mx = 0;
  let my = 0;
  for (let i = 0; i < n; i++) { mx += x[i]; my += y[i]; }
  mx /= n;
  my /= n;
  let sxy = 0;
  let sxx = 0;
  let syy = 0;
  for (let i = 0; i < n; i++) {
    const dx = x[i] - mx;
    const dy = y[i] - my;
    sxy += dx * dy;
    sxx += dx * dx;
    syy += dy * dy;
  }
  // Treat variance that is only rounding noise as zero.
  const eps = 1e-24 * n;
  if (sxx <= eps || syy <= eps) return null;
  return Math.max(-1, Math.min(1, sxy / Math.sqrt(sxx * syy)));
}

/**
 * Pearson correlation of per-bar returns between every pair of symbols.
 * For each pair the closes are inner-joined on candle `t` first, and returns
 * are taken between consecutive shared timestamps, so both legs always cover
 * the same interval (a bar missing on one side widens that interval for both).
 * overlap[i][j] = number of paired returns. matrix[i][j] is null when the
 * overlap is below minOverlap or either leg has zero variance. The diagonal is
 * 1 for a series with at least minOverlap returns and non-zero variance, null
 * otherwise. `returns` is 'log' (ln(c1/c0)) or 'simple' (c1/c0 - 1); closes that
 * are not finite, or not positive for log returns, are dropped. Accepts an
 * object or a Map of symbol -> candles; duplicate timestamps keep the last bar.
 */
export function correlationMatrix(seriesBySymbol, { returns = 'log', minOverlap = 30 } = {}) {
  const entries = seriesBySymbol instanceof Map ? [...seriesBySymbol.entries()] : Object.entries(seriesBySymbol || {});
  const symbols = entries.map(([s]) => s);
  const useLog = returns !== 'simple';
  const maps = entries.map(([, candles]) => {
    const m = new Map();
    for (const k of Array.isArray(candles) ? candles : []) {
      if (!k || !finite(k.t) || !finite(k.c) || (useLog && k.c <= 0) || (!useLog && k.c === 0)) continue;
      m.set(k.t, k.c);
    }
    return m;
  });
  const ret = (a, b) => (useLog ? Math.log(b / a) : b / a - 1);

  const size = symbols.length;
  const matrix = Array.from({ length: size }, () => new Array(size).fill(null));
  const overlap = Array.from({ length: size }, () => new Array(size).fill(0));

  for (let i = 0; i < size; i++) {
    for (let j = i; j < size; j++) {
      const a = maps[i];
      const b = maps[j];
      const [small, big] = a.size <= b.size ? [a, b] : [b, a];
      const ts = [];
      for (const t of small.keys()) if (big.has(t)) ts.push(t);
      ts.sort((x, y) => x - y);
      const x = [];
      const y = [];
      for (let k = 1; k < ts.length; k++) {
        x.push(ret(a.get(ts[k - 1]), a.get(ts[k])));
        y.push(ret(b.get(ts[k - 1]), b.get(ts[k])));
      }
      const count = x.length;
      overlap[i][j] = overlap[j][i] = count;
      let r = null;
      if (count >= minOverlap) {
        r = pearson(x, y);
        if (i === j && r != null) r = 1;
      }
      matrix[i][j] = matrix[j][i] = r;
    }
  }
  return { symbols, matrix, overlap };
}

// -------------------------------------------------------------------- breadth

/**
 * Market breadth over a screener-style table.
 * Rows whose changePct is not a finite number are ignored for every figure
 * except pctAbove200. advancers: changePct > 0, decliners: < 0, unchanged: 0.
 * pctAbove200 is the percentage (0..100) of rows whose aboveSma200 is a boolean
 * that are true; null/undefined rows are left out, and it is null when none
 * report it. avgChangePct / medianChangePct are null for no valid rows.
 * total = number of rows with a valid changePct.
 */
export function marketBreadth(rows) {
  const list = Array.isArray(rows) ? rows.filter(Boolean) : [];
  let advancers = 0;
  let decliners = 0;
  let unchanged = 0;
  const changes = [];
  let above = 0;
  let reported = 0;
  for (const r of list) {
    if (finite(r.changePct)) {
      changes.push(r.changePct);
      if (r.changePct > 0) advancers++;
      else if (r.changePct < 0) decliners++;
      else unchanged++;
    }
    if (typeof r.aboveSma200 === 'boolean') {
      reported++;
      if (r.aboveSma200) above++;
    }
  }
  let avgChangePct = null;
  let medianChangePct = null;
  if (changes.length) {
    avgChangePct = changes.reduce((s, v) => s + v, 0) / changes.length;
    const sorted = [...changes].sort((a, b) => a - b);
    const mid = sorted.length >> 1;
    medianChangePct = sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
  }
  return {
    advancers,
    decliners,
    unchanged,
    total: changes.length,
    pctAbove200: reported ? (above / reported) * 100 : null,
    avgChangePct,
    medianChangePct,
  };
}
