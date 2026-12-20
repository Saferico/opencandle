// OpenCandle UI: wires the chart engine to public market data, the indicator
// settings, drawing tools, bar replay and the paper-trading ledger.

import { Chart, formatPrice, formatTime } from './chart.js';
import { INDICATOR_DEFS, computeIndicator, vwap } from './indicators.js';
import { PaperAccount, DEFAULT_BALANCE } from './paper.js';

const $ = (sel) => document.querySelector(sel);
const $$ = (sel) => [...document.querySelectorAll(sel)];

const canvas = $('#chart');
const chart = new Chart(canvas);
const canvas2 = $('#chart2');
const chart2 = new Chart(canvas2);

const state = {
  symbol: 'BTCUSDT',
  interval: '1h',
  provider: 'auto',
  sourceLabel: '',
  candles: [],
  indicators: [],
  indicatorConfig: {
    sma: { on: true, period: 50 },
    ema: { on: true, period: 21 },
    bb: { on: false, period: 20, mult: 2 },
    rsi: { on: true, period: 14 },
    macd: { on: false, fast: 12, slow: 26, signal: 9 },
    vwap: { on: false },
    atr: { on: false, period: 14 },
    stoch: { on: false, period: 14, k: 3, d: 3 },
  },
  drawings: [],
  tool: 'cursor',
  selectedId: null,
  replay: { active: false, index: null, timer: null },
  account: new PaperAccount({ balance: DEFAULT_BALANCE, feeRate: 0.001 }),
  stream: null,
  streamMode: 'websocket',
  alerts: [],
  bookVisible: false,
  chartType: 'candles',
  split: false,
  interval2: '15m',
  candles2: [],
};

const STORAGE = {
  settings: 'opencandle.settings',
  drawings: (symbol, interval) => `opencandle.drawings.${symbol}.${interval}`,
  account: (symbol) => `opencandle.account.${symbol}`,
};

const readJSON = (key, fallback) => {
  try {
    const raw = localStorage.getItem(key);
    return raw ? JSON.parse(raw) : fallback;
  } catch {
    return fallback;
  }
};
const writeJSON = (key, value) => {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    /* storage full or disabled: the app still works, it just forgets */
  }
};

// --- drawing/refresh plumbing ---------------------------------------------

let drawQueued = false;
function scheduleDraw() {
  if (drawQueued) return;
  drawQueued = true;
  requestAnimationFrame(() => {
    drawQueued = false;
    anchorVwapToView();
    chart.render();
    if (state.split) chart2.render();
  });
}

// VWAP is anchored to the first bar in view, the way traders actually read it,
// so it follows the window instead of dragging the whole history into the scale.
let vwapAnchorIndex = -1;
function anchorVwapToView() {
  const ind = state.indicators.find((i) => i.id === 'vwap');
  if (!ind || !state.candles.length) {
    vwapAnchorIndex = -1;
    return;
  }
  const { start } = chart.layout();
  if (start === vwapAnchorIndex) return;
  vwapAnchorIndex = start;
  const values = vwap(state.candles.slice(start));
  ind.lines[0].values = new Array(start).fill(null).concat(values);
}

function setStatus(text, kind = '') {
  const el = $('#load-status');
  el.textContent = text;
  el.dataset.kind = kind;
}

function setStreamBadge(mode, label) {
  const el = $('#stream-badge');
  el.className = `dot ${mode}`;
  el.textContent = label || mode;
}

let toastTimer = null;
function showToast(html, ms = 7000) {
  const el = $('#toast');
  el.innerHTML = html;
  el.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    el.hidden = true;
  }, ms);
}

// --- indicator panel -------------------------------------------------------

function paramField(id, name, value, extra = '') {
  return `<input type="number" data-ind="${id}" data-param="${name}" value="${value}" min="1" max="400" ${extra}>`;
}

function buildIndicatorUI() {
  const overlays = $('#overlay-list');
  const panes = $('#pane-list');
  overlays.innerHTML = '';
  panes.innerHTML = '';
  for (const [id, def] of Object.entries(INDICATOR_DEFS)) {
    const cfg = state.indicatorConfig[id];
    const row = document.createElement('div');
    row.className = 'ind';
    let params = '';
    if (id === 'sma' || id === 'ema' || id === 'rsi' || id === 'atr') params = paramField(id, 'period', cfg.period);
    if (id === 'stoch') params = `${paramField(id, 'period', cfg.period)} ${paramField(id, 'd', cfg.d)}`;
    if (id === 'bb') params = `${paramField(id, 'period', cfg.period)} <span>x</span> ${paramField(id, 'mult', cfg.mult, 'step="0.1"')}`;
    if (id === 'macd') params = `${paramField(id, 'fast', cfg.fast)} ${paramField(id, 'slow', cfg.slow)} ${paramField(id, 'signal', cfg.signal)}`;
    row.innerHTML = `
      <span class="swatch" style="background:${def.color}"></span>
      <label><input type="checkbox" data-ind="${id}" data-toggle="1" ${cfg.on ? 'checked' : ''}> ${def.label}</label>
      <span class="params">${params}</span>`;
    (def.kind === 'overlay' ? overlays : panes).appendChild(row);
  }
  for (const box of $$('input[data-ind]')) {
    box.addEventListener('change', () => {
      const id = box.dataset.ind;
      if (box.dataset.toggle) state.indicatorConfig[id].on = box.checked;
      else state.indicatorConfig[id][box.dataset.param] = Number(box.value) || 1;
      recomputeIndicators();
      persistSettings();
      scheduleDraw();
    });
  }
}

const INTERVAL_LIST = ['1m', '5m', '15m', '30m', '1h', '4h', '1d', '1w'];

function buildIndicatorList(candles) {
  const closes = candles.map((c) => c.c);
  const list = [];
  for (const [id, cfg] of Object.entries(state.indicatorConfig)) {
    if (!cfg.on || !closes.length) continue;
    const def = INDICATOR_DEFS[id];
    const computed = computeIndicator(id, closes, cfg, candles);
    const period =
      id === 'macd'
        ? `${cfg.fast}/${cfg.slow}/${cfg.signal}`
        : id === 'bb'
          ? `${cfg.period}x${cfg.mult}`
          : id === 'vwap'
            ? ''
            : cfg.period;
    list.push({ id, kind: def.kind, label: def.label, color: def.color, period, ...computed });
  }
  return list;
}

function recomputeIndicators() {
  const list = buildIndicatorList(state.candles);
  state.indicators = list;
  vwapAnchorIndex = -1;
  anchorVwapToView();
  chart.setIndicators(list);
}

// --- data ------------------------------------------------------------------

function persistSettings() {
  writeJSON(STORAGE.settings, {
    symbol: state.symbol,
    interval: state.interval,
    chartType: state.chartType,
    split: state.split,
    interval2: state.interval2,
    indicatorConfig: state.indicatorConfig,
  });
}

function loadSettings() {
  const saved = readJSON(STORAGE.settings, null);
  if (saved && typeof saved === 'object') {
    if (saved.symbol) state.symbol = saved.symbol;
    if (saved.interval) state.interval = saved.interval;
    if (saved.chartType) state.chartType = saved.chartType;
    if (typeof saved.split === 'boolean') state.split = saved.split;
    if (saved.interval2) state.interval2 = saved.interval2;
    if (saved.indicatorConfig) {
      for (const [id, cfg] of Object.entries(saved.indicatorConfig)) {
        if (state.indicatorConfig[id]) state.indicatorConfig[id] = { ...state.indicatorConfig[id], ...cfg };
      }
    }
  }
  $('#symbol-input').value = state.symbol;
}

function buildIntervalButtons() {
  const wrap = $('#intervals');
  wrap.innerHTML = '';
  for (const interval of INTERVAL_LIST) {
    const b = document.createElement('button');
    b.textContent = interval;
    b.dataset.interval = interval;
    b.className = interval === state.interval ? 'active' : '';
    b.addEventListener('click', () => {
      if (state.interval === interval) return;
      stopReplay(true);
      state.interval = interval;
      for (const other of $$('#intervals button')) other.classList.toggle('active', other.dataset.interval === interval);
      loadData();
    });
    wrap.appendChild(b);
  }
}

function buildIntervalButtons2() {
  const wrap = $('#intervals2');
  wrap.innerHTML = '';
  for (const interval of INTERVAL_LIST) {
    const button = document.createElement('button');
    button.textContent = interval;
    button.className = interval === state.interval2 ? 'active' : '';
    button.addEventListener('click', () => {
      if (state.interval2 === interval) return;
      state.interval2 = interval;
      for (const other of $$('#intervals2 button')) other.classList.toggle('active', other.textContent === interval);
      persistSettings();
      loadData2();
    });
    wrap.appendChild(button);
  }
}

async function loadData2() {
  if (!state.split) return;
  try {
    const res = await fetch(
      `/api/candles?symbol=${encodeURIComponent(state.symbol)}&interval=${state.interval2}&limit=800`,
    );
    const body = await res.json();
    if (!res.ok) throw new Error(body.error || `HTTP ${res.status}`);
    state.candles2 = body.candles;
    chart2.setLabel(body.symbol, state.interval2);
    chart2.setChartType(state.chartType);
    chart2.setData(state.candles2);
    chart2.setIndicators(buildIndicatorList(state.candles2));
    chart2.setAlerts(state.alerts);
    chart2.setPosition({ position: state.account.position, avgEntry: state.account.avgEntry });
    chart2.setTrades(state.account.trades);
    chart2.resize();
    scheduleDraw();
  } catch (err) {
    setStatus(err.message, 'error');
  }
}

function setSplit(on) {
  state.split = on;
  $('#pane2').hidden = !on;
  $('#split-toggle').classList.toggle('active', on);
  persistSettings();
  chart.resize();
  if (on) {
    chart2.resize();
    loadData2();
  }
  scheduleDraw();
}

function loadDrawings() {
  state.drawings = readJSON(STORAGE.drawings(state.symbol, state.interval), []);
  chart.setDrawings(state.drawings);
  chart.selectedId = null;
  state.selectedId = null;
}

function persistDrawings() {
  writeJSON(STORAGE.drawings(state.symbol, state.interval), state.drawings);
}

function loadAccount() {
  const saved = readJSON(STORAGE.account(state.symbol), null);
  state.account = saved ? PaperAccount.fromJSON(saved) : new PaperAccount({ balance: DEFAULT_BALANCE, feeRate: 0.001 });
  updatePaperPanel();
  renderTradeLog();
}

function persistAccount() {
  writeJSON(STORAGE.account(state.symbol), state.account.toJSON());
}

async function loadData() {
  closeStream();
  stopReplay(true);
  setStatus('loading candles...');
  try {
    const res = await fetch(`/api/candles?symbol=${encodeURIComponent(state.symbol)}&interval=${state.interval}&limit=800`);
    const body = await res.json();
    if (!res.ok) throw new Error(body.error || `HTTP ${res.status}`);
    state.candles = body.candles;
    state.sourceLabel = body.label;
    $('#source-badge').textContent = `${body.label} · ${body.symbol}`;
    chart.setLabel(body.symbol, state.interval);
    chart.setData(state.candles);
    loadDrawings();
    loadAlerts();
    recomputeIndicators();
    loadAccount();
    if (state.split) loadData2();
    updateQuote();
    setStatus(`${body.candles.length} candles`);
    scheduleDraw();
    openStream();
  } catch (err) {
    setStatus(err.message, 'error');
    setStreamBadge('error', 'no data');
  }
}

function closeStream() {
  if (state.stream) {
    state.stream.close();
    state.stream = null;
  }
}

function openStream() {
  closeStream();
  const url = `/api/stream?symbol=${encodeURIComponent(state.symbol)}&interval=${state.interval}`;
  const stream = new EventSource(url);
  state.stream = stream;
  stream.addEventListener('ready', (event) => {
    const data = JSON.parse(event.data);
    state.streamMode = 'websocket';
    setStreamBadge('live', 'live');
    $('#source-badge').textContent = `${data.label} · ${data.symbol}`;
  });
  stream.addEventListener('status', (event) => {
    const data = JSON.parse(event.data);
    state.streamMode = data.mode;
    if (state.replay.active) return;
    setStreamBadge(data.mode === 'websocket' ? 'live' : 'polling', data.mode === 'websocket' ? 'live ws' : 'polling');
  });
  stream.addEventListener('candle', (event) => {
    if (state.replay.active) return;
    const candle = JSON.parse(event.data);
    if (chart.upsertCandle(candle)) {
      state.candles = chart.candles;
      recomputeIndicators();
      updateQuote();
      updatePaperPanel();
      scheduleDraw();
    }
  });
  stream.addEventListener('error', () => setStreamBadge('error', 'stream lost'));
}

function updateQuote() {
  const last = chart.lastVisible();
  if (!last) return;
  const change = last.o ? ((last.c - last.o) / last.o) * 100 : 0;
  $('#last-price').textContent = formatPrice(last.c);
  const chg = $('#last-change');
  chg.textContent = `${change >= 0 ? '+' : ''}${change.toFixed(2)}%`;
  chg.className = `chg ${change >= 0 ? 'up' : 'down'}`;
  checkAlerts(last.c);
}

// --- chart interaction -----------------------------------------------------

const clamp = (v, min, max) => Math.min(max, Math.max(min, v));
let drag = null;

function candleTimeAt(index) {
  const L = chart.layout();
  const i = Math.round(clamp(index, L.start, L.end - 1));
  const bar = state.candles[i];
  return bar ? bar.t : null;
}

function pointerPoint(event) {
  const p = chart.pointFor(event);
  return { index: Math.round(p.index), price: p.price, x: p.x, y: p.y };
}


// --- drawing tools ---------------------------------------------------------

const TOOLS = [
  { id: 'cursor', icon: '\u2316', label: 'Cursor', key: 'Escape' },
  { id: 'trend', icon: '\u2571', label: 'Trendline', key: 'T', points: 2 },
  { id: 'ray', icon: '\u2197', label: 'Ray', key: 'R', points: 2 },
  { id: 'hlevel', icon: '\u2500', label: 'Horizontal level', key: 'H', points: 1 },
  { id: 'vline', icon: '\u2502', label: 'Vertical line', key: 'V', points: 1 },
  { id: 'rect', icon: '\u25ad', label: 'Rectangle zone', key: 'B', points: 2 },
  { id: 'fib', icon: '\u2261', label: 'Fibonacci retracement', key: 'F', points: 2 },
  { id: 'measure', icon: '\u2194', label: 'Measured move', key: 'M', points: 2 },
  { id: 'arrow', icon: '\u27a4', label: 'Arrow', key: 'A', points: 2 },
  { id: 'ellipse', icon: '\u25ef', label: 'Ellipse', key: 'E', points: 2 },
  { id: 'text', icon: 'T', label: 'Text note', key: 'X', points: 1 },
  { id: 'brush', icon: '\u270e', label: 'Freehand', key: 'P', points: 'free' },
];

function buildToolRail() {
  const rail = $('#tool-rail');
  rail.innerHTML = '';
  for (const tool of TOOLS) {
    const button = document.createElement('button');
    button.dataset.tool = tool.id;
    button.textContent = tool.icon;
    button.title = `${tool.label} (${tool.key === 'Escape' ? 'Esc' : tool.key})`;
    if (tool.id === state.tool) button.classList.add('active');
    button.addEventListener('click', () => setTool(tool.id));
    rail.appendChild(button);
  }
  const clear = document.createElement('button');
  clear.id = 'clear-drawings';
  clear.title = 'Clear all drawings';
  clear.textContent = '\u232b';
  clear.addEventListener('click', () => {
    state.drawings = [];
    chart.setDrawings(state.drawings);
    chart.selectedId = null;
    state.selectedId = null;
    persistDrawings();
    scheduleDraw();
  });
  rail.appendChild(clear);
}

function setTool(tool) {
  state.tool = tool;
  chart.pending = null;
  drag = null;
  for (const button of $$('#tool-rail button[data-tool]')) {
    button.classList.toggle('active', button.dataset.tool === tool);
  }
  canvas.style.cursor = tool === 'cursor' ? 'crosshair' : 'copy';
  scheduleDraw();
}

function addDrawing(drawing) {
  const d = { id: `d${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`, ...drawing };
  state.drawings.push(d);
  chart.setDrawings(state.drawings);
  chart.selectedId = d.id;
  state.selectedId = d.id;
  persistDrawings();
  return d;
}

function deleteSelected() {
  if (!state.selectedId) return;
  state.drawings = state.drawings.filter((d) => d.id !== state.selectedId);
  chart.setDrawings(state.drawings);
  chart.selectedId = null;
  state.selectedId = null;
  persistDrawings();
  scheduleDraw();
}

canvas.addEventListener('pointerdown', (event) => {
  const p = pointerPoint(event);
  const time = candleTimeAt(p.index);
  if (!time) return;
  canvas.setPointerCapture?.(event.pointerId);

  if (state.tool !== 'cursor') {
    const tool = TOOLS.find((t) => t.id === state.tool);
    if (!tool) return;
    if (tool.points === 'free') {
      chart.pending = { type: 'brush', points: [{ t: time, price: p.price }] };
      drag = { kind: 'brush' };
      scheduleDraw();
      return;
    }
    if (tool.points === 1) {
      if (tool.id === 'hlevel') addDrawing({ type: 'hlevel', price: p.price });
      else if (tool.id === 'vline') addDrawing({ type: 'vline', p1: { t: time, price: p.price } });
      else addDrawing({ type: 'text', p1: { t: time, price: p.price }, text: 'Note' });
      setTool('cursor');
      return;
    }
    if (!chart.pending) {
      chart.pending = { type: state.tool, p1: { t: time, price: p.price }, p2: { t: time, price: p.price } };
      scheduleDraw();
      return;
    }
    chart.pending.p2 = { t: time, price: p.price };
    addDrawing(chart.pending);
    chart.pending = null;
    setTool('cursor');
    return;
  }

  const hit = chart.hitTest(p.x, p.y);
  if (hit) {
    chart.selectedId = hit.drawing.id;
    state.selectedId = hit.drawing.id;
    drag = { kind: 'draw', drawing: hit.drawing, handle: hit.handle, originPrice: p.price, start: JSON.parse(JSON.stringify(hit.drawing)) };
  } else {
    chart.selectedId = null;
    state.selectedId = null;
    drag = { kind: 'pan', lastX: p.x };
  }
  scheduleDraw();
});

canvas.addEventListener('pointermove', (event) => {
  const p = pointerPoint(event);
  chart.crosshair = { x: p.x, y: p.y };
  const time = candleTimeAt(p.index);

  if (chart.pending && chart.pending.type === 'brush' && time) {
    const pts = chart.pending.points;
    const last = pts[pts.length - 1];
    if (!last || Math.abs(p.x - (chart.xForIndex(chart.indexOfTime(last.t), chart.layout()))) > 3 || Math.abs(p.price - last.price) > 0) {
      pts.push({ t: time, price: p.price });
    }
  } else if (chart.pending && time) {
    chart.pending.p2 = { t: time, price: p.price };
  } else if (drag && drag.kind === 'brush' && chart.pending) {
    chart.pending.points.push({ t: time, price: p.price });
  } else if (drag && drag.kind === 'draw') {
    const d = drag.drawing;
    const deltaPrice = p.price - drag.originPrice;
    if (d.type === 'hlevel') {
      d.price = p.price;
    } else if (d.type === 'vline') {
      d.p1 = { t: time, price: d.p1.price };
    } else if (d.type === 'text') {
      d.p1 = { t: time, price: p.price };
    } else if (d.type === 'brush') {
      const dt = time - drag.start.points[0].t;
      d.points = drag.start.points.map((pt) => ({ t: pt.t + dt, price: pt.price + deltaPrice }));
    } else if (drag.handle === 0) {
      d.p1 = { t: time, price: p.price };
    } else if (drag.handle === 1) {
      d.p2 = { t: time, price: p.price };
    } else {
      d.p1 = { t: drag.start.p1.t, price: drag.start.p1.price + deltaPrice };
      d.p2 = { t: drag.start.p2.t, price: drag.start.p2.price + deltaPrice };
    }
  } else if (drag && drag.kind === 'pan') {
    const L = chart.layout();
    const bars = Math.round((drag.lastX - p.x) / L.barW);
    if (bars !== 0) {
      chart.panBy(bars);
      drag.lastX = p.x;
    }
  }
  scheduleDraw();
});

canvas.addEventListener('pointerup', () => {
  if (drag && drag.kind === 'draw') persistDrawings();
  if (drag && drag.kind === 'brush' && chart.pending) {
    const pts = chart.pending.points;
    if (pts.length > 2) addDrawing(chart.pending);
    chart.pending = null;
    setTool('cursor');
  }
  drag = null;
});

canvas.addEventListener('pointerleave', () => {
  chart.crosshair = null;
  scheduleDraw();
});

canvas.addEventListener('wheel', (event) => {
  event.preventDefault();
  const rect = canvas.getBoundingClientRect();
  chart.zoomAt(event.clientX - rect.left, event.deltaY > 0 ? 1.12 : 0.88);
  scheduleDraw();
}, { passive: false });

window.addEventListener('keydown', (event) => {
  if (event.target instanceof HTMLInputElement || event.target instanceof HTMLTextAreaElement) return;
  const key = event.key.toLowerCase();
  if (key === 'escape') {
    chart.pending = null;
    setTool('cursor');
  } else if (key === 'delete' || key === 'backspace') {
    event.preventDefault();
    deleteSelected();
  } else {
    const match = TOOLS.find((t) => t.key && t.key.toLowerCase() === key && t.id !== 'cursor');
    if (match) setTool(match.id);
  }
  if (key === 'arrowleft') {
    chart.panBy(3);
    scheduleDraw();
  } else if (key === 'arrowright') {
    chart.panBy(-3);
    scheduleDraw();
  }
});


// --- replay ----------------------------------------------------------------

function updateReplayStatus() {
  const i = state.replay.index;
  const total = state.candles.length;
  const bar = state.candles[i];
  $('#replay-status').textContent = bar
    ? `bar ${i + 1} / ${total} · ${formatTime(bar.t, state.interval, true)}`
    : `bar - / ${total}`;
}

function startReplay() {
  if (state.candles.length < 60) {
    setStatus('not enough history to replay', 'error');
    return;
  }
  const start = Math.max(30, state.candles.length - 120);
  state.replay.active = true;
  state.replay.index = start;
  chart.setReplay(start);
  $('#replay-toggle').hidden = true;
  $('#replay-controls').hidden = false;
  $('#replay-bar').classList.add('armed');
  $('#replay-note').textContent = 'The future is hidden. Orders fill at the revealed bar close.';
  setStreamBadge('polling', 'replay');
  updateReplayStatus();
  updateQuote();
  updatePaperPanel();
  scheduleDraw();
}

function stopReplay(silent = false) {
  if (state.replay.timer) clearInterval(state.replay.timer);
  state.replay.timer = null;
  state.replay.active = false;
  state.replay.index = null;
  chart.setReplay(null);
  $('#replay-toggle').hidden = false;
  $('#replay-controls').hidden = true;
  $('#replay-bar').classList.remove('armed');
  $('#replay-play').textContent = '\u25b6 Play';
  $('#replay-note').textContent = 'Replay hides the future so you can trade the past bar by bar.';
  setStreamBadge(state.streamMode === 'websocket' ? 'live' : 'polling', state.streamMode === 'websocket' ? 'live ws' : 'live');
  if (!silent) {
    updateQuote();
    updatePaperPanel();
    scheduleDraw();
  }
}

function stepReplay(delta) {
  if (!state.replay.active) return;
  const next = clamp(state.replay.index + delta, 29, state.candles.length - 1);
  if (next === state.replay.index && delta > 0) {
    if (state.replay.timer) clearInterval(state.replay.timer);
    state.replay.timer = null;
    $('#replay-play').textContent = '\u25b6 Play';
  }
  state.replay.index = next;
  chart.setReplay(next);
  updateReplayStatus();
  updateQuote();
  updatePaperPanel();
  scheduleDraw();
}

$('#replay-toggle').addEventListener('click', startReplay);
$('#replay-exit').addEventListener('click', () => stopReplay());
$('#replay-step').addEventListener('click', () => stepReplay(1));
$('#replay-back').addEventListener('click', () => stepReplay(-1));
$('#replay-play').addEventListener('click', () => {
  if (state.replay.timer) {
    clearInterval(state.replay.timer);
    state.replay.timer = null;
    $('#replay-play').textContent = '\u25b6 Play';
    return;
  }
  $('#replay-play').textContent = '\u275a\u275a Pause';
  state.replay.timer = setInterval(() => stepReplay(1), 650);
});

// --- tick replay -----------------------------------------------------------

const INTERVAL_MS = {
  '1m': 60e3,
  '5m': 300e3,
  '15m': 900e3,
  '30m': 1800e3,
  '1h': 3600e3,
  '4h': 14400e3,
  '1d': 86400e3,
  '1w': 604800e3,
};

const tickState = { active: false, ticks: [], index: 0, ms: 60e3, timer: null, last: null };

async function startTickReplay() {
  if (tickState.active) return;
  setStatus('loading trades...');
  try {
    const res = await fetch(`/api/ticks?symbol=${encodeURIComponent(state.symbol)}&pages=8`);
    const body = await res.json();
    if (!res.ok) throw new Error(body.error || `HTTP ${res.status}`);
    const ticks = body.ticks || [];
    if (ticks.length < 20) throw new Error('not enough trades to replay yet');
    const ms = INTERVAL_MS[state.interval];
    const firstBucket = Math.floor(ticks[0].t / ms) * ms;
    const base = state.candles.filter((c) => c.t < firstBucket);
    if (base.length < 30) throw new Error('not enough candles before the trades');
    stopReplay(true);

    tickState.active = true;
    tickState.ticks = ticks;
    tickState.index = 0;
    tickState.ms = ms;
    tickState.last = null;

    chart.setData(base);
    state.candles = chart.candles;
    recomputeIndicators();
    chart.setReplay(base.length - 1);
    state.replay.active = true;
    state.replay.index = base.length - 1;

    $('#tick-toggle').hidden = true;
    $('#replay-toggle').hidden = true;
    $('#tick-controls').hidden = false;
    $('#replay-bar').classList.add('armed');
    $('#replay-note').textContent = 'Tick replay: every trade is applied to the forming candle. Orders fill at the trade price.';
    setStreamBadge('polling', 'tick replay');
    applyTick();
    setStatus(`${ticks.length} trades`);
  } catch (err) {
    setStatus(err.message, 'error');
  }
}

function applyTick() {
  if (!tickState.active) return false;
  if (tickState.index >= tickState.ticks.length) {
    stopTickReplay();
    return false;
  }
  const tick = tickState.ticks[tickState.index++];
  tickState.last = tick;
  const bucket = Math.floor(tick.t / tickState.ms) * tickState.ms;
  const candles = chart.candles;
  const last = candles[candles.length - 1];
  if (!last || bucket > last.t) {
    chart.upsertCandle({ t: bucket, o: tick.price, h: tick.price, l: tick.price, c: tick.price, v: tick.qty });
    state.candles = chart.candles;
    recomputeIndicators();
  } else {
    last.h = Math.max(last.h, tick.price);
    last.l = Math.min(last.l, tick.price);
    last.c = tick.price;
    last.v = (last.v || 0) + tick.qty;
  }
  state.replay.index = chart.candles.length - 1;
  chart.setReplay(state.replay.index);
  updateQuote();
  updatePaperPanel();
  updateTickStatus();
  scheduleDraw();
  return true;
}

function updateTickStatus() {
  const tick = tickState.last;
  $('#tick-status').textContent = tick
    ? `tick ${tickState.index} / ${tickState.ticks.length} \u00b7 ${formatPrice(tick.price)} \u00b7 ${new Date(tick.t).toLocaleTimeString('en-GB')}`
    : '-';
}

function stopTickReplay() {
  if (!tickState.active) return;
  if (tickState.timer) clearInterval(tickState.timer);
  tickState.timer = null;
  tickState.active = false;
  $('#tick-play').textContent = '\u25b6 Play';
  $('#tick-controls').hidden = true;
  $('#tick-toggle').hidden = false;
  $('#replay-toggle').hidden = false;
  $('#replay-bar').classList.remove('armed');
  $('#replay-note').textContent = 'Replay hides the future so you can trade the past bar by bar.';
  state.replay.active = false;
  state.replay.index = null;
  chart.setReplay(null);
  setStreamBadge(state.streamMode === 'websocket' ? 'live' : 'polling', state.streamMode === 'websocket' ? 'live ws' : 'live');
  loadData();
}

$('#tick-toggle').addEventListener('click', startTickReplay);
$('#tick-step').addEventListener('click', () => applyTick());
$('#tick-exit').addEventListener('click', () => stopTickReplay());
$('#tick-play').addEventListener('click', () => {
  if (tickState.timer) {
    clearInterval(tickState.timer);
    tickState.timer = null;
    $('#tick-play').textContent = '\u25b6 Play';
    return;
  }
  $('#tick-play').textContent = '\u275a\u275a Pause';
  tickState.timer = setInterval(() => {
    for (let i = 0; i < 4; i++) if (!applyTick()) break;
  }, 100);
});

// --- paper trading ---------------------------------------------------------

const money = (v) => (Number.isFinite(v) ? v.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) : '-');
const qtyText = (v) => (Math.abs(v) >= 1 ? v.toFixed(4) : v.toFixed(6)).replace(/0+$/, '').replace(/\.$/, '');

function setSigned(sel, value) {
  const el = $(sel);
  if (!Number.isFinite(value)) {
    el.textContent = '-';
    el.className = '';
    return;
  }
  el.textContent = `${value >= 0 ? '+' : ''}${money(value)}`;
  el.className = value > 0 ? 'up' : value < 0 ? 'down' : '';
}

function currentMark() {
  const last = chart.lastVisible();
  return last ? last.c : null;
}

function updatePaperPanel() {
  const mark = currentMark();
  const acct = state.account;
  $('#p-equity').textContent = mark == null ? '-' : money(acct.equity(mark));
  $('#p-cash').textContent = money(acct.cash);
  $('#p-position').textContent = acct.position === 0 ? 'flat' : `${acct.position > 0 ? 'long' : 'short'} ${qtyText(Math.abs(acct.position))}`;
  $('#p-entry').textContent = acct.position === 0 ? '-' : formatPrice(acct.avgEntry);
  setSigned('#p-unrealized', mark == null ? NaN : acct.unrealizedPnl(mark));
  setSigned('#p-realized', acct.realizedPnl);
  $('#p-fees').textContent = money(acct.feesPaid);
  setSigned('#p-total', mark == null ? NaN : acct.totalPnl(mark));
  chart.setPosition({ position: acct.position, avgEntry: acct.avgEntry });
  chart.setTrades(acct.trades);
  if (state.split) {
    chart2.setPosition({ position: acct.position, avgEntry: acct.avgEntry });
    chart2.setTrades(acct.trades);
  }
  scheduleDraw();
}

function renderTradeLog() {
  const wrap = $('#trade-log');
  const trades = state.account.trades;
  if (!trades.length) {
    wrap.innerHTML = '<p class="empty">No paper trades yet.</p>';
    return;
  }
  wrap.innerHTML = [...trades]
    .reverse()
    .map((t) => {
      const time = new Date(t.time).toLocaleString('en-GB', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' });
      const pnl = t.realizedPnl
        ? `<span class="pnl ${t.realizedPnl > 0 ? 'up' : 'down'}">${t.realizedPnl > 0 ? '+' : ''}${money(t.realizedPnl)}</span>`
        : '<span class="pnl flat">open</span>';
      const pos = t.positionAfter === 0 ? 'flat' : `pos ${qtyText(t.positionAfter)}`;
      return `<div class="trade">
        <div class="trade-top">
          <span class="side ${t.side}">${t.side.toUpperCase()}</span>
          <span class="qty">${qtyText(t.qty)}</span>
          <span class="px">@ ${formatPrice(t.price)}</span>
          ${pnl}
        </div>
        <div class="trade-meta">${time} &middot; fee ${money(t.fee)} &middot; ${pos}${t.note ? ` &middot; ${t.note}` : ''}</div>
      </div>`;
    })
    .join('');
}

function placeOrder(side) {
  const mark = currentMark();
  if (mark == null) {
    setStatus('no price yet', 'error');
    return;
  }
  const input = $('#order-qty');
  let qty = Number(input.value);
  if (!Number.isFinite(qty) || qty <= 0) {
    qty = side === 'buy' ? state.account.maxBuyable(mark) : Math.abs(state.account.position);
  }
  if (!(qty > 0)) {
    setStatus(side === 'sell' ? 'nothing to sell' : 'no cash left', 'error');
    return;
  }
  try {
    const trade = state.account.marketOrder({
      side,
      qty,
      price: mark,
      time: state.replay.active ? state.candles[state.replay.index].t : Date.now(),
      note: state.replay.active ? `replay bar ${state.replay.index + 1}` : 'live',
    });
    input.value = '';
    persistAccount();
    updatePaperPanel();
    renderTradeLog();
    setStatus(`${trade.side} ${qtyText(trade.qty)} @ ${formatPrice(trade.price)}`);
  } catch (err) {
    setStatus(err.message, 'error');
  }
}

$('#buy').addEventListener('click', () => placeOrder('buy'));
$('#sell').addEventListener('click', () => placeOrder('sell'));
for (const button of $$('.order .quick button')) {
  button.addEventListener('click', () => {
    const mark = currentMark();
    if (mark == null) return;
    const frac = Number(button.dataset.frac);
    const max = state.account.maxBuyable(mark);
    $('#order-qty').value = (max * frac).toFixed(6);
  });
}

let resetArmed = null;
$('#reset-account').addEventListener('click', (event) => {
  const button = event.currentTarget;
  if (resetArmed) {
    clearTimeout(resetArmed);
    resetArmed = null;
    state.account.reset();
    persistAccount();
    updatePaperPanel();
    renderTradeLog();
    button.textContent = 'Reset account to 10,000';
    setStatus('paper account reset');
    return;
  }
  button.textContent = 'Click again to confirm reset';
  resetArmed = setTimeout(() => {
    resetArmed = null;
    button.textContent = 'Reset account to 10,000';
  }, 4000);
});

// --- tabs, symbol form, boot ----------------------------------------------

for (const button of $$('#tabs button')) {
  button.addEventListener('click', () => {
    for (const other of $$('#tabs button')) other.classList.toggle('active', other === button);
    for (const panel of $$('.panel')) panel.hidden = panel.dataset.panel !== button.dataset.panel;
    setBookVisible(button.dataset.panel === 'book');
  });
}

function setBookVisible(visible) {
  state.bookVisible = visible;
  if (visible) {
    refreshBook();
    if (!bookTimer) bookTimer = setInterval(refreshBook, 2000);
  } else if (bookTimer) {
    clearInterval(bookTimer);
    bookTimer = null;
  }
}

// --- order book ------------------------------------------------------------

let bookTimer = null;

async function refreshBook() {
  if (!state.bookVisible) return;
  try {
    const res = await fetch(`/api/depth?symbol=${encodeURIComponent(state.symbol)}&limit=20`);
    const body = await res.json();
    if (!res.ok) throw new Error(body.error || `HTTP ${res.status}`);
    renderBook(body);
  } catch (err) {
    $('#book').innerHTML = `<p class="empty">${err.message}</p>`;
  }
}

function renderBook(book) {
  const maxQty = Math.max(...book.bids.map((b) => b[1]), ...book.asks.map((a) => a[1]), 0) || 1;
  const size = (v) => v.toLocaleString('en-US', { maximumFractionDigits: v >= 100 ? 2 : 4 });
  const row = (side, price, qty) => {
    const width = Math.max(2, Math.round((qty / maxQty) * 100));
    return `<div class="book-row ${side}"><div class="bar" style="width:${width}%"></div><span>${formatPrice(
      price,
    )}</span><span>${size(qty)}</span></div>`;
  };
  const asks = book.asks.slice(0, 10).reverse();
  const bids = book.bids.slice(0, 10);
  const spread = book.spread == null ? '-' : book.spread;
  const spreadPct = book.spread == null || !book.mid ? '-' : ((book.spread / book.mid) * 100).toFixed(3);
  $('#book').innerHTML = [
    ...asks.map(([p, q]) => row('ask', p, q)),
    `<div class="book-spread"><span>spread ${typeof spread === 'number' ? formatPrice(spread) : spread}</span><span>${spreadPct}%</span></div>`,
    ...bids.map(([p, q]) => row('bid', p, q)),
  ].join('');
  $('#book-note').textContent = `${book.label} \u00b7 ${book.symbol} \u00b7 refreshes every 2s while this tab is open`;
}

// --- price alerts ----------------------------------------------------------

const alertKey = (symbol) => `opencandle.alerts.${symbol}`;

function loadAlerts() {
  state.alerts = readJSON(alertKey(state.symbol), []);
  chart.setAlerts(state.alerts);
  if (state.split) chart2.setAlerts(state.alerts);
  renderAlerts();
}

function saveAlerts() {
  writeJSON(alertKey(state.symbol), state.alerts);
  chart.setAlerts(state.alerts);
  if (state.split) chart2.setAlerts(state.alerts);
  renderAlerts();
  scheduleDraw();
}

function addAlert() {
  const price = Number($('#alert-price').value);
  if (!(price > 0)) {
    setStatus('enter a price for the alert', 'error');
    return;
  }
  const mark = currentMark();
  const direction = mark != null && price < mark ? 'below' : 'above';
  state.alerts.push({ id: `a${Date.now().toString(36)}`, price, direction, triggered: false, createdAt: Date.now() });
  $('#alert-price').value = '';
  saveAlerts();
  if (typeof Notification !== 'undefined' && Notification.permission === 'default') Notification.requestPermission().catch(() => {});
  setStatus(`alert set ${direction} ${formatPrice(price)}`);
}

function renderAlerts() {
  const wrap = $('#alert-list');
  if (!state.alerts.length) {
    wrap.innerHTML = '<p class="empty">No alerts for this symbol.</p>';
    return;
  }
  wrap.innerHTML = [...state.alerts]
    .reverse()
    .map(
      (a) => `<div class="alert-item ${a.triggered ? 'done' : ''}">
        <span class="dir">${a.direction}</span>
        <span class="px">${formatPrice(a.price)}</span>
        <span class="state">${a.triggered ? 'triggered' : 'watching'}</span>
        <button data-alert="${a.id}">x</button>
      </div>`,
    )
    .join('');
  for (const button of $$('#alert-list button[data-alert]')) {
    button.addEventListener('click', () => {
      state.alerts = state.alerts.filter((a) => a.id !== button.dataset.alert);
      saveAlerts();
    });
  }
}

function checkAlerts(price) {
  if (!Number.isFinite(price) || !state.alerts.length) return;
  const fired = state.alerts.find(
    (a) => !a.triggered && ((a.direction === 'above' && price >= a.price) || (a.direction === 'below' && price <= a.price)),
  );
  if (!fired) return;
  fired.triggered = true;
  fired.triggeredAt = Date.now();
  saveAlerts();
  const text = `${state.symbol} crossed ${formatPrice(fired.price)} (${fired.direction}), now ${formatPrice(price)}`;
  showToast(`<strong>Alert</strong> ${text}`);
  try {
    if (typeof Notification !== 'undefined' && Notification.permission === 'granted') {
      new Notification('OpenCandle alert', { body: text });
    }
  } catch {
    /* notifications are a nicety, not a dependency */
  }
  setStatus(`alert fired at ${formatPrice(price)}`);
}

$('#add-alert').addEventListener('click', addAlert);
$('#alert-price').addEventListener('keydown', (event) => {
  if (event.key === 'Enter') addAlert();
});

$('#symbol-form').addEventListener('submit', (event) => {
  event.preventDefault();
  const value = $('#symbol-input').value.trim().toUpperCase();
  if (!value) return;
  state.symbol = value;
  persistSettings();
  loadData();
});

let symbolTimer = null;
$('#symbol-input').addEventListener('input', (event) => {
  clearTimeout(symbolTimer);
  const query = event.target.value.trim();
  symbolTimer = setTimeout(async () => {
    try {
      const res = await fetch(`/api/symbols?q=${encodeURIComponent(query)}`);
      const body = await res.json();
      $('#symbol-list').innerHTML = (body.symbols || []).map((s) => `<option value="${s.symbol}"></option>`).join('');
    } catch {
      /* suggestions are a convenience, not a dependency */
    }
  }, 180);
});

window.addEventListener('resize', () => {
  chart.resize();
  if (state.split) chart2.resize();
  scheduleDraw();
});

setInterval(() => {
  if (state.split) loadData2();
}, 30000);

// A small read-only-ish handle for scripting the app from the console or a
// headless browser. Handy for screenshots and for poking at state.
window.opencandle = { state, chart, loadData, setTool, startReplay, stopReplay, stepReplay, addAlert, refreshBook };

loadSettings();
chart.setChartType(state.chartType);
buildIntervalButtons2();
setSplit(state.split);
$('#chart-type').value = state.chartType;
$('#chart-type').addEventListener('change', (event) => {
  state.chartType = event.target.value;
  chart.setChartType(state.chartType);
  if (state.split) chart2.setChartType(state.chartType);
  persistSettings();
  scheduleDraw();
});
$('#split-toggle').addEventListener('click', () => setSplit(!state.split));
$('#sidebar-toggle').addEventListener('click', () => {
  $('#sidebar').classList.toggle('open');
});
$('#shortcuts-toggle').addEventListener('click', () => {
  const panel = $('#shortcuts');
  panel.hidden = !panel.hidden;
});
buildToolRail();
buildIntervalButtons();
buildIndicatorUI();
loadData();
