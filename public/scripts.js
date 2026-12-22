// A tiny scripting layer for custom indicators and strategies. An indicator
// script is plain JavaScript that defines `function calc(data, helpers)` and
// returns either an array of numbers (one overlay line) or an object
// { pane, lines: [{ values, color }] }. A strategy script defines
// `function signals(data, helpers)` and returns one signal per bar.
//
// In the browser these run inside a Web Worker (see sandbox.js and
// script-worker.js): no DOM, no storage, no network, and a time limit. The
// functions below are the same-thread engine that the worker calls, and that
// Node and very old browsers use directly.

import { sma, ema, rsi, macd, stdev, bollinger, vwap, atr, stochastic, donchian, supertrend } from './indicators.js';

// Frozen, functions included, so one script cannot patch a helper for the next.
const freezeHelpers = (helpers) => {
  for (const fn of Object.values(helpers)) Object.freeze(fn);
  return Object.freeze(helpers);
};

export const SCRIPT_HELPERS = freezeHelpers({ sma, ema, rsi, macd, stdev, bollinger, vwap, atr, stochastic });

// Strategy scripts also get the channel and trend helpers the built-in strategies use.
export const SIGNAL_HELPERS = freezeHelpers({ ...SCRIPT_HELPERS, donchian, supertrend });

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

function candleColumns(candles) {
  return {
    open: candles.map((c) => c.o),
    high: candles.map((c) => c.h),
    low: candles.map((c) => c.l),
    close: candles.map((c) => c.c),
    volume: candles.map((c) => c.v),
    time: candles.map((c) => c.t),
  };
}

// Error text from a script is the script's own; keep it a short plain string.
function message(err) {
  try {
    const text = err && typeof err === 'object' && 'message' in err ? err.message : err;
    return String(text).slice(0, 300);
  } catch {
    return 'unknown error';
  }
}

/**
 * Check what calc() returned and turn it into lines the chart can draw.
 * Idempotent: feeding its own ok result back in returns the same result, which
 * lets the page re-check whatever a worker sends back.
 */
export function normalizeScriptResult(result, length, { color = '#38bdf8', label = 'script' } = {}) {
  const finish = (values, lineLabel, lineColor) => {
    const series = toSeries(values, length);
    if (!series) return null;
    return {
      values: series,
      label: typeof lineLabel === 'string' && lineLabel ? lineLabel : label,
      color: typeof lineColor === 'string' && lineColor ? lineColor : color,
    };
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

/**
 * Run one indicator script against a candle array, on this thread.
 * @returns {{ok:true, pane:boolean, lines:{values:(number|null)[], color?:string, label?:string}[]} | {ok:false, error:string}}
 */
export function runScript(source, candles, { color = '#38bdf8', label = 'script' } = {}) {
  if (!Array.isArray(candles) || !candles.length) return { ok: false, error: 'no candles loaded' };
  if (typeof source !== 'string' || !source.trim()) return { ok: false, error: 'the script is empty' };
  const data = candleColumns(candles);

  let calc;
  try {
    const factory = new Function('data', 'helpers', `"use strict";\n${source}\n;return typeof calc === "function" ? calc : null;`);
    calc = factory(data, SCRIPT_HELPERS);
  } catch (err) {
    return { ok: false, error: `the script did not load: ${message(err)}` };
  }
  if (typeof calc !== 'function') {
    return { ok: false, error: 'the script must define function calc(data, helpers) { ... }' };
  }

  let result;
  try {
    result = calc(data, SCRIPT_HELPERS);
  } catch (err) {
    return { ok: false, error: `calc threw: ${message(err)}` };
  }
  try {
    return normalizeScriptResult(result, candles.length, { color, label });
  } catch (err) {
    // A getter or proxy in the result can throw while it is being read.
    return { ok: false, error: `calc returned something unreadable: ${message(err)}` };
  }
}

/**
 * Check a signal array: exactly n values, each 1, -1, 0 or null (undefined
 * counts as null). Idempotent, like normalizeScriptResult. `who` and `verb`
 * only shape the error text.
 */
export function checkSignals(raw, n, who = 'signals', verb = 'return') {
  if (!Array.isArray(raw) || raw.length !== n) return { ok: false, error: `${who} must ${verb} an array of exactly ${n} values` };
  const out = new Array(n);
  for (let i = 0; i < n; i++) {
    const v = raw[i];
    if (v == null) out[i] = null;
    else if (v === 1 || v === -1 || v === 0) out[i] = v;
    else return { ok: false, error: `${who} returned ${String(v)} at bar ${i}; use 1, -1, 0 or null` };
  }
  return { ok: true, signals: out };
}

/** Run one strategy script against a candle array, on this thread. */
export function runSignalScript(source, candles) {
  if (typeof source !== 'string' || !source.trim()) return { ok: false, error: 'the strategy script is empty' };
  if (!Array.isArray(candles)) return { ok: false, error: 'no candles loaded' };
  const data = candleColumns(candles);
  let fn;
  try {
    const factory = new Function('data', 'helpers', `"use strict";\n${source}\n;return typeof signals === "function" ? signals : null;`);
    fn = factory(data, SIGNAL_HELPERS);
  } catch (err) {
    return { ok: false, error: `the script did not load: ${message(err)}` };
  }
  if (typeof fn !== 'function') return { ok: false, error: 'the script must define function signals(data, helpers) { ... }' };
  let raw;
  try {
    raw = fn(data, SIGNAL_HELPERS);
  } catch (err) {
    return { ok: false, error: `signals threw: ${message(err)}` };
  }
  try {
    return checkSignals(raw, candles.length, 'signals()');
  } catch (err) {
    return { ok: false, error: `signals returned something unreadable: ${message(err)}` };
  }
}
