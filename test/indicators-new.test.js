import test from 'node:test';
import assert from 'node:assert/strict';
import {
  INDICATOR_DEFS,
  computeIndicator,
  stochRsi,
  pivots,
  autoPivotSession,
  zigzag,
  volumeProfile,
  vwma,
  dema,
  tema,
} from '../public/indicators.js';

const close = (a, b, eps = 1e-9) => assert.ok(Math.abs(a - b) <= eps, `${a} != ${b}`);
const closeAll = (actual, expected) => {
  assert.equal(actual.length, expected.length);
  expected.forEach((e, i) => (e == null ? assert.equal(actual[i], null, `index ${i}`) : close(actual[i], e)));
};

const candles = Array.from({ length: 400 }, (_, i) => {
  const base = 100 + i * 0.03 + Math.sin(i / 7) * 4 + Math.cos(i / 23) * 2;
  return { t: i * 3600000, o: base - 0.3, h: base + 1.1, l: base - 1.2, c: base + 0.25, v: 5 + (i % 11) };
});
const closes = candles.map((c) => c.c);
const volumes = candles.map((c) => c.v);

/** Values computed on a prefix must equal the full run's values at the same bars. */
function assertNoLookAhead(fn, label) {
  const full = fn(candles.length);
  for (const n of [30, 97, 211, 333]) {
    const part = fn(n);
    for (const key of Object.keys(full)) {
      for (let i = 0; i < n; i++) {
        const a = part[key][i];
        const b = full[key][i];
        if (a == null || b == null) assert.equal(a, b, `${label}.${key}[${i}] at n=${n}`);
        else close(a, b, 1e-9);
      }
    }
  }
}

test('stochRsi on a hand-worked series', () => {
  // RSI(2) of 1,2,3,2,3 is null,null,100,50,75; its 2-bar stochastic is 0 then 100.
  const s = stochRsi([1, 2, 3, 2, 3], 2, 2, 1, 2);
  closeAll(s.k, [null, null, null, 0, 100]);
  closeAll(s.d, [null, null, null, null, 50]);
  const full = stochRsi(closes);
  assert.equal(full.k.length, closes.length);
  const ks = full.k.filter((v) => v != null);
  assert.ok(ks.length > 300 && ks.every((v) => v >= 0 && v <= 100));
  assert.equal(full.k[14 + 14 - 1 + 1], null, 'warm-up: rsi 14 + stoch 14 + k 3');
  assert.notEqual(full.k[14 + 13 + 2], null);
  assertNoLookAhead((n) => stochRsi(closes.slice(0, n)), 'stochRsi');
});

test('pivots use the previous session and hold through the current one', () => {
  const bars = [
    { t: 0, h: 11, l: 9, c: 10 },
    { t: 50, h: 12, l: 8, c: 10 },
    { t: 100, h: 15, l: 10, c: 14 },
    { t: 150, h: 13, l: 11, c: 12 },
    { t: 200, h: 13, l: 12, c: 12 },
  ];
  const pv = pivots(bars, 100);
  // Session 0: H 12, L 8, C 10 -> P 10.
  // Session 1: H 15, L 10, C 12 -> P 37/3.
  closeAll(pv.p, [null, null, 10, 10, 37 / 3]);
  closeAll(pv.r1, [null, null, 12, 12, 44 / 3]);
  closeAll(pv.s1, [null, null, 8, 8, 29 / 3]);
  closeAll(pv.r2, [null, null, 14, 14, 52 / 3]);
  closeAll(pv.s2, [null, null, 6, 6, 22 / 3]);
  closeAll(pv.r3, [null, null, 16, 16, 59 / 3]);
  closeAll(pv.s3, [null, null, 4, 4, 14 / 3]);

  // Data that starts part-way into a session: that session is incomplete, so the next one has no levels either.
  const partial = pivots(bars.slice(1), 100);
  closeAll(partial.p, [null, null, null, 37 / 3]);

  const week = pivots([{ t: Date.UTC(2026, 0, 4, 12), h: 2, l: 1, c: 1.5 }, { t: Date.UTC(2026, 0, 5), h: 5, l: 4, c: 4 }], 'week');
  assert.equal(week.p[1], null, '2026-01-05 is a Monday: a new week, but the first one was partial');
  const month = pivots(
    [{ t: Date.UTC(2026, 0, 1), h: 3, l: 1, c: 2 }, { t: Date.UTC(2026, 0, 31), h: 4, l: 2, c: 3 }, { t: Date.UTC(2026, 1, 1), h: 9, l: 9, c: 9 }],
    'month',
  );
  close(month.p[2], (4 + 1 + 3) / 3);
  assertNoLookAhead((n) => pivots(candles.slice(0, n)), 'pivots');
});

test('autoPivotSession follows the bar size and steps down on short histories', () => {
  const series = (count, step) => Array.from({ length: count }, (_, i) => ({ t: i * step, h: 1, l: 1, c: 1 }));
  assert.equal(autoPivotSession(series(3 * 1440, 60000)), 86400000);
  assert.equal(autoPivotSession(series(24 * 30, 3600000)), 'week');
  assert.equal(autoPivotSession(series(400, 86400000)), 'month');
  assert.equal(autoPivotSession(series(300, 60000)), 3600000);
  assert.equal(autoPivotSession([]), 86400000);
});

test('zigzag marks swings that reversed by the deviation, with their confirmation bars', () => {
  const prices = [100, 104, 110, 103, 99, 105, 98, 92, 97];
  const bars = prices.map((p, i) => ({ t: i, o: p, h: p, l: p, c: p }));
  const z = zigzag(bars, 5);
  assert.deepEqual(z.values, [100, null, 110, null, 99, 105, null, 92, null]);
  assert.deepEqual(z.confirmedAt, [2, null, 3, null, 5, 6, null, 8, null]);
  assert.deepEqual(z.kind, ['low', null, 'high', null, 'low', 'high', null, 'low', null]);
  assert.deepEqual(z.last, { index: 8, price: 97, kind: 'high' });
  for (let i = 0; i < bars.length; i++) if (z.confirmedAt[i] != null) assert.ok(z.confirmedAt[i] > i);

  // A swing that has not reversed far enough is not a pivot.
  assert.deepEqual(zigzag(bars, 50).values.filter((v) => v != null), []);

  // What is known at bar n-1 is exactly the full run's pivots confirmed by then.
  const full = zigzag(candles, 3);
  assert.ok(full.values.filter((v) => v != null).length > 10);
  for (const n of [40, 150, 299]) {
    const part = zigzag(candles.slice(0, n), 3);
    for (let i = 0; i < n; i++) {
      const knownByThen = full.confirmedAt[i] != null && full.confirmedAt[i] < n;
      assert.equal(part.values[i], knownByThen ? full.values[i] : null, `zigzag[${i}] at n=${n}`);
      assert.equal(part.confirmedAt[i], knownByThen ? full.confirmedAt[i] : null);
    }
  }
});

test('volume profile shares each bar across the rows it spans', () => {
  const bars = [
    { o: 1, c: 2, l: 0, h: 4, v: 40 }, // rows 0-3, 10 each, up
    { o: 3, c: 2.5, l: 2, h: 3, v: 20 }, // rows 2-3, 10 each, down
    { o: 2.2, c: 2.4, l: 2.1, h: 2.9, v: 30 }, // row 2, up
  ];
  const vp = volumeProfile(bars, 4);
  assert.deepEqual(vp.rows.map((r) => r.volume), [10, 10, 50, 20]);
  assert.deepEqual(vp.rows.map((r) => r.upVolume), [10, 10, 40, 10]);
  assert.deepEqual(vp.rows.map((r) => r.downVolume), [0, 0, 10, 10]);
  assert.deepEqual(vp.rows.map((r) => [r.low, r.high]), [[0, 1], [1, 2], [2, 3], [3, 4]]);
  assert.equal(vp.totalVolume, 90);
  assert.equal(vp.poc, 2.5);
  // 70% of 90 = 63: POC row (50) plus the busier neighbour above (20).
  assert.equal(vp.vah, 4);
  assert.equal(vp.val, 2);

  assert.deepEqual(volumeProfile([]), { rows: [], poc: null, vah: null, val: null, totalVolume: 0 });
  const flat = volumeProfile([{ o: 5, c: 5, l: 5, h: 5, v: 3 }], 10);
  assert.equal(flat.rows.length, 1);
  assert.equal(flat.poc, 5);
  const big = volumeProfile(candles, 24);
  assert.equal(big.rows.length, 24);
  close(big.rows.reduce((s, r) => s + r.volume, 0), volumes.reduce((a, b) => a + b, 0), 1e-6);
  assert.ok(big.val <= big.poc && big.poc <= big.vah);
});

test('vwma weights closes by volume and falls back to the plain average', () => {
  closeAll(vwma([1, 2, 3, 4], [1, 1, 2, 0], 2), [null, 1.5, 8 / 3, 3]);
  closeAll(vwma([1, 2, 3], [0, 0, 0], 2), [null, 1.5, 2.5]);
  closeAll(vwma([1, 2, 3], undefined, 3), [null, null, 2]);
  assertNoLookAhead((n) => ({ v: vwma(closes.slice(0, n), volumes.slice(0, n), 20) }), 'vwma');
});

test('dema and tema remove the lag on a straight line', () => {
  // EMA(2) of 2,4,6,8,10 lags; DEMA and TEMA land back on the line once warmed up.
  closeAll(dema([2, 4, 6, 8, 10], 2), [null, null, 6, 8, 10]);
  closeAll(tema([2, 4, 6, 8, 10], 2), [null, null, null, 8, 10]);
  assertNoLookAhead((n) => ({ d: dema(closes.slice(0, n), 20), t: tema(closes.slice(0, n), 20) }), 'dema/tema');
});

test('the new indicators are registered and draw the right lines', () => {
  for (const id of ['stochrsi', 'pivots', 'zigzag', 'vwma', 'dema', 'tema']) assert.ok(INDICATOR_DEFS[id], id);
  assert.equal(INDICATOR_DEFS.volumeProfile, undefined);
  assert.equal(INDICATOR_DEFS.stochrsi.kind, 'pane');
  for (const id of ['pivots', 'zigzag', 'vwma', 'dema', 'tema']) assert.equal(INDICATOR_DEFS[id].kind, 'overlay');

  const sr = computeIndicator('stochrsi', closes, {}, candles);
  assert.deepEqual(sr.lines.map((l) => l.key), ['k', 'd']);
  assert.deepEqual(sr.range, [0, 100]);
  assert.deepEqual(sr.guides, [20, 80]);

  const pv = computeIndicator('pivots', closes, {}, candles);
  assert.deepEqual(pv.lines.map((l) => l.key), ['p', 'r1', 'r2', 'r3', 's1', 's2', 's3']);
  assert.ok(pv.lines[0].dash);
  assert.ok(pv.lines[0].values.some((v) => v != null));
  const fixed = computeIndicator('pivots', closes, { session: 24 }, candles);
  assert.deepEqual(fixed.lines[0].values, pivots(candles, 86400000).p);

  const zz = computeIndicator('zigzag', closes, { deviation: 3 }, candles);
  assert.equal(zz.lines.length, 1);
  assert.equal(zz.lines[0].connect, true);
  assert.deepEqual(zz.lines[0].values, zigzag(candles, 3).values);

  assert.deepEqual(computeIndicator('vwma', closes, { period: 10 }, candles).lines[0].values, vwma(closes, volumes, 10));
  assert.deepEqual(computeIndicator('dema', closes, { period: 10 }, candles).lines[0].values, dema(closes, 10));
  assert.deepEqual(computeIndicator('tema', closes, { period: 10 }, candles).lines[0].values, tema(closes, 10));
});
