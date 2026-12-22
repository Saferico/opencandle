import test from 'node:test';
import assert from 'node:assert/strict';
import { candlePatterns, supportResistance, swingPivots, correlationMatrix, marketBreadth, PATTERN_NAMES } from '../public/patterns.js';

const HOUR = 3600000;
const near = (a, b, eps = 1e-9) => assert.ok(Math.abs(a - b) <= eps, `${a} != ${b}`);

// Deterministic PRNG (LCG) so every run sees the same "random" data.
function rng(seed) {
  let x = seed >>> 0;
  return () => ((x = (Math.imul(x, 1664525) + 1013904223) >>> 0) / 4294967296);
}

// Trend context: n bars, each moving `step` from open to close, opening at
// the prior close, with 0.3 of shadow on each side (range = |step| + 0.6).
function trendBars(n, start, step) {
  const out = [];
  let p = start;
  for (let i = 0; i < n; i++) {
    const o = p;
    const c = p + step;
    out.push({ o, c, h: Math.max(o, c) + 0.3, l: Math.min(o, c) - 0.3, v: 100 });
    p = c;
  }
  return out;
}
const down = () => trendBars(12, 120, -2); // ends with a bearish bar closing at 96
const up = () => trendBars(12, 80, 2); // ends with a bullish bar closing at 104

// Append pattern bars given as offsets from the context's last close L.
function build(context, rel) {
  const L = context.at(-1).c;
  const bars = [...context, ...rel.map(([o, h, l, c]) => ({ o: L + o, h: L + h, l: L + l, c: L + c, v: 100 }))];
  return bars.map((b, i) => ({ t: i * HOUR, ...b }));
}
const namesAt = (candles, idx = candles.length - 1) => candlePatterns(candles).filter((p) => p.index === idx).map((p) => p.name);
const find = (candles, name, idx = candles.length - 1) => candlePatterns(candles).find((p) => p.index === idx && p.name === name);

function walk(n, seed = 11, start = 100) {
  const r = rng(seed);
  let p = start;
  const out = [];
  for (let i = 0; i < n; i++) {
    const o = p;
    p = Math.max(1, p * (1 + (r() - 0.5) * 0.04));
    const c = p;
    out.push({ t: i * HOUR, o, h: Math.max(o, c) * (1 + r() * 0.01), l: Math.min(o, c) * (1 - r() * 0.01), c, v: 100 });
  }
  return out;
}

// ------------------------------------------------------------ candle patterns

test('candlePatterns: empty and flat input give no patterns; names are exported', () => {
  assert.deepEqual(candlePatterns([]), []);
  assert.deepEqual(candlePatterns(null), []);
  const flat = Array.from({ length: 40 }, (_, i) => ({ t: i, o: 5, h: 5, l: 5, c: 5, v: 1 }));
  assert.deepEqual(candlePatterns(flat), []);
  assert.equal(PATTERN_NAMES.length, 17);
});

test('doji: tiny body counts, a tiny bar does not', () => {
  const d = find(build(down(), [[0, 1.5, -1.5, 0.05]]), 'doji');
  assert.ok(d);
  assert.equal(d.bias, 'neutral');
  assert.equal(d.strength, 1);
  // Same shape but the whole bar is ~0.15 ATR: ignored.
  assert.ok(!namesAt(build(down(), [[0, 0.2, -0.2, 0.01]])).includes('doji'));
});

test('hammer after a down-move, near miss with a long upper shadow', () => {
  const h = find(build(down(), [[0, 0.65, -2.4, 0.6]]), 'hammer');
  assert.ok(h);
  assert.equal(h.bias, 'bull');
  assert.equal(h.strength, 2); // bullish close agrees with the bias
  assert.ok(!namesAt(build(down(), [[0, 1.6, -2.4, 0.6]])).includes('hammer'));
  // Same shape after an up-move is a hanging man, not a hammer.
  assert.ok(!namesAt(build(up(), [[0, 0.65, -2.4, 0.6]])).includes('hammer'));
});

test('hanging man after an up-move', () => {
  const p = find(build(up(), [[0, 0.05, -3, -0.6]]), 'hangingMan');
  assert.ok(p);
  assert.equal(p.bias, 'bear');
  assert.equal(p.strength, 2);
  // No up-move before it (sideways context): no hanging man.
  assert.ok(!namesAt(build(trendBars(12, 100, 0), [[0, 0.05, -3, -0.6]])).includes('hangingMan'));
});

test('inverted hammer after a down-move, shooting star after an up-move', () => {
  const ih = find(build(down(), [[0, 3, -0.05, 0.6]]), 'invertedHammer');
  assert.ok(ih);
  assert.equal(ih.bias, 'bull');
  const ss = find(build(up(), [[0, 3, -0.65, -0.6]]), 'shootingStar');
  assert.ok(ss);
  assert.equal(ss.bias, 'bear');
  assert.equal(ss.strength, 2);
  // A large lower shadow disqualifies the shooting star.
  assert.ok(!namesAt(build(up(), [[0, 3, -1.8, -0.6]])).includes('shootingStar'));
});

test('bullish engulfing; a weaker close becomes a piercing line; weaker still is neither', () => {
  const e = find(build(down(), [[0, 3.2, -0.2, 3]]), 'bullishEngulfing');
  assert.ok(e);
  assert.equal(e.bias, 'bull');
  assert.equal(e.strength, 2);
  // Also covering the prior high and low lifts it to 3.
  assert.equal(find(build(down(), [[0, 3.2, -0.4, 3]]), 'bullishEngulfing').strength, 3);

  const pierce = namesAt(build(down(), [[0, 1.7, -0.2, 1.5]]));
  assert.ok(pierce.includes('piercingLine'));
  assert.ok(!pierce.includes('bullishEngulfing'));

  const neither = namesAt(build(down(), [[0, 1, -0.2, 0.8]]));
  assert.ok(!neither.includes('piercingLine'));
  assert.ok(!neither.includes('bullishEngulfing'));
});

test('engulfing needs the prior trend', () => {
  // Same two bars after an up-move: not a bullish engulfing.
  const ctx = [...up(), { o: 106, c: 104, h: 106.3, l: 103.7, v: 1 }];
  assert.ok(!namesAt(build(ctx, [[0, 3.2, -0.2, 3]])).includes('bullishEngulfing'));
});

test('bearish engulfing and dark cloud cover', () => {
  const e = find(build(up(), [[0, 0.2, -3.2, -3]]), 'bearishEngulfing');
  assert.ok(e);
  assert.equal(e.bias, 'bear');
  const dc = namesAt(build(up(), [[0, 0.2, -1.7, -1.5]]));
  assert.ok(dc.includes('darkCloudCover'));
  assert.ok(!dc.includes('bearishEngulfing'));
  assert.ok(!namesAt(build(up(), [[0, 0.2, -1, -0.8]])).includes('darkCloudCover'));
});

test('bullish and bearish harami, harami cross scores higher', () => {
  const h = find(build(down(), [[0.6, 1.8, -0.1, 1.2]]), 'bullishHarami');
  assert.ok(h);
  assert.equal(h.strength, 1);
  const cross = find(build(down(), [[1, 1.9, 0.1, 1.05]]), 'bullishHarami');
  assert.equal(cross.strength, 2);
  assert.ok(find(build(up(), [[-0.6, 0.1, -1.8, -1.2]]), 'bearishHarami'));
  // Body sticking out of the prior body: not a harami.
  assert.ok(!namesAt(build(down(), [[0.6, 2.8, -0.1, 2.5]])).includes('bullishHarami'));
});

test('tweezer bottom and top, near miss when the extremes do not match', () => {
  const tb = find(build(down(), [[0, 1.2, -0.3, 1]]), 'tweezerBottom');
  assert.ok(tb);
  assert.equal(tb.bias, 'bull');
  assert.ok(!namesAt(build(down(), [[0, 1.2, -1, 1]])).includes('tweezerBottom'));
  assert.ok(find(build(up(), [[0, 0.3, -1.2, -1]]), 'tweezerTop'));
  assert.ok(!namesAt(build(up(), [[0, 1, -1.2, -1]])).includes('tweezerTop'));
});

test('morning star, near miss when the third bar stays below the midpoint', () => {
  const bars = [[0, 0.2, -4.2, -4], [-4, -3.8, -4.6, -4.3], [-4.3, -0.8, -4.4, -1]];
  const ms = find(build(down(), bars), 'morningStar');
  assert.ok(ms);
  assert.equal(ms.bias, 'bull');
  assert.equal(ms.strength, 3);
  const weak = [...bars.slice(0, 2), [-4.3, -2.3, -4.4, -2.5]];
  assert.ok(!namesAt(build(down(), weak)).includes('morningStar'));
});

test('evening star, near miss when the middle bar is not small', () => {
  const bars = [[0, 4.2, -0.2, 4], [4, 4.6, 3.8, 4.3], [4.3, 4.4, 0.8, 1]];
  const es = find(build(up(), bars), 'eveningStar');
  assert.ok(es);
  assert.equal(es.bias, 'bear');
  const bigStar = [bars[0], [4, 6.5, 3.8, 6.2], [6.2, 6.3, 0.8, 1]];
  assert.ok(!namesAt(build(up(), bigStar)).includes('eveningStar'));
});

test('three white soldiers and three black crows, near misses', () => {
  const soldiers = [[0, 3.3, -0.2, 3], [2, 5.8, 1.8, 5.5], [4.5, 8.3, 4.3, 8]];
  const s = find(build(down(), soldiers), 'threeWhiteSoldiers');
  assert.ok(s);
  assert.equal(s.strength, 3);
  // Middle bar with a long upper shadow: no longer closes near its high.
  const wick = [soldiers[0], [2, 8, 1.8, 5.5], soldiers[2]];
  assert.ok(!namesAt(build(down(), wick)).includes('threeWhiteSoldiers'));

  const crows = [[0, 0.2, -3.3, -3], [-2, -1.8, -5.8, -5.5], [-4.5, -4.3, -8.3, -8]];
  assert.ok(find(build(up(), crows), 'threeBlackCrows'));
  // Third bar opens below the second body: not crows.
  const gap = [crows[0], crows[1], [-6, -5.8, -9.3, -9]];
  assert.ok(!namesAt(build(up(), gap)).includes('threeBlackCrows'));
});

test('candlePatterns output is ordered by index with valid fields', () => {
  const out = candlePatterns(walk(600));
  assert.ok(out.length > 10, `expected some patterns, got ${out.length}`);
  for (let i = 1; i < out.length; i++) assert.ok(out[i].index >= out[i - 1].index);
  for (const p of out) {
    assert.ok(PATTERN_NAMES.includes(p.name));
    assert.ok(['bull', 'bear', 'neutral'].includes(p.bias));
    assert.ok([1, 2, 3].includes(p.strength));
  }
});

test('candlePatterns has no look-ahead: prefixes agree with the full run', () => {
  const candles = walk(400, 3);
  const full = candlePatterns(candles);
  for (const k of [0, 1, 2, 5, 13, 14, 15, 40, 99, 200, 333, 399]) {
    const prefix = candlePatterns(candles.slice(0, k + 1));
    assert.deepEqual(prefix, full.filter((p) => p.index <= k), `prefix ${k}`);
  }
});

// ------------------------------------------------------ support / resistance

// Triangle wave between 90 and 110 (period 20 bars) with small seeded noise
// on the extremes. Swing highs sit near 110.4-110.7, lows near 89.3-89.6.
function rangeBound(n, seed = 5) {
  const r = rng(seed);
  const p = (i) => {
    const ph = ((i % 20) + 20) % 20;
    return ph <= 10 ? 90 + 2 * ph : 110 - 2 * (ph - 10);
  };
  return Array.from({ length: n }, (_, i) => {
    const o = p(i - 1);
    const c = p(i);
    return { t: i * HOUR, o, c, h: Math.max(o, c) + 0.4 + r() * 0.3, l: Math.min(o, c) - 0.4 - r() * 0.3, v: 10 };
  });
}

test('swingPivots only returns confirmed pivots', () => {
  const c = rangeBound(305);
  const piv = swingPivots(c, { pivotWindow: 3 });
  for (const p of piv) {
    assert.equal(p.confirmedAt, p.index + 3);
    assert.ok(p.confirmedAt <= c.length - 1);
  }
  assert.ok(piv.filter((p) => p.type === 'high').length >= 14);
  assert.ok(piv.filter((p) => p.type === 'low').length >= 14);
});

test('supportResistance finds the two edges of a range', () => {
  const c = rangeBound(305); // last close 98, mid-range
  const levels = supportResistance(c);
  assert.equal(levels.length, 2);
  const [res, sup] = levels;
  assert.equal(res.kind, 'resistance');
  assert.equal(sup.kind, 'support');
  assert.ok(res.price > 110.3 && res.price < 110.8, `res ${res.price}`);
  assert.ok(sup.price > 89.2 && sup.price < 89.7, `sup ${sup.price}`);
  assert.ok(res.touches >= 14 && sup.touches >= 14);
  assert.ok(res.firstIndex >= c.length - 300);
  assert.ok(res.lastIndex >= res.firstIndex && res.confirmedAt <= c.length - 1);
  assert.ok(res.strength > res.touches); // recency bonus
});

test('supportResistance respects tolerancePct, maxLevels and lookback', () => {
  const c = rangeBound(305);
  const tight = supportResistance(c, { tolerancePct: 0.01, maxLevels: 8 });
  assert.equal(tight.length, 8);
  for (let i = 1; i < tight.length; i++) assert.ok(tight[i].price <= tight[i - 1].price);
  assert.equal(supportResistance(c, { maxLevels: 1 }).length, 1);
  const short = supportResistance(c, { lookback: 50 });
  for (const l of short) assert.ok(l.firstIndex >= c.length - 50);
  assert.ok(short.every((l) => l.touches <= 3));
  assert.deepEqual(supportResistance([]), []);
});

test('supportResistance ignores an unconfirmed spike until it is confirmed', () => {
  const base = rangeBound(305);
  const last = base.at(-1);
  const spike = [...base, { t: last.t + HOUR, o: last.c, h: 150, l: last.c - 0.5, c: last.c + 1, v: 10 }];
  assert.ok(!supportResistance(spike).some((l) => l.price > 140));
  const more = [...spike];
  for (let i = 0; i < 3; i++) {
    const p = more.at(-1);
    more.push({ t: p.t + HOUR, o: p.c, h: p.c + 0.5, l: p.c - 1, c: p.c - 0.5, v: 10 });
  }
  const lv = supportResistance(more).find((l) => l.price > 140);
  assert.ok(lv, 'spike becomes a level once 3 bars have closed after it');
  assert.equal(lv.kind, 'resistance');
  assert.equal(lv.confirmedAt, more.length - 1);
});

test('supportResistance has no look-ahead: prefix results do not depend on later bars', () => {
  const c = rangeBound(305);
  const full = swingPivots(c);
  for (const k of [10, 57, 120, 199, 250, 304]) {
    const prefix = c.slice(0, k + 1);
    assert.deepEqual(swingPivots(prefix), full.filter((p) => p.confirmedAt <= k), `pivots at ${k}`);
    const levels = supportResistance(prefix);
    assert.ok(levels.every((l) => l.confirmedAt <= k && l.lastIndex <= k - 3));
    // Rewriting every bar after k cannot change what was known at k.
    const altered = [...prefix, ...c.slice(k + 1).map((b) => ({ ...b, h: b.h * 3, l: b.l / 3 }))];
    assert.deepEqual(supportResistance(altered.slice(0, k + 1)), levels);
  }
});

// ---------------------------------------------------------------- correlation

const fromCloses = (closes, t0 = 0) => closes.map((c, i) => ({ t: t0 + i * HOUR, o: c, h: c, l: c, c, v: 1 }));
const walkCloses = (n, seed) => walk(n, seed).map((k) => k.c);

test('correlationMatrix: self = 1, negation = -1, unrelated ~ 0', () => {
  const a = walkCloses(2000, 1);
  const neg = a.map((c) => 10000 / c); // log returns exactly negated
  const other = walkCloses(2000, 999);
  const { symbols, matrix, overlap } = correlationMatrix({ A: fromCloses(a), N: fromCloses(neg), U: fromCloses(other), A2: fromCloses(a) });
  assert.deepEqual(symbols, ['A', 'N', 'U', 'A2']);
  for (let i = 0; i < 4; i++) assert.equal(matrix[i][i], 1);
  near(matrix[0][3], 1, 1e-12);
  near(matrix[0][1], -1, 1e-12);
  assert.ok(Math.abs(matrix[0][2]) < 0.1, `unrelated r = ${matrix[0][2]}`);
  assert.equal(overlap[0][1], 1999);
  for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) assert.equal(matrix[i][j], matrix[j][i]);
});

test('correlationMatrix aligns on timestamps (inner join)', () => {
  const a = walkCloses(100, 2);
  // B covers t = 50..149 with the same closes as A on the shared hours.
  const b = [...a.slice(50), ...walkCloses(50, 3)];
  const { matrix, overlap } = correlationMatrix({ A: fromCloses(a), B: fromCloses(b, 50 * HOUR) });
  assert.equal(overlap[0][1], 49);
  near(matrix[0][1], 1, 1e-12);
  // Remove every third bar from B: returns span the same gaps on both legs.
  const holes = fromCloses(a).filter((_, i) => i % 3 !== 0);
  const r = correlationMatrix({ A: fromCloses(a), H: holes });
  assert.equal(r.overlap[0][1], holes.length - 1);
  near(r.matrix[0][1], 1, 1e-12);
  // Half-hour offset: nothing in common.
  const off = correlationMatrix({ A: fromCloses(a), B: fromCloses(a, HOUR / 2) });
  assert.equal(off.overlap[0][1], 0);
  assert.equal(off.matrix[0][1], null);
});

test('correlationMatrix: minOverlap, zero variance, simple returns, Map input', () => {
  const a = walkCloses(60, 4);
  const short = correlationMatrix({ A: fromCloses(a), B: fromCloses(a.slice(0, 21)) });
  assert.equal(short.overlap[0][1], 20);
  assert.equal(short.matrix[0][1], null);
  assert.equal(correlationMatrix({ A: fromCloses(a), B: fromCloses(a.slice(0, 21)) }, { minOverlap: 10 }).matrix[0][1], 1);

  const flat = fromCloses(new Array(60).fill(42));
  const z = correlationMatrix({ A: fromCloses(a), F: flat });
  assert.equal(z.matrix[0][1], null);
  assert.equal(z.matrix[1][1], null);
  assert.equal(z.matrix[0][0], 1);

  const simple = correlationMatrix(new Map([['A', fromCloses(a)], ['B', fromCloses(a.map((c) => c * 2))]]), { returns: 'simple' });
  assert.deepEqual(simple.symbols, ['A', 'B']);
  near(simple.matrix[0][1], 1, 1e-12);

  assert.deepEqual(correlationMatrix({}), { symbols: [], matrix: [], overlap: [] });
});

// -------------------------------------------------------------------- breadth

test('marketBreadth counts, percentages and averages', () => {
  const b = marketBreadth([
    { symbol: 'A', changePct: 2, aboveSma200: true },
    { symbol: 'B', changePct: -1, aboveSma200: false },
    { symbol: 'C', changePct: 0, aboveSma200: true },
    { symbol: 'D', changePct: 5, aboveSma200: null },
    { symbol: 'E', changePct: -3 },
    { symbol: 'F', changePct: NaN, aboveSma200: true },
  ]);
  assert.equal(b.advancers, 2);
  assert.equal(b.decliners, 2);
  assert.equal(b.unchanged, 1);
  assert.equal(b.total, 5);
  near(b.pctAbove200, 75); // 3 of the 4 rows that report it
  near(b.avgChangePct, 0.6);
  assert.equal(b.medianChangePct, 0);
  const even = marketBreadth([{ changePct: 1 }, { changePct: 3 }]);
  assert.equal(even.medianChangePct, 2);
  assert.equal(even.pctAbove200, null);
  assert.deepEqual(marketBreadth([]), { advancers: 0, decliners: 0, unchanged: 0, total: 0, pctAbove200: null, avgChangePct: null, medianChangePct: null });
});
