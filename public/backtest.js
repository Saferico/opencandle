// Strategy backtester. A strategy turns candles into one signal per bar
// (1 long, -1 short, 0 flat, null keep), and the engine trades those signals
// bar by bar: decided on bar i's close, filled at bar i+1's open. Plain ES
// module with no DOM access, so the same file runs in the browser and in Node.

import { sma, ema, rsi, macd, bollinger, donchian, supertrend, atr } from './indicators.js';
import { SCRIPT_HELPERS } from './scripts.js';

const closes = (candles) => candles.map((c) => c.c);

// 1 while a is above b, -1 while below; null before both exist (or when equal).
function regime(a, b) {
  return a.map((v, i) => (v == null || b[i] == null || v === b[i] ? null : v > b[i] ? 1 : -1));
}

const int = (key, label, min, max) => ({ key, label, min, max, step: 1 });

export const STRATEGIES = {
  maCross: {
    label: 'Moving average cross',
    params: [int('fast', 'fast', 1, 200), int('slow', 'slow', 2, 400), { key: 'kind', label: 'type', options: ['ema', 'sma'] }],
    defaults: { fast: 9, slow: 21, kind: 'ema' },
    signals(candles, p) {
      const avg = p.kind === 'sma' ? sma : ema;
      const close = closes(candles);
      return regime(avg(close, p.fast), avg(close, p.slow));
    },
  },
  rsiRevert: {
    label: 'RSI mean reversion',
    params: [int('period', 'period', 2, 100), { key: 'lower', label: 'oversold', min: 1, max: 50, step: 1 }, { key: 'upper', label: 'overbought', min: 50, max: 99, step: 1 }],
    defaults: { period: 14, lower: 30, upper: 70 },
    signals(candles, p) {
      const r = rsi(closes(candles), p.period);
      return r.map((v, i) => {
        const prev = i > 0 ? r[i - 1] : null;
        if (v == null || prev == null) return null;
        if (prev < p.lower && v >= p.lower) return 1; // back up out of oversold
        if (prev > p.upper && v <= p.upper) return -1; // back down out of overbought
        return null;
      });
    },
  },
  macdCross: {
    label: 'MACD signal cross',
    params: [int('fast', 'fast', 1, 100), int('slow', 'slow', 2, 200), int('signal', 'signal', 1, 100)],
    defaults: { fast: 12, slow: 26, signal: 9 },
    signals(candles, p) {
      const m = macd(closes(candles), p.fast, p.slow, p.signal);
      return regime(m.line, m.signal);
    },
  },
  bbRevert: {
    label: 'Bollinger band reversion',
    params: [int('period', 'period', 2, 200), { key: 'mult', label: 'width (σ)', min: 0.5, max: 5, step: 0.1 }],
    defaults: { period: 20, mult: 2 },
    signals(candles, p) {
      const close = closes(candles);
      const { middle, upper, lower } = bollinger(close, p.period, p.mult);
      return close.map((c, i) => {
        if (middle[i] == null) return null;
        if (c < lower[i]) return 1;
        if (c > upper[i]) return -1;
        // Crossing back over the middle band closes whichever side we hold.
        if (i > 0 && middle[i - 1] != null) {
          const before = close[i - 1] - middle[i - 1];
          if ((before < 0 && c >= middle[i]) || (before > 0 && c <= middle[i])) return 0;
        }
        return null;
      });
    },
  },
  breakout: {
    label: 'Donchian breakout',
    params: [int('period', 'period', 2, 200)],
    defaults: { period: 20 },
    signals(candles, p) {
      // Compare with the previous bar's channel: today's channel already includes today's high.
      const { upper, lower } = donchian(candles, p.period);
      return candles.map((c, i) => {
        if (i === 0 || upper[i - 1] == null) return null;
        if (c.c > upper[i - 1]) return 1;
        if (c.c < lower[i - 1]) return -1;
        return null;
      });
    },
  },
  supertrend: {
    label: 'Supertrend',
    params: [int('period', 'ATR period', 2, 100), { key: 'mult', label: 'multiplier', min: 0.5, max: 10, step: 0.1 }],
    defaults: { period: 10, mult: 3 },
    signals(candles, p) {
      return supertrend(candles, p.period, p.mult).direction.slice();
    },
  },
};

export const STRATEGY_SCRIPT_EXAMPLE = `// Long while EMA 20 is above EMA 50, but only enter when RSI(14) is under 70.
// Return one value per bar: 1 long, -1 short (flat unless shorts are on),
// 0 flat, null keep what you hold. Use only data up to bar i.
function signals(data, { ema, rsi }) {
  const fast = ema(data.close, 20);
  const slow = ema(data.close, 50);
  const r = rsi(data.close, 14);
  return data.close.map((_, i) => {
    if (fast[i] == null || slow[i] == null || r[i] == null) return null;
    if (fast[i] < slow[i]) return -1;
    if (r[i] < 70) return 1;
    return null; // overbought: hold, but do not chase
  });
}`;

const HELPERS = { ...SCRIPT_HELPERS, sma, ema, rsi, macd, bollinger, donchian, supertrend, atr };

function runSignalScript(source, candles) {
  if (typeof source !== 'string' || !source.trim()) return { ok: false, error: 'the strategy script is empty' };
  const data = {
    open: candles.map((c) => c.o),
    high: candles.map((c) => c.h),
    low: candles.map((c) => c.l),
    close: candles.map((c) => c.c),
    volume: candles.map((c) => c.v),
    time: candles.map((c) => c.t),
  };
  let fn;
  try {
    const factory = new Function('data', 'helpers', `"use strict";\n${source}\n;return typeof signals === "function" ? signals : null;`);
    fn = factory(data, HELPERS);
  } catch (err) {
    return { ok: false, error: `the script did not load: ${err.message}` };
  }
  if (typeof fn !== 'function') return { ok: false, error: 'the script must define function signals(data, helpers) { ... }' };
  let raw;
  try {
    raw = fn(data, HELPERS);
  } catch (err) {
    return { ok: false, error: `signals threw: ${err.message}` };
  }
  return checkSignals(raw, candles.length, 'signals()');
}

function checkSignals(raw, n, who) {
  if (!Array.isArray(raw) || raw.length !== n) return { ok: false, error: `${who} must return an array of exactly ${n} values` };
  const out = new Array(n);
  for (let i = 0; i < n; i++) {
    const v = raw[i];
    if (v == null) out[i] = null;
    else if (v === 1 || v === -1 || v === 0) out[i] = v;
    else return { ok: false, error: `${who} returned ${String(v)} at bar ${i}; use 1, -1, 0 or null` };
  }
  return { ok: true, signals: out };
}

function resolveParams(def, given) {
  const out = { ...def.defaults };
  for (const spec of def.params) {
    const v = given && given[spec.key] !== undefined ? given[spec.key] : out[spec.key];
    if (spec.options) {
      if (!spec.options.includes(v)) return { error: `${spec.key} must be one of ${spec.options.join(', ')}` };
      out[spec.key] = v;
      continue;
    }
    const num = Number(v);
    if (!Number.isFinite(num)) return { error: `${spec.key} must be a number` };
    // Indicator periods must be whole numbers or they return nothing at all.
    out[spec.key] = spec.step === 1 ? Math.round(num) : num;
    if (spec.step === 1 && out[spec.key] < 1) return { error: `${spec.key} must be at least 1` };
  }
  return { params: out };
}

function validateCandles(candles) {
  if (!Array.isArray(candles) || candles.length < 30) return 'a backtest needs at least 30 candles';
  for (let i = 0; i < candles.length; i++) {
    const c = candles[i];
    if (!c || ![c.o, c.h, c.l, c.c].every(Number.isFinite)) return `candle ${i} has a missing or non-numeric price`;
  }
  return null;
}

export function runBacktest(candles, {
  strategy = 'maCross', params = {}, script = null, capital = 10000, feeRate = 0.001, slippage = 0.0005,
  sizePct = 100, allowShort = false, stopLossPct = null, takeProfitPct = null,
} = {}) {
  const bad = validateCandles(candles);
  if (bad) return { ok: false, error: bad };
  if (!(capital > 0)) return { ok: false, error: 'capital must be positive' };
  if (!(feeRate >= 0 && feeRate < 1)) return { ok: false, error: 'fee rate must be between 0 and 1' };
  if (!(slippage >= 0 && slippage < 1)) return { ok: false, error: 'slippage must be between 0 and 1' };
  if (!(sizePct > 0 && sizePct <= 100)) return { ok: false, error: 'position size must be between 0 and 100%' };
  // A long's stop at 100% or more would sit at or below zero and never trigger.
  if (stopLossPct != null && !(stopLossPct > 0 && stopLossPct < 100)) return { ok: false, error: 'stop loss must be between 0 and 100%' };
  if (takeProfitPct != null && !(takeProfitPct > 0)) return { ok: false, error: 'take profit must be a positive percent' };

  let signals;
  if (script != null) {
    const res = runSignalScript(script, candles);
    if (!res.ok) return res;
    signals = res.signals;
  } else {
    const def = STRATEGIES[strategy];
    if (!def) return { ok: false, error: `unknown strategy "${strategy}"` };
    const p = resolveParams(def, params);
    if (p.error) return { ok: false, error: p.error };
    const res = checkSignals(def.signals(candles, p.params), candles.length, strategy);
    if (!res.ok) return res;
    signals = res.signals;
  }
  return simulate(candles, signals, { capital, feeRate, slippage, sizePct, allowShort, stopLossPct, takeProfitPct });
}

function simulate(candles, signals, o) {
  const n = candles.length;
  const trades = [];
  const equity = new Array(n);
  let cash = o.capital; // realised balance; unrealised P&L is added on top
  let pos = null;
  let want = 0; // latest non-null signal
  let pending = 0; // side decided at the previous close, filled at this open
  let blocked = null; // side we were stopped or targeted out of, until the signal changes
  let feesPaid = 0;
  let exposed = 0;

  const record = (exitIndex, exitPrice, pnl, fees, reason, open) => {
    trades.push({
      side: pos.side === 1 ? 'long' : 'short',
      entryIndex: pos.entryIndex, exitIndex,
      entryTime: candles[pos.entryIndex].t, exitTime: candles[exitIndex].t,
      entryPrice: pos.entryPrice, exitPrice, qty: pos.qty,
      pnl, pnlPct: (pnl / (pos.entryPrice * pos.qty)) * 100, fees, reason,
      bars: exitIndex - pos.entryIndex, open,
    });
  };
  // slip=false for take-profit fills: a resting limit order fills at its price.
  const exit = (i, price, reason, slip = true) => {
    const exitPrice = slip ? price * (1 - pos.side * o.slippage) : price;
    const exitFee = exitPrice * pos.qty * o.feeRate;
    const gross = pos.side * (exitPrice - pos.entryPrice) * pos.qty;
    cash += gross - exitFee;
    feesPaid += exitFee;
    record(i, exitPrice, gross - pos.entryFee - exitFee, pos.entryFee + exitFee, reason, false);
    if (reason === 'stop' || reason === 'target') blocked = pos.side;
    pos = null;
  };
  const enter = (i, side) => {
    const price = candles[i].o * (1 + side * o.slippage);
    const budget = (cash * o.sizePct) / 100; // flat here, so cash is the whole equity
    if (!(budget > 0)) return;
    // Size so that notional plus the entry fee fits the budget.
    const qty = budget / (price * (1 + o.feeRate));
    const entryFee = price * qty * o.feeRate;
    cash -= entryFee;
    feesPaid += entryFee;
    pos = {
      side, qty, entryPrice: price, entryIndex: i, entryFee,
      stop: o.stopLossPct != null ? price * (1 - (side * o.stopLossPct) / 100) : null,
      target: o.takeProfitPct != null ? price * (1 + (side * o.takeProfitPct) / 100) : null,
    };
  };
  // Has price p reached the stop (losing side) or the target (winning side)?
  const beyondStop = (p) => pos.stop != null && (pos.side === 1 ? p <= pos.stop : p >= pos.stop);
  const beyondTarget = (p) => pos.target != null && (pos.side === 1 ? p >= pos.target : p <= pos.target);

  for (let i = 0; i < n; i++) {
    const bar = candles[i];
    // 1. The open: a gap through a stop or target fills at the open price.
    if (pos && beyondStop(bar.o)) exit(i, bar.o, 'stop');
    else if (pos && beyondTarget(bar.o)) exit(i, bar.o, 'target', false);
    // 2. Then last close's decision is filled at this open.
    if (i > 0) {
      if (pos && pos.side !== pending) exit(i, bar.o, 'signal');
      if (!pos && pending !== 0 && pending !== blocked) enter(i, pending);
    }
    // 3. Intrabar, from the fill onwards. Both touched: we cannot know the order,
    //    so assume the stop came first (the conservative answer).
    if (pos) {
      const worst = pos.side === 1 ? bar.l : bar.h;
      const best = pos.side === 1 ? bar.h : bar.l;
      if (beyondStop(worst)) exit(i, pos.stop, 'stop');
      else if (beyondTarget(best)) exit(i, pos.target, 'target', false);
    }
    // 4. Mark to market at the close.
    if (pos) exposed += 1;
    equity[i] = cash + (pos ? pos.side * (bar.c - pos.entryPrice) * pos.qty : 0);
    // 5. Decide for the next bar using only signals up to this one.
    if (signals[i] != null) want = signals[i];
    const target = want === -1 && !o.allowShort ? 0 : want;
    if (blocked !== null && target !== blocked) blocked = null;
    pending = target === blocked ? 0 : target;
  }

  let openTrade = null;
  if (pos) {
    const last = candles[n - 1].c;
    record(n - 1, last, pos.side * (last - pos.entryPrice) * pos.qty - pos.entryFee, pos.entryFee, 'end', true);
    openTrade = trades[trades.length - 1];
  }
  const stats = computeStats(candles, equity, trades, { capital: o.capital, feesPaid, exposed, openTrade });
  return { ok: true, trades, equity, stats };
}

const mean = (xs) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null);

function medianSpacing(candles) {
  const gaps = [];
  for (let i = 1; i < candles.length; i++) {
    const d = candles[i].t - candles[i - 1].t;
    if (Number.isFinite(d) && d > 0) gaps.push(d);
  }
  if (!gaps.length) return null;
  gaps.sort((a, b) => a - b);
  const mid = gaps.length >> 1;
  return gaps.length % 2 ? gaps[mid] : (gaps[mid - 1] + gaps[mid]) / 2;
}

function computeStats(candles, equity, trades, { capital, feesPaid, exposed, openTrade }) {
  const n = candles.length;
  const closed = trades.filter((t) => !t.open);
  const wins = closed.filter((t) => t.pnl > 0);
  const losses = closed.filter((t) => t.pnl < 0);
  const grossWin = wins.reduce((a, t) => a + t.pnl, 0);
  const grossLoss = -losses.reduce((a, t) => a + t.pnl, 0);
  const pct = (list) => list.map((t) => t.pnlPct);

  let peak = capital;
  let maxDd = 0;
  for (const e of equity) {
    if (e > peak) peak = e;
    if (peak > 0) maxDd = Math.max(maxDd, (peak - e) / peak);
  }

  // Sharpe from per-bar returns, annualised by how many such bars fit in a
  // year (markets here trade around the clock, so a 365-day year).
  const spacing = medianSpacing(candles);
  const barsPerYear = spacing ? (365 * 86400000) / spacing : null;
  const rets = [];
  for (let i = 1; i < n; i++) if (equity[i - 1] > 0) rets.push(equity[i] / equity[i - 1] - 1);
  let sharpe = null;
  if (barsPerYear && rets.length > 1) {
    const m = mean(rets);
    const sd = Math.sqrt(rets.reduce((a, r) => a + (r - m) ** 2, 0) / (rets.length - 1));
    if (sd > 1e-12) sharpe = (m / sd) * Math.sqrt(barsPerYear);
  }

  const finalEquity = equity[n - 1];
  const winPcts = pct(wins);
  const lossPcts = pct(losses);
  return {
    netProfit: finalEquity - capital,
    netProfitPct: (finalEquity / capital - 1) * 100,
    buyHoldPct: (candles[n - 1].c / candles[0].c - 1) * 100,
    maxDrawdownPct: maxDd * 100,
    trades: closed.length,
    wins: wins.length,
    losses: losses.length,
    winRate: closed.length ? (wins.length / closed.length) * 100 : null,
    profitFactor: grossLoss > 0 ? grossWin / grossLoss : null,
    avgTradePct: mean(pct(closed)),
    avgWinPct: mean(winPcts),
    avgLossPct: mean(lossPcts),
    largestWinPct: winPcts.length ? Math.max(...winPcts) : null,
    largestLossPct: lossPcts.length ? Math.min(...lossPcts) : null,
    expectancy: mean(closed.map((t) => t.pnl)),
    sharpe,
    barsPerYear,
    exposurePct: (exposed / n) * 100,
    feesPaid,
    finalEquity,
    openTrade,
  };
}

const MAX_COMBOS = 400;

export function optimize(candles, { strategy, grid, ...rest } = {}) {
  const def = STRATEGIES[strategy];
  if (!def) return { ok: false, error: `unknown strategy "${strategy}"` };
  if (rest.script != null) return { ok: false, error: 'the optimizer works on built-in strategies only' };
  const keys = Object.keys(grid || {});
  if (!keys.length) return { ok: false, error: 'the grid is empty' };
  for (const k of keys) {
    if (!def.params.some((p) => p.key === k)) return { ok: false, error: `${strategy} has no parameter "${k}"` };
    if (!Array.isArray(grid[k]) || !grid[k].length) return { ok: false, error: `give at least one value for ${k}` };
  }
  const total = keys.reduce((a, k) => a * grid[k].length, 1);
  if (total > MAX_COMBOS) return { ok: false, error: `${total} combinations; the limit is ${MAX_COMBOS}` };

  const results = [];
  let skipped = 0;
  let firstError = null;
  const base = rest.params || {};
  const walk = (depth, acc) => {
    if (depth === keys.length) {
      const params = { ...def.defaults, ...base, ...acc };
      // A fast average at or above the slow one is the same idea mirrored; skip it.
      if ((strategy === 'maCross' || strategy === 'macdCross') && Number(params.fast) >= Number(params.slow)) {
        skipped += 1;
        return;
      }
      const res = runBacktest(candles, { ...rest, strategy, params });
      if (res.ok) results.push({ params, stats: res.stats });
      else firstError = firstError || res.error;
      return;
    }
    for (const v of grid[keys[depth]]) walk(depth + 1, { ...acc, [keys[depth]]: v });
  };
  walk(0, {});
  if (!results.length && firstError) return { ok: false, error: firstError };
  results.sort((a, b) => b.stats.netProfitPct - a.stats.netProfitPct);
  return { ok: true, results, combos: total, skipped };
}

const CSV_COLUMNS = ['side', 'entryTime', 'exitTime', 'entryPrice', 'exitPrice', 'qty', 'pnl', 'pnlPct', 'fees', 'reason', 'bars', 'open'];

function csvCell(v) {
  const s = v == null ? '' : String(v);
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

export function tradesToCSV(trades) {
  const iso = (t) => (Number.isFinite(t) ? new Date(t).toISOString() : '');
  const rows = (trades || []).map((t) =>
    CSV_COLUMNS.map((k) => csvCell(k === 'entryTime' || k === 'exitTime' ? iso(t[k]) : k === 'open' ? Boolean(t.open) : t[k])).join(','),
  );
  return [CSV_COLUMNS.join(','), ...rows].join('\n');
}
