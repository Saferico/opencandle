import test from 'node:test';
import assert from 'node:assert/strict';
import { STRATEGIES, STRATEGY_SCRIPT_EXAMPLE, runBacktest, optimize, tradesToCSV } from '../public/backtest.js';

const near = (a, b, eps = 1e-6) => assert.ok(Math.abs(a - b) <= eps, `${a} != ${b}`);
const MIN = 60000;

// Flat bars (o = h = l = c) at the given prices, one minute apart.
const flat = (prices) => prices.map((p, i) => ({ t: i * MIN, o: p, h: p, l: p, c: p, v: 1 }));
const series = (n, fn) => Array.from({ length: n }, (_, i) => fn(i));

// A script that emits the given signals at the given bars and null elsewhere.
const at = (map) => `function signals(data) {
  const m = ${JSON.stringify(map)};
  return data.close.map((_, i) => (i in m ? m[i] : null));
}`;
const noCosts = { feeRate: 0, slippage: 0 };

// Deterministic, noisy-but-trending prices for the strategy-level tests.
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

test('hand-checked long: next-bar-open fill, slippage both ways, fees per side', () => {
  // Bar i opens at 100 + i and closes half a point higher.
  const candles = series(30, (i) => ({ t: i * MIN, o: 100 + i, h: 101.5 + i, l: 99 + i, c: 100.5 + i, v: 1 }));
  const res = runBacktest(candles, { script: at({ 2: 1, 6: 0 }), capital: 10000, feeRate: 0.001, slippage: 0.001 });
  assert.equal(res.ok, true);
  assert.equal(res.trades.length, 1);
  const t = res.trades[0];
  // Signal on bar 2's close -> filled at bar 3's open (103), never at bar 2.
  assert.equal(t.entryIndex, 3);
  assert.equal(t.entryTime, 3 * MIN);
  near(t.entryPrice, 103.103); // 103 * 1.001, slippage against a buyer
  // qty sized so notional + fee = 10000: 10000 / (103.103 * 1.001)
  near(t.qty, 96.89349475776642, 1e-9);
  assert.equal(t.exitIndex, 7);
  near(t.exitPrice, 106.893); // 107 * 0.999, slippage against a seller
  // entry fee 9.99001, exit fee 106.893 * qty * 0.001 = 10.35724
  near(t.fees, 9.990009990009991 + 10.357236335141927);
  // gross (106.893 - 103.103) * qty = 367.22635, minus both fees
  near(t.pnl, 346.87909880678285);
  near(t.pnlPct, (346.87909880678285 / (103.103 * t.qty)) * 100);
  assert.equal(t.side, 'long');
  assert.equal(t.reason, 'signal');
  assert.equal(t.bars, 4);
  assert.equal(t.open, false);
  // Equity: flat capital before the fill, marked to bar 3's close after it.
  assert.equal(res.equity.length, candles.length);
  assert.equal(res.equity[2], 10000);
  near(res.equity[3], 10000 - 9.990009990009991 + (103.5 - 103.103) * t.qty);
  near(res.stats.finalEquity, 10346.879098806783);
  near(res.equity[29], 10346.879098806783);
  near(res.stats.feesPaid, t.fees);
  near(res.stats.netProfit, 346.87909880678285);
  assert.equal(res.stats.trades, 1);
  assert.equal(res.stats.wins, 1);
  assert.equal(res.stats.winRate, 100);
  assert.equal(res.stats.profitFactor, null); // no losses: no division by zero
  near(res.stats.exposurePct, (4 / 30) * 100); // held at the close of bars 3..6
});

test('a signal on the last bar never fills', () => {
  const res = runBacktest(flat(series(30, () => 100)), { script: at({ 29: 1 }), ...noCosts });
  assert.equal(res.trades.length, 0);
  assert.equal(res.stats.finalEquity, 10000);
});

test('sizePct uses that share of current equity', () => {
  const res = runBacktest(flat(series(30, () => 50)), { script: at({ 0: 1 }), ...noCosts, sizePct: 25 });
  near(res.trades[0].qty, 2500 / 50);
});

test('stop loss fills at the stop price, then waits for the signal to change', () => {
  const prices = series(30, () => 100);
  const candles = flat(prices);
  candles[5] = { t: 5 * MIN, o: 99, h: 100, l: 94, c: 96, v: 1 }; // trades through 95
  const res = runBacktest(candles, { script: at({ 1: 1, 10: 0, 12: 1 }), ...noCosts, stopLossPct: 5 });
  const [first, second] = res.trades;
  assert.equal(first.entryIndex, 2);
  assert.equal(first.exitIndex, 5);
  assert.equal(first.reason, 'stop');
  near(first.exitPrice, 95);
  near(first.pnl, -500); // 100 shares x -5
  // The signal stayed long through bar 9, but there was no re-entry until it went 0 then 1 again.
  assert.equal(second.entryIndex, 13);
  assert.equal(second.open, true);
  assert.equal(res.stats.trades, 1);
  assert.equal(res.stats.losses, 1);
  near(res.stats.largestLossPct, -5);
});

test('a bar that gaps through the stop fills at its open', () => {
  const candles = flat(series(30, () => 100));
  candles[5] = { t: 5 * MIN, o: 90, h: 91, l: 89, c: 90, v: 1 };
  const res = runBacktest(candles, { script: at({ 1: 1 }), ...noCosts, stopLossPct: 5 });
  assert.equal(res.trades[0].reason, 'stop');
  near(res.trades[0].exitPrice, 90);
  near(res.trades[0].pnl, -1000);
});

test('stop and target in the same bar: assume the stop hit first', () => {
  const candles = flat(series(30, () => 100));
  candles[5] = { t: 5 * MIN, o: 100, h: 106, l: 94, c: 100, v: 1 };
  const res = runBacktest(candles, { script: at({ 1: 1 }), ...noCosts, stopLossPct: 5, takeProfitPct: 5 });
  assert.equal(res.trades[0].reason, 'stop');
  near(res.trades[0].exitPrice, 95);
});

test('take profit fills at the target price', () => {
  const candles = flat(series(30, () => 100));
  candles[5] = { t: 5 * MIN, o: 100, h: 106, l: 99, c: 104, v: 1 };
  const res = runBacktest(candles, { script: at({ 1: 1 }), ...noCosts, stopLossPct: 5, takeProfitPct: 5 });
  assert.equal(res.trades[0].reason, 'target');
  near(res.trades[0].exitPrice, 105);
  near(res.trades[0].pnl, 500);
});

test('the stop is also checked on the fill bar itself', () => {
  const candles = flat(series(30, () => 100));
  candles[2] = { t: 2 * MIN, o: 100, h: 100, l: 90, c: 92, v: 1 };
  const res = runBacktest(candles, { script: at({ 1: 1 }), ...noCosts, stopLossPct: 5 });
  assert.equal(res.trades[0].entryIndex, 2);
  assert.equal(res.trades[0].exitIndex, 2);
  near(res.trades[0].exitPrice, 95);
});

test('short side: profit when price falls; short stop sits above entry', () => {
  const prices = series(30, (i) => (i < 5 ? 100 : 90));
  const res = runBacktest(flat(prices), { script: at({ 2: -1, 6: 0 }), ...noCosts, allowShort: true });
  const t = res.trades[0];
  assert.equal(t.side, 'short');
  assert.equal(t.entryIndex, 3);
  near(t.entryPrice, 100);
  near(t.qty, 100);
  near(t.exitPrice, 90);
  near(t.pnl, 1000);
  near(res.equity[5], 11000); // marked to market while short
  near(res.stats.finalEquity, 11000);

  const stopped = flat(series(30, () => 100));
  stopped[4] = { t: 4 * MIN, o: 100, h: 104, l: 100, c: 101, v: 1 };
  const s = runBacktest(stopped, { script: at({ 2: -1 }), ...noCosts, allowShort: true, stopLossPct: 3 });
  assert.equal(s.trades[0].reason, 'stop');
  near(s.trades[0].exitPrice, 103);
  near(s.trades[0].pnl, -300);
});

test('with shorts off, -1 means flat', () => {
  const prices = series(30, (i) => (i < 5 ? 100 : 90));
  const off = runBacktest(flat(prices), { script: at({ 2: -1 }), ...noCosts });
  assert.equal(off.trades.length, 0);
  // and a -1 after a long closes it
  const exitLong = runBacktest(flat(prices), { script: at({ 0: 1, 3: -1 }), ...noCosts });
  assert.equal(exitLong.trades.length, 1);
  assert.equal(exitLong.trades[0].exitIndex, 4);
  assert.equal(exitLong.trades[0].reason, 'signal');
});

test('signal reversal closes and reopens at the same open when shorts are on', () => {
  const res = runBacktest(flat(series(30, (i) => 100 + i)), { script: at({ 1: 1, 4: -1 }), ...noCosts, allowShort: true });
  assert.equal(res.trades.length, 2);
  assert.equal(res.trades[0].exitIndex, 5);
  assert.equal(res.trades[1].entryIndex, 5);
  assert.equal(res.trades[1].side, 'short');
});

test('known equity curve: drawdown, buy & hold, open trade at the end', () => {
  const prices = series(30, (i) => (i < 10 ? 100 : i < 15 ? 200 : i < 20 ? 150 : 220));
  const res = runBacktest(flat(prices), { script: at({ 0: 1 }), ...noCosts });
  assert.equal(res.ok, true);
  near(res.stats.buyHoldPct, 120);
  near(res.stats.maxDrawdownPct, 25); // 20000 -> 15000
  near(res.stats.netProfitPct, 120);
  near(res.stats.finalEquity, 22000);
  assert.equal(res.stats.trades, 0); // the open trade is not a closed trade
  assert.equal(res.stats.winRate, null);
  assert.ok(res.stats.openTrade);
  assert.equal(res.stats.openTrade.open, true);
  assert.equal(res.stats.openTrade.reason, 'end');
  near(res.stats.openTrade.pnl, 12000);
  assert.equal(res.trades.length, 1);
  near(res.stats.exposurePct, (29 / 30) * 100);
  assert.equal(res.stats.barsPerYear, 525600); // one-minute bars
  assert.ok(res.stats.sharpe > 0);
});

test('no trades: zero drawdown, null sharpe and ratios', () => {
  const res = runBacktest(flat(series(40, (i) => 100 + i)), { script: at({}), ...noCosts });
  assert.equal(res.stats.maxDrawdownPct, 0);
  assert.equal(res.stats.sharpe, null);
  assert.equal(res.stats.avgTradePct, null);
  assert.equal(res.stats.expectancy, null);
  assert.equal(res.stats.openTrade, null);
});

test('profit factor and averages over wins and losses (equity compounds)', () => {
  // Fills: buy 100 sell 110; buy 105 sell 100; buy 100 sell 105. Size follows equity.
  const prices = series(30, (i) => [100, 100, 100, 110, 110, 105, 100, 100, 105][i] ?? 105);
  const res = runBacktest(flat(prices), { script: at({ 1: 1, 3: 0, 4: 1, 5: 0, 6: 1, 8: 0 }), ...noCosts });
  const [a, b, c] = res.trades;
  near(a.pnl, 1000); // 100 shares x +10
  near(b.qty, 11000 / 105);
  near(b.pnl, -5 * (11000 / 105)); // -523.81
  near(c.qty, (11000 - 5 * (11000 / 105)) / 100);
  near(c.pnl, 5 * c.qty); // +523.81
  near(b.pnlPct, -100 * (5 / 105));
  near(res.stats.profitFactor, (1000 + c.pnl) / -b.pnl);
  near(res.stats.expectancy, (a.pnl + b.pnl + c.pnl) / 3);
  near(res.stats.avgWinPct, (10 + 5) / 2);
  near(res.stats.largestWinPct, 10);
  assert.equal(res.stats.wins, 2);
  assert.equal(res.stats.losses, 1);
  near(res.stats.winRate, 200 / 3);
});

test('every built-in strategy: truncating the candles never changes earlier signals', () => {
  const candles = walk(300);
  for (const [id, def] of Object.entries(STRATEGIES)) {
    const full = def.signals(candles, def.defaults);
    assert.equal(full.length, candles.length, id);
    assert.ok(full.some((v) => v != null), `${id} produced no signals`);
    for (const k of [40, 77, 150, 299]) {
      assert.deepEqual(def.signals(candles.slice(0, k), def.defaults), full.slice(0, k), `${id} looks ahead at ${k}`);
    }
  }
});

test('every built-in strategy runs end to end with its defaults', () => {
  const candles = walk(400);
  for (const id of Object.keys(STRATEGIES)) {
    const res = runBacktest(candles, { strategy: id, allowShort: true, stopLossPct: 4, takeProfitPct: 8 });
    assert.equal(res.ok, true, id);
    assert.equal(res.equity.length, candles.length);
    assert.ok(res.equity.every(Number.isFinite), id);
    for (const t of res.trades) {
      assert.ok(t.exitIndex >= t.entryIndex && t.entryIndex >= 1, id);
      assert.ok(['signal', 'stop', 'target', 'end'].includes(t.reason));
    }
    const sum = res.trades.reduce((a, t) => a + t.pnl, 0);
    near(res.stats.finalEquity, 10000 + sum, 1e-6); // the ledger balances
  }
});

test('strategy rules: maCross sma vs ema differ, breakout uses the previous channel', () => {
  const candles = walk(200);
  const e = STRATEGIES.maCross.signals(candles, { fast: 5, slow: 20, kind: 'ema' });
  const s = STRATEGIES.maCross.signals(candles, { fast: 5, slow: 20, kind: 'sma' });
  assert.notDeepEqual(e, s);
  const up = flat(series(40, (i) => (i < 30 ? 100 : 101)));
  const b = STRATEGIES.breakout.signals(up, { period: 20 });
  assert.equal(b[29], null);
  assert.equal(b[30], 1); // close 101 above the previous 20-bar high of 100
});

test('a custom script strategy: example runs, helpers are there', () => {
  const res = runBacktest(walk(300), { script: STRATEGY_SCRIPT_EXAMPLE });
  assert.equal(res.ok, true, res.error);
  const withHelper = runBacktest(walk(60), {
    script: 'function signals(data, { donchian }) { const d = donchian(data.close.map((c) => ({ h: c, l: c })), 5); return d.upper.map(() => 1); }',
  });
  assert.equal(withHelper.ok, true, withHelper.error);
});

test('script error paths come back as ok:false with a message', () => {
  const candles = walk(50);
  const cases = [
    ['function signals( {', /did not load/],
    ['const x = 1;', /must define function signals/],
    ['function signals() { throw new Error("boom"); }', /signals threw: boom/],
    ['function signals(data) { return [1, 0]; }', /exactly 50 values/],
    ['function signals(data) { return data.close.map(() => 2); }', /returned 2 at bar 0/],
    ['', /empty/],
  ];
  for (const [src, re] of cases) {
    const res = runBacktest(candles, { script: src });
    assert.equal(res.ok, false, src);
    assert.match(res.error, re);
  }
});

test('input validation', () => {
  assert.match(runBacktest(walk(29)).error, /at least 30/);
  assert.match(runBacktest(walk(50), { strategy: 'nope' }).error, /unknown strategy/);
  assert.match(runBacktest(walk(50), { params: { kind: 'wma' } }).error, /kind/);
  assert.match(runBacktest(walk(50), { sizePct: 0 }).error, /size/);
  assert.match(runBacktest(walk(50), { stopLossPct: -1 }).error, /stop loss/);
  const broken = walk(50);
  broken[10] = { ...broken[10], c: NaN };
  assert.match(runBacktest(broken).error, /candle 10/);
});

test('optimizer: skips fast >= slow, sorts by net profit, matches single runs', () => {
  const candles = walk(400);
  const res = optimize(candles, { strategy: 'maCross', grid: { fast: [5, 9, 30], slow: [10, 21] }, allowShort: true });
  assert.equal(res.ok, true);
  assert.equal(res.combos, 6);
  assert.equal(res.skipped, 2); // 30/10 and 30/21
  assert.equal(res.results.length, 4);
  for (let i = 1; i < res.results.length; i++) {
    assert.ok(res.results[i - 1].stats.netProfitPct >= res.results[i].stats.netProfitPct);
  }
  for (const r of res.results) {
    assert.ok(r.params.fast < r.params.slow);
    const single = runBacktest(candles, { strategy: 'maCross', params: r.params, allowShort: true });
    near(single.stats.netProfitPct, r.stats.netProfitPct, 1e-9);
  }
});

test('optimizer: combo cap and bad grids', () => {
  const candles = walk(100);
  const big = optimize(candles, { strategy: 'rsiRevert', grid: { period: series(21, (i) => i + 2), lower: series(20, (i) => i + 10) } });
  assert.equal(big.ok, false);
  assert.match(big.error, /420 combinations/);
  const ok = optimize(candles, { strategy: 'rsiRevert', grid: { period: series(20, (i) => i + 2), lower: series(20, (i) => i + 10) } });
  assert.equal(ok.ok, true);
  assert.equal(ok.results.length, 400);
  assert.match(optimize(candles, { strategy: 'bbRevert', grid: { nope: [1] } }).error, /no parameter/);
  assert.match(optimize(candles, { strategy: 'x', grid: { a: [1] } }).error, /unknown strategy/);
});

test('tradesToCSV writes a header and one row per trade', () => {
  const res = runBacktest(flat(series(30, (i) => 100 + i)), { script: at({ 1: 1, 4: 0, 6: 1 }), ...noCosts });
  const csv = tradesToCSV(res.trades).split('\n');
  assert.equal(csv[0], 'side,entryTime,exitTime,entryPrice,exitPrice,qty,pnl,pnlPct,fees,reason,bars,open');
  assert.equal(csv.length, 3);
  assert.ok(csv[1].startsWith('long,1970-01-01T00:02:00.000Z,1970-01-01T00:05:00.000Z,102,105,'));
  assert.ok(csv[2].endsWith(',end,22,true'));
  assert.equal(tradesToCSV([]), csv[0]);
});
