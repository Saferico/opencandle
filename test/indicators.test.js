import test from 'node:test';
import assert from 'node:assert/strict';
import { sma, ema, rsi, macd, stdev, bollinger, vwap, atr, stochastic, computeIndicator } from '../public/indicators.js';

const close = (a, b, eps = 1e-9) => assert.ok(Math.abs(a - b) <= eps, `${a} != ${b}`);

test('sma warms up and averages the window', () => {
  assert.deepEqual(sma([1, 2, 3, 4, 5], 3), [null, null, 2, 3, 4]);
  assert.deepEqual(sma([1, 2], 3), [null, null]);
  assert.equal(sma([5, 5, 5, 5], 2).at(-1), 5);
});

test('ema seeds on the first full window then applies the smoothing constant', () => {
  // period 3 -> k = 0.5; seed = mean(1,2,3) = 2
  assert.deepEqual(ema([1, 2, 3, 4, 5], 3), [null, null, 2, 3, 4]);
  const out = ema([10, 10, 10, 20], 3);
  close(out[3], 15); // 20*0.5 + 10*0.5
});

test('rsi is 100 for a monotonic rise, 0 for a monotonic fall, 50 for flat', () => {
  const up = Array.from({ length: 30 }, (_, i) => 100 + i);
  const down = Array.from({ length: 30 }, (_, i) => 100 - i);
  const flat = new Array(30).fill(100);
  close(rsi(up, 14).at(-1), 100);
  close(rsi(down, 14).at(-1), 0);
  close(rsi(flat, 14).at(-1), 50);
  assert.equal(rsi(up, 14)[13], null); // needs 14 changes before the first value
  assert.ok(rsi(up, 14)[14] != null);
});

test('rsi matches the classic Wilder worked example', () => {
  const closes = [44.34, 44.09, 44.15, 43.61, 44.33, 44.83, 45.1, 45.42, 45.84, 46.08, 45.89, 46.03, 45.61, 46.28, 46.28];
  const value = rsi(closes, 14)[14];
  assert.ok(value > 69.5 && value < 71.5, `first RSI was ${value}`);
});

test('macd is zero on a flat series and positive on a rise', () => {
  const flat = new Array(60).fill(50);
  const flatMacd = macd(flat);
  close(flatMacd.line.at(-1), 0);
  close(flatMacd.signal.at(-1), 0);
  close(flatMacd.hist.at(-1), 0);

  const rising = Array.from({ length: 60 }, (_, i) => 100 + i * 2);
  const riseMacd = macd(rising);
  assert.ok(riseMacd.line.at(-1) > 0);
  close(riseMacd.hist.at(-1), riseMacd.line.at(-1) - riseMacd.signal.at(-1));
  assert.equal(riseMacd.line[24], null); // slow EMA (26) has not warmed up yet
});

test('bollinger bands sit on the moving average with population standard deviation', () => {
  const values = Array.from({ length: 20 }, (_, i) => i + 1);
  const { middle, upper, lower } = bollinger(values, 20, 2);
  close(middle[19], 10.5);
  close(stdev(values, 20)[19], Math.sqrt(33.25));
  close(upper[19], 10.5 + 2 * Math.sqrt(33.25));
  close(lower[19], 10.5 - 2 * Math.sqrt(33.25));

  const flat = bollinger(new Array(25).fill(7), 20, 2);
  close(flat.upper[24], 7);
  close(flat.lower[24], 7);
});

test('indicators do not look ahead: a prefix gives the same values', () => {
  const series = Array.from({ length: 80 }, (_, i) => 100 + Math.sin(i / 3) * 5 + i * 0.2);
  const full = sma(series, 10);
  const prefix = sma(series.slice(0, 40), 10);
  for (let i = 0; i < 40; i++) assert.equal(prefix[i], full[i]);
});

test('computeIndicator wires params through and reports the right shape', () => {
  const series = Array.from({ length: 60 }, (_, i) => 100 + i);
  const smaLine = computeIndicator('sma', series, { period: 5 });
  assert.equal(smaLine.lines[0].values[4], 102);
  const bb = computeIndicator('bb', series, { period: 10, mult: 2 });
  assert.equal(bb.lines.length, 3);
  assert.ok(bb.band.upper[20] > bb.band.lower[20]);
  const r = computeIndicator('rsi', series, { period: 14 });
  assert.deepEqual(r.range, [0, 100]);
  const m = computeIndicator('macd', series, { fast: 3, slow: 6, signal: 2 });
  assert.equal(m.lines.length, 2);
  assert.equal(m.hist.length, series.length);
  assert.throws(() => computeIndicator('nope', series));
});

test('vwap weights the typical price by volume', () => {
  const candles = [
    { t: 1, o: 10, h: 12, l: 8, c: 10, v: 1 },
    { t: 2, o: 10, h: 12, l: 8, c: 20, v: 3 },
  ];
  const out = vwap(candles);
  close(out[0], 10);
  close(out[1], 12.5); // (10*1 + 13.333*3) / 4
});

test('atr is the smoothed true range', () => {
  const candles = Array.from({ length: 20 }, (_, i) => ({ t: i, o: 100, h: 110, l: 100, c: 105, v: 1 }));
  const values = atr(candles, 14);
  assert.equal(values[13], null);
  close(values[14], 10);
  close(values[19], 10);
});

test('stochastic pins to the top of the range on a rise and the bottom on a fall', () => {
  const up = Array.from({ length: 30 }, (_, i) => ({ t: i, o: 100 + i, h: 101 + i, l: 99 + i, c: 100.9 + i, v: 1 }));
  const down = Array.from({ length: 30 }, (_, i) => ({ t: i, o: 130 - i, h: 131 - i, l: 129 - i, c: 129.1 - i, v: 1 }));
  assert.ok(stochastic(up, 14, 3, 3).k.at(-1) > 90);
  assert.ok(stochastic(down, 14, 3, 3).d.at(-1) < 10);
  const flat = Array.from({ length: 30 }, (_, i) => ({ t: i, o: 100, h: 100, l: 100, c: 100, v: 1 }));
  close(stochastic(flat, 14, 3, 3).k.at(-1), 50);
});

test('volume-based indicators take candles, not just closes', () => {
  const candles = Array.from({ length: 40 }, (_, i) => ({ t: i, o: 100, h: 101 + i * 0.1, l: 99, c: 100.5 + i * 0.05, v: 2 }));
  const closes = candles.map((c) => c.c);
  assert.ok(computeIndicator('vwap', closes, {}, candles).lines[0].values.at(-1) > 0);
  assert.ok(computeIndicator('atr', closes, { period: 14 }, candles).lines[0].values.at(-1) > 0);
  const st = computeIndicator('stoch', closes, { period: 14, k: 3, d: 3 }, candles);
  assert.deepEqual(st.range, [0, 100]);
  assert.equal(st.lines.length, 2);
});
