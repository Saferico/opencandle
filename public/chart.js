// Canvas chart engine: candles, volume, indicator overlays and panes, drawing
// tools, crosshair and axes. No charting library, no CDN, no build step.

const DARK_THEME = {
  bg: '#0b0e11',
  grid: '#1a2130',
  gridStrong: '#26303f',
  text: '#8b97a8',
  up: '#26a69a',
  down: '#ef5350',
  crosshair: '#5b6a7d',
  selected: '#f0b90b',
  measureUp: 'rgba(38,166,154,0.16)',
  measureDown: 'rgba(239,83,80,0.16)',
  plate: 'rgba(9, 12, 18, 0.55)',
  legendText: '#e6edf5',
};

const LIGHT_THEME = {
  bg: '#ffffff',
  grid: '#e8ecf2',
  gridStrong: '#d3dae4',
  text: '#5b6472',
  up: '#0e9f6e',
  down: '#e02424',
  crosshair: '#9aa4b2',
  selected: '#b45309',
  measureUp: 'rgba(14,159,110,0.14)',
  measureDown: 'rgba(224,36,36,0.14)',
  plate: 'rgba(255, 255, 255, 0.72)',
  legendText: '#1f2733',
};

const THEME = { ...DARK_THEME };

export function setChartTheme(mode) {
  Object.assign(THEME, mode === 'light' ? LIGHT_THEME : DARK_THEME);
}

import { volumeProfile } from './indicators.js';

const FIB_LEVELS = [0, 0.236, 0.382, 0.5, 0.618, 0.786, 1];

/**
 * Levels of a risk/reward (position) drawing: p1 is the entry, p2 the target and
 * the right edge, `stop` an absolute price (defaults to a 1:1 mirror of the target).
 * A target above the entry is a long, below it a short.
 */
export function positionLevels(d) {
  const entry = d.p1.price;
  const target = (d.p2 || d.p1).price;
  const stop = Number.isFinite(d.stop) ? d.stop : entry - (target - entry);
  const long = target >= entry;
  const reward = Math.abs(target - entry);
  const risk = Math.abs(entry - stop);
  return {
    entry,
    target,
    stop,
    long,
    rr: risk > 0 ? reward / risk : null,
    targetPct: entry ? ((target - entry) / entry) * 100 : 0,
    stopPct: entry ? ((stop - entry) / entry) * 100 : 0,
  };
}

/**
 * Prices a drawing sits at for time `t`, for drawing alerts: one level for a
 * horizontal line, the line through both points for a trendline or ray
 * (extended), both lines of a channel, and top and bottom of a rectangle.
 */
export function drawingLevelsAt(d, t) {
  if (!d) return [];
  if (d.type === 'hlevel') return Number.isFinite(d.price) ? [d.price] : [];
  if (d.type === 'pitchfork') return pitchforkLevelsAt(d, t);
  if (!d.p1 || !d.p2) return [];
  if (d.type === 'rect') return [Math.max(d.p1.price, d.p2.price), Math.min(d.p1.price, d.p2.price)];
  if (d.type !== 'trend' && d.type !== 'ray' && d.type !== 'channel') return [];
  const dt = d.p2.t - d.p1.t;
  if (!dt) return [];
  if (d.type === 'ray' && t < Math.min(d.p1.t, d.p2.t)) return [];
  const base = d.p1.price + ((d.p2.price - d.p1.price) * (t - d.p1.t)) / dt;
  return d.type === 'channel' ? [base, base + channelOffset(d)] : [base];
}

/** Price offset of a parallel channel's second line from its base line p1-p2. */
export function channelOffset(d) {
  if (Number.isFinite(d.offset)) return d.offset;
  const span = Math.abs((d.p2 || d.p1).price - d.p1.price);
  return span ? span * 0.5 : Math.abs(d.p1.price) * 0.02 || 1;
}

/**
 * Andrews' pitchfork at time `t`: the median line runs from the pivot p1
 * through the midpoint of p2 and p3, and the two tines run parallel to it
 * through p2 and p3. Returns [upper tine, median, lower tine] prices, or []
 * before the pivot or while the third point is missing.
 */
export const PITCHFORK_VARIANTS = ['andrews', 'schiff', 'modified'];

/**
 * Where the median line starts. Andrews: the first point. Schiff: halfway in
 * price between the first two points, at the first point's time. Modified
 * Schiff: halfway between them in both price and time.
 */
export function pitchforkPivot(d) {
  if (!d || !d.p1) return null;
  if (!d.p2 || d.variant === 'andrews' || !d.variant) return d.p1;
  const price = (d.p1.price + d.p2.price) / 2;
  if (d.variant === 'schiff') return { t: d.p1.t, price };
  if (d.variant === 'modified') return { t: (d.p1.t + d.p2.t) / 2, price };
  return d.p1;
}

export function pitchforkLevelsAt(d, t) {
  if (!d || !d.p1 || !d.p2 || !d.p3) return [];
  const pivot = pitchforkPivot(d);
  const midT = (d.p2.t + d.p3.t) / 2;
  const midP = (d.p2.price + d.p3.price) / 2;
  const dt = midT - pivot.t;
  if (!dt || t < pivot.t) return [];
  const slope = (midP - pivot.price) / dt;
  const median = pivot.price + slope * (t - pivot.t);
  const a = d.p2.price + slope * (t - d.p2.t);
  const b = d.p3.price + slope * (t - d.p3.t);
  return [Math.max(a, b), median, Math.min(a, b)];
}

const BAR_MS = { '1m': 6e4, '5m': 3e5, '15m': 9e5, '30m': 18e5, '1h': 36e5, '4h': 144e5, '1d': 864e5, '1w': 6048e5 };

/**
 * Time left until the bar that opened at `barStart` closes, as "mm:ss",
 * "h:mm:ss" or "Nd hh:mm". Null for an unknown interval or a bar already over.
 */
export function barCountdown(barStart, interval, now = Date.now()) {
  const ms = BAR_MS[interval];
  if (!ms || !Number.isFinite(barStart) || !Number.isFinite(now)) return null;
  const left = barStart + ms - now;
  if (!(left > 0) || left > ms) return null;
  const s = Math.ceil(left / 1000);
  const two = (v) => String(v).padStart(2, '0');
  const d = Math.floor(s / 86400);
  const h = Math.floor((s % 86400) / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  if (d > 0) return `${d}d ${two(h)}:${two(m)}`;
  if (h > 0) return `${h}:${two(m)}:${two(sec)}`;
  return `${two(m)}:${two(sec)}`;
}

/** Ratios of a trend-based Fibonacci extension, measured from the third point. */
export const FIB_EXTENSION_RATIOS = [0, 0.618, 1, 1.272, 1.618, 2, 2.618];

/**
 * Trend-based Fibonacci extension: the move p1 to p2, projected from the
 * retracement point p3. Returns [{ ratio, price }] from the 0 level out.
 */
export function fibExtensionLevels(d) {
  if (!d || !d.p1 || !d.p2) return [];
  const base = (d.p3 || d.p2).price;
  const move = d.p2.price - d.p1.price;
  return FIB_EXTENSION_RATIOS.map((ratio) => ({ ratio, price: base + move * ratio }));
}

/**
 * The view (`offset` bars from the right edge, `count` bars wide) that shows
 * the bars between times `from` and `to`, so panes on different symbols or
 * timeframes can follow each other. Null when the window misses the data.
 */
export function windowForTimes(candles, from, to, minBars = 25) {
  const n = Array.isArray(candles) ? candles.length : 0;
  if (!n || !Number.isFinite(from) || !Number.isFinite(to) || to < from) return null;
  if (to < candles[0].t || from > candles[n - 1].t) return null;
  let lo = 0;
  let hi = n - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (candles[mid].t <= to) lo = mid;
    else hi = mid - 1;
  }
  const endIdx = lo;
  lo = 0;
  hi = n - 1;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (candles[mid].t >= from) hi = mid;
    else lo = mid + 1;
  }
  const startIdx = Math.min(lo, endIdx);
  const count = Math.max(Math.min(minBars, n), endIdx - startIdx + 1);
  const offset = Math.max(0, Math.min(n - (endIdx + 1), Math.max(0, n - minBars)));
  return { offset, count };
}

const AXIS_RIGHT = 68;
const AXIS_BOTTOM = 22;
const PAD_LEFT = 6;
const PAD_TOP = 8;

const clamp = (v, min, max) => Math.min(max, Math.max(min, v));

export class Chart {
  constructor(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.candles = [];
    this.indicators = [];
    this.drawings = [];
    this.alerts = [];
    this.position = null;
    this.trades = [];
    this.chartType = 'candles';
    this.pending = null;
    this.selectedId = null;
    this.crosshair = null;
    this.count = 180;
    this.offset = 0;
    this.replayIndex = null;
    this.security = null;
    this.compares = [];
    this.showSessions = false;
    this.notice = null;
    this.timeZone = null;
    this.symbolLabel = '';
    this.intervalLabel = '';
    this.linkedTime = null;
    this.resize();
  }

  /** First and last visible bar times, for linking panes. */
  timeWindow() {
    const { start, end } = this.visible();
    if (end <= start || !this.candles[start]) return null;
    return { from: this.candles[start].t, to: this.candles[end - 1].t };
  }

  /** Show the bars between two times. False when that window has no bars here. */
  applyTimeWindow(from, to) {
    if (this.replayIndex != null) return false;
    const view = windowForTimes(this.candles, from, to);
    if (!view) return false;
    this.offset = view.offset;
    this.count = view.count;
    return true;
  }

  resize() {
    const dpr = window.devicePixelRatio || 1;
    const rect = this.canvas.getBoundingClientRect();
    this.width = Math.max(320, Math.floor(rect.width));
    this.height = Math.max(220, Math.floor(rect.height));
    this.canvas.width = Math.floor(this.width * dpr);
    this.canvas.height = Math.floor(this.height * dpr);
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }

  setData(candles) {
    this.candles = Array.isArray(candles) ? candles : [];
    this.offset = 0;
    this.count = Math.min(Math.max(80, this.count), Math.max(30, this.candles.length));
  }

  upsertCandle(candle) {
    if (!candle) return false;
    const n = this.candles.length;
    if (!n) {
      this.candles.push(candle);
      return true;
    }
    const last = this.candles[n - 1];
    if (candle.t === last.t) {
      this.candles[n - 1] = candle;
      return true;
    }
    if (candle.t > last.t) {
      this.candles.push(candle);
      return true;
    }
    return false;
  }

  setIndicators(list) {
    this.indicators = list;
  }

  setDrawings(list) {
    this.drawings = list;
  }

  setAlerts(list) {
    this.alerts = Array.isArray(list) ? list : [];
  }

  /** Candlestick patterns to mark: [{ index, name, bias }]. */
  setPatterns(list) {
    this.patterns = Array.isArray(list) ? list : [];
  }

  /** Automatic support and resistance levels: [{ price, kind, touches }]. */
  setLevels(list) {
    this.levels = Array.isArray(list) ? list : [];
  }

  /** Backtest result to mark on the chart: entries, exits and the line between them. */
  setBacktest(result) {
    this.backtest = result && Array.isArray(result.trades) ? result : null;
  }

  setPosition(pos) {
    this.position = pos;
  }

  setTrades(list) {
    this.trades = Array.isArray(list) ? list : [];
  }

  setChartType(type) {
    this.chartType = type || 'candles';
    this.seriesCache = null;
  }

  // What actually gets drawn. Heikin Ashi, Renko and Point & Figure reshape the
  // candles into a same-length series so time, drawings, alerts and the
  // crosshair all keep pointing at the same bar.
  series() {
    const key = `${this.chartType}|${this.candles.length}|${this.candles[this.candles.length - 1]?.t ?? ''}|${this.candles[this.candles.length - 1]?.c ?? ''}`;
    if (this.seriesCache && this.seriesCache.key === key) return this.seriesCache.value;
    const value = buildSeries(this.chartType, this.candles);
    this.seriesCache = { key, value };
    return value;
  }

  setReplay(index) {
    this.replayIndex = index;
    if (index != null) this.offset = 0;
  }

  setLabel(symbol, interval) {
    this.symbolLabel = symbol;
    this.intervalLabel = interval;
  }

  visibleEnd() {
    if (this.replayIndex != null) return clamp(this.replayIndex + 1, 0, this.candles.length);
    return clamp(this.candles.length - this.offset, 0, this.candles.length);
  }

  visible() {
    const end = this.visibleEnd();
    const count = Math.min(this.count, Math.max(1, end));
    const start = Math.max(0, end - count);
    return { start, end, bars: this.candles.slice(start, end) };
  }

  lastVisible() {
    const end = this.visibleEnd();
    return end > 0 ? this.candles[end - 1] : null;
  }

  layout() {
    const plotX0 = PAD_LEFT;
    const plotX1 = this.width - AXIS_RIGHT;
    const plotY0 = PAD_TOP;
    const plotY1 = this.height - AXIS_BOTTOM;
    const subPanes = this.indicators.filter((ind) => ind.kind === 'pane');
    const totalH = Math.max(120, plotY1 - plotY0);
    const volH = clamp(totalH * 0.13, 34, 70);
    const subH = subPanes.length ? clamp((totalH - volH - 150) / subPanes.length, 54, 104) : 0;
    const priceH = Math.max(100, totalH - volH - subH * subPanes.length);
    const panes = [];
    let top = plotY0;
    panes.push({ kind: 'price', top, bottom: top + priceH });
    top += priceH;
    panes.push({ kind: 'volume', top, bottom: top + volH });
    top += volH;
    for (const ind of subPanes) {
      panes.push({ kind: 'pane', id: ind.id, top, bottom: top + subH });
      top += subH;
    }
    const { start, end } = this.visible();
    const barW = (plotX1 - plotX0) / Math.max(1, end - start);
    return { plotX0, plotX1, plotY0, plotY1, panes, start, end, barW };
  }

  xForIndex(index, L = this.layout()) {
    return L.plotX0 + (index - L.start + 0.5) * L.barW;
  }

  indexForX(x, L = this.layout()) {
    return L.start + (x - L.plotX0) / L.barW - 0.5;
  }

  // With a comparison symbol on, every series is plotted as percent change from
  // the first bar in view, the way TradingView does it: the axis becomes a
  // percent axis instead of a price axis with a line floating on it.
  percentMode() {
    return Boolean(this.compares && this.compares.length && this.candles.length);
  }

  /** Log price axis: on when asked for, never in percent (compare) mode. */
  logMode() {
    return Boolean(this.logScale) && !this.percentMode();
  }

  percentBase(L = this.layout()) {
    const bar = this.candles[L.start];
    return bar && bar.c ? bar.c : null;
  }

  /** Price -> what the axis actually plots (percent in compare mode). */
  toDisplay(price, L = this.layout()) {
    const base = this.percentMode() ? this.percentBase(L) : null;
    return base ? ((price - base) / base) * 100 : price;
  }

  /** What the axis plots -> price. */
  fromDisplay(value, L = this.layout()) {
    const base = this.percentMode() ? this.percentBase(L) : null;
    return base ? base * (1 + value / 100) : value;
  }

  priceRange(L = this.layout()) {
    const drawn = this.series();
    const base = this.percentMode() ? this.percentBase(L) : null;
    const asDisplay = (price) => (base ? ((price - base) / base) * 100 : price);
    let min = Infinity;
    let max = -Infinity;
    for (let i = L.start; i < L.end; i++) {
      const b = drawn[i];
      if (!b) continue;
      const low = asDisplay(b.l);
      const high = asDisplay(b.h);
      if (low < min) min = low;
      if (high > max) max = high;
    }
    if (!Number.isFinite(min)) {
      for (const b of this.candles.slice(L.start, L.end)) {
        if (b.l < min) min = b.l;
        if (b.h > max) max = b.h;
      }
    }
    for (const ind of this.indicators) {
      if (ind.kind !== 'overlay') continue;
      for (const line of ind.lines) {
        for (let i = L.start; i < L.end; i++) {
          const v = line.values[i];
          if (v == null) continue;
          const value = asDisplay(v);
          if (value < min) min = value;
          if (value > max) max = value;
        }
      }
    }
    if (base) {
      for (const compare of this.compares) {
        const anchor = compare.byTime.get(this.candles[L.start].t) ?? [...compare.byTime.values()][0];
        if (!anchor) continue;
        for (let i = L.start; i < L.end; i++) {
          const bar = this.candles[i];
          const other = bar ? compare.byTime.get(bar.t) : null;
          if (other == null) continue;
          const pct = ((other - anchor) / anchor) * 100;
          if (pct < min) min = pct;
          if (pct > max) max = pct;
        }
      }
    }
    if (!Number.isFinite(min) || !Number.isFinite(max)) return { min: 0, max: 1 };
    if (min === max) {
      // A flat series: pad by 1% of the price so a 1e-8 token is not squashed into a ±1 range.
      const p = Math.abs(min) * 0.01 || 1;
      min -= p;
      max += p;
    }
    if (this.logMode() && min > 0) {
      // Pad by a ratio, not a difference, so the bottom never reaches zero.
      const f = Math.pow(max / min, 0.06) || 1.01;
      return { min: min / f, max: max * f, log: true };
    }
    const pad = (max - min) * 0.06;
    return { min: min - pad, max: max + pad };
  }

  /** Ticks for the price axis: evenly spaced in log space on a log axis. */
  axisTicks(range, target) {
    return range.log ? logTicks(range.min, range.max, target) : niceTicks(range.min, range.max, target);
  }

  /** y for a value already in axis units (percent in compare mode). */
  yForDisplay(value, L = this.layout(), range = this.priceRange(L)) {
    const pane = L.panes[0];
    const h = pane.bottom - pane.top;
    if (range.log) {
      if (!(value > 0)) return pane.bottom + h;
      return pane.bottom - ((Math.log(value) - Math.log(range.min)) / (Math.log(range.max) - Math.log(range.min))) * h;
    }
    return pane.bottom - ((value - range.min) / (range.max - range.min)) * h;
  }

  yForPrice(price, L = this.layout(), range = this.priceRange(L)) {
    return this.yForDisplay(this.toDisplay(price, L), L, range);
  }

  priceForY(y, L = this.layout(), range = this.priceRange(L)) {
    const pane = L.panes[0];
    const h = pane.bottom - pane.top;
    if (range.log) {
      const lmin = Math.log(range.min);
      return Math.exp(lmin + ((pane.bottom - y) / h) * (Math.log(range.max) - lmin));
    }
    return this.fromDisplay(range.min + ((pane.bottom - y) / h) * (range.max - range.min), L);
  }

  pointFor(event) {
    const rect = this.canvas.getBoundingClientRect();
    const L = this.layout();
    const x = event.clientX - rect.left;
    const y = event.clientY - rect.top;
    const range = this.priceRange(L);
    return { x, y, index: this.indexForX(x, L), price: this.priceForY(y, L, range), layout: L, range };
  }

  zoomAt(x, factor) {
    const L = this.layout();
    const anchor = this.indexForX(x, L);
    const next = clamp(Math.round(this.count * factor), 25, Math.max(25, this.candles.length));
    if (next === this.count) return;
    const frac = (anchor - L.start) / Math.max(1, L.end - L.start);
    this.count = next;
    if (this.replayIndex == null) {
      const end = anchor + (1 - frac) * next;
      this.offset = clamp(Math.round(this.candles.length - end), 0, Math.max(0, this.candles.length - 25));
    }
  }

  panBy(bars) {
    if (this.replayIndex != null) return;
    this.offset = clamp(this.offset + bars, 0, Math.max(0, this.candles.length - 25));
  }

  indexOfTime(t) {
    if (!this.candles.length) return 0;
    if (t == null) return this.candles.length - 1;
    let lo = 0;
    let hi = this.candles.length - 1;
    while (lo <= hi) {
      const mid = (lo + hi) >> 1;
      const v = this.candles[mid].t;
      if (v === t) return mid;
      if (v < t) lo = mid + 1;
      else hi = mid - 1;
    }
    return clamp(lo, 0, this.candles.length - 1);
  }

  /** Nearest drawing within a few pixels of the pointer, endpoints first. */
  hitTest(x, y) {
    const L = this.layout();
    const range = this.priceRange(L);
    const near = 8;
    const pt = (p) => ({ x: this.xForIndex(this.indexOfTime(p.t), L), y: this.yForPrice(p.price, L, range) });
    for (const d of [...this.drawings].reverse()) {
      if (d.type === 'hlevel') {
        if (Math.abs(y - this.yForPrice(d.price, L, range)) <= near) return { drawing: d, handle: null };
        continue;
      }
      if (d.type === 'vline') {
        const x1 = this.xForIndex(this.indexOfTime(d.p1.t), L);
        if (Math.abs(x - x1) <= near) return { drawing: d, handle: null };
        continue;
      }
      if (d.type === 'brush') {
        if (!Array.isArray(d.points) || d.points.length < 2) continue;
        const pts = d.points.map(pt);
        for (let i = 1; i < pts.length; i++) {
          if (distanceToSegment(x, y, pts[i - 1], pts[i]) <= near) return { drawing: d, handle: null };
        }
        continue;
      }
      const p1 = pt(d.p1);
      const p2 = pt(d.p2 || d.p1);
      if (d.type === 'text') {
        if (Math.abs(x - p1.x) <= 60 && Math.abs(y - p1.y) <= 14) return { drawing: d, handle: null };
        continue;
      }
      if (d.type === 'position') {
        const lv = positionLevels(d);
        const left = Math.min(p1.x, p2.x);
        const w = Math.max(24, Math.abs(p2.x - p1.x));
        const yS = this.yForPrice(lv.stop, L, range);
        const yT = this.yForPrice(lv.target, L, range);
        if (Math.hypot(left + w / 2 - x, yS - y) <= near) return { drawing: d, handle: 2 };
        if (Math.hypot(p1.x - x, p1.y - y) <= near) return { drawing: d, handle: 0 };
        if (Math.hypot(p2.x - x, yT - y) <= near) return { drawing: d, handle: 1 };
        const top = Math.min(yS, yT, p1.y);
        const bottom = Math.max(yS, yT, p1.y);
        if (x >= left - near && x <= left + w + near && y >= top - near && y <= bottom + near) return { drawing: d, handle: null };
        continue;
      }
      if (d.type === 'pitchfork' || d.type === 'fibext') {
        const p3 = d.p3 ? pt(d.p3) : null;
        if (p3 && Math.hypot(p3.x - x, p3.y - y) <= near) return { drawing: d, handle: 2 };
        if (Math.hypot(p1.x - x, p1.y - y) <= near) return { drawing: d, handle: 0 };
        if (Math.hypot(p2.x - x, p2.y - y) <= near) return { drawing: d, handle: 1 };
        if (distanceToSegment(x, y, p1, p2) <= near || (p3 && distanceToSegment(x, y, p2, p3) <= near)) return { drawing: d, handle: null };
        if (p3 && d.type === 'pitchfork') {
          const mid = { x: (p2.x + p3.x) / 2, y: (p2.y + p3.y) / 2 };
          if (distanceToSegment(x, y, p1, mid) <= near) return { drawing: d, handle: null };
        }
        if (p3 && d.type === 'fibext') {
          for (const lv of fibExtensionLevels(d)) {
            const ly = this.yForPrice(lv.price, L, range);
            if (Math.abs(ly - y) <= near / 2 && x >= Math.min(p2.x, p3.x)) return { drawing: d, handle: null };
          }
        }
        continue;
      }
      if (d.type === 'channel') {
        const off = channelOffset(d);
        const q1 = { x: p1.x, y: this.yForPrice(d.p1.price + off, L, range) };
        const q2 = { x: p2.x, y: this.yForPrice(d.p2.price + off, L, range) };
        if (Math.hypot((q1.x + q2.x) / 2 - x, (q1.y + q2.y) / 2 - y) <= near) return { drawing: d, handle: 2 };
        if (Math.hypot(p1.x - x, p1.y - y) <= near) return { drawing: d, handle: 0 };
        if (Math.hypot(p2.x - x, p2.y - y) <= near) return { drawing: d, handle: 1 };
        if (distanceToSegment(x, y, p1, p2) <= near || distanceToSegment(x, y, q1, q2) <= near) return { drawing: d, handle: null };
        continue;
      }
      if (d.type === 'ellipse') {
        const cx = (p1.x + p2.x) / 2;
        const cy = (p1.y + p2.y) / 2;
        const rx = Math.max(1, Math.abs(p2.x - p1.x) / 2);
        const ry = Math.max(1, Math.abs(p2.y - p1.y) / 2);
        // Hit when the pointer is on the outline or inside the ellipse.
        const k = ((x - cx) / rx) ** 2 + ((y - cy) / ry) ** 2;
        const tol = near / Math.min(rx, ry);
        if (k <= (1 + tol) ** 2) return { drawing: d, handle: null };
        continue;
      }

      if (d.type === 'rect' || d.type === 'ellipse') {
        const left = Math.min(p1.x, p2.x);
        const right = Math.max(p1.x, p2.x);
        const top = Math.min(p1.y, p2.y);
        const bottom = Math.max(p1.y, p2.y);
        const onEdge =
          (Math.abs(x - left) <= near || Math.abs(x - right) <= near) && y >= top - near && y <= bottom + near;
        const onTopBottom =
          (Math.abs(y - top) <= near || Math.abs(y - bottom) <= near) && x >= left - near && x <= right + near;
        if (onEdge || onTopBottom) return { drawing: d, handle: null };
        continue;
      }
      if (d.type === 'fib') {
        for (let i = 0; i <= 6; i++) {
          const price = d.p1.price + (d.p2.price - d.p1.price) * (FIB_LEVELS[i] ?? 0);
          if (Math.abs(y - this.yForPrice(price, L, range)) <= near) return { drawing: d, handle: null };
        }
        if (Math.hypot(p1.x - x, p1.y - y) <= near) return { drawing: d, handle: 0 };
        if (Math.hypot(p2.x - x, p2.y - y) <= near) return { drawing: d, handle: 1 };
        continue;
      }
      for (const [i, p] of [p1, p2].entries()) {
        if (Math.hypot(p.x - x, p.y - y) <= near) return { drawing: d, handle: i };
      }
      if (distanceToSegment(x, y, p1, p2) <= near) return { drawing: d, handle: null };
    }
    return null;
  }

  render() {
    const ctx = this.ctx;
    const L = this.layout();
    ctx.clearRect(0, 0, this.width, this.height);
    ctx.fillStyle = THEME.bg;
    ctx.fillRect(0, 0, this.width, this.height);
    // With no candles there is no scale worth drawing: show the notice alone so
    // a stale axis cannot sit next to an error message.
    if (this.notice && !this.candles.length) {
      this.drawNotice(L);
      this.drawSecurityBadge();
      return;
    }
    const range = this.priceRange(L);
    if (this.chartType === 'baseline') {
      const first = this.series().slice(L.start, L.end).find((b) => b);
      this.baseline = first ? this.yForPrice(first.c, L, range) : null;
    }
    this.drawGrid(L, range);
    this.drawSessions(L);
    this.drawVolume(L);
    this.drawCandles(L, range);
    this.drawOverlays(L, range);
    this.drawCompares(L, range);
    this.drawSubPanes(L);
    this.drawLevels(L, range);
    this.drawPatterns(L, range);
    this.drawBacktest(L, range);
    this.drawDrawings(L, range);
    this.drawAlerts(L, range);
    this.drawPosition(L, range);
    this.drawAxes(L, range);
    this.drawCrosshair(L, range);
    this.drawLegend(L);
    this.drawNotice(L);
    this.drawSecurityBadge();
  }

  // When a symbol cannot be loaded, say so on the canvas instead of leaving a
  // blank rectangle with a one-line status message nobody looks at.
  drawNotice(L) {
    if (!this.notice || this.candles.length) return;
    const ctx = this.ctx;
    const pane = L.panes[0];
    const cx = (L.plotX0 + L.plotX1) / 2;
    const cy = (pane.top + pane.bottom) / 2;
    ctx.save();
    ctx.textAlign = 'center';
    ctx.fillStyle = THEME.text;
    ctx.font = '600 14px ui-sans-serif, system-ui, -apple-system, sans-serif';
    ctx.fillText(this.notice.title || 'No data', cx, cy - 6);
    ctx.font = '12px ui-sans-serif, system-ui, -apple-system, sans-serif';
    ctx.fillStyle = THEME.gridStrong;
    ctx.fillText(this.notice.hint || '', cx, cy + 16);
    ctx.restore();
  }

  resetZoom() {
    this.count = Math.min(180, Math.max(30, this.candles.length));
    this.offset = 0;
    this.render();
  }

  setSecurity(report) {
    this.security = report || null;
    this.render();
  }

  // Compare symbols are drawn as percent change from the first bar in view, so
  // a $46,000 chart and a $0.50 chart can share one axis honestly.
  setCompares(list) {
    this.compares = Array.isArray(list) ? list : [];
  }

  drawCompares(L, range) {
    if (!this.compares.length || !this.candles.length) return;
    const ctx = this.ctx;
    const pane = L.panes[0];
    const base = this.candles[L.start];
    if (!base || !base.c) return;
    ctx.save();
    ctx.beginPath();
    ctx.rect(L.plotX0, pane.top, L.plotX1 - L.plotX0, pane.bottom - pane.top);
    ctx.clip();
    for (const compare of this.compares) {
      const anchor = compare.byTime.get(base.t);
      const first = anchor ?? [...compare.byTime.values()][0];
      if (!first) continue;
      const points = [];
      for (let i = L.start; i < L.end; i++) {
        const bar = this.candles[i];
        if (!bar) continue;
        const other = compare.byTime.get(bar.t);
        if (other == null) continue;
        const pct = ((other - first) / first) * 100;
        points.push({ x: this.xForIndex(i, L), y: this.yForDisplay(pct, L, range) });
      }
      if (points.length < 2) continue;
      ctx.beginPath();
      points.forEach((p, i) => (i === 0 ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y)));
      ctx.strokeStyle = compare.color;
      ctx.lineWidth = 1.3;
      ctx.setLineDash([5, 3]);
      ctx.stroke();
      ctx.setLineDash([]);
    }
    ctx.restore();
  }

  // The verdict rides on the chart itself, so you cannot read the candles
  // without seeing what the token checks said.
  drawSecurityBadge() {
    const report = this.security;
    if (!report || !report.verdict) return;
    const ctx = this.ctx;
    const colors = { ok: '#15803d', caution: '#b45309', danger: '#b91c1c', unknown: '#4b5563' };
    const words = { ok: 'security ok', caution: 'security caution', danger: 'security danger', unknown: 'security unknown' };
    const text = (words[report.verdict] || report.verdict).toUpperCase();
    ctx.save();
    ctx.font = '600 10px ui-sans-serif, system-ui, -apple-system, sans-serif';
    const width = Math.ceil(ctx.measureText(text).width) + 14;
    const x = this.width - width - 10;
    const y = 8;
    ctx.fillStyle = colors[report.verdict] || colors.unknown;
    ctx.fillRect(x, y, width, 17);
    ctx.fillStyle = '#ffffff';
    ctx.textBaseline = 'middle';
    ctx.textAlign = 'left';
    ctx.fillText(text, x + 7, y + 9);
    ctx.restore();
  }

  // Market sessions in UTC, the way a forex desk reads them. Crypto trades all
  // day, but the sessions still explain where the volume is.
  drawSessions(L) {
    if (!this.showSessions || !this.candles.length) return;
    const ctx = this.ctx;
    const pane = L.panes[0];
    const sessions = [
      { name: 'Asia', from: 0, to: 9, color: 'rgba(56,189,248,0.07)' },
      { name: 'London', from: 7, to: 16, color: 'rgba(250,204,21,0.07)' },
      { name: 'New York', from: 12, to: 21, color: 'rgba(244,114,182,0.07)' },
    ];
    for (const session of sessions) {
      for (let i = L.start; i < L.end; i++) {
        const bar = this.candles[i];
        if (!bar) continue;
        const hour = new Date(bar.t).getUTCHours();
        if (hour < session.from || hour >= session.to) continue;
        const x = this.xForIndex(i, L) - L.barW / 2;
        ctx.fillStyle = session.color;
        ctx.fillRect(x, pane.top, Math.max(1, L.barW), pane.bottom - pane.top);
      }
    }
    ctx.font = '9px ui-sans-serif, system-ui, sans-serif';
    ctx.fillStyle = 'rgba(139,151,168,0.9)';
    ctx.fillText('sessions: Asia 00-09 UTC, London 07-16, New York 12-21', L.plotX0 + 6, pane.bottom - 6);
  }

  drawGrid(L, range) {
    const ctx = this.ctx;
    const pricePane = L.panes[0];
    ctx.strokeStyle = THEME.grid;
    ctx.lineWidth = 1;
    for (const value of this.axisTicks(range, 6)) {
      const y = Math.round(this.yForDisplay(value, L, range)) + 0.5;
      if (y < pricePane.top || y > pricePane.bottom) continue;
      ctx.beginPath();
      ctx.moveTo(L.plotX0, y);
      ctx.lineTo(L.plotX1, y);
      ctx.stroke();
    }
    const stride = Math.max(1, Math.round((L.end - L.start) / 8));
    for (let i = L.start; i < L.end; i += stride) {
      const x = Math.round(this.xForIndex(i, L)) + 0.5;
      ctx.beginPath();
      ctx.moveTo(x, L.plotY0);
      ctx.lineTo(x, L.panes[L.panes.length - 1].bottom);
      ctx.stroke();
    }
    for (const pane of L.panes.slice(1)) {
      ctx.strokeStyle = THEME.gridStrong;
      ctx.beginPath();
      ctx.moveTo(L.plotX0, Math.round(pane.top) + 0.5);
      ctx.lineTo(L.plotX1, Math.round(pane.top) + 0.5);
      ctx.stroke();
      ctx.strokeStyle = THEME.grid;
    }
  }

  drawVolume(L) {
    const pane = L.panes.find((p) => p.kind === 'volume');
    if (!pane) return;
    const bars = this.candles.slice(L.start, L.end);
    let maxV = 0;
    for (const b of bars) maxV = Math.max(maxV, b.v || 0);
    if (maxV <= 0) return;
    const ctx = this.ctx;
    const h = pane.bottom - pane.top;
    const w = Math.max(1, L.barW * 0.62);
    bars.forEach((b, i) => {
      const x = this.xForIndex(L.start + i, L);
      const bh = ((b.v || 0) / maxV) * (h - 6);
      ctx.fillStyle = b.c >= b.o ? 'rgba(38,166,154,0.45)' : 'rgba(239,83,80,0.45)';
      ctx.fillRect(x - w / 2, pane.bottom - bh, w, bh);
    });
    ctx.fillStyle = THEME.text;
    ctx.font = '10px ui-monospace, SFMono-Regular, Menlo, monospace';
    ctx.fillText('VOL', L.plotX0 + 4, pane.top + 11);
  }

  drawCandles(L, range) {
    const ctx = this.ctx;
    const bars = this.series().slice(L.start, L.end);
    const type = this.chartType;

    if (type === 'line' || type === 'area' || type === 'baseline') {
      const points = [];
      bars.forEach((b, i) => {
        if (b) points.push({ x: this.xForIndex(L.start + i, L), y: this.yForPrice(b.c, L, range) });
      });
      if (!points.length) return;
      const pane = L.panes[0];
      if (type === 'area') {
        ctx.beginPath();
        ctx.moveTo(points[0].x, pane.bottom);
        for (const p of points) ctx.lineTo(p.x, p.y);
        ctx.lineTo(points[points.length - 1].x, pane.bottom);
        ctx.closePath();
        const grad = ctx.createLinearGradient(0, pane.top, 0, pane.bottom);
        grad.addColorStop(0, 'rgba(77,159,255,0.30)');
        grad.addColorStop(1, 'rgba(77,159,255,0.02)');
        ctx.fillStyle = grad;
        ctx.fill();
      }
      if (type === 'baseline') {
        // A baseline splits the fill: above it reads as strength, below as weakness.
        const baseline = this.baseline ?? points[0].y;
        const lineY = (p) => p.y;
        const baselinePrice = this.priceForY(baseline, L, range);
        ctx.save();
        ctx.beginPath();
        ctx.rect(L.plotX0, pane.top, L.plotX1 - L.plotX0, baseline - pane.top);
        ctx.clip();
        this.fillBaseline(points, pane, '#26a69a', 0.16);
        ctx.restore();
        ctx.save();
        ctx.beginPath();
        ctx.rect(L.plotX0, baseline, L.plotX1 - L.plotX0, pane.bottom - baseline);
        ctx.clip();
        this.fillBaseline(points, pane, '#ef5350', 0.16);
        ctx.restore();
        ctx.beginPath();
        ctx.setLineDash([4, 4]);
        ctx.strokeStyle = THEME.gridStrong;
        ctx.moveTo(L.plotX0, baseline);
        ctx.lineTo(L.plotX1, baseline);
        ctx.stroke();
        ctx.setLineDash([]);
        void lineY;
        void baselinePrice;
      }
      ctx.beginPath();
      points.forEach((p, i) => (i === 0 ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y)));
      ctx.strokeStyle = '#4d9fff';
      ctx.lineWidth = 1.8;
      ctx.stroke();
      return;
    }

    if (type === 'bars') {
      // OHLC bars: one vertical line, a tick for the open and one for the close.
      const w = Math.max(2, Math.min(9, L.barW * 0.4));
      bars.forEach((b, i) => {
        if (!b) return;
        const x = Math.round(this.xForIndex(L.start + i, L)) + 0.5;
        const up = b.c >= b.o;
        ctx.strokeStyle = up ? THEME.up : THEME.down;
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(x, this.yForPrice(b.h, L, range));
        ctx.lineTo(x, this.yForPrice(b.l, L, range));
        ctx.moveTo(x - w, this.yForPrice(b.o, L, range));
        ctx.lineTo(x, this.yForPrice(b.o, L, range));
        ctx.moveTo(x, this.yForPrice(b.c, L, range));
        ctx.lineTo(x + w, this.yForPrice(b.c, L, range));
        ctx.stroke();
      });
      return;
    }

    if (type === 'pnf') {
      // Point & Figure: X for a rising column, O for a falling one.
      const box = this.candles && this.candles.length ? brickSizeOf(this.candles) : Math.max(1e-8, (range.max - range.min) / 40);
      const radius = Math.max(2, Math.min(L.barW * 0.45, 7));
      bars.forEach((b, i) => {
        if (!b) return;
        const x = this.xForIndex(L.start + i, L);
        const rising = b.c >= b.o;
        const from = Math.min(b.o, b.c);
        const to = Math.max(b.o, b.c);
        const steps = Math.max(1, Math.round((to - from) / box));
        for (let k = 0; k <= steps; k++) {
          const price = from + k * box;
          const y = this.yForPrice(price, L, range);
          ctx.strokeStyle = rising ? THEME.up : THEME.down;
          ctx.lineWidth = 1.4;
          if (rising) {
            ctx.beginPath();
            ctx.moveTo(x - radius, y - radius);
            ctx.lineTo(x + radius, y + radius);
            ctx.moveTo(x + radius, y - radius);
            ctx.lineTo(x - radius, y + radius);
            ctx.stroke();
          } else {
            ctx.beginPath();
            ctx.arc(x, y, radius, 0, Math.PI * 2);
            ctx.stroke();
          }
        }
      });
      return;
    }

    const renko = type === 'renko';
    // Bricks only land on the bars where a box completed, so they are drawn
    // wider than a candle to keep the classic stepped wall.
    const w = renko ? Math.max(3, Math.min(26, L.barW * 1.7)) : Math.max(1, Math.min(18, L.barW * 0.68));
    bars.forEach((b, i) => {
      if (!b) return;
      const x = this.xForIndex(L.start + i, L);
      const up = b.c >= b.o;
      ctx.strokeStyle = up ? THEME.up : THEME.down;
      ctx.fillStyle = up ? THEME.up : THEME.down;
      const yO = this.yForPrice(b.o, L, range);
      const yC = this.yForPrice(b.c, L, range);
      const yH = this.yForPrice(b.h, L, range);
      const yL = this.yForPrice(b.l, L, range);
      if (renko) {
        // A brick has no wick: it is the move, drawn as a box.
        const height = Math.abs(yC - yO);
        ctx.fillRect(x - w / 2, Math.min(yO, yC), w, Math.max(1, height));
        ctx.strokeStyle = THEME.bg;
        ctx.lineWidth = 1;
        ctx.strokeRect(x - w / 2, Math.min(yO, yC), w, Math.max(1, height));
        return;
      }
      ctx.beginPath();
      ctx.moveTo(Math.round(x) + 0.5, yH);
      ctx.lineTo(Math.round(x) + 0.5, yL);
      ctx.lineWidth = Math.min(2, Math.max(1, w / 4));
      ctx.stroke();
      ctx.fillRect(x - w / 2, Math.min(yO, yC), w, Math.max(1, Math.abs(yC - yO)));
    });
  }

  fillBaseline(points, pane, color, alpha) {
    const ctx = this.ctx;
    ctx.beginPath();
    ctx.moveTo(points[0].x, pane.top);
    for (const p of points) ctx.lineTo(p.x, p.y);
    ctx.lineTo(points[points.length - 1].x, pane.top);
    ctx.closePath();
    ctx.fillStyle = color;
    ctx.globalAlpha = alpha;
    ctx.fill();
    ctx.globalAlpha = 1;
  }

  drawOverlays(L, range) {
    const ctx = this.ctx;
    const pane = L.panes[0];
    ctx.save();
    ctx.beginPath();
    ctx.rect(L.plotX0, pane.top, L.plotX1 - L.plotX0, pane.bottom - pane.top);
    ctx.clip();
    for (const ind of this.indicators) {
      if (ind.kind !== 'overlay') continue;
      if (ind.band) {
        ctx.beginPath();
        let started = false;
        for (let i = L.start; i < L.end; i++) {
          const v = ind.band.upper[i];
          if (v == null) continue;
          const x = this.xForIndex(i, L);
          const y = this.yForPrice(v, L, range);
          if (!started) {
            ctx.moveTo(x, y);
            started = true;
          } else ctx.lineTo(x, y);
        }
        for (let i = L.end - 1; i >= L.start; i--) {
          const v = ind.band.lower[i];
          if (v == null) continue;
          ctx.lineTo(this.xForIndex(i, L), this.yForPrice(v, L, range));
        }
        if (started) {
          ctx.closePath();
          ctx.fillStyle = ind.band.color;
          ctx.fill();
        }
      }
      for (const line of ind.lines) {
        if (line.dots) {
          // Parabolic SAR reads as dots, not a line.
          ctx.fillStyle = line.color;
          for (let i = L.start; i < L.end; i++) {
            const v = line.values[i];
            if (v == null) continue;
            ctx.beginPath();
            ctx.arc(this.xForIndex(i, L), this.yForPrice(v, L, range), 1.8, 0, Math.PI * 2);
            ctx.fill();
          }
          continue;
        }
        ctx.beginPath();
        ctx.strokeStyle = line.color;
        ctx.lineWidth = line.width || 1.5;
        ctx.setLineDash(line.dash || []);
        let started = false;
        let lastY = null;
        // A connected line (ZigZag) joins its sparse points across the gaps,
        // including the pivots just outside the view, so the leg into view shows.
        let from = L.start;
        let to = L.end;
        if (line.connect) {
          while (from > 0 && line.values[from] == null) from--;
          while (to < line.values.length && line.values[to - 1] == null) to++;
        }
        for (let i = from; i < Math.min(to, line.values.length); i++) {
          const v = line.values[i];
          if (v == null) {
            if (!line.connect) started = false;
            continue;
          }
          const x = this.xForIndex(i, L);
          const y = this.yForPrice(v, L, range);
          if (!started) {
            ctx.moveTo(x, y);
            started = true;
          } else if (line.step && lastY != null && lastY !== y) {
            // Pivot levels are flat for a whole session: jump, don't slope.
            ctx.lineTo(x, lastY);
            ctx.moveTo(x, y);
          } else ctx.lineTo(x, y);
          lastY = y;
        }
        ctx.stroke();
        ctx.setLineDash([]);
      }
    }
    ctx.restore();
    if (this.showVolumeProfile) this.drawVolumeProfile(L, range);
  }

  /** Volume by price over the bars in view, drawn from the right edge, with POC and value area. */
  drawVolumeProfile(L, range) {
    const visible = this.candles.slice(L.start, Math.min(L.end, this.replayIndex != null ? this.replayIndex + 1 : L.end));
    if (visible.length < 2) return;
    const vp = volumeProfile(visible, 28);
    if (!vp || !vp.rows.length) return;
    const max = Math.max(...vp.rows.map((r) => r.volume));
    if (!(max > 0)) return;
    const ctx = this.ctx;
    const pane = L.panes[0];
    const width = (L.plotX1 - L.plotX0) * 0.22;
    ctx.save();
    ctx.beginPath();
    ctx.rect(L.plotX0, pane.top, L.plotX1 - L.plotX0, pane.bottom - pane.top);
    ctx.clip();
    for (const row of vp.rows) {
      if (!row.volume) continue;
      const yTop = this.yForPrice(row.high, L, range);
      const yBot = this.yForPrice(row.low, L, range);
      const h = Math.max(1, yBot - yTop - 1);
      const inValue = vp.val != null && vp.vah != null && row.low >= vp.val - 1e-12 && row.high <= vp.vah + 1e-12;
      const up = (row.upVolume / max) * width;
      const down = (row.downVolume / max) * width;
      ctx.fillStyle = inValue ? 'rgba(38,166,154,0.32)' : 'rgba(38,166,154,0.16)';
      ctx.fillRect(L.plotX1 - up - down, yTop, up, h);
      ctx.fillStyle = inValue ? 'rgba(239,83,80,0.32)' : 'rgba(239,83,80,0.16)';
      ctx.fillRect(L.plotX1 - down, yTop, down, h);
    }
    if (vp.poc != null) {
      const y = this.yForPrice(vp.poc, L, range);
      ctx.strokeStyle = 'rgba(240,185,11,0.9)';
      ctx.setLineDash([4, 3]);
      ctx.beginPath();
      ctx.moveTo(L.plotX1 - width, y);
      ctx.lineTo(L.plotX1, y);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.fillStyle = 'rgba(240,185,11,0.95)';
      ctx.font = '10px ui-monospace, SFMono-Regular, Menlo, monospace';
      ctx.fillText(`POC ${formatPrice(vp.poc)}`, L.plotX1 - width, y - 3);
    }
    ctx.restore();
  }

  /** Short pattern names above (bearish) or below (bullish) the bar they formed on. */
  drawPatterns(L, range) {
    if (!this.patterns || !this.patterns.length) return;
    const ctx = this.ctx;
    const pane = L.panes[0];
    const short = {
      doji: 'Doji', hammer: 'Ham', hangingMan: 'HM', invertedHammer: 'IH', shootingStar: 'SS',
      bullishEngulfing: 'BuE', bearishEngulfing: 'BeE', piercingLine: 'PL', darkCloudCover: 'DC',
      bullishHarami: 'BuH', bearishHarami: 'BeH', tweezerBottom: 'TB', tweezerTop: 'TT',
      morningStar: 'MS', eveningStar: 'ES', threeWhiteSoldiers: '3WS', threeBlackCrows: '3BC',
    };
    ctx.save();
    ctx.beginPath();
    ctx.rect(L.plotX0, pane.top, L.plotX1 - L.plotX0, pane.bottom - pane.top);
    ctx.clip();
    ctx.font = '9px ui-monospace, SFMono-Regular, Menlo, monospace';
    ctx.textAlign = 'center';
    const limit = this.replayIndex != null ? this.replayIndex : Infinity;
    const stacked = new Map();
    for (const p of this.patterns) {
      if (p.index < L.start || p.index >= L.end || p.index > limit) continue;
      if (p.bias === 'neutral' && L.barW < 6) continue;
      const bar = this.candles[p.index];
      if (!bar) continue;
      const n = stacked.get(p.index) || 0;
      stacked.set(p.index, n + 1);
      const x = this.xForIndex(p.index, L);
      const label = short[p.name] || p.name;
      if (p.bias === 'bear') {
        ctx.fillStyle = 'rgba(239,83,80,0.95)';
        ctx.fillText(label, x, this.yForPrice(bar.h, L, range) - 6 - n * 10);
      } else {
        ctx.fillStyle = p.bias === 'bull' ? 'rgba(38,166,154,0.95)' : 'rgba(139,151,168,0.9)';
        ctx.fillText(label, x, this.yForPrice(bar.l, L, range) + 12 + n * 10);
      }
    }
    ctx.textAlign = 'left';
    ctx.restore();
  }

  /** Support (green) and resistance (red) levels, thicker for more touches. */
  drawLevels(L, range) {
    if (!this.levels || !this.levels.length) return;
    const ctx = this.ctx;
    const pane = L.panes[0];
    ctx.save();
    ctx.beginPath();
    ctx.rect(L.plotX0, pane.top, L.plotX1 - L.plotX0, pane.bottom - pane.top);
    ctx.clip();
    ctx.font = '10px ui-monospace, SFMono-Regular, Menlo, monospace';
    for (const level of this.levels) {
      const y = this.yForPrice(level.price, L, range);
      const support = level.kind === 'support';
      ctx.strokeStyle = support ? 'rgba(38,166,154,0.55)' : 'rgba(239,83,80,0.55)';
      ctx.lineWidth = Math.min(4, 1 + (level.touches || 1) / 3);
      ctx.beginPath();
      ctx.moveTo(L.plotX0, y);
      ctx.lineTo(L.plotX1, y);
      ctx.stroke();
      ctx.fillStyle = support ? 'rgba(38,166,154,0.95)' : 'rgba(239,83,80,0.95)';
      ctx.fillText(`${support ? 'S' : 'R'} ${formatPrice(level.price)} ×${level.touches}`, L.plotX0 + 6, y - 4);
    }
    ctx.lineWidth = 1;
    ctx.restore();
  }

  /** Backtest trades: an arrow at each entry and exit, joined by a dotted line coloured by result. */
  drawBacktest(L, range) {
    if (!this.backtest) return;
    const ctx = this.ctx;
    const pane = L.panes[0];
    ctx.save();
    ctx.beginPath();
    ctx.rect(L.plotX0, pane.top, L.plotX1 - L.plotX0, pane.bottom - pane.top);
    ctx.clip();
    ctx.font = '10px ui-monospace, SFMono-Regular, Menlo, monospace';
    for (const tr of this.backtest.trades) {
      const i1 = tr.entryIndex;
      const i2 = tr.exitIndex ?? this.candles.length - 1;
      if (i2 < L.start || i1 >= L.end) continue;
      const x1 = this.xForIndex(i1, L);
      const y1 = this.yForPrice(tr.entryPrice, L, range);
      const x2 = this.xForIndex(i2, L);
      const y2 = this.yForPrice(tr.exitPrice ?? tr.entryPrice, L, range);
      const win = (tr.pnl || 0) >= 0;
      ctx.strokeStyle = win ? 'rgba(38,166,154,0.8)' : 'rgba(239,83,80,0.8)';
      ctx.setLineDash([2, 3]);
      ctx.beginPath();
      ctx.moveTo(x1, y1);
      ctx.lineTo(x2, y2);
      ctx.stroke();
      ctx.setLineDash([]);
      const long = tr.side === 'long';
      ctx.fillStyle = long ? 'rgba(38,166,154,0.95)' : 'rgba(239,83,80,0.95)';
      ctx.beginPath();
      if (long) {
        ctx.moveTo(x1, y1 + 6);
        ctx.lineTo(x1 - 4, y1 + 13);
        ctx.lineTo(x1 + 4, y1 + 13);
      } else {
        ctx.moveTo(x1, y1 - 6);
        ctx.lineTo(x1 - 4, y1 - 13);
        ctx.lineTo(x1 + 4, y1 - 13);
      }
      ctx.fill();
      if (!tr.open) {
        ctx.fillStyle = '#c9d4e3';
        ctx.beginPath();
        ctx.arc(x2, y2, 2.5, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = win ? 'rgba(38,166,154,0.95)' : 'rgba(239,83,80,0.95)';
        ctx.fillText(`${tr.pnlPct >= 0 ? '+' : ''}${(tr.pnlPct || 0).toFixed(1)}%`, x2 + 4, y2 - 4);
      }
    }
    ctx.restore();
  }

  drawSubPanes(L) {
    const ctx = this.ctx;
    ctx.font = '10px ui-monospace, SFMono-Regular, Menlo, monospace';
    for (const pane of L.panes) {
      if (pane.kind !== 'pane') continue;
      const ind = this.indicators.find((i) => i.kind === 'pane' && i.id === pane.id);
      if (!ind) continue;
      const slice = ind.lines.flatMap((l) => l.values.slice(L.start, L.end)).filter((v) => v != null);
      let min = ind.range ? ind.range[0] : Math.min(...slice);
      let max = ind.range ? ind.range[1] : Math.max(...slice);
      if (!Number.isFinite(min) || !Number.isFinite(max) || min === max) {
        min = (min || 0) - 1;
        max = (max || 0) + 1;
      }
      const pad = (max - min) * 0.08;
      const lo = ind.range ? min : min - pad;
      const hi = ind.range ? max : max + pad;
      const y = (v) => pane.bottom - ((v - lo) / (hi - lo)) * (pane.bottom - pane.top);
      const x = (i) => this.xForIndex(i, L);

      if (ind.guides) {
        ctx.strokeStyle = 'rgba(139,151,168,0.35)';
        ctx.setLineDash([3, 4]);
        for (const g of ind.guides) {
          ctx.beginPath();
          ctx.moveTo(L.plotX0, y(g));
          ctx.lineTo(L.plotX1, y(g));
          ctx.stroke();
        }
        ctx.setLineDash([]);
      }
      if (ind.hist) {
        const zero = y(clamp(0, lo, hi));
        const w = Math.max(1, L.barW * 0.5);
        for (let i = L.start; i < L.end; i++) {
          const v = ind.hist[i];
          if (v == null) continue;
          const yy = y(clamp(v, lo, hi));
          ctx.fillStyle = v >= 0 ? 'rgba(38,166,154,0.55)' : 'rgba(239,83,80,0.55)';
          ctx.fillRect(x(i) - w / 2, Math.min(zero, yy), w, Math.max(1, Math.abs(yy - zero)));
        }
      }
      for (const line of ind.lines) {
        ctx.beginPath();
        ctx.strokeStyle = line.color;
        ctx.lineWidth = line.width || 1.2;
        let started = false;
        for (let i = L.start; i < L.end; i++) {
          const v = line.values[i];
          if (v == null) {
            started = false;
            continue;
          }
          if (!started) {
            ctx.moveTo(x(i), y(v));
            started = true;
          } else ctx.lineTo(x(i), y(v));
        }
        ctx.stroke();
      }
      ctx.fillStyle = THEME.text;
      ctx.fillText(ind.label.toUpperCase(), L.plotX0 + 4, pane.top + 11);
      if (ind.guides) for (const g of ind.guides) ctx.fillText(String(g), L.plotX1 + 6, y(g) + 3);
    }
  }

  drawDrawings(L, range) {
    const ctx = this.ctx;
    const pane = L.panes[0];
    const all = this.pending ? [...this.drawings, this.pending] : this.drawings;
    ctx.font = '10px ui-monospace, SFMono-Regular, Menlo, monospace';

    const point = (p) => ({
      x: this.xForIndex(this.indexOfTime(p.t), L),
      y: this.yForPrice(p.price, L, range),
    });

    ctx.save();
    ctx.beginPath();
    ctx.rect(L.plotX0, pane.top, L.plotX1 - L.plotX0, pane.bottom - pane.top);
    ctx.clip();

    for (const d of all) {
      const isPending = d === this.pending;
      const selected = d.id === this.selectedId;
      const color = selected || isPending ? THEME.selected : d.color || '#c9d4e3';
      ctx.strokeStyle = color;
      ctx.fillStyle = color;
      ctx.lineWidth = selected ? Math.max(2, d.width || 1.3) : d.width || 1.3;
      ctx.setLineDash(d.style === 'dashed' ? [6, 4] : d.style === 'dotted' ? [2, 3] : []);

      if (d.type === 'hlevel') {
        const y = this.yForPrice(d.price, L, range);
        ctx.beginPath();
        ctx.moveTo(L.plotX0, y);
        ctx.lineTo(L.plotX1, y);
        ctx.stroke();
        continue;
      }
      if (d.type === 'vline') {
        const x = this.xForIndex(this.indexOfTime(d.p1.t), L);
        ctx.beginPath();
        ctx.moveTo(x, pane.top);
        ctx.lineTo(x, pane.bottom);
        ctx.stroke();
        continue;
      }
      if (d.type === 'text') {
        const p = point(d.p1);
        ctx.fillStyle = color;
        ctx.font = '12px ui-monospace, SFMono-Regular, Menlo, monospace';
        ctx.fillText(d.text || 'Note', p.x + 6, p.y - 6);
        ctx.beginPath();
        ctx.arc(p.x, p.y, 3, 0, Math.PI * 2);
        ctx.fill();
        ctx.font = '10px ui-monospace, SFMono-Regular, Menlo, monospace';
        continue;
      }
      if (d.type === 'brush') {
        const pts = (d.points || []).map(point);
        if (pts.length > 1) {
          ctx.beginPath();
          ctx.moveTo(pts[0].x, pts[0].y);
          for (const p of pts.slice(1)) ctx.lineTo(p.x, p.y);
          ctx.stroke();
        }
        continue;
      }

      const p1 = point(d.p1);
      const p2 = point(d.p2 || d.p1);

      if (d.type === 'pitchfork' || d.type === 'fibext') {
        const p3 = d.p3 ? point(d.p3) : null;
        ctx.beginPath();
        ctx.moveTo(p1.x, p1.y);
        ctx.lineTo(p2.x, p2.y);
        if (p3) ctx.lineTo(p3.x, p3.y);
        ctx.stroke();
        if (d.type === 'pitchfork' && p3) {
          const m = { x: (p2.x + p3.x) / 2, y: (p2.y + p3.y) / 2 };
          const pivotPt = pitchforkPivot(d);
          const pv = pivotPt === d.p1 ? p1 : { x: pivotPt.t === d.p1.t ? p1.x : (p1.x + p2.x) / 2, y: this.yForPrice(pivotPt.price, L, range) };
          const dx = m.x - pv.x;
          const dy = m.y - pv.y;
          if (Math.abs(dx) > 0.5) {
            const k = (L.plotX1 - pv.x) / dx;
            const end = (from) => ({ x: L.plotX1, y: from.y + dy * ((L.plotX1 - from.x) / dx) });
            ctx.fillStyle = 'rgba(201,212,227,0.06)';
            const e2 = end(p2);
            const e3 = end(p3);
            ctx.beginPath();
            ctx.moveTo(p2.x, p2.y);
            ctx.lineTo(e2.x, e2.y);
            ctx.lineTo(e3.x, e3.y);
            ctx.lineTo(p3.x, p3.y);
            ctx.closePath();
            if (k > 0) ctx.fill();
            ctx.beginPath();
            ctx.moveTo(pv.x, pv.y);
            const em = { x: pv.x + dx * Math.max(k, 1), y: pv.y + dy * Math.max(k, 1) };
            ctx.lineTo(em.x, em.y);
            ctx.moveTo(p2.x, p2.y);
            ctx.lineTo(e2.x, e2.y);
            ctx.moveTo(p3.x, p3.y);
            ctx.lineTo(e3.x, e3.y);
            ctx.stroke();
          }
        }
        if (d.type === 'fibext' && p3) {
          const x0 = Math.min(p2.x, p3.x);
          const x1 = Math.max(L.plotX1 - 4, x0 + 40);
          for (const lv of fibExtensionLevels(d)) {
            const y = this.yForPrice(lv.price, L, range);
            ctx.strokeStyle = lv.ratio === 1 || lv.ratio === 1.618 ? color : 'rgba(201,212,227,0.5)';
            ctx.beginPath();
            ctx.moveTo(x0, y);
            ctx.lineTo(x1, y);
            ctx.stroke();
            ctx.fillStyle = 'rgba(139,151,168,0.9)';
            ctx.fillText(`${(lv.ratio * 100).toFixed(1)}% ${formatPrice(lv.price)}`, x0 + 4, y - 3);
          }
          ctx.strokeStyle = color;
        }
        if (selected || isPending) {
          for (const q of [p1, p2, p3].filter(Boolean)) {
            ctx.setLineDash([]);
            ctx.beginPath();
            ctx.arc(q.x, q.y, 4, 0, Math.PI * 2);
            ctx.fillStyle = '#0b0e11';
            ctx.fill();
            ctx.strokeStyle = THEME.selected;
            ctx.lineWidth = 2;
            ctx.stroke();
          }
        }
        ctx.fillStyle = color;
        continue;
      }

      if (d.type === 'position') {
        const lv = positionLevels(d);
        const left = Math.min(p1.x, p2.x);
        const w = Math.max(24, Math.abs(p2.x - p1.x));
        const yE = p1.y;
        const yT = this.yForPrice(lv.target, L, range);
        const yS = this.yForPrice(lv.stop, L, range);
        ctx.setLineDash([]);
        ctx.fillStyle = 'rgba(38,166,154,0.18)';
        ctx.fillRect(left, Math.min(yE, yT), w, Math.abs(yT - yE));
        ctx.fillStyle = 'rgba(239,83,80,0.18)';
        ctx.fillRect(left, Math.min(yE, yS), w, Math.abs(yS - yE));
        ctx.strokeStyle = color;
        ctx.beginPath();
        ctx.moveTo(left, yE);
        ctx.lineTo(left + w, yE);
        ctx.stroke();
        ctx.fillStyle = 'rgba(38,166,154,0.95)';
        ctx.fillText(`target ${formatPrice(lv.target)} (${lv.targetPct >= 0 ? '+' : ''}${lv.targetPct.toFixed(2)}%)`, left + 4, yT + (lv.long ? 12 : -4));
        ctx.fillStyle = 'rgba(239,83,80,0.95)';
        ctx.fillText(`stop ${formatPrice(lv.stop)} (${lv.stopPct >= 0 ? '+' : ''}${lv.stopPct.toFixed(2)}%)`, left + 4, yS + (lv.long ? -4 : 12));
        ctx.fillStyle = '#c9d4e3';
        ctx.fillText(`${lv.long ? 'long' : 'short'} ${formatPrice(lv.entry)} · R:R ${lv.rr == null ? '-' : lv.rr.toFixed(2)}`, left + 4, yE - 4);
        if (selected) {
          ctx.beginPath();
          ctx.arc(left + w / 2, yS, 4, 0, Math.PI * 2);
          ctx.fillStyle = '#0b0e11';
          ctx.fill();
          ctx.strokeStyle = THEME.selected;
          ctx.lineWidth = 2;
          ctx.stroke();
        }
        ctx.fillStyle = color;
        ctx.strokeStyle = color;
      }

      if (d.type === 'channel') {
        const off = channelOffset(d);
        const q1 = { x: p1.x, y: this.yForPrice(d.p1.price + off, L, range) };
        const q2 = { x: p2.x, y: this.yForPrice((d.p2 || d.p1).price + off, L, range) };
        ctx.fillStyle = 'rgba(201,212,227,0.07)';
        ctx.beginPath();
        ctx.moveTo(p1.x, p1.y);
        ctx.lineTo(p2.x, p2.y);
        ctx.lineTo(q2.x, q2.y);
        ctx.lineTo(q1.x, q1.y);
        ctx.closePath();
        ctx.fill();
        ctx.beginPath();
        ctx.moveTo(q1.x, q1.y);
        ctx.lineTo(q2.x, q2.y);
        ctx.stroke();
        ctx.setLineDash([3, 3]);
        ctx.beginPath();
        ctx.moveTo(p1.x, (p1.y + q1.y) / 2);
        ctx.lineTo(p2.x, (p2.y + q2.y) / 2);
        ctx.stroke();
        ctx.setLineDash(d.style === 'dashed' ? [6, 4] : d.style === 'dotted' ? [2, 3] : []);
        if (selected) {
          ctx.beginPath();
          ctx.arc((q1.x + q2.x) / 2, (q1.y + q2.y) / 2, 4, 0, Math.PI * 2);
          ctx.fillStyle = '#0b0e11';
          ctx.fill();
          ctx.strokeStyle = THEME.selected;
          ctx.lineWidth = 2;
          ctx.stroke();
          ctx.strokeStyle = color;
        }
        ctx.fillStyle = color;
      }

      if (d.type === 'measure') {
        const up = d.p2.price >= d.p1.price;
        ctx.fillStyle = up ? THEME.measureUp : THEME.measureDown;
        ctx.fillRect(Math.min(p1.x, p2.x), Math.min(p1.y, p2.y), Math.abs(p2.x - p1.x), Math.abs(p2.y - p1.y));
        ctx.strokeStyle = color;
        ctx.setLineDash([4, 3]);
        ctx.beginPath();
        ctx.moveTo(p1.x, p1.y);
        ctx.lineTo(p2.x, p1.y);
        ctx.moveTo(p2.x, p1.y);
        ctx.lineTo(p2.x, p2.y);
        ctx.stroke();
        ctx.setLineDash([]);
      }

      if (d.type === 'ellipse') {
        const cx = (p1.x + p2.x) / 2;
        const cy = (p1.y + p2.y) / 2;
        const rx = Math.max(1, Math.abs(p2.x - p1.x) / 2);
        const ry = Math.max(1, Math.abs(p2.y - p1.y) / 2);
        ctx.beginPath();
        ctx.ellipse(cx, cy, rx, ry, 0, 0, Math.PI * 2);
        ctx.fillStyle = 'rgba(201,212,227,0.06)';
        ctx.fill();
        ctx.strokeStyle = color;
        ctx.stroke();
        ctx.fillStyle = color;
      }

      if (d.type === 'rect') {
        const left = Math.min(p1.x, p2.x);
        const top = Math.min(p1.y, p2.y);
        const w = Math.abs(p2.x - p1.x);
        const h = Math.abs(p2.y - p1.y);
        ctx.fillStyle = 'rgba(201,212,227,0.08)';
        ctx.fillRect(left, top, w, h);
        ctx.strokeRect(left, top, w, h);
        ctx.fillStyle = color;
      }

      if (d.type === 'fib') {
        const levels = FIB_LEVELS;
        for (const level of levels) {
          const price = d.p1.price + (d.p2.price - d.p1.price) * level;
          const y = this.yForPrice(price, L, range);
          ctx.strokeStyle = level === 0 || level === 1 ? color : 'rgba(201,212,227,0.55)';
          ctx.beginPath();
          ctx.moveTo(Math.min(p1.x, p2.x), y);
          ctx.lineTo(Math.max(p1.x, p2.x), y);
          ctx.stroke();
          ctx.fillStyle = 'rgba(139,151,168,0.9)';
          ctx.fillText(`${(level * 100).toFixed(1)}% ${formatPrice(price)}`, Math.min(p1.x, p2.x) + 4, y - 3);
        }
        ctx.strokeStyle = 'rgba(201,212,227,0.35)';
        ctx.setLineDash([3, 3]);
        ctx.beginPath();
        ctx.moveTo(p1.x, p1.y);
        ctx.lineTo(p2.x, p2.y);
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.fillStyle = color;
      }

      if (d.type === 'ray') {
        const dx = p2.x - p1.x;
        const dy = p2.y - p1.y;
        const len = Math.hypot(dx, dy) || 1;
        const scale = (L.plotX1 - p1.x) / (dx || 0.0001);
        const ex = p1.x + dx * Math.max(1, scale);
        const ey = p1.y + dy * Math.max(1, scale);
        ctx.beginPath();
        ctx.moveTo(p1.x, p1.y);
        ctx.lineTo(ex, ey);
        ctx.stroke();
      } else if (d.type === 'arrow') {
        ctx.beginPath();
        ctx.moveTo(p1.x, p1.y);
        ctx.lineTo(p2.x, p2.y);
        ctx.stroke();
        const angle = Math.atan2(p2.y - p1.y, p2.x - p1.x);
        const head = 10;
        ctx.beginPath();
        ctx.moveTo(p2.x, p2.y);
        ctx.lineTo(p2.x - head * Math.cos(angle - 0.4), p2.y - head * Math.sin(angle - 0.4));
        ctx.lineTo(p2.x - head * Math.cos(angle + 0.4), p2.y - head * Math.sin(angle + 0.4));
        ctx.closePath();
        ctx.fill();
      } else if (d.type !== 'rect' && d.type !== 'fib' && d.type !== 'ellipse' && d.type !== 'position') {
        ctx.beginPath();
        ctx.moveTo(p1.x, p1.y);
        ctx.lineTo(p2.x, p2.y);
        ctx.stroke();
      }

      if (selected && d.type !== 'fib') {
        for (const p of [p1, p2]) {
          ctx.beginPath();
          ctx.arc(p.x, p.y, 4, 0, Math.PI * 2);
          ctx.fillStyle = '#0b0e11';
          ctx.fill();
          ctx.strokeStyle = THEME.selected;
          ctx.lineWidth = 2;
          ctx.stroke();
        }
      }
    }
    ctx.restore();

    // labels outside the clip so they can sit on the axes
    for (const d of all) {
      const color = d === this.pending || d.id === this.selectedId ? THEME.selected : '#c9d4e3';
      if (d.type === 'hlevel') {
        const y = this.yForPrice(d.price, L, range);
        if (y < pane.top || y > pane.bottom) continue;
        const label = formatPrice(d.price);
        const w = ctx.measureText(label).width + 8;
        ctx.fillStyle = color;
        ctx.fillRect(L.plotX1 + 2, y - 8, w, 16);
        ctx.fillStyle = '#0b0e11';
        ctx.fillText(label, L.plotX1 + 6, y + 4);
        continue;
      }
      if (d.type === 'vline') {
        const x = this.xForIndex(this.indexOfTime(d.p1.t), L);
        const bar = this.candles[this.indexOfTime(d.p1.t)];
        if (!bar || x < L.plotX0 || x > L.plotX1) continue;
        const label = formatTime(bar.t, this.intervalLabel, true, this.timeZone);
        const w = ctx.measureText(label).width + 10;
        ctx.fillStyle = color;
        ctx.fillRect(clamp(x - w / 2, L.plotX0, L.plotX1 - w), this.height - AXIS_BOTTOM + 2, w, 16);
        ctx.fillStyle = '#0b0e11';
        ctx.fillText(label, clamp(x - w / 2, L.plotX0, L.plotX1 - w) + 5, this.height - 8);
        continue;
      }
      if (d.type !== 'measure') continue;
      const p1 = point(d.p1);
      const p2 = point(d.p2);
      const delta = d.p2.price - d.p1.price;
      const pct = (delta / d.p1.price) * 100;
      const bars = Math.abs(this.indexOfTime(d.p2.t) - this.indexOfTime(d.p1.t));
      const text = `${delta >= 0 ? '+' : ''}${formatPrice(delta)} (${pct >= 0 ? '+' : ''}${pct.toFixed(2)}%)  ${bars} bars`;
      const tw = ctx.measureText(text).width + 12;
      const bx = clamp(Math.max(p1.x, p2.x) + 10, L.plotX0, L.plotX1 - tw);
      const by = clamp(Math.min(p1.y, p2.y) - 24, pane.top + 2, pane.bottom - 20);
      ctx.fillStyle = delta >= 0 ? 'rgba(38,166,154,0.92)' : 'rgba(239,83,80,0.92)';
      ctx.fillRect(bx, by, tw, 18);
      ctx.fillStyle = '#08110f';
      ctx.fillText(text, bx + 6, by + 13);
    }
  }

  drawPosition(L, range) {
    const ctx = this.ctx;
    const pane = L.panes[0];
    const pos = this.position;
    ctx.save();
    ctx.beginPath();
    ctx.rect(L.plotX0, pane.top, L.plotX1 - L.plotX0, pane.bottom - pane.top);
    ctx.clip();
    ctx.font = '10px ui-monospace, SFMono-Regular, Menlo, monospace';

    for (const trade of this.trades) {
      const index = this.indexOfTime(trade.time);
      if (index < L.start || index >= L.end) continue;
      const x = this.xForIndex(index, L);
      const y = this.yForPrice(trade.price, L, range);
      const up = trade.side === 'buy';
      ctx.fillStyle = up ? 'rgba(38,166,154,0.95)' : 'rgba(239,83,80,0.95)';
      ctx.beginPath();
      if (up) {
        ctx.moveTo(x, y + 9);
        ctx.lineTo(x - 4, y + 16);
        ctx.lineTo(x + 4, y + 16);
      } else {
        ctx.moveTo(x, y - 9);
        ctx.lineTo(x - 4, y - 16);
        ctx.lineTo(x + 4, y - 16);
      }
      ctx.closePath();
      ctx.fill();
    }

    if (pos && pos.position) {
      const y = this.yForPrice(pos.avgEntry, L, range);
      const long = pos.position > 0;
      ctx.strokeStyle = long ? 'rgba(38,166,154,0.85)' : 'rgba(239,83,80,0.85)';
      ctx.setLineDash([6, 4]);
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(L.plotX0, y);
      ctx.lineTo(L.plotX1, y);
      ctx.stroke();
      ctx.setLineDash([]);
      const size = Math.abs(pos.position) >= 1 ? Math.abs(pos.position).toFixed(4) : Math.abs(pos.position).toFixed(6);
      const label = `${long ? 'long' : 'short'} ${size.replace(/0+$/, '').replace(/\.$/, '')} @ ${formatPrice(pos.avgEntry)}`;
      const w = ctx.measureText(label).width + 10;
      ctx.fillStyle = long ? 'rgba(38,166,154,0.92)' : 'rgba(239,83,80,0.92)';
      ctx.fillRect(L.plotX0 + 6, y - 9, w, 16);
      ctx.fillStyle = '#08110f';
      ctx.fillText(label, L.plotX0 + 11, y + 3);
    }

    // Pending paper orders and the open position's stop loss / take profit.
    const levels = [];
    for (const order of (pos && pos.orders) || []) {
      levels.push({ price: order.price, color: order.side === 'buy' ? 'rgba(38,166,154,0.8)' : 'rgba(239,83,80,0.8)', text: `${order.type} ${order.side} ${formatPrice(order.price)}` });
    }
    if (pos && pos.bracket && pos.position) {
      if (pos.bracket.stopLoss != null) levels.push({ price: pos.bracket.stopLoss, color: 'rgba(239,83,80,0.9)', text: `SL ${formatPrice(pos.bracket.stopLoss)}` });
      if (pos.bracket.takeProfit != null) levels.push({ price: pos.bracket.takeProfit, color: 'rgba(38,166,154,0.9)', text: `TP ${formatPrice(pos.bracket.takeProfit)}` });
    }
    for (const level of levels) {
      const y = this.yForPrice(level.price, L, range);
      ctx.strokeStyle = level.color;
      ctx.setLineDash([2, 4]);
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(L.plotX0, y);
      ctx.lineTo(L.plotX1, y);
      ctx.stroke();
      ctx.setLineDash([]);
      const w = ctx.measureText(level.text).width + 10;
      ctx.fillStyle = level.color;
      ctx.fillRect(L.plotX1 - w - 6, y - 9, w, 16);
      ctx.fillStyle = '#08110f';
      ctx.fillText(level.text, L.plotX1 - w - 1, y + 3);
    }
    ctx.restore();
  }

  drawAlerts(L, range) {
    if (!this.alerts.length) return;
    const ctx = this.ctx;
    const pane = L.panes[0];
    ctx.save();
    ctx.beginPath();
    ctx.rect(L.plotX0, pane.top, L.plotX1 - L.plotX0, pane.bottom - pane.top);
    ctx.clip();
    ctx.font = '10px ui-monospace, SFMono-Regular, Menlo, monospace';
    for (const alert of this.alerts) {
      // Indicator and drawing alerts have no price of their own to draw.
      if (!Number.isFinite(alert.price)) continue;
      const y = this.yForPrice(alert.price, L, range);
      ctx.strokeStyle = alert.triggered ? 'rgba(139,151,168,0.5)' : 'rgba(240,185,11,0.85)';
      ctx.setLineDash([2, 4]);
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(L.plotX0, y);
      ctx.lineTo(L.plotX1, y);
      ctx.stroke();
      ctx.setLineDash([]);
      const label = `${alert.triggered ? 'fired' : 'alert'} ${alert.direction === 'above' ? '\u2191' : '\u2193'} ${formatPrice(alert.price)}`;
      const w = ctx.measureText(label).width + 10;
      ctx.fillStyle = alert.triggered ? 'rgba(51,64,79,0.9)' : 'rgba(240,185,11,0.9)';
      ctx.fillRect(L.plotX0 + 6, y - 8, w, 15);
      ctx.fillStyle = alert.triggered ? '#c9d4e3' : '#1a1405';
      ctx.fillText(label, L.plotX0 + 11, y + 3);
    }
    ctx.restore();
  }

  drawAxes(L, range) {
    const ctx = this.ctx;
    const pricePane = L.panes[0];
    ctx.font = '11px ui-monospace, SFMono-Regular, Menlo, monospace';
    ctx.fillStyle = THEME.text;
    ctx.textAlign = 'left';
    // The last price gets a filled tag on the axis; a gridline label printed
    // underneath it reads as two numbers in one place, so skip that one.
    const lastBar = this.lastVisible();
    const tagY = lastBar ? this.yForPrice(lastBar.c, L, range) : null;
    const percentAxis = this.percentMode();
    const axisLabel = (value) => (percentAxis ? `${value >= 0 ? '+' : ''}${value.toFixed(1)}%` : formatPrice(value));
    for (const value of this.axisTicks(range, 6)) {
      const y = this.yForDisplay(value, L, range);
      if (y < pricePane.top + 6 || y > pricePane.bottom - 2) continue;
      if (tagY != null && Math.abs(y - tagY) < 9) continue;
      ctx.fillText(axisLabel(value), L.plotX1 + 6, y + 3.5);
    }
    const stride = Math.max(1, Math.round((L.end - L.start) / 7));
    ctx.textAlign = 'center';
    // A short view can land two ticks on the same day; drawing the label twice
    // reads like a bug, so keep the first and leave the second blank.
    let lastLabel = null;
    for (let i = L.start; i < L.end; i += stride) {
      const x = this.xForIndex(i, L);
      if (x < L.plotX0 + 18 || x > L.plotX1 - 18) continue;
      const label = formatTime(this.candles[i] && this.candles[i].t, this.intervalLabel, false, this.timeZone);
      if (label === lastLabel) continue;
      lastLabel = label;
      ctx.fillText(label, x, this.height - 7);
    }
    ctx.textAlign = 'left';

    const last = this.lastVisible();
    if (last) {
      const y = this.yForPrice(last.c, L, range);
      const up = last.c >= last.o;
      ctx.fillStyle = up ? THEME.up : THEME.down;
      ctx.fillRect(L.plotX1 + 1, y - 8, AXIS_RIGHT - 2, 16);
      ctx.fillStyle = '#06100e';
      ctx.font = 'bold 11px ui-monospace, SFMono-Regular, Menlo, monospace';
      ctx.fillText(percentAxis ? axisLabel(this.toDisplay(last.c, L)) : formatPrice(last.c), L.plotX1 + 6, y + 4);
      // Time to the close of the forming bar, under the price tag (live only).
      const forming = this.replayIndex == null && last === this.candles[this.candles.length - 1];
      const left = forming && this.showCountdown !== false ? barCountdown(last.t, this.intervalLabel, Date.now()) : null;
      if (left) {
        ctx.fillStyle = up ? 'rgba(38,166,154,0.75)' : 'rgba(239,83,80,0.75)';
        ctx.fillRect(L.plotX1 + 1, y + 8, AXIS_RIGHT - 2, 14);
        ctx.fillStyle = '#06100e';
        ctx.font = '10px ui-monospace, SFMono-Regular, Menlo, monospace';
        ctx.fillText(left, L.plotX1 + 6, y + 19);
      }
      ctx.strokeStyle = up ? 'rgba(38,166,154,0.5)' : 'rgba(239,83,80,0.5)';
      ctx.setLineDash([2, 3]);
      ctx.beginPath();
      ctx.moveTo(L.plotX0, Math.round(y) + 0.5);
      ctx.lineTo(L.plotX1, Math.round(y) + 0.5);
      ctx.stroke();
      ctx.setLineDash([]);
    }
  }

  drawCrosshair(L, range) {
    const ch = this.crosshair;
    if (!ch) {
      this.drawLinkedTime(L);
      return;
    }
    const ctx = this.ctx;
    const { x, y } = ch;
    if (x < L.plotX0 || x > L.plotX1 || y < L.plotY0 || y > L.panes[L.panes.length - 1].bottom) return;
    ctx.strokeStyle = THEME.crosshair;
    ctx.setLineDash([3, 3]);
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(Math.round(x) + 0.5, L.plotY0);
    ctx.lineTo(Math.round(x) + 0.5, L.panes[L.panes.length - 1].bottom);
    ctx.moveTo(L.plotX0, Math.round(y) + 0.5);
    ctx.lineTo(L.plotX1, Math.round(y) + 0.5);
    ctx.stroke();
    ctx.setLineDash([]);

    const index = Math.round(this.indexForX(x, L));
    const bar = this.candles[index];
    ctx.font = '11px ui-monospace, SFMono-Regular, Menlo, monospace';
    if (bar) {
      const label = formatTime(bar.t, this.intervalLabel, true, this.timeZone);
      const w = ctx.measureText(label).width + 12;
      ctx.fillStyle = '#33404f';
      ctx.fillRect(clamp(x - w / 2, L.plotX0, L.plotX1 - w), this.height - AXIS_BOTTOM + 2, w, 17);
      ctx.fillStyle = THEME.text;
      ctx.textAlign = 'center';
      ctx.fillText(label, clamp(x, L.plotX0 + w / 2, L.plotX1 - w / 2), this.height - 8);
      ctx.textAlign = 'left';
    }
    if (y >= L.panes[0].top && y <= L.panes[0].bottom) {
      const price = this.priceForY(y, L, range);
      const label = formatPrice(price);
      const w = ctx.measureText(label).width + 12;
      ctx.fillStyle = '#33404f';
      ctx.fillRect(L.plotX1 + 1, y - 9, Math.max(w, AXIS_RIGHT - 2), 18);
      ctx.fillStyle = '#e6edf5';
      ctx.fillText(label, L.plotX1 + 6, y + 4);
    }
  }

  drawLegend(L) {
    const ctx = this.ctx;
    const bar = this.crosshairBar() || this.lastVisible();
    const maxX = L.plotX1 - 6;
    const x0 = L.plotX0 + 8;
    const y = L.plotY0 + 14;
    const font = { head: '12px ui-monospace, SFMono-Regular, Menlo, monospace', sub: '11px ui-monospace, SFMono-Regular, Menlo, monospace' };
    const rows = [];
    ctx.textAlign = 'left';

    const title = `${this.symbolLabel} ${this.intervalLabel}`;
    ctx.font = font.head;
    const head = [{ text: title, color: THEME.legendText, font: font.head, gap: 12 }];
    let x = x0 + ctx.measureText(title).width + 12;
    if (bar) {
      const o = formatPrice(bar.o);
      const h = formatPrice(bar.h);
      const l = formatPrice(bar.l);
      const c = formatPrice(bar.c);
      const change = bar.o ? ((bar.c - bar.o) / bar.o) * 100 : 0;
      const pct = `${change >= 0 ? '+' : ''}${change.toFixed(2)}%`;
      // Narrow screens have less room than the full readout needs, so drop the
      // trailing fields instead of letting the text run over the price axis.
      const candidates = [`O ${o}  H ${h}  L ${l}  C ${c}  ${pct}`, `O ${o}  H ${h}  L ${l}  C ${c}`, `C ${c}`];
      const text = candidates.find((t) => x + ctx.measureText(t).width <= maxX);
      if (text) head.push({ text, color: bar.c >= bar.o ? THEME.up : THEME.down, font: font.head, gap: 12 });
    }
    rows.push(head);

    // indicator readouts on a second line, only when the pane has room for it
    const paneHeight = L.panes[0].bottom - L.panes[0].top;
    if (paneHeight >= 230) {
      ctx.font = font.sub;
      const index = bar ? this.candles.indexOf(bar) : -1;
      const row = [];
      let ix = x0;
      for (const ind of this.indicators) {
        if (ind.kind !== 'overlay') continue;
        const values = ind.lines
          .map((line) => (index >= 0 ? line.values[index] : null))
          .filter((v) => v != null)
          .map((v) => formatPrice(v));
        if (!values.length) continue;
        const text = `${ind.label}${ind.period ? `(${ind.period})` : ''} ${values.join('  ')}`;
        const width = ctx.measureText(text).width;
        if (ix + width > maxX) break;
        row.push({ text, color: ind.color, font: font.sub, gap: 14 });
        ix += width + 14;
      }
      if (row.length) rows.push(row);
    }

    // A faint plate keeps the readout legible where it sits over dense candles.
    let plateW = 0;
    for (const row of rows) {
      let w = 0;
      for (const seg of row) { ctx.font = seg.font; w += ctx.measureText(seg.text).width + seg.gap; }
      plateW = Math.max(plateW, w - 12);
    }
    const lineH = 16;
    const plateH = rows.length * lineH + 4;
    ctx.save();
    ctx.fillStyle = THEME.plate;
    ctx.beginPath();
    if (ctx.roundRect) ctx.roundRect(x0 - 6, y - 13, plateW + 12, plateH, 4);
    else ctx.rect(x0 - 6, y - 13, plateW + 12, plateH);
    ctx.fill();
    ctx.restore();

    rows.forEach((row, i) => {
      let cx = x0;
      const ry = y + i * lineH;
      for (const seg of row) {
        ctx.font = seg.font;
        ctx.fillStyle = seg.color;
        ctx.fillText(seg.text, cx, ry);
        cx += ctx.measureText(seg.text).width + seg.gap;
      }
    });
  }

  // Another pane's crosshair, echoed here as a vertical line at the same time.
  drawLinkedTime(L) {
    const t = this.linkedTime;
    if (t == null || !this.candles.length) return;
    const first = this.candles[L.start];
    const last = this.candles[L.end - 1];
    if (!first || !last || t < first.t || t > last.t) return;
    const x = Math.round(this.xForIndex(this.indexOfTime(t), L)) + 0.5;
    const ctx = this.ctx;
    ctx.strokeStyle = THEME.crosshair;
    ctx.setLineDash([2, 4]);
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(x, L.plotY0);
    ctx.lineTo(x, L.panes[L.panes.length - 1].bottom);
    ctx.stroke();
    ctx.setLineDash([]);
  }

  crosshairBar() {
    if (!this.crosshair) return null;
    const L = this.layout();
    const index = Math.round(this.indexForX(this.crosshair.x, L));
    return this.candles[index] || null;
  }
}

// --- chart types ------------------------------------------------------------

function median(values) {
  const list = values.filter((v) => Number.isFinite(v)).sort((a, b) => a - b);
  return list.length ? list[Math.floor(list.length / 2)] : 0;
}

function brickSizeOf(candles) {
  const ranges = [];
  for (let i = 1; i < candles.length; i++) {
    ranges.push(Math.max(candles[i].h - candles[i].l, Math.abs(candles[i].h - candles[i - 1].c), Math.abs(candles[i].l - candles[i - 1].c)));
  }
  const typical = median(ranges);
  const last = candles.length ? candles[candles.length - 1].c : 1;
  return Math.max(typical * 1.5, Math.abs(last) * 0.0008, 1e-9);
}

export function buildSeries(type, candles) {
  if (!Array.isArray(candles) || !candles.length) return [];
  if (type === 'heikin') {
    const out = [];
    let prevOpen = candles[0].o;
    let prevClose = candles[0].c;
    for (const c of candles) {
      const close = (c.o + c.h + c.l + c.c) / 4;
      const open = out.length ? (prevOpen + prevClose) / 2 : (c.o + c.c) / 2;
      out.push({
        t: c.t,
        o: open,
        h: Math.max(c.h, open, close),
        l: Math.min(c.l, open, close),
        c: close,
        v: c.v,
      });
      prevOpen = open;
      prevClose = close;
    }
    return out;
  }
  if (type === 'renko') {
    const brick = brickSizeOf(candles);
    const out = new Array(candles.length).fill(null);
    let level = candles[0].c;
    for (let i = 0; i < candles.length; i++) {
      const c = candles[i];
      let moved = false;
      const from = level;
      while (c.h >= level + brick) {
        level += brick;
        moved = true;
      }
      while (c.l <= level - brick) {
        level -= brick;
        moved = true;
      }
      if (moved) {
        out[i] = { t: c.t, o: from, c: level, h: Math.max(from, level), l: Math.min(from, level), v: c.v };
      }
    }
    return out;
  }
  if (type === 'pnf') {
    const box = brickSizeOf(candles);
    const out = new Array(candles.length).fill(null);
    let level = candles[0].c;
    for (let i = 0; i < candles.length; i++) {
      const price = candles[i].c;
      // A box counts only once the price has actually reached it.
      const boxes = Math.trunc((price - level) / box);
      if (Math.abs(boxes) >= 1) {
        const next = level + boxes * box;
        out[i] = { t: candles[i].t, o: level, c: next, h: Math.max(level, next), l: Math.min(level, next), v: candles[i].v };
        level = next;
      }
    }
    return out;
  }
  return candles;
}

export function drawingPoints(d) {
  if (d.type === 'hlevel') return [{ t: null, price: d.price }];
  return [d.p1, d.p2];
}

function distanceToSegment(px, py, a, b) {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const lenSq = dx * dx + dy * dy;
  if (lenSq === 0) return Math.hypot(px - a.x, py - a.y);
  let t = ((px - a.x) * dx + (py - a.y) * dy) / lenSq;
  t = clamp(t, 0, 1);
  return Math.hypot(px - (a.x + t * dx), py - (a.y + t * dy));
}

/** Round to two significant digits, so log ticks read 20, 50, 100 and not 47.3. */
function roundSignificant(v) {
  if (!(v > 0)) return v;
  const mag = Math.pow(10, Math.floor(Math.log10(v)) - 1);
  return Math.round(v / mag) * mag;
}

export function logTicks(min, max, target) {
  if (!(min > 0) || !(max > min)) return [];
  const lmin = Math.log(min);
  const lmax = Math.log(max);
  const count = Math.max(2, target);
  const out = [];
  for (let k = 0; k <= count; k++) {
    const v = Number(roundSignificant(Math.exp(lmin + ((lmax - lmin) * k) / count)).toPrecision(12));
    if (v >= min && v <= max && !out.includes(v)) out.push(v);
  }
  return out;
}

export function niceTicks(min, max, target) {
  const span = max - min;
  if (!Number.isFinite(span) || span <= 0) return [];
  const rough = span / Math.max(1, target);
  const mag = Math.pow(10, Math.floor(Math.log10(rough)));
  const norm = rough / mag;
  const step = (norm >= 7.5 ? 10 : norm >= 3.5 ? 5 : norm >= 1.5 ? 2 : 1) * mag;
  const out = [];
  for (let v = Math.ceil(min / step) * step; v <= max; v += step) out.push(Number(v.toFixed(10)));
  return out;
}

export function formatPrice(value) {
  if (!Number.isFinite(value)) return '-';
  const abs = Math.abs(value);
  // Sub-cent tokens keep four significant digits instead of rounding to 0.0000000.
  if (abs > 0 && abs < 0.01) {
    return value.toLocaleString('en-US', { minimumSignificantDigits: 4, maximumSignificantDigits: 4 });
  }
  const digits = abs >= 1000 ? 2 : abs >= 100 ? 2 : abs >= 1 ? 3 : abs >= 0.01 ? 5 : 7;
  return value.toLocaleString('en-US', { minimumFractionDigits: digits, maximumFractionDigits: digits });
}

// Axis labels follow the interface language, but keep Western digits: traders
// read 14 Dec, not ١٤ ديسمبر.
let dateLocale = 'en-GB';

export function setChartLocale(locale) {
  dateLocale = locale === 'ar' ? 'ar-EG-u-nu-latn' : 'en-GB';
}

export function formatTime(t, interval, withDate = false, timeZone = null) {
  if (!t) return '';
  const d = new Date(t);
  const zone = timeZone && timeZone !== 'local' ? { timeZone } : {};
  const time = d.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', ...zone });
  const date = d.toLocaleDateString(dateLocale, { day: '2-digit', month: 'short', ...zone });
  if (!withDate && ['1h', '4h', '1d', '1w'].includes(interval)) return date;
  return withDate ? `${date} ${time}` : time;
}
