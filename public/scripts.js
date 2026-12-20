// A tiny scripting layer for custom indicators. A script is plain JavaScript
// that defines `function calc(data, helpers)` and returns either an array of
// numbers (one overlay line) or an object { pane, lines: [{ values, color }] }.
// It runs in your own page, against the candles you already loaded, and nothing
// it does leaves the browser.

import { sma, ema, rsi, macd, stdev, bollinger, vwap, atr, stochastic } from './indicators.js';

export const SCRIPT_HELPERS = { sma, ema, rsi, macd, stdev, bollinger, vwap, atr, stochastic };

export const SCRIPT_EXAMPLES = [
  {
    name: 'EMA spread (9 - 21)',
    pane: true,
    source: `// Positive when the fast EMA is above the slow one.
function calc(data, { ema }) {
  const fast = ema(data.close, 9);
  const slow = ema(data.close, 21);
  const values = data.close.map((_, i) => (fast[i] == null || slow[i] == null ? null : fast[i] - slow[i]));
  return { pane: true, lines: [{ values, color: '#38bdf8' }] };
}`,
  },
  {
    name: 'Body strength %',
    pane: true,
    source: `// Where the close sits inside the candle body, -100..100.
function calc(data) {
  const values = data.close.map((c, i) => {
    const body = data.close[i] - data.open[i];
    const range = data.high[i] - data.low[i];
    if (!range) return null;
    return (body / range) * 100;
  });
  return { pane: true, lines: [{ values, color: '#38bdf8' }] };
}`,
  },
  {
    name: 'Bollinger %B',
    pane: true,
    source: `// Where price sits between the Bollinger bands: 0 at the lower band, 100 at the upper.
function calc(data, { bollinger }) {
  const { upper, lower } = bollinger(data.close, 20, 2);
  const values = data.close.map((c, i) => {
    if (upper[i] == null || lower[i] == null) return null;
    const span = upper[i] - lower[i];
    return span === 0 ? null : ((c - lower[i]) / span) * 100;
  });
  return { pane: true, lines: [{ values, color: '#ff9f43' }] };
}`,
  },
];

function toSeries(raw, length) {
  if (!Array.isArray(raw)) return null;
  if (raw.length !== length) return null;
  return raw.map((v) => (typeof v === 'number' && Number.isFinite(v) ? v : null));
}

/**
 * Run one script against a candle array.
 * @returns {{ok:true, pane:boolean, lines:{values:(number|null)[], color?:string, label?:string}[]} | {ok:false, error:string}}
 */
export function runScript(source, candles, { color = '#38bdf8', label = 'script' } = {}) {
  if (!Array.isArray(candles) || !candles.length) return { ok: false, error: 'no candles loaded' };
  const data = {
    open: candles.map((c) => c.o),
    high: candles.map((c) => c.h),
    low: candles.map((c) => c.l),
    close: candles.map((c) => c.c),
    volume: candles.map((c) => c.v),
    time: candles.map((c) => c.t),
  };

  let calc;
  try {
    const factory = new Function('data', 'helpers', `"use strict";\n${source}\n;return typeof calc === "function" ? calc : null;`);
    calc = factory(data, SCRIPT_HELPERS);
  } catch (err) {
    return { ok: false, error: `the script did not load: ${err.message}` };
  }
  if (typeof calc !== 'function') {
    return { ok: false, error: 'the script must define function calc(data, helpers) { ... }' };
  }

  let result;
  try {
    result = calc(data, SCRIPT_HELPERS);
  } catch (err) {
    return { ok: false, error: `calc threw: ${err.message}` };
  }

  const length = candles.length;
  const finish = (values, lineLabel, lineColor) => {
    const series = toSeries(values, length);
    if (!series) return null;
    return { values: series, label: lineLabel || label, color: lineColor || color };
  };

  if (Array.isArray(result)) {
    const line = finish(result);
    return line ? { ok: true, pane: false, lines: [line] } : { ok: false, error: `the array must hold exactly ${length} numbers` };
  }
  if (result && typeof result === 'object') {
    const list = Array.isArray(result.lines) ? result.lines : result.values ? [{ values: result.values }] : null;
    if (!list) return { ok: false, error: 'return an array of numbers or { pane, lines: [{ values }] }' };
    const lines = [];
    for (const entry of list) {
      const line = finish(entry && entry.values, entry && entry.label, entry && entry.color);
      if (!line) return { ok: false, error: `every line needs exactly ${length} numbers` };
      lines.push(line);
    }
    if (!lines.length) return { ok: false, error: 'no lines returned' };
    return { ok: true, pane: Boolean(result.pane), lines };
  }
  return { ok: false, error: 'calc returned nothing usable' };
}
