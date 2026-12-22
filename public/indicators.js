// Technical indicators, computed in the browser from the loaded candles.
// Every function takes an array of numbers (closes) and returns an array of the
// same length, with null where the indicator has not warmed up yet. No look-ahead:
// value i uses only values 0..i.

export function sma(values, period) {
  const out = new Array(values.length).fill(null);
  if (!Number.isInteger(period) || period <= 0) return out;
  let sum = 0;
  let count = 0;
  for (let i = 0; i < values.length; i++) {
    const v = values[i];
    if (v == null || !Number.isFinite(v)) {
      sum = 0;
      count = 0;
      continue;
    }
    sum += v;
    count += 1;
    if (count > period) {
      const drop = values[i - period];
      sum -= drop;
      count -= 1;
    }
    if (count === period) out[i] = sum / period;
  }
  return out;
}

export function ema(values, period) {
  const out = new Array(values.length).fill(null);
  if (!Number.isInteger(period) || period <= 0) return out;
  const k = 2 / (period + 1);
  let prev = null;
  let seed = 0;
  let seedCount = 0;
  for (let i = 0; i < values.length; i++) {
    const v = values[i];
    if (v == null || !Number.isFinite(v)) continue;
    if (prev == null) {
      seed += v;
      seedCount += 1;
      if (seedCount === period) {
        prev = seed / period;
        out[i] = prev;
      }
      continue;
    }
    prev = v * k + prev * (1 - k);
    out[i] = prev;
  }
  return out;
}

export function rsi(values, period = 14) {
  const out = new Array(values.length).fill(null);
  if (!Number.isInteger(period) || period <= 0 || values.length <= period) return out;
  let gainSum = 0;
  let lossSum = 0;
  for (let i = 1; i <= period; i++) {
    const change = values[i] - values[i - 1];
    if (change >= 0) gainSum += change;
    else lossSum -= change;
  }
  let avgGain = gainSum / period;
  let avgLoss = lossSum / period;
  out[period] = rsiFromAverages(avgGain, avgLoss);
  for (let i = period + 1; i < values.length; i++) {
    const change = values[i] - values[i - 1];
    const gain = change > 0 ? change : 0;
    const loss = change < 0 ? -change : 0;
    avgGain = (avgGain * (period - 1) + gain) / period;
    avgLoss = (avgLoss * (period - 1) + loss) / period;
    out[i] = rsiFromAverages(avgGain, avgLoss);
  }
  return out;
}

function rsiFromAverages(avgGain, avgLoss) {
  if (avgLoss === 0 && avgGain === 0) return 50;
  if (avgLoss === 0) return 100;
  const rs = avgGain / avgLoss;
  return 100 - 100 / (1 + rs);
}

export function macd(values, fast = 12, slow = 26, signalPeriod = 9) {
  const fastEma = ema(values, fast);
  const slowEma = ema(values, slow);
  const line = values.map((_, i) => (fastEma[i] == null || slowEma[i] == null ? null : fastEma[i] - slowEma[i]));
  const signal = ema(line, signalPeriod);
  const hist = line.map((v, i) => (v == null || signal[i] == null ? null : v - signal[i]));
  return { line, signal, hist };
}

/** Volume-weighted average price, reset at the start of each session (the UTC day by default). */
export function vwap(candles, sessionMs = 86400000) {
  const out = new Array(candles.length).fill(null);
  let pv = 0;
  let vol = 0;
  let session = null;
  for (let i = 0; i < candles.length; i++) {
    const c = candles[i];
    const s = sessionMs && Number.isFinite(c.t) ? Math.floor(c.t / sessionMs) : 0;
    if (s !== session) {
      session = s;
      pv = 0;
      vol = 0;
    }
    const typical = (c.h + c.l + c.c) / 3;
    const v = Number.isFinite(c.v) ? c.v : 0;
    pv += typical * v;
    vol += v;
    out[i] = vol > 0 ? pv / vol : typical;
  }
  return out;
}

/** Average true range with Wilder smoothing. Needs high, low and close. */
export function atr(candles, period = 14) {
  const out = new Array(candles.length).fill(null);
  if (!Number.isInteger(period) || period <= 0 || candles.length <= period) return out;
  const tr = new Array(candles.length).fill(null);
  for (let i = 1; i < candles.length; i++) {
    const c = candles[i];
    const prev = candles[i - 1];
    tr[i] = Math.max(c.h - c.l, Math.abs(c.h - prev.c), Math.abs(c.l - prev.c));
  }
  let sum = 0;
  for (let i = 1; i <= period; i++) sum += tr[i];
  let prev = sum / period;
  out[period] = prev;
  for (let i = period + 1; i < candles.length; i++) {
    prev = (prev * (period - 1) + tr[i]) / period;
    out[i] = prev;
  }
  return out;
}

/** Stochastic oscillator: %K smoothed, and %D as its moving average. */
export function stochastic(candles, period = 14, kSmooth = 3, dSmooth = 3) {
  const n = candles.length;
  const raw = new Array(n).fill(null);
  for (let i = period - 1; i < n; i++) {
    let hh = -Infinity;
    let ll = Infinity;
    for (let j = i - period + 1; j <= i; j++) {
      if (candles[j].h > hh) hh = candles[j].h;
      if (candles[j].l < ll) ll = candles[j].l;
    }
    raw[i] = hh === ll ? 50 : ((candles[i].c - ll) / (hh - ll)) * 100;
  }
  const k = sma(raw, kSmooth);
  const d = sma(k, dSmooth);
  return { k, d };
}

export function stdev(values, period) {
  const out = new Array(values.length).fill(null);
  if (!Number.isInteger(period) || period <= 0) return out;
  for (let i = period - 1; i < values.length; i++) {
    let sum = 0;
    for (let j = i - period + 1; j <= i; j++) sum += values[j];
    const mean = sum / period;
    let variance = 0;
    for (let j = i - period + 1; j <= i; j++) variance += (values[j] - mean) ** 2;
    out[i] = Math.sqrt(variance / period);
  }
  return out;
}

export function bollinger(values, period = 20, mult = 2) {
  const middle = sma(values, period);
  const sd = stdev(values, period);
  const upper = middle.map((m, i) => (m == null || sd[i] == null ? null : m + mult * sd[i]));
  const lower = middle.map((m, i) => (m == null || sd[i] == null ? null : m - mult * sd[i]));
  return { middle, upper, lower };
}

/** Every indicator the app can draw, with its defaults. */

// --- helpers shared by the newer indicators --------------------------------

function wma(values, period) {
  const out = new Array(values.length).fill(null);
  if (!Number.isInteger(period) || period <= 0) return out;
  const denom = (period * (period + 1)) / 2;
  for (let i = period - 1; i < values.length; i++) {
    let sum = 0;
    let ok = true;
    for (let k = 0; k < period; k++) {
      const v = values[i - k];
      if (v == null || !Number.isFinite(v)) {
        ok = false;
        break;
      }
      sum += v * (period - k);
    }
    out[i] = ok ? sum / denom : null;
  }
  return out;
}

const highs = (candles) => candles.map((c) => c.h);
const lows = (candles) => candles.map((c) => c.l);
const closesOf = (candles) => candles.map((c) => c.c);

function highest(values, index, period) {
  let max = -Infinity;
  for (let i = Math.max(0, index - period + 1); i <= index; i++) if (values[i] > max) max = values[i];
  return Number.isFinite(max) ? max : null;
}

function lowest(values, index, period) {
  let min = Infinity;
  for (let i = Math.max(0, index - period + 1); i <= index; i++) if (values[i] < min) min = values[i];
  return Number.isFinite(min) ? min : null;
}

function shift(values, offset) {
  const out = new Array(values.length).fill(null);
  for (let i = 0; i < values.length; i++) {
    const j = i + offset;
    if (j >= 0 && j < values.length) out[j] = values[i];
  }
  return out;
}

function trueRange(candles) {
  return candles.map((c, i) => {
    if (i === 0) return c.h - c.l;
    const prev = candles[i - 1].c;
    return Math.max(c.h - c.l, Math.abs(c.h - prev), Math.abs(c.l - prev));
  });
}

// --- Ichimoku --------------------------------------------------------------

export function ichimoku(candles, conversion = 9, base = 26, spanB = 52, displacement = 26) {
  const h = highs(candles);
  const l = lows(candles);
  const midpoint = (period) =>
    candles.map((_, i) => {
      if (i < period - 1) return null;
      return (highest(h, i, period) + lowest(l, i, period)) / 2;
    });
  const tenkan = midpoint(conversion);
  const kijun = midpoint(base);
  const senkouA = shift(
    candles.map((_, i) => (tenkan[i] == null || kijun[i] == null ? null : (tenkan[i] + kijun[i]) / 2)),
    displacement,
  );
  const senkouB = shift(midpoint(spanB), displacement);
  const chikou = shift(closesOf(candles), -displacement);
  return { tenkan, kijun, senkouA, senkouB, chikou };
}

// --- Supertrend ------------------------------------------------------------

export function supertrend(candles, period = 10, multiplier = 3) {
  const n = candles.length;
  const line = new Array(n).fill(null);
  const direction = new Array(n).fill(null);
  const atrValues = atr(candles, period);
  let finalUpper = null;
  let finalLower = null;
  let dir = 1;
  for (let i = 0; i < n; i++) {
    const mid = (candles[i].h + candles[i].l) / 2;
    if (atrValues[i] == null) continue;
    const basicUpper = mid + multiplier * atrValues[i];
    const basicLower = mid - multiplier * atrValues[i];
    if (finalUpper == null || basicUpper < finalUpper || candles[i - 1].c > finalUpper) finalUpper = basicUpper;
    if (finalLower == null || basicLower > finalLower || candles[i - 1].c < finalLower) finalLower = basicLower;
    if (dir === 1 && candles[i].c < finalLower) dir = -1;
    else if (dir === -1 && candles[i].c > finalUpper) dir = 1;
    direction[i] = dir;
    line[i] = dir === 1 ? finalLower : finalUpper;
  }
  return { line, direction };
}

// --- ADX / DMI -------------------------------------------------------------

export function adx(candles, period = 14) {
  const n = candles.length;
  const plusDI = new Array(n).fill(null);
  const minusDI = new Array(n).fill(null);
  const adxLine = new Array(n).fill(null);
  if (n < period + 1) return { adx: adxLine, plusDI, minusDI };
  const tr = trueRange(candles);
  const plusDM = new Array(n).fill(0);
  const minusDM = new Array(n).fill(0);
  for (let i = 1; i < n; i++) {
    const up = candles[i].h - candles[i - 1].h;
    const down = candles[i - 1].l - candles[i].l;
    plusDM[i] = up > down && up > 0 ? up : 0;
    minusDM[i] = down > up && down > 0 ? down : 0;
  }
  let trSum = 0;
  let plusSum = 0;
  let minusSum = 0;
  for (let i = 1; i <= period; i++) {
    trSum += tr[i];
    plusSum += plusDM[i];
    minusSum += minusDM[i];
  }
  const dxValues = new Array(n).fill(null);
  for (let i = period; i < n; i++) {
    if (i > period) {
      trSum = trSum - trSum / period + tr[i];
      plusSum = plusSum - plusSum / period + plusDM[i];
      minusSum = minusSum - minusSum / period + minusDM[i];
    }
    const pdi = trSum ? (plusSum / trSum) * 100 : 0;
    const mdi = trSum ? (minusSum / trSum) * 100 : 0;
    plusDI[i] = pdi;
    minusDI[i] = mdi;
    const sum = pdi + mdi;
    dxValues[i] = sum ? (Math.abs(pdi - mdi) / sum) * 100 : 0;
  }
  let first = period * 2;
  if (first > n) return { adx: adxLine, plusDI, minusDI };
  let sum = 0;
  for (let i = period; i < period * 2; i++) sum += dxValues[i] || 0;
  let prev = sum / period;
  adxLine[first - 1] = prev;
  for (let i = first; i < n; i++) {
    prev = (prev * (period - 1) + (dxValues[i] || 0)) / period;
    adxLine[i] = prev;
  }
  return { adx: adxLine, plusDI, minusDI };
}

// --- CCI -------------------------------------------------------------------

export function cci(candles, period = 20) {
  const typical = candles.map((c) => (c.h + c.l + c.c) / 3);
  const mean = sma(typical, period);
  return candles.map((_, i) => {
    if (mean[i] == null) return null;
    let dev = 0;
    for (let k = i - period + 1; k <= i; k++) dev += Math.abs(typical[k] - mean[i]);
    dev /= period;
    return dev === 0 ? 0 : (typical[i] - mean[i]) / (0.015 * dev);
  });
}

// --- Williams %R -----------------------------------------------------------

export function williamsR(candles, period = 14) {
  const h = highs(candles);
  const l = lows(candles);
  return candles.map((c, i) => {
    if (i < period - 1) return null;
    const hh = highest(h, i, period);
    const ll = lowest(l, i, period);
    if (hh == null || ll == null || hh === ll) return null;
    return ((hh - c.c) / (hh - ll)) * -100;
  });
}

// --- OBV -------------------------------------------------------------------

export function obv(candles) {
  const out = new Array(candles.length).fill(null);
  let total = 0;
  for (let i = 0; i < candles.length; i++) {
    if (i > 0) {
      if (candles[i].c > candles[i - 1].c) total += candles[i].v || 0;
      else if (candles[i].c < candles[i - 1].c) total -= candles[i].v || 0;
    }
    out[i] = total;
  }
  return out;
}

// --- Parabolic SAR ---------------------------------------------------------

export function psar(candles, step = 0.02, max = 0.2) {
  const out = new Array(candles.length).fill(null);
  if (!candles.length) return out;
  let rising = true;
  let sar = candles[0].l;
  let extreme = candles[0].h;
  let accel = step;
  for (let i = 1; i < candles.length; i++) {
    sar = sar + accel * (extreme - sar);
    const p1 = candles[i - 1];
    const p2 = candles[Math.max(0, i - 2)];
    if (rising) {
      sar = Math.min(sar, p1.l, p2.l);
      if (candles[i].l < sar) {
        rising = false;
        sar = Math.max(extreme, candles[i].h);
        extreme = candles[i].l;
        accel = step;
      } else if (candles[i].h > extreme) {
        extreme = candles[i].h;
        accel = Math.min(max, accel + step);
      }
    } else {
      sar = Math.max(sar, p1.h, p2.h);
      if (candles[i].h > sar) {
        rising = true;
        sar = Math.min(extreme, candles[i].l);
        extreme = candles[i].h;
        accel = step;
      } else if (candles[i].l < extreme) {
        extreme = candles[i].l;
        accel = Math.min(max, accel + step);
      }
    }
    out[i] = sar;
  }
  return out;
}

// --- Keltner ---------------------------------------------------------------

export function keltner(candles, period = 20, multiplier = 2) {
  const closes = closesOf(candles);
  const middle = ema(closes, period);
  const atrValues = atr(candles, period);
  return {
    middle,
    upper: closes.map((_, i) => (middle[i] == null || atrValues[i] == null ? null : middle[i] + multiplier * atrValues[i])),
    lower: closes.map((_, i) => (middle[i] == null || atrValues[i] == null ? null : middle[i] - multiplier * atrValues[i])),
  };
}

// --- Donchian --------------------------------------------------------------

export function donchian(candles, period = 20) {
  const h = highs(candles);
  const l = lows(candles);
  const upper = candles.map((_, i) => (i < period - 1 ? null : highest(h, i, period)));
  const lower = candles.map((_, i) => (i < period - 1 ? null : lowest(l, i, period)));
  const middle = upper.map((u, i) => (u == null || lower[i] == null ? null : (u + lower[i]) / 2));
  return { upper, middle, lower };
}

// --- MFI -------------------------------------------------------------------

export function mfi(candles, period = 14) {
  const out = new Array(candles.length).fill(null);
  if (candles.length <= period) return out;
  const flow = candles.map((c) => ((c.h + c.l + c.c) / 3) * (c.v || 0));
  for (let i = period; i < candles.length; i++) {
    let positive = 0;
    let negative = 0;
    for (let k = i - period + 1; k <= i; k++) {
      const typical = (candles[k].h + candles[k].l + candles[k].c) / 3;
      const prevTypical = (candles[k - 1].h + candles[k - 1].l + candles[k - 1].c) / 3;
      if (typical > prevTypical) positive += flow[k];
      else if (typical < prevTypical) negative += flow[k];
    }
    out[i] = positive + negative === 0 ? null : negative === 0 ? 100 : 100 - 100 / (1 + positive / negative);
  }
  return out;
}

// --- Aroon -----------------------------------------------------------------

export function aroon(candles, period = 25) {
  const h = highs(candles);
  const l = lows(candles);
  const up = new Array(candles.length).fill(null);
  const down = new Array(candles.length).fill(null);
  for (let i = period; i < candles.length; i++) {
    let hh = -Infinity;
    let ll = Infinity;
    let hhIndex = i;
    let llIndex = i;
    for (let k = i - period; k <= i; k++) {
      if (h[k] >= hh) {
        hh = h[k];
        hhIndex = k;
      }
      if (l[k] <= ll) {
        ll = l[k];
        llIndex = k;
      }
    }
    up[i] = ((period - (i - hhIndex)) / period) * 100;
    down[i] = ((period - (i - llIndex)) / period) * 100;
  }
  return { up, down };
}

// --- TRIX ------------------------------------------------------------------

export function trix(closes, period = 15, signalPeriod = 9) {
  const once = ema(closes, period);
  const twice = ema(once.map((v) => (v == null ? NaN : v)), period);
  const thrice = ema(twice.map((v) => (v == null ? NaN : v)), period);
  const line = thrice.map((v, i) => {
    if (v == null || i === 0 || thrice[i - 1] == null || thrice[i - 1] === 0) return null;
    return ((v - thrice[i - 1]) / thrice[i - 1]) * 100;
  });
  return { line, signal: ema(line.map((v) => (v == null ? NaN : v)), signalPeriod) };
}

// --- Ultimate Oscillator ---------------------------------------------------

export function ultimateOscillator(candles, short = 7, medium = 14, long = 28) {
  const out = new Array(candles.length).fill(null);
  const buyingPressure = candles.map((c, i) => {
    const prevClose = i === 0 ? c.c : candles[i - 1].c;
    return c.c - Math.min(c.l, prevClose);
  });
  const tr = trueRange(candles);
  const sum = (values, i, period) => {
    let total = 0;
    for (let k = i - period + 1; k <= i; k++) total += values[k] || 0;
    return total;
  };
  for (let i = long - 1; i < candles.length; i++) {
    const bpShort = sum(buyingPressure, i, short);
    const bpMedium = sum(buyingPressure, i, medium);
    const bpLong = sum(buyingPressure, i, long);
    const trShort = sum(tr, i, short);
    const trMedium = sum(tr, i, medium);
    const trLong = sum(tr, i, long);
    if (!trShort || !trMedium || !trLong) continue;
    out[i] = (4 * (bpShort / trShort) + 2 * (bpMedium / trMedium) + bpLong / trLong) * (100 / 7);
  }
  return out;
}

// --- Chaikin Money Flow ----------------------------------------------------

export function chaikinMoneyFlow(candles, period = 20) {
  const out = new Array(candles.length).fill(null);
  const mfv = candles.map((c) => {
    const range = c.h - c.l;
    if (!range) return 0;
    return (((c.c - c.l) - (c.h - c.c)) / range) * (c.v || 0);
  });
  const volume = candles.map((c) => c.v || 0);
  for (let i = period - 1; i < candles.length; i++) {
    let flow = 0;
    let vol = 0;
    for (let k = i - period + 1; k <= i; k++) {
      flow += mfv[k];
      vol += volume[k];
    }
    out[i] = vol ? flow / vol : null;
  }
  return out;
}

// --- ROC and Momentum ------------------------------------------------------

export function roc(values, period = 12) {
  return values.map((v, i) => {
    if (i < period) return null;
    const past = values[i - period];
    if (!past) return null;
    return ((v - past) / past) * 100;
  });
}

export function momentum(values, period = 10) {
  return values.map((v, i) => (i < period ? null : v - values[i - period]));
}

// --- Hull moving average ---------------------------------------------------

export function hullMA(values, period = 20) {
  const half = Math.max(1, Math.round(period / 2));
  const root = Math.max(1, Math.round(Math.sqrt(period)));
  const wmaHalf = wma(values, half);
  const wmaFull = wma(values, period);
  const raw = values.map((_, i) => (wmaHalf[i] == null || wmaFull[i] == null ? null : 2 * wmaHalf[i] - wmaFull[i]));
  return wma(raw.map((v) => (v == null ? NaN : v)), root).map((v) => (Number.isFinite(v) ? v : null));
}

// --- Stochastic RSI --------------------------------------------------------

/** Stochastic of RSI: where RSI sits inside its own recent range, %K smoothed and %D its average. 0..100. */
export function stochRsi(closes, rsiPeriod = 14, stochPeriod = 14, k = 3, d = 3) {
  const r = rsi(closes, rsiPeriod);
  const raw = new Array(closes.length).fill(null);
  if (Number.isInteger(stochPeriod) && stochPeriod > 0) {
    for (let i = 0; i < r.length; i++) {
      if (i - stochPeriod + 1 < 0 || r[i - stochPeriod + 1] == null) continue;
      let hi = -Infinity;
      let lo = Infinity;
      for (let j = i - stochPeriod + 1; j <= i; j++) {
        if (r[j] > hi) hi = r[j];
        if (r[j] < lo) lo = r[j];
      }
      raw[i] = hi === lo ? 50 : ((r[i] - lo) / (hi - lo)) * 100;
    }
  }
  // The running sums in sma() can drift a hair past the bounds; keep the 0..100 promise.
  const clamp = (values) => values.map((v) => (v == null ? null : Math.min(100, Math.max(0, v))));
  const kLine = clamp(sma(raw, k));
  return { k: kLine, d: clamp(sma(kLine, d)) };
}

// --- Floor pivots ----------------------------------------------------------

const DAY_MS = 86400000;
const WEEK_MS = 7 * DAY_MS;
const MONDAY_OFFSET = 4 * DAY_MS; // 1970-01-01 was a Thursday

/** Session key and start for a session length in ms, or 'week' (Monday UTC) or 'month' (calendar, UTC). */
function sessionOf(t, session) {
  if (session === 'month') {
    const date = new Date(t);
    const y = date.getUTCFullYear();
    const m = date.getUTCMonth();
    return { key: y * 12 + m, start: Date.UTC(y, m, 1) };
  }
  if (session === 'week') {
    const key = Math.floor((t - MONDAY_OFFSET) / WEEK_MS);
    return { key, start: key * WEEK_MS + MONDAY_OFFSET };
  }
  const key = Math.floor(t / session);
  return { key, start: key * session };
}

/**
 * Classic floor pivots. Each session's levels come from the previous session's
 * high, low and close and stay flat through the session, so nothing looks ahead.
 * `session` is a length in ms (default one UTC day) or 'week' / 'month'. The
 * first session is null; so is the second when the data starts part-way into
 * the first (its high/low/close would be incomplete).
 */
export function pivots(candles, session = DAY_MS) {
  const n = candles.length;
  const keys = ['p', 'r1', 'r2', 'r3', 's1', 's2', 's3'];
  const out = Object.fromEntries(keys.map((key) => [key, new Array(n).fill(null)]));
  if (session !== 'week' && session !== 'month' && !(session > 0)) return out;
  let current = null; // { key, h, l, c, complete }
  let levels = null;
  for (let i = 0; i < n; i++) {
    const c = candles[i];
    if (!Number.isFinite(c.t)) continue;
    const s = sessionOf(c.t, session);
    if (!current || s.key !== current.key) {
      if (current && current.complete) {
        const { h, l, c: close } = current;
        const p = (h + l + close) / 3;
        levels = { p, r1: 2 * p - l, s1: 2 * p - h, r2: p + (h - l), s2: p - (h - l), r3: h + 2 * (p - l), s3: l - 2 * (h - p) };
      } else {
        levels = null;
      }
      current = { key: s.key, h: c.h, l: c.l, c: c.c, complete: current != null || c.t === s.start };
    } else {
      if (c.h > current.h) current.h = c.h;
      if (c.l < current.l) current.l = c.l;
      current.c = c.c;
    }
    if (levels) for (const key of keys) out[key][i] = levels[key];
  }
  return out;
}

/** Typical spacing of the bars, in ms (the median gap). */
function barInterval(candles) {
  const gaps = [];
  for (let i = 1; i < candles.length && gaps.length < 200; i++) {
    const g = candles[i].t - candles[i - 1].t;
    if (g > 0) gaps.push(g);
  }
  if (!gaps.length) return 0;
  gaps.sort((a, b) => a - b);
  return gaps[Math.floor(gaps.length / 2)];
}

/**
 * The session pivots use when none is set: a day for bars under an hour, a week
 * for bars under a day, a month otherwise (TradingView's auto rule). When the
 * loaded history is too short to hold three such sessions, step down to a
 * shorter one that still spans several bars, so the levels can be drawn.
 */
export function autoPivotSession(candles) {
  const interval = barInterval(candles);
  if (!interval) return DAY_MS;
  const ladder = ['month', 'week', DAY_MS, 4 * 3600000, 3600000];
  let index = interval < 3600000 ? 2 : interval < DAY_MS ? 1 : 0;
  const count = (session) => {
    let seen = 0;
    let last = null;
    for (const c of candles) {
      const { key } = sessionOf(c.t, session);
      if (key !== last) {
        seen += 1;
        last = key;
      }
    }
    return seen;
  };
  const length = (session) => (session === 'month' ? 30 * DAY_MS : session === 'week' ? WEEK_MS : session);
  while (index < ladder.length - 1 && count(ladder[index]) < 3 && length(ladder[index + 1]) >= 4 * interval) index += 1;
  return ladder[index];
}

// --- ZigZag ----------------------------------------------------------------

/**
 * Swing pivots that reversed by at least `deviationPct` percent. `values[i]` is
 * the swing high (bar high) or low (bar low) at a pivot bar, null elsewhere.
 * Drawing a pivot at its own bar is look-ahead by nature: the pivot is only
 * known later, at `confirmedAt[i]` (the bar whose range completed the
 * reversal). A strategy or alert must use confirmedAt, never values alone.
 * `last` is the current, still unconfirmed extreme ({ index, price, kind }),
 * which may still move; it is not in `values`.
 */
export function zigzag(candles, deviationPct = 5) {
  const n = candles.length;
  const values = new Array(n).fill(null);
  const confirmedAt = new Array(n).fill(null);
  const pivotKind = new Array(n).fill(null);
  if (!n || !(deviationPct > 0)) return { values, confirmedAt, kind: pivotKind, last: null };
  const dev = deviationPct / 100;
  let dir = 0; // 0 unknown, 1 hunting a high, -1 hunting a low
  let hi = { index: 0, price: candles[0].h };
  let lo = { index: 0, price: candles[0].l };
  let cand = null;

  const confirm = (pivot, kind, at) => {
    values[pivot.index] = pivot.price;
    confirmedAt[pivot.index] = at;
    pivotKind[pivot.index] = kind;
  };
  const extremeAfter = (from, to, kind) => {
    let best = null;
    for (let j = from; j <= to; j++) {
      const price = kind === 'high' ? candles[j].h : candles[j].l;
      if (best == null || (kind === 'high' ? price > best.price : price < best.price)) best = { index: j, price };
    }
    return best;
  };

  for (let i = 1; i < n; i++) {
    const c = candles[i];
    if (dir === 0) {
      const up = c.h >= lo.price * (1 + dev);
      const down = c.l <= hi.price * (1 - dev);
      if (up && (!down || lo.index <= hi.index)) {
        confirm(lo, 'low', i);
        dir = 1;
        cand = extremeAfter(lo.index + 1, i, 'high');
      } else if (down) {
        confirm(hi, 'high', i);
        dir = -1;
        cand = extremeAfter(hi.index + 1, i, 'low');
      } else {
        if (c.h > hi.price) hi = { index: i, price: c.h };
        if (c.l < lo.price) lo = { index: i, price: c.l };
      }
    } else if (dir === 1) {
      if (c.h > cand.price) cand = { index: i, price: c.h };
      else if (c.l <= cand.price * (1 - dev)) {
        confirm(cand, 'high', i);
        dir = -1;
        cand = extremeAfter(cand.index + 1, i, 'low');
      }
    } else if (c.l < cand.price) {
      cand = { index: i, price: c.l };
    } else if (c.h >= cand.price * (1 + dev)) {
      confirm(cand, 'low', i);
      dir = 1;
      cand = extremeAfter(cand.index + 1, i, 'high');
    }
  }
  const last = cand ? { ...cand, kind: dir === 1 ? 'high' : 'low' } : null;
  return { values, confirmedAt, kind: pivotKind, last };
}

// --- Volume profile --------------------------------------------------------

/**
 * Volume by price over the candles given (pass the visible range). The price
 * span is cut into `rows` equal rows; each candle's volume is shared equally
 * by the rows its high-low range touches, counted as up volume when it closed
 * at or above its open. poc is the middle of the busiest row; vah/val bound the
 * value area, grown from the POC towards the busier neighbour until it holds
 * 70% of the volume.
 */
export function volumeProfile(candles, rows = 24) {
  const empty = { rows: [], poc: null, vah: null, val: null, totalVolume: 0 };
  const bars = candles.filter((c) => Number.isFinite(c.h) && Number.isFinite(c.l));
  const count = Number.isInteger(rows) && rows > 0 ? rows : 24;
  if (!bars.length) return empty;
  let lo = Infinity;
  let hi = -Infinity;
  for (const c of bars) {
    if (c.l < lo) lo = c.l;
    if (c.h > hi) hi = c.h;
  }
  const n = hi > lo ? count : 1;
  const step = hi > lo ? (hi - lo) / n : 0;
  const out = Array.from({ length: n }, (_, r) => ({
    low: lo + r * step,
    high: r === n - 1 ? hi : lo + (r + 1) * step,
    volume: 0,
    upVolume: 0,
    downVolume: 0,
  }));
  const rowOf = (price) => (step ? Math.min(n - 1, Math.max(0, Math.floor((price - lo) / step))) : 0);
  let total = 0;
  for (const c of bars) {
    const v = Number.isFinite(c.v) && c.v > 0 ? c.v : 0;
    if (!v) continue;
    const from = rowOf(Math.min(c.l, c.h));
    const to = rowOf(Math.max(c.l, c.h));
    const share = v / (to - from + 1);
    const up = !(c.c < c.o);
    for (let r = from; r <= to; r++) {
      out[r].volume += share;
      if (up) out[r].upVolume += share;
      else out[r].downVolume += share;
    }
    total += v;
  }
  if (!total) return { ...empty, rows: out };
  let pocRow = 0;
  for (let r = 1; r < n; r++) if (out[r].volume > out[pocRow].volume) pocRow = r;
  let top = pocRow;
  let bottom = pocRow;
  let inArea = out[pocRow].volume;
  while (inArea < total * 0.7 - 1e-9 && (top < n - 1 || bottom > 0)) {
    const above = top < n - 1 ? out[top + 1].volume : -1;
    const below = bottom > 0 ? out[bottom - 1].volume : -1;
    if (above >= below) inArea += out[++top].volume;
    else inArea += out[--bottom].volume;
  }
  return {
    rows: out,
    poc: (out[pocRow].low + out[pocRow].high) / 2,
    vah: out[top].high,
    val: out[bottom].low,
    totalVolume: total,
  };
}

// --- VWMA, DEMA, TEMA ------------------------------------------------------

/** Volume-weighted moving average. A window with no volume falls back to the plain average. */
export function vwma(closes, volumes, period = 20) {
  const out = new Array(closes.length).fill(null);
  if (!Number.isInteger(period) || period <= 0) return out;
  for (let i = period - 1; i < closes.length; i++) {
    let pv = 0;
    let vol = 0;
    let sum = 0;
    let ok = true;
    for (let j = i - period + 1; j <= i; j++) {
      const c = closes[j];
      if (c == null || !Number.isFinite(c)) {
        ok = false;
        break;
      }
      const v = volumes && Number.isFinite(volumes[j]) && volumes[j] > 0 ? volumes[j] : 0;
      pv += c * v;
      vol += v;
      sum += c;
    }
    if (ok) out[i] = vol > 0 ? pv / vol : sum / period;
  }
  return out;
}

/** Double exponential moving average: 2*EMA - EMA(EMA). */
export function dema(values, period = 20) {
  const e1 = ema(values, period);
  const e2 = ema(e1, period);
  return values.map((_, i) => (e1[i] == null || e2[i] == null ? null : 2 * e1[i] - e2[i]));
}

/** Triple exponential moving average: 3*EMA - 3*EMA(EMA) + EMA(EMA(EMA)). */
export function tema(values, period = 20) {
  const e1 = ema(values, period);
  const e2 = ema(e1, period);
  const e3 = ema(e2, period);
  return values.map((_, i) => (e1[i] == null || e2[i] == null || e3[i] == null ? null : 3 * e1[i] - 3 * e2[i] + e3[i]));
}

export const INDICATOR_DEFS = {
  sma: { label: 'SMA', kind: 'overlay', color: '#f0b90b', defaults: { period: 50 }, params: [{ key: 'period', label: 'period', min: 1, max: 400 }] },
  ema: { label: 'EMA', kind: 'overlay', color: '#7b61ff', defaults: { period: 21 }, params: [{ key: 'period', label: 'period', min: 1, max: 400 }] },
  hull: { label: 'Hull MA', kind: 'overlay', color: '#22d3ee', defaults: { period: 20 }, params: [{ key: 'period', label: 'period', min: 2, max: 400 }] },
  bb: { label: 'Bollinger', kind: 'overlay', color: '#4d9fff', defaults: { period: 20, mult: 2 }, params: [{ key: 'period', label: 'period', min: 2, max: 400 }, { key: 'mult', label: 'dev', min: 0.1, max: 10, step: 0.1 }] },
  keltner: { label: 'Keltner', kind: 'overlay', color: '#a78bfa', defaults: { period: 20, mult: 2 }, params: [{ key: 'period', label: 'period', min: 2, max: 400 }, { key: 'mult', label: 'atr x', min: 0.1, max: 10, step: 0.1 }] },
  donchian: { label: 'Donchian', kind: 'overlay', color: '#f472b6', defaults: { period: 20 }, params: [{ key: 'period', label: 'period', min: 2, max: 400 }] },
  ichimoku: { label: 'Ichimoku', kind: 'overlay', color: '#38bdf8', defaults: { conversion: 9, base: 26, spanB: 52, displacement: 26 }, params: [{ key: 'conversion', label: 'tenkan', min: 1, max: 400 }, { key: 'base', label: 'kijun', min: 1, max: 400 }, { key: 'spanB', label: 'senkou B', min: 1, max: 400 }] },
  supertrend: { label: 'Supertrend', kind: 'overlay', color: '#34d399', defaults: { period: 10, mult: 3 }, params: [{ key: 'period', label: 'atr period', min: 1, max: 200 }, { key: 'mult', label: 'atr x', min: 0.1, max: 20, step: 0.1 }] },
  psar: { label: 'Parabolic SAR', kind: 'overlay', color: '#facc15', defaults: { step: 0.02, max: 0.2 }, params: [{ key: 'step', label: 'step', min: 0.001, max: 0.2, step: 0.001 }, { key: 'max', label: 'max', min: 0.01, max: 1, step: 0.01 }] },
  vwma: { label: 'VWMA', kind: 'overlay', color: '#fb923c', defaults: { period: 20 }, params: [{ key: 'period', label: 'period', min: 1, max: 400 }] },
  dema: { label: 'DEMA', kind: 'overlay', color: '#e879f9', defaults: { period: 20 }, params: [{ key: 'period', label: 'period', min: 1, max: 400 }] },
  tema: { label: 'TEMA', kind: 'overlay', color: '#2dd4bf', defaults: { period: 20 }, params: [{ key: 'period', label: 'period', min: 1, max: 400 }] },
  pivots: { label: 'Pivots', kind: 'overlay', color: '#e6e6e6', defaults: { session: 0 }, params: [{ key: 'session', label: 'session hours (0 = auto)', min: 0, max: 8760 }] },
  zigzag: { label: 'ZigZag', kind: 'overlay', color: '#fde047', defaults: { deviation: 5 }, params: [{ key: 'deviation', label: 'deviation %', min: 0.1, max: 50, step: 0.1 }] },
  vwap: { label: 'VWAP', kind: 'overlay', color: '#e6e6e6', defaults: {}, params: [] },
  stochrsi: { label: 'Stoch RSI', kind: 'pane', color: '#38bdf8', defaults: { rsi: 14, stoch: 14, k: 3, d: 3 }, params: [{ key: 'rsi', label: 'rsi', min: 2, max: 200 }, { key: 'stoch', label: 'stoch', min: 1, max: 200 }, { key: 'k', label: 'k', min: 1, max: 50 }, { key: 'd', label: 'd', min: 1, max: 50 }] },
  rsi: { label: 'RSI', kind: 'pane', color: '#ff9f43', defaults: { period: 14 }, params: [{ key: 'period', label: 'period', min: 2, max: 400 }] },
  macd: { label: 'MACD', kind: 'pane', color: '#26a69a', defaults: { fast: 12, slow: 26, signal: 9 }, params: [{ key: 'fast', label: 'fast', min: 1, max: 200 }, { key: 'slow', label: 'slow', min: 2, max: 400 }, { key: 'signal', label: 'signal', min: 1, max: 200 }] },
  atr: { label: 'ATR', kind: 'pane', color: '#a78bfa', defaults: { period: 14 }, params: [{ key: 'period', label: 'period', min: 1, max: 400 }] },
  stoch: { label: 'Stoch', kind: 'pane', color: '#38bdf8', defaults: { period: 14, k: 3, d: 3 }, params: [{ key: 'period', label: 'period', min: 1, max: 200 }, { key: 'k', label: 'k', min: 1, max: 50 }, { key: 'd', label: 'd', min: 1, max: 50 }] },
  adx: { label: 'ADX / DMI', kind: 'pane', color: '#60a5fa', defaults: { period: 14 }, params: [{ key: 'period', label: 'period', min: 2, max: 200 }] },
  cci: { label: 'CCI', kind: 'pane', color: '#f97316', defaults: { period: 20 }, params: [{ key: 'period', label: 'period', min: 2, max: 400 }] },
  williams: { label: 'Williams %R', kind: 'pane', color: '#c084fc', defaults: { period: 14 }, params: [{ key: 'period', label: 'period', min: 2, max: 400 }] },
  obv: { label: 'OBV', kind: 'pane', color: '#94a3b8', defaults: {}, params: [] },
  mfi: { label: 'MFI', kind: 'pane', color: '#2dd4bf', defaults: { period: 14 }, params: [{ key: 'period', label: 'period', min: 2, max: 400 }] },
  aroon: { label: 'Aroon', kind: 'pane', color: '#fbbf24', defaults: { period: 25 }, params: [{ key: 'period', label: 'period', min: 2, max: 400 }] },
  trix: { label: 'TRIX', kind: 'pane', color: '#f472b6', defaults: { period: 15, signal: 9 }, params: [{ key: 'period', label: 'period', min: 2, max: 200 }, { key: 'signal', label: 'signal', min: 1, max: 100 }] },
  uo: { label: 'Ultimate Osc', kind: 'pane', color: '#facc15', defaults: { short: 7, medium: 14, long: 28 }, params: [{ key: 'short', label: 'short', min: 1, max: 100 }, { key: 'medium', label: 'medium', min: 2, max: 200 }, { key: 'long', label: 'long', min: 3, max: 400 }] },
  cmf: { label: 'Chaikin MF', kind: 'pane', color: '#4ade80', defaults: { period: 20 }, params: [{ key: 'period', label: 'period', min: 2, max: 400 }] },
  roc: { label: 'ROC', kind: 'pane', color: '#38bdf8', defaults: { period: 12 }, params: [{ key: 'period', label: 'period', min: 1, max: 400 }] },
  momentum: { label: 'Momentum', kind: 'pane', color: '#fb7185', defaults: { period: 10 }, params: [{ key: 'period', label: 'period', min: 1, max: 400 }] },
};

/** Compute one configured indicator into drawable series. */
export function computeIndicator(id, closes, params = {}, candles = null) {
  const def = INDICATOR_DEFS[id];
  if (!def) throw new Error(`unknown indicator ${id}`);
  const p = { ...def.defaults, ...params };
  const color = p.color || def.color;
  const bars = candles || [];
  const line = (key, values, extra = {}) => ({ key, values, color, width: 1.5, ...extra });

  switch (id) {
    case 'sma':
      return { lines: [line('sma', sma(closes, p.period))] };
    case 'ema':
      return { lines: [line('ema', ema(closes, p.period))] };
    case 'hull':
      return { lines: [line('hull', hullMA(closes, p.period))] };
    case 'bb': {
      const { middle, upper, lower } = bollinger(closes, p.period, p.mult);
      return {
        lines: [
          { key: 'upper', values: upper, color, width: 1 },
          { key: 'middle', values: middle, color, width: 1, dash: [4, 4] },
          { key: 'lower', values: lower, color, width: 1 },
        ],
        band: { upper, lower, color: 'rgba(77,159,255,0.08)' },
      };
    }
    case 'keltner': {
      const k = keltner(bars, p.period, p.mult);
      return {
        lines: [
          { key: 'upper', values: k.upper, color, width: 1 },
          { key: 'middle', values: k.middle, color, width: 1, dash: [4, 4] },
          { key: 'lower', values: k.lower, color, width: 1 },
        ],
        band: { upper: k.upper, lower: k.lower, color: 'rgba(167,139,250,0.08)' },
      };
    }
    case 'donchian': {
      const d = donchian(bars, p.period);
      return {
        lines: [
          { key: 'upper', values: d.upper, color, width: 1 },
          { key: 'middle', values: d.middle, color, width: 1, dash: [3, 3] },
          { key: 'lower', values: d.lower, color, width: 1 },
        ],
      };
    }
    case 'ichimoku': {
      const i = ichimoku(bars, p.conversion, p.base, p.spanB, p.displacement ?? 26);
      return {
        lines: [
          { key: 'tenkan', values: i.tenkan, color, width: 1.2 },
          { key: 'kijun', values: i.kijun, color: '#f97316', width: 1.2 },
          { key: 'senkouA', values: i.senkouA, color: '#22c55e', width: 1 },
          { key: 'senkouB', values: i.senkouB, color: '#ef4444', width: 1 },
          { key: 'chikou', values: i.chikou, color: '#94a3b8', width: 1, dash: [3, 3] },
        ],
      };
    }
    case 'supertrend': {
      const st = supertrend(bars, p.period, p.mult);
      return { lines: [line('supertrend', st.line, { width: 2 })] };
    }
    case 'psar':
      return { lines: [line('psar', psar(bars, p.step, p.max), { width: 1, dots: true })] };
    case 'vwma':
      return { lines: [line('vwma', vwma(closes, bars.map((c) => c.v), p.period))] };
    case 'dema':
      return { lines: [line('dema', dema(closes, p.period))] };
    case 'tema':
      return { lines: [line('tema', tema(closes, p.period))] };
    case 'pivots': {
      const hours = Number(p.session);
      const session = hours > 0 ? hours * 3600000 : autoPivotSession(bars);
      const pv = pivots(bars, session);
      const level = (key, c, extra = {}) => ({ key, values: pv[key], color: c, width: 1, step: true, ...extra });
      return {
        lines: [
          level('p', color, { dash: [6, 4], width: 1.2 }),
          level('r1', '#ef4444'),
          level('r2', '#ef4444', { dash: [2, 3] }),
          level('r3', '#ef4444', { dash: [1, 4] }),
          level('s1', '#22c55e'),
          level('s2', '#22c55e', { dash: [2, 3] }),
          level('s3', '#22c55e', { dash: [1, 4] }),
        ],
      };
    }
    case 'zigzag':
      return { lines: [line('zigzag', zigzag(bars, p.deviation).values, { width: 1.5, connect: true })] };
    case 'stochrsi': {
      const sr = stochRsi(closes, p.rsi, p.stoch, p.k, p.d);
      return {
        lines: [
          { key: 'k', values: sr.k, color, width: 1.5 },
          { key: 'd', values: sr.d, color: '#ff9f43', width: 1.2 },
        ],
        range: [0, 100],
        guides: [20, 80],
      };
    }
    case 'vwap':
      return { lines: [line('vwap', vwap(bars))] };
    case 'rsi':
      return { lines: [line('rsi', rsi(closes, p.period))], range: [0, 100], guides: [30, 70] };
    case 'macd': {
      const m = macd(closes, p.fast, p.slow, p.signal);
      return {
        lines: [
          { key: 'macd', values: m.line, color: '#4d9fff', width: 1.5 },
          { key: 'signal', values: m.signal, color: '#ff9f43', width: 1.5 },
        ],
        hist: m.hist,
      };
    }
    case 'atr':
      return { lines: [line('atr', atr(bars, p.period))] };
    case 'stoch': {
      const st = stochastic(bars, p.period, p.k, p.d);
      return {
        lines: [
          { key: 'k', values: st.k, color, width: 1.5 },
          { key: 'd', values: st.d, color: '#ff9f43', width: 1.2 },
        ],
        range: [0, 100],
        guides: [20, 80],
      };
    }
    case 'adx': {
      const a = adx(bars, p.period);
      return {
        lines: [
          { key: 'adx', values: a.adx, color, width: 1.5 },
          { key: '+di', values: a.plusDI, color: '#22c55e', width: 1 },
          { key: '-di', values: a.minusDI, color: '#ef4444', width: 1 },
        ],
        range: [0, 100],
        guides: [25],
      };
    }
    case 'cci':
      return { lines: [line('cci', cci(bars, p.period))], guides: [100, -100] };
    case 'williams':
      return { lines: [line('williams', williamsR(bars, p.period))], range: [-100, 0], guides: [-20, -80] };
    case 'obv':
      return { lines: [line('obv', obv(bars))] };
    case 'mfi':
      return { lines: [line('mfi', mfi(bars, p.period))], range: [0, 100], guides: [20, 80] };
    case 'aroon': {
      const a = aroon(bars, p.period);
      return {
        lines: [
          { key: 'up', values: a.up, color, width: 1.5 },
          { key: 'down', values: a.down, color: '#ef4444', width: 1.5 },
        ],
        range: [0, 100],
        guides: [70, 30],
      };
    }
    case 'trix': {
      const t = trix(closes, p.period, p.signal);
      return {
        lines: [
          { key: 'trix', values: t.line, color, width: 1.5 },
          { key: 'signal', values: t.signal, color: '#ff9f43', width: 1.2 },
        ],
        guides: [0],
      };
    }
    case 'uo':
      return { lines: [line('uo', ultimateOscillator(bars, p.short, p.medium, p.long))], range: [0, 100], guides: [30, 70] };
    case 'cmf':
      return { lines: [line('cmf', chaikinMoneyFlow(bars, p.period))], guides: [0] };
    case 'roc':
      return { lines: [line('roc', roc(closes, p.period))], guides: [0] };
    case 'momentum':
      return { lines: [line('momentum', momentum(closes, p.period))], guides: [0] };
    default:
      return { lines: [] };
  }
}
