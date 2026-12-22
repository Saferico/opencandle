import test from 'node:test';
import assert from 'node:assert/strict';
import { runBacktest, optimize, walkForward, monteCarlo, scanStrategy } from '../public/backtest.js';

const near = (a, b, eps = 1e-9) => assert.ok(Math.abs(a - b) <= eps, `${a} != ${b}`);
const MIN = 60000;
const series = (n, fn) => Array.from({ length: n }, (_, i) => fn(i));
const at = (map) => `function signals(data) {
  const m = ${JSON.stringify(map)};
  return data.close.map((_, i) => (i in m ? m[i] : null));
}`;
const noCosts = { feeRate: 0, slippage: 0 };

// Deterministic, noisy-but-trending prices (same generator as backtest.test.js).
function walk(n, seed = 7) {
  let x = seed;
  const rand = () => ((x = (x * 1103515245 + 12345) % 2147483648) / 2147483648);
  let price = 100;
  return series(n, (i) => {
    const o = price;
    price = Math.max(5, price * (1 + Math.sin(i / 9) * 0.012 + (rand() - 0.5) * 0.03));
    const c = price;
    return { t: i * 3600000, o, h: Math.max(o, c) * (1 + rand() * 0.01), l: Math.min(o, c) * (1 - rand() * 0.01), c, v: 100 };
  });
}

// ---------------------------------------------------------------- startIndex

test('startIndex 0 is identical to leaving it out, across strategies and options', () => {
  const candles = walk(400);
  const cases = [
    { strategy: 'maCross' },
    { strategy: 'rsiRevert', allowShort: true },
    { strategy: 'supertrend', stopLossPct: 3, takeProfitPct: 6 },
    { strategy: 'bbRevert', sizePct: 50, allowShort: true },
  ];
  for (const opts of cases) {
    const a = runBacktest(candles, opts);
    const b = runBacktest(candles, { ...opts, startIndex: 0 });
    assert.equal(a.ok, true);
    assert.deepEqual(b, a);
  }
});

test('startIndex: no trade opens before it, equity stays at capital, stats measured from it', () => {
  const candles = walk(400);
  const start = 250;
  const full = runBacktest(candles, { strategy: 'maCross', allowShort: true });
  const res = runBacktest(candles, { strategy: 'maCross', allowShort: true, startIndex: start });
  assert.equal(res.ok, true);
  assert.ok(full.trades.some((t) => t.entryIndex < start), 'the full run should trade before the split');
  assert.ok(res.trades.length > 0);
  for (const t of res.trades) assert.ok(t.entryIndex >= start, `trade entered at ${t.entryIndex}`);
  for (let i = 0; i < start; i++) assert.equal(res.equity[i], 10000);
  assert.equal(res.equity.length, candles.length);
  near(res.stats.buyHoldPct, (candles[candles.length - 1].c / candles[start].c - 1) * 100);
  near(res.stats.netProfitPct, (res.equity[candles.length - 1] / 10000 - 1) * 100);
  assert.ok(res.stats.exposurePct > 0 && res.stats.exposurePct <= 100);
});

test('startIndex: a position held from before the split is entered at the split bar open', () => {
  // Signal long at bar 5; with the split at 40, the fill waits until bar 40's open.
  const candles = series(80, (i) => ({ t: i * MIN, o: 100 + i, h: 100 + i, l: 100 + i, c: 100 + i, v: 1 }));
  const res = runBacktest(candles, { script: at({ 5: 1 }), ...noCosts, startIndex: 40 });
  assert.equal(res.ok, true);
  assert.equal(res.trades.length, 1);
  assert.equal(res.trades[0].entryIndex, 40);
  assert.equal(res.trades[0].entryPrice, 140);
  // Exposure counts only the bars from the split: 40 of 40.
  near(res.stats.exposurePct, 100);
  near(res.stats.buyHoldPct, (179 / 140 - 1) * 100);
  // Drawdown cannot see the pre-split bars: price only rises after 40.
  assert.equal(res.stats.maxDrawdownPct, 0);
});

test('startIndex: drawdown and buy & hold ignore what happened before the split', () => {
  // Crash before the split, steady rise after it; flat strategy (no signals).
  const candles = series(100, (i) => {
    const p = i < 50 ? 200 - i * 3 : 50 + (i - 50);
    return { t: i * MIN, o: p, h: p, l: p, c: p, v: 1 };
  });
  const full = runBacktest(candles, { script: at({ 0: 1 }), ...noCosts });
  const res = runBacktest(candles, { script: at({ 0: 1 }), ...noCosts, startIndex: 50 });
  assert.ok(full.stats.maxDrawdownPct > 50);
  assert.ok(full.stats.buyHoldPct < 0);
  assert.equal(res.stats.maxDrawdownPct, 0);
  near(res.stats.buyHoldPct, (99 / 50 - 1) * 100);
  assert.ok(res.stats.netProfitPct > 0);
});

test('startIndex is validated', () => {
  const candles = walk(100);
  for (const bad of [-1, 1.5, 99, 100, '10', NaN]) {
    const res = runBacktest(candles, { strategy: 'maCross', startIndex: bad });
    assert.equal(res.ok, false, `startIndex ${String(bad)} should fail`);
    assert.match(res.error, /start index/);
  }
  assert.equal(runBacktest(candles, { strategy: 'maCross', startIndex: 98 }).ok, true);
});

// --------------------------------------------------------------- walkForward

const GRID = { fast: [5, 9, 13], slow: [21, 34, 55] };

test('walkForward picks the in-sample best and trades it out-of-sample from the split', () => {
  const candles = walk(600);
  const res = walkForward(candles, { strategy: 'maCross', grid: GRID, splitPct: 70, allowShort: true });
  assert.equal(res.ok, true);
  assert.equal(res.splitIndex, 420);
  assert.equal(res.splitTime, candles[420].t);

  const opt = optimize(candles.slice(0, 420), { strategy: 'maCross', grid: GRID, allowShort: true });
  assert.deepEqual(res.best.params, opt.results[0].params);
  assert.deepEqual(res.best.inSample, opt.results[0].stats);

  const oos = runBacktest(candles, { strategy: 'maCross', params: res.best.params, allowShort: true, startIndex: 420 });
  assert.deepEqual(res.outOfSample, oos.stats);
  assert.deepEqual(res.oosTrades, oos.trades);
  for (const t of res.oosTrades) assert.ok(t.entryIndex >= 420);
  near(res.outOfSample.buyHoldPct, (candles[599].c / candles[420].c - 1) * 100);
});

test('walkForward degradation is the ratio of per-bar log growth', () => {
  const candles = walk(600, 11);
  const res = walkForward(candles, { strategy: 'maCross', grid: GRID });
  assert.equal(res.ok, true);
  const gIn = Math.log(res.best.inSample.finalEquity / 10000) / res.splitIndex;
  const gOut = Math.log(res.outOfSample.finalEquity / 10000) / (600 - res.splitIndex);
  if (gIn > 0) near(res.degradation, gOut / gIn);
  else assert.equal(res.degradation, null);
  for (const k of ['inSample', 'outOfSample']) assert.ok(res.annualReturnPct[k] === null || Number.isFinite(res.annualReturnPct[k]));
});

test('walkForward degradation is null when the in-sample run did not grow', () => {
  // Steady decline: every long-only combination loses in-sample.
  const candles = series(200, (i) => {
    const p = 300 - i + Math.sin(i / 3) * 2;
    return { t: i * MIN, o: p, h: p + 1, l: p - 1, c: p, v: 1 };
  });
  const res = walkForward(candles, { strategy: 'maCross', grid: { fast: [3, 5], slow: [10, 20] }, splitPct: 50 });
  assert.equal(res.ok, true);
  assert.ok(res.best.inSample.netProfitPct <= 0);
  assert.equal(res.degradation, null);
});

test('walkForward refuses short parts, bad splits and scripts, and passes optimizer errors on', () => {
  const short = walk(150);
  let res = walkForward(short, { strategy: 'maCross', grid: GRID, splitPct: 70 });
  assert.equal(res.ok, false);
  assert.match(res.error, /60 bars/);
  res = walkForward(walk(110), { strategy: 'maCross', grid: GRID, splitPct: 50 });
  assert.equal(res.ok, false);
  assert.equal(walkForward(walk(120), { strategy: 'maCross', grid: GRID, splitPct: 50 }).ok, true);
  for (const splitPct of [0, 100, -5, NaN]) assert.equal(walkForward(walk(600), { strategy: 'maCross', grid: GRID, splitPct }).ok, false);
  assert.equal(walkForward(walk(600), { strategy: 'maCross', grid: GRID, script: 'function signals(d){return []}' }).ok, false);
  res = walkForward(walk(600), { strategy: 'nope', grid: GRID });
  assert.equal(res.ok, false);
  assert.match(res.error, /unknown strategy/);
  assert.equal(walkForward(walk(600), { strategy: 'maCross', grid: {} }).ok, false);
  assert.equal(walkForward(walk(10), { strategy: 'maCross', grid: GRID }).ok, false);
});

// ---------------------------------------------------------------- monteCarlo

const mkTrades = (pcts) => pcts.map((pnlPct) => ({ pnlPct, pnl: pnlPct, open: false }));

test('monteCarlo is deterministic for a seed and changes with it', () => {
  const trades = mkTrades([5, -3, 8, -2, 1, -6, 4, 2, -1, 3]);
  const a = monteCarlo(trades, { runs: 500, seed: 42 });
  const b = monteCarlo(trades, { runs: 500, seed: 42 });
  const c = monteCarlo(trades, { runs: 500, seed: 43 });
  assert.equal(a.ok, true);
  assert.deepEqual(a, b);
  assert.notDeepEqual(a.finalEquity, c.finalEquity);
  assert.equal(a.runs, 500);
  assert.equal(a.trades, 10);
});

test('monteCarlo percentiles are ordered and in range', () => {
  const trades = mkTrades([5, -3, 8, -2, 1, -6, 4, 2, -1, 3, -4, 6]);
  const res = monteCarlo(trades);
  assert.equal(res.ok, true);
  assert.equal(res.runs, 1000);
  assert.ok(res.finalEquity.p5 <= res.finalEquity.p50 && res.finalEquity.p50 <= res.finalEquity.p95);
  assert.ok(res.maxDrawdownPct.p50 <= res.maxDrawdownPct.p95 && res.maxDrawdownPct.p95 <= res.maxDrawdownPct.worst);
  assert.ok(res.maxDrawdownPct.worst <= 100 && res.maxDrawdownPct.p50 >= 0);
  assert.ok(res.probLoss >= 0 && res.probLoss <= 1);
  // Every bootstrap path is a mix of these trades, so it lies between all-worst and all-best.
  assert.ok(res.finalEquity.p5 >= 10000 * 0.94 ** 12 - 1e-6);
  assert.ok(res.finalEquity.p95 <= 10000 * 1.08 ** 12 + 1e-6);
});

test('monteCarlo: all winners never lose and never draw down', () => {
  const res = monteCarlo(mkTrades([1, 2, 3, 4, 5, 0.5]), { runs: 200, capital: 5000 });
  assert.equal(res.ok, true);
  assert.equal(res.probLoss, 0);
  assert.equal(res.maxDrawdownPct.worst, 0);
  assert.ok(res.finalEquity.p5 > 5000);
});

test('monteCarlo: identical trades give a single outcome', () => {
  const res = monteCarlo(mkTrades([2, 2, 2, 2, 2]), { runs: 50 });
  near(res.finalEquity.p5, 10000 * 1.02 ** 5, 1e-6);
  near(res.finalEquity.p95, 10000 * 1.02 ** 5, 1e-6);
});

test('monteCarlo: all losers always lose', () => {
  const res = monteCarlo(mkTrades([-1, -2, -3, -4, -5]), { runs: 100 });
  assert.equal(res.probLoss, 1);
  assert.ok(res.maxDrawdownPct.p50 > 0);
});

test('monteCarlo refuses too few closed trades and bad options; ignores the open trade', () => {
  let res = monteCarlo(mkTrades([1, 2, 3, 4]));
  assert.equal(res.ok, false);
  assert.match(res.error, /at least 5/);
  res = monteCarlo([...mkTrades([1, 2, 3, 4]), { pnlPct: 9, open: true }]);
  assert.equal(res.ok, false);
  assert.equal(monteCarlo(null).ok, false);
  assert.equal(monteCarlo(mkTrades([1, 2, 3, 4, 5]), { runs: 0 }).ok, false);
  assert.equal(monteCarlo(mkTrades([1, 2, 3, 4, 5]), { runs: 2.5 }).ok, false);
  assert.equal(monteCarlo(mkTrades([1, 2, 3, 4, 5]), { capital: 0 }).ok, false);
});

test('monteCarlo works on real backtest trades', () => {
  const bt = runBacktest(walk(800), { strategy: 'maCross', allowShort: true });
  assert.ok(bt.trades.filter((t) => !t.open).length >= 5);
  const res = monteCarlo(bt.trades, { runs: 300 });
  assert.equal(res.ok, true);
  assert.equal(res.trades, bt.trades.filter((t) => !t.open).length);
});

// -------------------------------------------------------------- scanStrategy

test('scanStrategy sorts by net profit and puts failures last', () => {
  const data = { AAA: walk(400, 3), BBB: walk(400, 9), BAD: walk(10), CCC: walk(400, 21), BROKEN: 'nope' };
  const res = scanStrategy(data, { strategy: 'maCross', allowShort: true });
  assert.equal(res.ok, true);
  assert.equal(res.rows.length, 5);
  const good = res.rows.filter((r) => r.ok);
  assert.deepEqual(good.map((r) => r.symbol).sort(), ['AAA', 'BBB', 'CCC']);
  for (let i = 1; i < good.length; i++) assert.ok(good[i - 1].stats.netProfitPct >= good[i].stats.netProfitPct);
  assert.deepEqual(res.rows.slice(3).map((r) => r.symbol), ['BAD', 'BROKEN']);
  for (const r of res.rows.slice(3)) {
    assert.equal(r.ok, false);
    assert.equal(typeof r.error, 'string');
    assert.equal(r.stats, undefined);
  }
  // Each row's stats are exactly what a single backtest gives.
  for (const r of good) assert.deepEqual(r.stats, runBacktest(data[r.symbol], { strategy: 'maCross', allowShort: true }).stats);
});

test('scanStrategy: a bad strategy fails every row; bad input fails the call', () => {
  const res = scanStrategy({ A: walk(100), B: walk(100) }, { strategy: 'nope' });
  assert.equal(res.ok, true);
  assert.ok(res.rows.every((r) => !r.ok && /unknown strategy/.test(r.error)));
  assert.equal(scanStrategy(null).ok, false);
  assert.equal(scanStrategy([walk(100)]).ok, false);
  assert.deepEqual(scanStrategy({}), { ok: true, rows: [] });
});
