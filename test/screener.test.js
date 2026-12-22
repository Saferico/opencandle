import test from 'node:test';
import assert from 'node:assert/strict';
import { screenMetrics, applyScreen, SCREENS, mapLimit } from '../public/screener.js';
import { positionLevels, channelOffset } from '../public/chart.js';

const series = (closes, vol = 100) =>
  closes.map((c, i) => ({ t: i * 3600e3, o: i ? closes[i - 1] : c, h: Math.max(c, i ? closes[i - 1] : c) + 0.5, l: Math.min(c, i ? closes[i - 1] : c) - 0.5, c, v: vol }));

test('screen metrics read the last bar and stay null without enough history', () => {
  const m = screenMetrics(series([10, 11]));
  assert.equal(m.price, 11);
  assert.ok(Math.abs(m.changePct - 10) < 1e-9);
  assert.equal(m.rsi, null);
  assert.equal(m.aboveSma200, null);
  assert.equal(screenMetrics([]), null);
});

test('a steady fall reads as oversold and a close above the channel as a breakout', () => {
  const falling = series(Array.from({ length: 60 }, (_, i) => 200 - i * 2));
  const m = screenMetrics(falling);
  assert.ok(m.rsi < 30, `rsi ${m.rsi}`);
  assert.ok(SCREENS.oversold.test(m));

  const flat = Array.from({ length: 40 }, () => 100);
  const spike = series([...flat, 120]);
  const b = screenMetrics(spike);
  assert.equal(b.breakoutUp, true);
  assert.equal(b.breakoutDown, false);
});

test('a volume spike is measured against the bars before it', () => {
  const candles = series(Array.from({ length: 30 }, () => 100));
  candles[candles.length - 1].v = 500;
  assert.ok(Math.abs(screenMetrics(candles).volumeRatio - 5) < 1e-9);
});

test('screens filter and sort, with missing values last', () => {
  const rows = [
    { symbol: 'A', metrics: { changePct: 2, rsi: 25 } },
    { symbol: 'B', metrics: { changePct: -3, rsi: 20 } },
    { symbol: 'C', metrics: { changePct: null, rsi: 50 } },
  ];
  assert.deepEqual(applyScreen(rows, 'oversold', 'changePct').map((r) => r.symbol), ['A', 'B']);
  assert.deepEqual(applyScreen(rows, 'all', 'changePct').map((r) => r.symbol), ['A', 'B', 'C']);
  assert.deepEqual(applyScreen(rows, 'all', 'rsi', false).map((r) => r.symbol), ['B', 'A', 'C']);
});

test('mapLimit keeps order, caps concurrency and records failures', async () => {
  let inFlight = 0;
  let peak = 0;
  const out = await mapLimit([1, 2, 3, 4, 5, 6], 2, async (n) => {
    inFlight++;
    peak = Math.max(peak, inFlight);
    await new Promise((r) => setTimeout(r, 5));
    inFlight--;
    if (n === 4) throw new Error('nope');
    return n * 10;
  });
  assert.equal(peak, 2);
  assert.deepEqual(out.slice(0, 3), [10, 20, 30]);
  assert.equal(out[3].error.message, 'nope');
});

test('position drawing: long and short, default 1:1 stop, risk:reward', () => {
  const long = positionLevels({ p1: { price: 100 }, p2: { price: 110 } });
  assert.equal(long.long, true);
  assert.equal(long.stop, 90);
  assert.equal(long.rr, 1);
  const custom = positionLevels({ p1: { price: 100 }, p2: { price: 115 }, stop: 95 });
  assert.equal(custom.rr, 3);
  assert.ok(Math.abs(custom.targetPct - 15) < 1e-9);
  const short = positionLevels({ p1: { price: 100 }, p2: { price: 90 } });
  assert.equal(short.long, false);
  assert.equal(short.stop, 110);
});

test('channel offset defaults to half the base line, and keeps a set offset', () => {
  assert.equal(channelOffset({ p1: { price: 100 }, p2: { price: 120 } }), 10);
  assert.equal(channelOffset({ p1: { price: 100 }, p2: { price: 120 }, offset: -4 }), -4);
  assert.equal(channelOffset({ p1: { price: 100 }, p2: { price: 100 } }), 2);
});
