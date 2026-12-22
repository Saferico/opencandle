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
  vwap: { label: 'VWAP', kind: 'overlay', color: '#e6e6e6', defaults: {}, params: [] },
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
