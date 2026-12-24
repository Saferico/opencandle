import { test } from 'node:test';
import assert from 'node:assert/strict';
import { windowForTimes, pitchforkLevelsAt, fibExtensionLevels, drawingLevelsAt, FIB_EXTENSION_RATIOS } from '../public/chart.js';

const H = 3600_000;
const bars = (n, step = H, t0 = 0) => Array.from({ length: n }, (_, i) => ({ t: t0 + i * step, o: 1, h: 1, l: 1, c: 1, v: 1 }));

test('windowForTimes shows the same stretch of time on another timeframe', () => {
  const hourly = bars(500);
  // A 15-minute pane looked at hours 300..399: the hourly pane follows.
  const view = windowForTimes(hourly, 300 * H, 399 * H);
  assert.deepEqual(view, { offset: 100, count: 100 });
});

test('windowForTimes keeps at least 25 bars and stays inside the data', () => {
  const hourly = bars(500);
  const narrow = windowForTimes(hourly, 490 * H, 492 * H);
  assert.equal(narrow.count, 25);
  assert.ok(narrow.offset >= 0 && narrow.offset <= 475);
  const late = windowForTimes(hourly, 480 * H, 10_000 * H);
  assert.equal(late.offset, 0);
});

test('windowForTimes is null when the window misses the data', () => {
  const hourly = bars(100, H, 1000 * H);
  assert.equal(windowForTimes(hourly, 0, 10 * H), null);
  assert.equal(windowForTimes(hourly, 5000 * H, 6000 * H), null);
  assert.equal(windowForTimes([], 0, 1), null);
  assert.equal(windowForTimes(hourly, 10, 5), null);
  assert.equal(windowForTimes(hourly, NaN, 5), null);
});

test('windowForTimes handles a symbol with less history than 25 bars', () => {
  const view = windowForTimes(bars(10), 0, 9 * H);
  assert.deepEqual(view, { offset: 0, count: 10 });
});

test('pitchforkLevelsAt: median through the midpoint, tines parallel through the swings', () => {
  const d = { type: 'pitchfork', p1: { t: 0, price: 100 }, p2: { t: 10, price: 120 }, p3: { t: 20, price: 100 } };
  // Midpoint (15, 110): slope 10/15 per unit of time.
  const [upper, median, lower] = pitchforkLevelsAt(d, 15);
  assert.equal(median, 110);
  assert.ok(Math.abs(upper - (120 + (10 / 15) * 5)) < 1e-9);
  assert.ok(Math.abs(lower - (100 - (10 / 15) * 5)) < 1e-9);
  assert.ok(upper > median && median > lower);
  // Same distance between tines and median anywhere along the fork.
  const far = pitchforkLevelsAt(d, 300);
  assert.ok(Math.abs(far[0] - far[1] - (upper - median)) < 1e-9);
});

test('pitchforkLevelsAt is empty before the pivot or without a third point', () => {
  const d = { type: 'pitchfork', p1: { t: 100, price: 1 }, p2: { t: 110, price: 2 }, p3: { t: 120, price: 1 } };
  assert.deepEqual(pitchforkLevelsAt(d, 50), []);
  assert.deepEqual(pitchforkLevelsAt({ ...d, p3: undefined }, 150), []);
  assert.deepEqual(pitchforkLevelsAt(null, 1), []);
});

test('a pitchfork can carry a drawing alert', () => {
  const d = { type: 'pitchfork', p1: { t: 0, price: 100 }, p2: { t: 10, price: 120 }, p3: { t: 20, price: 100 } };
  assert.equal(drawingLevelsAt(d, 15).length, 3);
});

test('fibExtensionLevels projects the first move from the pullback', () => {
  const d = { type: 'fibext', p1: { t: 0, price: 100 }, p2: { t: 1, price: 200 }, p3: { t: 2, price: 150 } };
  const levels = fibExtensionLevels(d);
  assert.equal(levels.length, FIB_EXTENSION_RATIOS.length);
  const at = (r) => levels.find((l) => l.ratio === r).price;
  assert.equal(at(0), 150);
  assert.equal(at(1), 250);
  assert.ok(Math.abs(at(1.618) - 311.8) < 1e-9);
  // A down move projects downward.
  const down = fibExtensionLevels({ p1: { t: 0, price: 200 }, p2: { t: 1, price: 100 }, p3: { t: 2, price: 150 } });
  assert.equal(down.find((l) => l.ratio === 1).price, 50);
  assert.deepEqual(fibExtensionLevels({}), []);
});
