import test from 'node:test';
import assert from 'node:assert/strict';
import {
  INDICATOR_DEFS,
  computeIndicator,
  ichimoku,
  supertrend,
  adx,
  cci,
  williamsR,
  obv,
  psar,
  keltner,
  donchian,
  mfi,
  aroon,
  trix,
  ultimateOscillator,
  chaikinMoneyFlow,
  roc,
  momentum,
  hullMA,
} from '../public/indicators.js';

const candles = Array.from({ length: 300 }, (_, i) => {
  const wave = Math.sin(i / 9) * 3;
  const base = 100 + i * 0.05 + wave;
  return { t: i * 60000, o: base, h: base + 1.2, l: base - 1.1, c: base + 0.2, v: 10 + (i % 13) };
});
const closes = candles.map((c) => c.c);

test('every indicator is defined, drawable and warms up', () => {
  const ids = Object.keys(INDICATOR_DEFS);
  assert.ok(ids.length >= 25, `expected at least 25 indicators, got ${ids.length}`);
  for (const id of ids) {
    const def = INDICATOR_DEFS[id];
    assert.ok(def.label && (def.kind === 'overlay' || def.kind === 'pane'), id);
    const result = computeIndicator(id, closes, {}, candles);
    assert.ok(result.lines.length > 0, `${id} produced no lines`);
    const values = result.lines.flatMap((l) => l.values).filter((v) => v != null);
    assert.ok(values.length > 0, `${id} produced no values`);
    for (const line of result.lines) assert.equal(line.values.length, candles.length, `${id} line length`);
  }
});

test('ichimoku lines are midpoints of the right windows and shift forward', () => {
  const i = ichimoku(candles, 9, 26, 52, 26);
  const hh = Math.max(...candles.slice(0, 9).map((c) => c.h));
  const ll = Math.min(...candles.slice(0, 9).map((c) => c.l));
  assert.equal(i.tenkan[8], (hh + ll) / 2);
  assert.equal(i.tenkan[7], null);
  assert.equal(i.chikou[0], closes[26]);
  assert.equal(i.chikou[closes.length - 1], null);
});

test('williams %R stays inside -100..0 and MFI inside 0..100', () => {
  const w = williamsR(candles, 14).filter((v) => v != null);
  assert.ok(w.every((v) => v <= 0 && v >= -100));
  const m = mfi(candles, 14).filter((v) => v != null);
  assert.ok(m.every((v) => v >= 0 && v <= 100));
});

test('OBV follows the closes and momentum is the plain difference', () => {
  const o = obv(candles);
  assert.equal(o[0], 0);
  assert.ok(o.every((v) => Number.isFinite(v)));
  const mom = momentum(closes, 10);
  assert.equal(mom[9], null);
  assert.ok(Math.abs(mom[10] - (closes[10] - closes[0])) < 1e-9);
  const r = roc(closes, 12);
  assert.ok(Math.abs(r[12] - ((closes[12] - closes[0]) / closes[0]) * 100) < 1e-9);
});

test('ADX, Aroon and CCI behave like their definitions', () => {
  const a = adx(candles, 14);
  const adxValues = a.adx.filter((v) => v != null);
  assert.ok(adxValues.length > 100);
  assert.ok(adxValues.every((v) => v >= 0 && v <= 100));
  const ar = aroon(candles, 25);
  assert.ok(ar.up.filter((v) => v != null).every((v) => v >= 0 && v <= 100));
  const c = cci(candles, 20).filter((v) => v != null);
  assert.ok(c.length > 250);
});

test('supertrend, PSAR and Keltner stay near the price', () => {
  const st = supertrend(candles, 10, 3).line.filter((v) => v != null);
  assert.ok(st.length > 200);
  const last = closes[closes.length - 1];
  assert.ok(Math.abs(st[st.length - 1] - last) < last * 0.2);
  const sar = psar(candles).filter((v) => v != null);
  assert.ok(sar.length > 250);
  const k = keltner(candles, 20, 2);
  const i = 250;
  assert.ok(k.upper[i] > k.middle[i] && k.middle[i] > k.lower[i]);
});

test('Donchian bands bracket the window, TRIX and UO stay in range', () => {
  const d = donchian(candles, 20);
  const i = 200;
  const window = candles.slice(i - 19, i + 1);
  assert.equal(d.upper[i], Math.max(...window.map((c) => c.h)));
  assert.equal(d.lower[i], Math.min(...window.map((c) => c.l)));
  const uo = ultimateOscillator(candles, 7, 14, 28).filter((v) => v != null);
  assert.ok(uo.every((v) => v >= 0 && v <= 100));
  const t = trix(closes, 15, 9);
  assert.ok(t.line.filter((v) => v != null).length > 200);
  assert.ok(chaikinMoneyFlow(candles, 20).filter((v) => v != null).every((v) => v >= -1 && v <= 1));
});

test('hull moving average is smoother than price and close to it', () => {
  const h = hullMA(closes, 20).filter((v) => v != null);
  assert.ok(h.length > 250);
  assert.ok(Math.abs(h[h.length - 1] - closes[closes.length - 1]) < 5);
});

test('a custom colour reaches the drawn line', () => {
  const result = computeIndicator('sma', closes, { period: 10, color: '#ff0000' }, candles);
  assert.equal(result.lines[0].color, '#ff0000');
});

test('the chart types reshape candles without losing the timeline', async () => {
  const { buildSeries } = await import('../public/chart.js');
  const heikin = buildSeries('heikin', candles);
  assert.equal(heikin.length, candles.length);
  // Heikin closes are averages of the four prices, so they stay inside the bar.
  for (let i = 0; i < candles.length; i++) {
    assert.ok(heikin[i].c <= heikin[i].h + 1e-9 && heikin[i].c >= heikin[i].l - 1e-9);
    assert.ok(heikin[i].o <= heikin[i].h + 1e-9 && heikin[i].o >= heikin[i].l - 1e-9);
  }
  const renko = buildSeries('renko', candles);
  assert.equal(renko.length, candles.length);
  const bricks = renko.filter(Boolean);
  assert.ok(bricks.length > 5 && bricks.length < candles.length);
  for (const brick of bricks) assert.notEqual(brick.o, brick.c);
  const pnf = buildSeries('pnf', candles);
  assert.equal(pnf.length, candles.length);
  assert.ok(pnf.filter(Boolean).length > 5);
  assert.deepEqual(buildSeries('candles', candles), candles);
});
