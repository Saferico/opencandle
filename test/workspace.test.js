import test from 'node:test';
import assert from 'node:assert/strict';
import { readWorkspace } from '../public/workspace.js';
import { drawingLevelsAt, logTicks, Chart } from '../public/chart.js';

const file = (entries, extra = {}) => JSON.stringify({ app: 'opencandle', kind: 'workspace', version: 1, entries, ...extra });

test('a workspace file keeps only opencandle keys with JSON values', () => {
  const { entries } = readWorkspace(
    file({
      'opencandle.settings': JSON.stringify({ layout: 2 }),
      'opencandle.watchlist': JSON.stringify(['BTCUSDT']),
      'other.app': JSON.stringify({ x: 1 }),
      'opencandle.broken': '{not json',
      'opencandle.number': 5,
    }),
  );
  assert.deepEqual(Object.keys(entries).sort(), ['opencandle.settings', 'opencandle.watchlist']);
});

test('imported custom scripts arrive switched off', () => {
  const scripts = [{ id: 's1', name: 'x', source: 'function calc(){return []}', on: true }];
  const out = readWorkspace(file({ 'opencandle.scripts': JSON.stringify(scripts) }));
  assert.equal(out.scripts, 1);
  assert.equal(JSON.parse(out.entries['opencandle.scripts'])[0].on, false);
});

test('anything that is not a workspace file is refused', () => {
  assert.throws(() => readWorkspace('not json'), /not JSON/);
  assert.throws(() => readWorkspace(JSON.stringify({ app: 'other', entries: {} })), /not an OpenCandle workspace/);
  assert.throws(() => readWorkspace('x'.repeat(6 * 1024 * 1024)), /too large/);
});

test('drawing alert levels: level, extended trendline, channel, zone, ray start', () => {
  assert.deepEqual(drawingLevelsAt({ type: 'hlevel', price: 50 }, 0), [50]);
  const trend = { type: 'trend', p1: { t: 0, price: 100 }, p2: { t: 10, price: 110 } };
  assert.equal(drawingLevelsAt(trend, 20)[0], 120);
  const channel = { type: 'channel', p1: { t: 0, price: 100 }, p2: { t: 10, price: 100 }, offset: 5 };
  assert.deepEqual(drawingLevelsAt(channel, 5), [100, 105]);
  assert.deepEqual(drawingLevelsAt({ type: 'rect', p1: { t: 0, price: 90 }, p2: { t: 5, price: 80 } }, 3), [90, 80]);
  assert.deepEqual(drawingLevelsAt({ type: 'ray', p1: { t: 10, price: 1 }, p2: { t: 20, price: 2 } }, 5), []);
  assert.deepEqual(drawingLevelsAt({ type: 'text', p1: { t: 0, price: 1 } }, 0), []);
});

test('log ticks are inside the range, ascending and rounded', () => {
  const ticks = logTicks(10, 10000, 6);
  assert.ok(ticks.length >= 4);
  for (let i = 1; i < ticks.length; i++) assert.ok(ticks[i] > ticks[i - 1]);
  assert.ok(ticks.every((v) => v >= 10 && v <= 10000));
  assert.ok(ticks.every((v) => Number(v.toPrecision(2)) === v));
  assert.deepEqual(logTicks(-1, 10, 5), []);
});

test('a log axis maps equal ratios to equal distances and back', () => {
  const chart = Object.create(Chart.prototype);
  chart.compares = [];
  chart.candles = [];
  chart.logScale = true;
  const L = { panes: [{ top: 0, bottom: 100 }] };
  const range = { min: 10, max: 1000, log: true };
  const y10 = chart.yForDisplay(10, L, range);
  const y100 = chart.yForDisplay(100, L, range);
  const y1000 = chart.yForDisplay(1000, L, range);
  assert.ok(Math.abs(y10 - y100 - (y100 - y1000)) < 1e-9);
  assert.ok(Math.abs(chart.priceForY(y100, L, range) - 100) < 1e-9);
});
