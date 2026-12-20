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

/** Volume-weighted average price, anchored at the first loaded candle. */
export function vwap(candles) {
  const out = new Array(candles.length).fill(null);
  let pv = 0;
  let vol = 0;
  for (let i = 0; i < candles.length; i++) {
    const c = candles[i];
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
export const INDICATOR_DEFS = {
  sma: { label: 'SMA', kind: 'overlay', color: '#f0b90b', defaults: { period: 50 } },
  ema: { label: 'EMA', kind: 'overlay', color: '#7b61ff', defaults: { period: 21 } },
  bb: { label: 'Bollinger', kind: 'overlay', color: '#4d9fff', defaults: { period: 20, mult: 2 } },
  rsi: { label: 'RSI', kind: 'pane', color: '#ff9f43', defaults: { period: 14 } },
  macd: { label: 'MACD', kind: 'pane', color: '#26a69a', defaults: { fast: 12, slow: 26, signal: 9 } },
  vwap: { label: 'VWAP', kind: 'overlay', color: '#e6e6e6', defaults: {} },
  atr: { label: 'ATR', kind: 'pane', color: '#a78bfa', defaults: { period: 14 } },
  stoch: { label: 'Stoch', kind: 'pane', color: '#38bdf8', defaults: { period: 14, k: 3, d: 3 } },
};

/** Compute one configured indicator into drawable series. */
export function computeIndicator(id, closes, params = {}, candles = null) {
  const def = INDICATOR_DEFS[id];
  if (!def) throw new Error(`unknown indicator ${id}`);
  const p = { ...def.defaults, ...params };
  if (id === 'sma') return { lines: [{ key: 'sma', values: sma(closes, p.period), color: def.color, width: 1.5 }] };
  if (id === 'ema') return { lines: [{ key: 'ema', values: ema(closes, p.period), color: def.color, width: 1.5 }] };
  if (id === 'bb') {
    const { middle, upper, lower } = bollinger(closes, p.period, p.mult);
    return {
      lines: [
        { key: 'upper', values: upper, color: def.color, width: 1 },
        { key: 'middle', values: middle, color: def.color, width: 1, dash: [4, 4] },
        { key: 'lower', values: lower, color: def.color, width: 1 },
      ],
      band: { upper, lower, color: 'rgba(77,159,255,0.08)' },
    };
  }
  if (id === 'rsi') return { lines: [{ key: 'rsi', values: rsi(closes, p.period), color: def.color, width: 1.5 }], range: [0, 100], guides: [30, 70] };
  if (id === 'vwap') {
    return { lines: [{ key: 'vwap', values: vwap(candles || []), color: def.color, width: 1.5 }] };
  }
  if (id === 'atr') {
    return { lines: [{ key: 'atr', values: atr(candles || [], p.period), color: def.color, width: 1.5 }] };
  }
  if (id === 'stoch') {
    const st = stochastic(candles || [], p.period, p.k, p.d);
    return {
      lines: [
        { key: 'k', values: st.k, color: def.color, width: 1.5 },
        { key: 'd', values: st.d, color: '#ff9f43', width: 1.2 },
      ],
      range: [0, 100],
      guides: [20, 80],
    };
  }
  if (id === 'macd') {
    const m = macd(closes, p.fast, p.slow, p.signal);
    return {
      lines: [
        { key: 'macd', values: m.line, color: '#4d9fff', width: 1.5 },
        { key: 'signal', values: m.signal, color: '#ff9f43', width: 1.5 },
      ],
      hist: m.hist,
    };
  }
  return { lines: [] };
}
