// OpenCandle UI: a grid of chart panes, each with its own symbol and timeframe,
// wired to public market data, indicators, drawing tools, replay and paper trading.

import { Chart, formatPrice, formatTime, setChartLocale, setChartTheme, drawingLevelsAt, PITCHFORK_VARIANTS } from './chart.js';
import { INDICATOR_DEFS, computeIndicator, vwap } from './indicators.js';
import { PaperAccount, DEFAULT_BALANCE } from './paper.js';
import { runScript, SCRIPT_EXAMPLES } from './scripts.js';
import { runInSandbox, sandboxAvailable } from './sandbox.js';
import { data, dataMode } from './data.js';
import { STRATEGIES, runBacktest, optimize, tradesToCSV, STRATEGY_SCRIPT_EXAMPLE, walkForward, monteCarlo, scanStrategy } from './backtest.js';
import { screenMetrics, SCREENS, applyScreen, mapLimit } from './screener.js';
import { readWorkspace, WORKSPACE_PREFIX } from './workspace.js';
import { candlePatterns, supportResistance, correlationMatrix, marketBreadth } from './patterns.js';
import { applyLanguage, STRINGS, t } from './i18n.js';

const $ = (sel) => document.querySelector(sel);
// Everything that reaches innerHTML from an exchange, DexScreener, GoPlus, the
// local engine, localStorage or the user's own text goes through esc first.
const esc = (value) =>
  String(value ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const $$ = (sel) => [...document.querySelectorAll(sel)];

const INTERVAL_LIST = ['1m', '5m', '15m', '30m', '1h', '4h', '1d', '1w'];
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
  { id: 'position', icon: '\u21c5', label: 'Long / short position (risk:reward)', key: 'L', points: 2 },
  { id: 'channel', icon: '\u2225', label: 'Parallel channel', key: 'C', points: 2 },
  { id: 'pitchfork', icon: '\u03a8', label: "Andrews' pitchfork (pivot, then two swings)", key: 'K', points: 3 },
  { id: 'fibext', icon: '\u2263', label: 'Fibonacci extension (move, then pullback)', key: 'G', points: 3 },
  { id: 'brush', icon: '\u270e', label: 'Freehand', key: 'P', points: 'free' },
];

const state = {
  panes: [],
  active: 0,
  layout: 1,
  linkPanes: true,
  indicatorConfig: {},
  chartType: 'candles',
  tool: 'cursor',
  accounts: new Map(),
  alertsBySymbol: new Map(),
  replay: { active: false, index: null, timer: null, speed: 1, pane: null, fired: new Set() },
  tick: { active: false, ticks: [], index: 0, ms: 60e3, timer: null, last: null },
  bookVisible: false,
  sessions: false,
  timeZone: 'local',
  streamMode: 'websocket',
  scripts: [],
  watchlist: [],
  watchTimer: null,
};

// One config entry per indicator, seeded from its defaults. The first few are on
// so the chart has something to say on first load.
const DEFAULT_ON = new Set(['sma', 'ema', 'rsi']);
for (const [id, def] of Object.entries(INDICATOR_DEFS)) {
  state.indicatorConfig[id] = { on: DEFAULT_ON.has(id), color: def.color, ...def.defaults };
}

const STORAGE = {
  settings: 'opencandle.settings',
  drawings: (symbol, interval) => `opencandle.drawings.${symbol}.${interval}`,
  account: (symbol) => `opencandle.account.${symbol}`,
  alerts: (symbol) => `opencandle.alerts.${symbol}`,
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
    /* storage disabled: the app still works, it just forgets */
  }
};

const activePane = () => state.panes[state.active];
const clamp = (v, min, max) => Math.min(max, Math.max(min, v));

// --- rendering -------------------------------------------------------------

let drawQueued = false;
function scheduleDraw() {
  if (drawQueued) return;
  drawQueued = true;
  requestAnimationFrame(() => {
    drawQueued = false;
    syncLinkedPanes();
    for (const pane of state.panes) {
      anchorVwap(pane);
      pane.chart.render();
    }
  });
}

// With panes linked, whatever the active pane shows (scrolled, zoomed, or a
// fresh load), the others follow to the same stretch of time.
let linkKey = '';
function syncLinkedPanes() {
  if (!state.linkPanes || state.panes.length < 2 || state.replay.active) return;
  const source = activePane();
  if (!source) return;
  const win = source.chart.timeWindow();
  if (!win) return;
  const key = `${state.active}|${win.from}|${win.to}|${state.panes.map((p) => p.chart.candles.length).join(',')}`;
  if (key === linkKey) return;
  linkKey = key;
  for (const pane of state.panes) {
    if (pane !== source) pane.chart.applyTimeWindow(win.from, win.to);
  }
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

// --- panes -----------------------------------------------------------------

function buildPaneIntervals(pane) {
  pane.els.intervals.innerHTML = '';
  for (const interval of INTERVAL_LIST) {
    const button = document.createElement('button');
    button.textContent = interval;
    button.dataset.interval = interval;
    button.className = interval === pane.interval ? 'active' : '';
    button.addEventListener('click', (event) => {
      event.stopPropagation();
      if (pane.interval === interval) return;
      pane.interval = interval;
      for (const other of pane.els.intervals.querySelectorAll('button')) {
        other.classList.toggle('active', other.dataset.interval === interval);
      }
      persistSettings();
      loadPane(pane);
    });
    pane.els.intervals.appendChild(button);
  }
}

function createPane({ symbol = 'BTCUSDT', interval = '1h' } = {}) {
  const index = state.panes.length;
  const el = document.createElement('div');
  el.className = 'pane';
  el.dataset.pane = String(index);
  el.innerHTML = `
    <div class="pane-bar">
      <span class="pane-symbol"></span>
      <div class="intervals"></div>
      <span class="pane-quote"></span>
      <button class="pane-close" title="Close this pane">&times;</button>
    </div>
    <canvas></canvas>`;
  $('#chart-wrap').appendChild(el);

  const canvas = el.querySelector('canvas');
  const pointers = new Map();
  let pinch = null;
  const pane = {
    index,
    el,
    canvas,
    chart: new Chart(canvas),
    symbol,
    interval,
    candles: [],
    indicators: [],
    drawings: [],
    compares: [],
    stream: null,
    els: {
      symbol: el.querySelector('.pane-symbol'),
      intervals: el.querySelector('.intervals'),
      quote: el.querySelector('.pane-quote'),
      close: el.querySelector('.pane-close'),
    },
  };
  pane.els.symbol.textContent = `${symbol} ${interval}`;
  pane.els.close.hidden = true;
  pane.els.close.addEventListener('click', (event) => {
    event.stopPropagation();
    removePane(pane);
  });
  canvas.addEventListener('dblclick', () => {
    pane.chart.resetZoom();
    scheduleDraw();
  });
  canvas.addEventListener('pointerdown', (event) => {
    pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
    if (event.pointerType === 'touch') {
      setActive(pane);
      if (pointers.size === 2) {
        const [a, b] = [...pointers.values()];
        pinch = { distance: Math.hypot(a.x - b.x, a.y - b.y), midX: (a.x + b.x) / 2 };
        drag = null;
      } else {
        drag = { kind: 'touchpan', pane, lastX: event.clientX };
      }
      return;
    }
    if (pointers.size === 2) {
      const [a, b] = [...pointers.values()];
      pinch = { distance: Math.hypot(a.x - b.x, a.y - b.y), midX: (a.x + b.x) / 2 };
      pane.chart.pending = null;
      drag = null;
      return;
    }
    onPointerDown(pane, event);
  });
  canvas.addEventListener('pointermove', (event) => {
    const previous = pointers.get(event.pointerId);
    if (previous && pointers.size === 1 && event.pointerType !== 'mouse') {
      // One finger drags the chart; two fingers zoom it.
      const layout = pane.chart.layout();
      const bars = Math.round((previous.x - event.clientX) / layout.barW);
      if (bars !== 0) {
        pane.chart.panBy(bars);
        scheduleDraw();
      }
      pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
      return;
    }
    if (pointers.has(event.pointerId)) pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
    if (pinch && pointers.size === 2) {
      const [a, b] = [...pointers.values()];
      const distance = Math.hypot(a.x - b.x, a.y - b.y);
      if (pinch.distance > 0 && distance > 0) {
        const factor = pinch.distance / distance;
        if (Math.abs(factor - 1) > 0.015) {
          const rect = canvas.getBoundingClientRect();
          pane.chart.zoomAt(pinch.midX - rect.left, factor);
          pinch.distance = distance;
          scheduleDraw();
        }
      }
      return;
    }
    onPointerMove(pane, event);
  });
  canvas.addEventListener('pointerup', (event) => {
    pointers.delete(event.pointerId);
    if (pointers.size < 2) pinch = null;
    onPointerUp(pane, event);
  });
  canvas.addEventListener('pointercancel', (event) => {
    pointers.delete(event.pointerId);
    pinch = null;
  });



  canvas.addEventListener('pointerleave', () => {
    pane.chart.crosshair = null;
    for (const other of state.panes) other.chart.linkedTime = null;
    scheduleDraw();
  });
  canvas.addEventListener(
    'wheel',
    (event) => {
      event.preventDefault();
      const rect = canvas.getBoundingClientRect();
      pane.chart.zoomAt(event.clientX - rect.left, event.deltaY > 0 ? 1.12 : 0.88);
      scheduleDraw();
    },
    { passive: false },
  );
  // The header can change height at a breakpoint without a window resize, so
  // watch the canvas itself and keep its backing store matched to its box.
  if (typeof ResizeObserver !== 'undefined') {
    const observer = new ResizeObserver(() => {
      pane.chart.resize();
      scheduleDraw();
    });
    observer.observe(canvas);
  }
  el.addEventListener('pointerdown', () => setActive(pane), true);
  buildPaneIntervals(pane);
  state.panes.push(pane);
  pane.chart.showVolumeProfile = Boolean(state.volumeProfile);
  pane.chart.logScale = Boolean(state.logScale);
  return pane;
}

function removePane(pane) {
  if (state.panes.length <= 1) return;
  closeStream(pane);
  pane.el.remove();
  state.panes = state.panes.filter((p) => p !== pane);
  state.panes.forEach((p, i) => {
    p.index = i;
    p.el.dataset.pane = String(i);
    p.els.close.hidden = state.panes.length <= 1;
  });
  state.layout = state.panes.length;
  applyLayoutClass();
  state.active = clamp(state.active, 0, state.panes.length - 1);
  setActive(state.panes[state.active]);
  persistSettings();
  scheduleDraw();
}

function applyLayoutClass() {
  const wrap = $('#chart-wrap');
  wrap.className = `chart-wrap grid-${state.panes.length}`;
  for (const pane of state.panes) {
    pane.els.close.hidden = state.panes.length <= 1;
    pane.chart.resize();
  }
  syncLayoutButtons();
}

function syncLayoutButtons() {
  for (const button of $$('#layout button')) {
    button.classList.toggle('active', Number(button.dataset.layout) === state.panes.length);
  }
}

function setLayout(count) {
  const wanted = clamp(Number(count) || 1, 1, 4);
  while (state.panes.length > wanted) removePane(state.panes[state.panes.length - 1]);
  const presets = [
    { symbol: activePane() ? activePane().symbol : 'BTCUSDT', interval: '15m' },
    { symbol: activePane() ? activePane().symbol : 'BTCUSDT', interval: '4h' },
    { symbol: activePane() ? activePane().symbol : 'BTCUSDT', interval: '1d' },
  ];
  while (state.panes.length < wanted) {
    const preset = presets[(state.panes.length - 1) % presets.length];
    const pane = createPane(preset);
    loadPane(pane);
  }
  state.layout = state.panes.length;
  applyLayoutClass();
  persistSettings();
  scheduleDraw();
}

function setActive(pane) {
  if (pane && pane !== activePane() && $('#object-list')) setTimeout(() => renderObjectList(pane), 0);
  if (!pane || state.active === pane.index) {
    syncHeader();
    return;
  }
  state.active = pane.index;
  syncHeader();
  refreshPanels();
  scheduleDraw();
}

function syncHeader() {
  for (const p of state.panes) p.el.classList.toggle('active', p === activePane());
  const pane = activePane();
  if (!pane) return;
  $('#symbol-input').value = pane.symbol;
  for (const button of $$('#intervals button')) {
    button.classList.toggle('active', button.dataset.interval === pane.interval);
  }
  updateHeaderQuote();
  $('#source-badge').textContent = pane.sourceLabel || '';
}

// --- indicators ------------------------------------------------------------

function buildIndicatorList(candles) {
  const closes = candles.map((c) => c.c);
  const list = [];
  for (const [id, cfg] of Object.entries(state.indicatorConfig)) {
    if (!cfg.on || !closes.length) continue;
    const def = INDICATOR_DEFS[id];
    if (!def) continue;
    const computed = computeIndicator(id, closes, cfg, candles);
    const period = (def.params || []).map((param) => cfg[param.key]).join('/');
    list.push({ id, kind: def.kind, label: def.label, color: cfg.color || def.color, period, ...computed });
  }
  for (const script of state.scripts) {
    if (!script.on || !candles.length) continue;
    const result = scriptResult(script, candles);
    if (!result || !result.ok) continue;
    // An overlay shares the price scale. If the values are nowhere near price,
    // drawing them there would flatten the candles, so give them their own pane.
    const inPane = result.pane || !isPriceScale(result.lines[0].values, candles);
    list.push({
      id: `script:${script.id}`,
      kind: inPane ? 'pane' : 'overlay',
      label: script.name,
      color: script.color,
      period: '',
      lines: result.lines,
    });
  }
  return list;
}

// --- script sandbox cache ----------------------------------------------------
// Scripts run in a worker (sandbox.js), which is asynchronous, while the list
// above is rebuilt synchronously on every candle update. So results are cached
// per script and candle state; a miss returns the last result for the same
// series (padded to the current length) and starts one run in the background,
// which redraws the panes it applies to when it lands. One run per script and
// series at a time: newer requests replace the queued one instead of piling up.

const SCRIPT_CACHE_MAX = 200;
const scriptCache = new Map(); // full key -> result
const scriptLatest = new Map(); // lane -> { length, result } (last ok result)
const scriptLanes = new Map(); // lane -> { key, next: { key, candles, script } | null }

const sourceHashes = new WeakMap(); // script object -> { source, hash }

function sourceHash(script) {
  const memo = sourceHashes.get(script);
  if (memo && memo.source === script.source) return memo.hash;
  const text = script.source;
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 0x01000193);
  const hash = (h >>> 0).toString(36);
  sourceHashes.set(script, { source: text, hash });
  return hash;
}

function scriptKeys(script, candles) {
  const first = candles[0];
  const last = candles[candles.length - 1];
  // The first bar stands for the series, so two panes never borrow each other's lines.
  const lane = `${script.id}|${sourceHash(script)}|${script.color}|${script.name}|${first.t}|${first.o}|${first.c}`;
  // The last bar's prices are in the key so the forming bar's value keeps up with ticks.
  return { lane, key: `${lane}|${candles.length}|${last.t}|${last.o}|${last.h}|${last.l}|${last.c}` };
}

function rememberScriptResult(lane, key, length, result) {
  scriptCache.delete(key);
  scriptCache.set(key, result);
  while (scriptCache.size > SCRIPT_CACHE_MAX) scriptCache.delete(scriptCache.keys().next().value);
  if (result.ok) {
    scriptLatest.delete(lane);
    scriptLatest.set(lane, { length, result });
    while (scriptLatest.size > SCRIPT_CACHE_MAX) scriptLatest.delete(scriptLatest.keys().next().value);
  }
}

function startScriptRun(lane, key, candles, script) {
  scriptLanes.set(lane, { key, next: null });
  runInSandbox('indicator', script.source, candles, { color: script.color, label: script.name }).then((result) => {
    rememberScriptResult(lane, key, candles.length, result);
    const entry = scriptLanes.get(lane);
    if (entry && entry.next) startScriptRun(lane, entry.next.key, entry.next.candles, entry.next.script);
    else scriptLanes.delete(lane);
    // Redraw only panes still showing this series with this script on.
    if (!state.scripts.some((s) => s.id === script.id && s.on)) return;
    let drew = false;
    for (const pane of state.panes) {
      const known = knownCandles(pane);
      if (!known.length || scriptKeys(script, known).lane !== lane) continue;
      recomputeIndicators(pane);
      drew = true;
    }
    if (drew) scheduleDraw();
  });
}

function scriptResult(script, candles) {
  // No worker here at all (very old browsers): run on this thread, as before.
  if (!sandboxAvailable()) return runScript(script.source, candles, { color: script.color, label: script.name });
  const { lane, key } = scriptKeys(script, candles);
  if (scriptCache.has(key)) return scriptCache.get(key);
  const busy = scriptLanes.get(lane);
  if (!busy) startScriptRun(lane, key, candles, script);
  else if (busy.key !== key) busy.next = { key, candles, script };
  // Meanwhile: the last good result for this series, if it was computed on no
  // more bars than we have now (a longer one could show bars replay hides).
  const latest = scriptLatest.get(lane);
  if (!latest || latest.length > candles.length) return null;
  if (latest.length === candles.length) return latest.result;
  const pad = new Array(candles.length - latest.length).fill(null);
  return { ...latest.result, lines: latest.result.lines.map((line) => ({ ...line, values: line.values.concat(pad) })) };
}

// --- custom indicator scripts ----------------------------------------------

const SCRIPT_COLORS = ['#38bdf8', '#f472b6', '#a3e635', '#fb923c', '#c084fc'];

function median(list) {
  if (!list.length) return 0;
  const sorted = [...list].sort((a, b) => a - b);
  return sorted[Math.floor(sorted.length / 2)];
}

/** True when a script's values sit on roughly the same scale as the price. */
function isPriceScale(values, candles) {
  const price = median(candles.map((c) => c.c));
  const magnitudes = values.filter((v) => v != null).map((v) => Math.abs(v));
  if (!magnitudes.length || !price) return false;
  const mid = median(magnitudes);
  const ratio = mid / price;
  return ratio >= 0.05 && ratio <= 20;
}

function persistScripts() {
  writeJSON('opencandle.scripts', state.scripts);
}

function buildScriptUI() {
  const select = $('#script-example');
  select.innerHTML = '<option value="">load an example...</option>' +
    SCRIPT_EXAMPLES.map((ex, i) => `<option value="${i}">${esc(ex.name)}</option>`).join('');
  select.addEventListener('change', () => {
    const example = SCRIPT_EXAMPLES[Number(select.value)];
    if (!example) return;
    $('#script-name').value = example.name;
    $('#script-source').value = example.source;
    $('#script-pane').checked = example.pane;
    select.value = '';
  });
  $('#script-add').addEventListener('click', addScript);
  renderScripts();
}

async function addScript() {
  const name = $('#script-name').value.trim();
  const source = $('#script-source').value.trim();
  const error = $('#script-error');
  if (!name) {
    error.textContent = 'give the indicator a name';
    return;
  }
  if (!source) {
    error.textContent = 'the script is empty';
    return;
  }
  const pane = activePane();
  const button = $('#script-add');
  button.disabled = true;
  error.textContent = '';
  let check;
  try {
    check = await runInSandbox('indicator', source, pane.candles.length ? pane.candles : [], { color: '#38bdf8' });
  } finally {
    button.disabled = false;
  }
  if (!check.ok) {
    error.textContent = check.error;
    return;
  }
  error.textContent = '';
  const color = SCRIPT_COLORS[state.scripts.length % SCRIPT_COLORS.length];
  state.scripts.push({ id: `s${Date.now().toString(36)}`, name, source, pane: $('#script-pane').checked, color, on: true });
  persistScripts();
  $('#script-name').value = '';
  $('#script-source').value = '';
  $('#script-pane').checked = false;
  for (const p of state.panes) recomputeIndicators(p);
  renderScripts();
  scheduleDraw();
  setStatus(`added indicator ${name}`);
}

function renderScripts() {
  const wrap = $('#script-list');
  if (!state.scripts.length) {
    wrap.innerHTML = '<p class="empty">No custom indicators yet.</p>';
    return;
  }
  wrap.innerHTML = state.scripts
    .map(
      (script) => `<div class="script-item">
        <span class="swatch" style="background:${esc(script.color)}"></span>
        <span class="name">${esc(script.name)}</span>
        <span class="tag">${script.pane ? 'pane' : 'overlay'}</span>
        <button data-script-toggle="${esc(script.id)}">${script.on ? 'on' : 'off'}</button>
        <button data-script-delete="${esc(script.id)}">x</button>
      </div>`,
    )
    .join('');
  for (const button of $$('#script-list button[data-script-toggle]')) {
    button.addEventListener('click', () => {
      const script = state.scripts.find((s) => s.id === button.dataset.scriptToggle);
      script.on = !script.on;
      persistScripts();
      for (const p of state.panes) recomputeIndicators(p);
      renderScripts();
      scheduleDraw();
    });
  }
  for (const button of $$('#script-list button[data-script-delete]')) {
    button.addEventListener('click', () => {
      state.scripts = state.scripts.filter((s) => s.id !== button.dataset.scriptDelete);
      persistScripts();
      for (const p of state.panes) recomputeIndicators(p);
      renderScripts();
      scheduleDraw();
    });
  }
}

/**
 * The candles a pane may know about right now. During bar replay that is only
 * the revealed bars, so indicators, scripts and alerts cannot read the future
 * (Ichimoku's lagging line, for one, would otherwise show the next 26 closes).
 */
function knownCandles(pane) {
  if (state.replay.active && state.replay.index != null && (!state.replay.pane || state.replay.pane === pane)) {
    return pane.candles.slice(0, state.replay.index + 1);
  }
  return pane.candles;
}

function recomputeIndicators(pane) {
  const known = knownCandles(pane);
  pane.indicators = buildIndicatorList(known);
  if (state.showPatterns || state.showLevels || (pane.chart.patterns && pane.chart.patterns.length) || (pane.chart.levels && pane.chart.levels.length)) applyChartStudies(pane, known);
  pane.chart.setIndicators(pane.indicators);
  pane.vwapAnchor = -1;
  anchorVwap(pane);
}

// VWAP is anchored to the first bar in view, the way traders read it.
function anchorVwap(pane) {
  const ind = pane.indicators.find((i) => i.id === 'vwap');
  if (!ind || !pane.candles.length) {
    pane.vwapAnchor = -1;
    return;
  }
  const { start } = pane.chart.layout();
  if (start === pane.vwapAnchor) return;
  pane.vwapAnchor = start;
  ind.lines[0].values = new Array(start).fill(null).concat(vwap(pane.candles.slice(start)));
}

function buildIndicatorUI() {
  const overlays = $('#overlay-list');
  const panes = $('#pane-list');
  overlays.innerHTML = '';
  panes.innerHTML = '';
  const rows = Object.entries(INDICATOR_DEFS).sort((a, b) => a[1].label.localeCompare(b[1].label));
  for (const [id, def] of rows) {
    const cfg = state.indicatorConfig[id];
    if (!cfg) continue;
    const row = document.createElement('div');
    row.className = 'ind';
    const params = (def.params || [])
      .map(
        (param) =>
          `<input type="number" data-ind="${id}" data-param="${param.key}" value="${esc(cfg[param.key])}" min="${param.min ?? 1}" max="${param.max ?? 400}" step="${param.step ?? 1}" title="${param.label}" aria-label="${def.label} ${param.label}">`,
      )
      .join('');
    row.innerHTML = `
      <label class="ind-name">
        <input type="checkbox" data-ind="${id}" data-toggle="1" ${cfg.on ? 'checked' : ''}>
        <span>${def.label}</span>
      </label>
      <span class="params">${params}</span>
      <input type="color" class="ind-color" data-ind="${id}" data-color="1" value="${esc(cfg.color || def.color)}" title="${def.label} colour" aria-label="${def.label} colour">`;
    (def.kind === 'overlay' ? overlays : panes).appendChild(row);
  }
  for (const box of $$('input[data-ind]')) {
    box.addEventListener('change', () => {
      const id = box.dataset.ind;
      const cfg = state.indicatorConfig[id];
      if (box.dataset.toggle) cfg.on = box.checked;
      else if (box.dataset.color) cfg.color = box.value;
      else cfg[box.dataset.param] = Number(box.value) || 1;
      for (const pane of state.panes) recomputeIndicators(pane);
      persistSettings();
      scheduleDraw();
    });
  }
}

// --- data ------------------------------------------------------------------

function persistSettings() {
  writeJSON(STORAGE.settings, {
    layout: state.panes.length,
    chartType: state.chartType,
    sessions: state.sessions,
    volumeProfile: Boolean(state.volumeProfile),
    logScale: Boolean(state.logScale),
    linkPanes: Boolean(state.linkPanes),
    showPatterns: Boolean(state.showPatterns),
    showLevels: Boolean(state.showLevels),
    timeZone: state.timeZone,
    indicatorConfig: state.indicatorConfig,
    panes: state.panes.map((p) => ({ symbol: p.symbol, interval: p.interval, compares: p.compares.map((c) => ({ symbol: c.symbol, color: c.color })) })),
  });
}

function loadSettings() {
  const saved = readJSON(STORAGE.settings, null);
  if (!saved || typeof saved !== 'object') return { symbol: 'BTCUSDT', interval: '1h' };
  if (saved.indicatorConfig) {
    for (const [id, cfg] of Object.entries(saved.indicatorConfig)) {
      if (state.indicatorConfig[id]) state.indicatorConfig[id] = { ...state.indicatorConfig[id], ...cfg };
    }
  }
  if (saved.chartType) state.chartType = saved.chartType;
  if (typeof saved.sessions === 'boolean') state.sessions = saved.sessions;
  if (typeof saved.volumeProfile === 'boolean') state.volumeProfile = saved.volumeProfile;
  if (typeof saved.logScale === 'boolean') state.logScale = saved.logScale;
  if (typeof saved.linkPanes === 'boolean') state.linkPanes = saved.linkPanes;
  if (typeof saved.showPatterns === 'boolean') state.showPatterns = saved.showPatterns;
  if (typeof saved.showLevels === 'boolean') state.showLevels = saved.showLevels;
  if (saved.timeZone) state.timeZone = saved.timeZone;
  const first = (Array.isArray(saved.panes) && saved.panes[0]) || {};
  return {
    symbol: first.symbol || saved.symbol || 'BTCUSDT',
    interval: first.interval || saved.interval || '1h',
    panes: Array.isArray(saved.panes) ? saved.panes : null,
  };
}

function loadDrawings(pane) {
  pane.undo = [];
  pane.redo = [];
  pane.drawings = readJSON(STORAGE.drawings(pane.symbol, pane.interval), []);
  pane.chart.setDrawings(pane.drawings);
  pane.chart.selectedId = null;
}

const COMPARE_COLORS = ['#f472b6', '#22d3ee', '#facc15', '#a3e635'];

async function loadCompares(pane) {
  const list = [];
  const failed = [];
  for (const compare of pane.compares) {
    try {
      const body = await data.candles({ symbol: compare.symbol, interval: pane.interval, limit: 800 });
      const byTime = new Map(body.candles.map((c) => [c.t, c.c]));
      list.push({ symbol: compare.symbol, color: compare.color, byTime });
    } catch {
      failed.push(compare.symbol);
    }
  }
  pane.chart.setCompares(list);
  // A compare with no data used to sit in the list looking live. Say so.
  pane.compareErrors = failed;
  if (failed.length) setStatus(`no data for ${failed.join(', ')}`, 'error');
  if (pane === activePane()) renderCompareList(pane);
  scheduleDraw();
}

function renderCompareList(pane = activePane()) {
  const wrap = $('#compare-list');
  if (!wrap) return;
  if (!pane.compares.length) {
    wrap.innerHTML = '<p class="empty">No comparison symbols on this pane.</p>';
    return;
  }
  wrap.innerHTML = pane.compares
    .map(
      (compare) => `<div class="watch-row ${(pane.compareErrors || []).includes(compare.symbol) ? 'failed' : ''}" data-compare="${esc(compare.symbol)}">
        <span class="watch-symbol"><span class="swatch" style="background:${esc(compare.color)}"></span> ${esc(compare.symbol)}${
          (pane.compareErrors || []).includes(compare.symbol) ? ' <em>(no data)</em>' : ''
        }</span>
        <span></span>
        <span></span>
        <button class="watch-remove" data-remove-compare="${esc(compare.symbol)}" title="Remove">x</button>
      </div>`,
    )
    .join('');
  for (const button of wrap.querySelectorAll('[data-remove-compare]')) {
    button.addEventListener('click', () => {
      const pane = activePane();
      pane.compares = pane.compares.filter((c) => c.symbol !== button.dataset.removeCompare);
      renderCompareList(pane);
      persistSettings();
      loadCompares(pane);
    });
  }
}

function addCompare() {
  const input = $('#compare-symbol');
  const symbol = (input.value || '').trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
  if (!symbol) return;
  const pane = activePane();
  if (symbol === pane.symbol || pane.compares.some((c) => c.symbol === symbol)) {
    input.value = '';
    return;
  }
  pane.compares.push({ symbol, color: COMPARE_COLORS[pane.compares.length % COMPARE_COLORS.length] });
  input.value = '';
  renderCompareList(pane);
  persistSettings();
  loadCompares(pane);
  setStatus(`comparing with ${symbol}`);
}

function persistDrawings(pane) {
  writeJSON(STORAGE.drawings(pane.symbol, pane.interval), pane.drawings);
}

function accountFor(symbol) {
  if (!state.accounts.has(symbol)) {
    const saved = readJSON(STORAGE.account(symbol), null);
    state.accounts.set(symbol, saved ? PaperAccount.fromJSON(saved) : new PaperAccount({ balance: DEFAULT_BALANCE, feeRate: 0.001 }));
  }
  return state.accounts.get(symbol);
}

function persistAccount(symbol) {
  writeJSON(STORAGE.account(symbol), accountFor(symbol).toJSON());
}

function alertsFor(symbol) {
  if (!state.alertsBySymbol.has(symbol)) {
    state.alertsBySymbol.set(symbol, readJSON(STORAGE.alerts(symbol), []));
  }
  return state.alertsBySymbol.get(symbol);
}

function persistAlerts(symbol) {
  writeJSON(STORAGE.alerts(symbol), alertsFor(symbol));
}

async function loadPane(pane) {
  closeStream(pane);
  haltTicks();
  stopReplay(true);
  pane.loading = true;
  // Only the newest request may write to the pane: a slow answer for the
  // previous symbol must not land on the chart of the one picked after it.
  const token = (pane.loadToken = (pane.loadToken || 0) + 1);
  setStatus('loading candles...');
  try {
    const body = await data.candles({ symbol: pane.symbol, interval: pane.interval, limit: 800 });
    if (token !== pane.loadToken) return false;
    pane.candles = body.candles;
    pane.chart.notice = null;
    pane.sourceLabel = `${body.label} · ${body.symbol}`;
    pane.chart.setLabel(body.symbol, pane.interval);
    pane.chart.setChartType(state.chartType);
    pane.chart.setData(pane.candles);
    // A backtest belongs to the candles it ran on.
    pane.chart.setBacktest(null);
    if (pane === activePane()) clearBacktestView();
    pane.els.symbol.textContent = `${body.symbol} ${pane.interval}`;
    loadDrawings(pane);
    recomputeIndicators(pane);
    loadCompares(pane);
    pane.chart.setAlerts(alertsFor(pane.symbol));
    syncPosition(pane);
    updatePaneQuote(pane);
    const candleCount = STRINGS[uiLang()]?.n_candles;
    setStatus(candleCount ? candleCount(body.candles.length) : `${body.candles.length} candles`);
    pane.loading = false;
    pane.failed = false;
    if (pane === activePane()) {
      syncHeader();
      refreshPanels();
      if (securityTabOpen()) loadSecurity(pane);
    }
    openStream(pane);
    scheduleDraw();
    return true;
  } catch (err) {
    if (token !== pane.loadToken) return false;
    pane.loading = false;
    pane.failed = true;
    setStatus(err.message, 'error');
    showFailure(pane, err);
    return false;
  }
}

// A failed load must not leave the last symbol's price, change, feed label or
// axis sitting next to the new symbol's name. Clear all of it and let the
// canvas carry the message on its own.
function showFailure(pane, err) {
  pane.candles = [];
  pane.sourceLabel = '';
  pane.chart.setData([]);
  pane.chart.setAlerts([]);
  pane.chart.setCompares([]);
  const message = String(err.message || 'the data source did not answer');
  pane.chart.notice = {
    title: `Could not load ${pane.symbol}`,
    hint: /ticker|search box|pair/i.test(message) ? message : `${message}. Try another ticker, or pick one from the search box.`,
  };
  pane.els.quote.textContent = '';
  pane.els.quote.className = 'pane-quote';
  pane.els.symbol.textContent = '';
  if (pane === activePane()) {
    $('#last-price').textContent = '-';
    const chg = $('#last-change');
    chg.textContent = '-';
    chg.className = 'chg';
    $('#source-badge').textContent = '';
    setStreamBadge('off', 'no feed');
  }
  scheduleDraw();
}

function closeStream(pane) {
  if (pane.stream) {
    pane.stream.close();
    pane.stream = null;
  }
}

function openStream(pane) {
  closeStream(pane);
  pane.stream = data.stream(
    { symbol: pane.symbol, interval: pane.interval },
    {
      onReady: () => {
        state.streamMode = 'websocket';
        if (pane === activePane() && !state.replay.active) setStreamBadge('live', 'live');
      },
      onStatus: (mode) => {
        state.streamMode = mode;
        if (pane === activePane() && !state.replay.active) {
          setStreamBadge(mode === 'websocket' ? 'live' : mode === 'error' ? 'error' : 'polling', mode === 'websocket' ? 'live ws' : mode === 'error' ? 'stream lost' : 'polling');
        }
      },
      onCandle: (candle) => {
        if (state.replay.active || state.tick.active) return;
        if (pane.chart.upsertCandle(candle)) {
          pane.candles = pane.chart.candles;
          recomputeIndicators(pane);
          processPaperOrders(pane, candle);
          updatePaneQuote(pane);
          if (pane === activePane()) {
            updateHeaderQuote();
            updatePaperPanel();
          }
          scheduleDraw();
        }
      },
    },
  );
}

function updatePaneQuote(pane) {
  const last = pane.chart.lastVisible();
  if (!last) return;
  const change = last.o ? ((last.c - last.o) / last.o) * 100 : 0;
  pane.els.quote.textContent = `${formatPrice(last.c)} ${change >= 0 ? '+' : ''}${change.toFixed(2)}%`;
  pane.els.quote.className = `pane-quote ${change >= 0 ? 'up' : 'down'}`;
  checkAlerts(pane, last.c);
}

function updateHeaderQuote() {
  const pane = activePane();
  if (!pane) return;
  const last = pane.chart.lastVisible();
  if (!last) return;
  const change = last.o ? ((last.c - last.o) / last.o) * 100 : 0;
  $('#last-price').textContent = formatPrice(last.c);
  const chg = $('#last-change');
  chg.textContent = `${change >= 0 ? '+' : ''}${change.toFixed(2)}%`;
  chg.className = `chg ${change >= 0 ? 'up' : 'down'}`;
}

// --- tools and drawings ----------------------------------------------------

let drag = null;

function candleTimeAt(pane, index) {
  const L = pane.chart.layout();
  const i = Math.round(clamp(index, L.start, L.end - 1));
  const bar = pane.candles[i];
  return bar ? bar.t : null;
}

function pointerPoint(pane, event) {
  const p = pane.chart.pointFor(event);
  return { index: Math.round(p.index), price: p.price, x: p.x, y: p.y };
}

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
  clear.title = 'Clear all drawings on this pane';
  clear.textContent = '\u232b';
  clear.addEventListener('click', () => {
    const pane = activePane();
    pane.drawings = [];
    pane.chart.setDrawings(pane.drawings);
    pane.chart.selectedId = null;
    persistDrawings(pane);
    scheduleDraw();
  });
  rail.appendChild(clear);
}

function setTool(tool) {
  state.tool = tool;
  for (const pane of state.panes) pane.chart.pending = null;
  drag = null;
  for (const button of $$('#tool-rail button[data-tool]')) {
    button.classList.toggle('active', button.dataset.tool === tool);
  }
  for (const pane of state.panes) pane.canvas.style.cursor = tool === 'cursor' ? 'crosshair' : 'copy';
  scheduleDraw();
}

const drawingStyle = { color: '#f0b90b', width: 1.5, style: 'solid' };

const DRAWING_LABELS = {
  trend: 'Trendline',
  ray: 'Ray',
  hlevel: 'Horizontal level',
  vline: 'Vertical line',
  rect: 'Rectangle',
  fib: 'Fibonacci',
  measure: 'Measured move',
  arrow: 'Arrow',
  ellipse: 'Ellipse',
  text: 'Text note',
  brush: 'Freehand',
  position: 'Position',
  channel: 'Channel',
  pitchfork: 'Pitchfork',
  fibext: 'Fib extension',
};

function renderObjectList(pane = activePane()) {
  const wrap = $('#object-list');
  if (!wrap) return;
  if (!pane.drawings.length) {
    wrap.innerHTML = '<p class="empty">No drawings on this pane.</p>';
    return;
  }
  wrap.innerHTML = pane.drawings
    .map(
      (d) => `<div class="object-row ${d.id === pane.chart.selectedId ? 'selected' : ''}" data-object="${esc(d.id)}">
        <span class="swatch" style="background:${esc(d.color || '#c9d4e3')}"></span>
        <span class="object-name">${esc(DRAWING_LABELS[d.type] || d.type)}${d.text ? `: ${esc(d.text)}` : ''}</span>
        ${d.type === 'pitchfork' ? `<button class="watch-remove" data-fork-variant="${esc(d.id)}" title="Switch between Andrews, Schiff and modified Schiff">${esc((d.variant || 'andrews').slice(0, 3))}</button>` : ''}
        ${['hlevel', 'trend', 'ray', 'channel', 'rect', 'pitchfork'].includes(d.type) ? `<button class="watch-remove" data-alert-object="${esc(d.id)}" title="Alert when the price crosses this drawing">\u{1F514}</button>` : ''}
        <button class="watch-remove" data-delete-object="${esc(d.id)}" title="Delete">x</button>
      </div>`,
    )
    .join('');
  for (const row of wrap.querySelectorAll('.object-row')) {
    row.addEventListener('click', (event) => {
      if (event.target.closest('[data-delete-object]')) return;
      pane.chart.selectedId = row.dataset.object;
      const drawing = pane.drawings.find((d) => d.id === row.dataset.object);
      if (drawing) {
        drawingStyle.color = drawing.color || drawingStyle.color;
        drawingStyle.width = drawing.width || drawingStyle.width;
        drawingStyle.style = drawing.style || 'solid';
        $('#obj-color').value = drawingStyle.color;
        $('#obj-width').value = drawingStyle.width;
        $('#obj-style').value = drawingStyle.style;
      }
      renderObjectList(pane);
      scheduleDraw();
    });
  }
  for (const button of wrap.querySelectorAll('[data-fork-variant]')) {
    button.addEventListener('click', (event) => {
      event.stopPropagation();
      const d = pane.drawings.find((x) => x.id === button.dataset.forkVariant);
      if (!d) return;
      pushHistory(pane);
      const order = PITCHFORK_VARIANTS;
      d.variant = order[(order.indexOf(d.variant || 'andrews') + 1) % order.length];
      persistDrawings(pane);
      renderObjectList(pane);
      scheduleDraw();
    });
  }
  for (const button of wrap.querySelectorAll('[data-alert-object]')) {
    button.addEventListener('click', (event) => {
      event.stopPropagation();
      addDrawingAlert(pane, button.dataset.alertObject);
    });
  }
  for (const button of wrap.querySelectorAll('[data-delete-object]')) {
    button.addEventListener('click', () => {
      pushHistory(pane);
      pane.drawings = pane.drawings.filter((d) => d.id !== button.dataset.deleteObject);
      pane.chart.setDrawings(pane.drawings);
      if (pane.chart.selectedId === button.dataset.deleteObject) pane.chart.selectedId = null;
      persistDrawings(pane);
      renderObjectList(pane);
      scheduleDraw();
    });
  }
}

function applyDrawingStyle() {
  const pane = activePane();
  const selected = pane.drawings.find((d) => d.id === pane.chart.selectedId);
  if (selected) {
    selected.color = drawingStyle.color;
    selected.width = drawingStyle.width;
    selected.style = drawingStyle.style;
    pane.chart.setDrawings(pane.drawings);
    persistDrawings(pane);
    scheduleDraw();
  }
  renderObjectList(pane);
}

// Undo / redo for drawings: a snapshot of the pane's drawings before each change.
const HISTORY_LIMIT = 50;

function pushHistory(pane) {
  pane.undo = pane.undo || [];
  pane.undo.push(JSON.stringify(pane.drawings));
  if (pane.undo.length > HISTORY_LIMIT) pane.undo.shift();
  pane.redo = [];
}

function restoreHistory(pane, from, to) {
  if (!pane[from] || !pane[from].length) {
    setStatus(from === 'undo' ? 'nothing to undo' : 'nothing to redo');
    return;
  }
  pane[to] = pane[to] || [];
  pane[to].push(JSON.stringify(pane.drawings));
  try {
    pane.drawings = JSON.parse(pane[from].pop());
  } catch {
    return;
  }
  pane.chart.setDrawings(pane.drawings);
  pane.chart.selectedId = null;
  persistDrawings(pane);
  renderObjectList(pane);
  scheduleDraw();
  setStatus(from === 'undo' ? 'undone' : 'redone');
}

function addDrawing(pane, drawing) {
  pushHistory(pane);
  const d = {
    id: `d${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`,
    color: drawingStyle.color,
    width: drawingStyle.width,
    style: drawingStyle.style,
    ...drawing,
  };
  pane.drawings.push(d);
  pane.chart.setDrawings(pane.drawings);
  pane.chart.selectedId = d.id;
  persistDrawings(pane);
  return d;
}

function deleteSelected() {
  const pane = activePane();
  if (!pane.chart.selectedId) return;
  pushHistory(pane);
  pane.drawings = pane.drawings.filter((d) => d.id !== pane.chart.selectedId);
  pane.chart.setDrawings(pane.drawings);
  pane.chart.selectedId = null;
  persistDrawings(pane);
  scheduleDraw();
}

function onPointerDown(pane, event) {
  setActive(pane);
  const p = pointerPoint(pane, event);
  const time = candleTimeAt(pane, p.index);
  if (!time) return;
  try {
    pane.canvas.setPointerCapture?.(event.pointerId);
  } catch {
    /* synthetic pointers have no capture to take */
  }

  if (state.tool !== 'cursor') {
    const tool = TOOLS.find((t) => t.id === state.tool);
    if (!tool) return;
    if (tool.points === 'free') {
      pane.chart.pending = { type: 'brush', points: [{ t: time, price: p.price }] };
      drag = { kind: 'brush' };
      scheduleDraw();
      return;
    }
    if (tool.points === 1) {
      if (tool.id === 'hlevel') addDrawing(pane, { type: 'hlevel', price: p.price });
      else if (tool.id === 'vline') addDrawing(pane, { type: 'vline', p1: { t: time, price: p.price } });
      else addDrawing(pane, { type: 'text', p1: { t: time, price: p.price }, text: 'Note' });
      setTool('cursor');
      return;
    }
    if (!pane.chart.pending) {
      pane.chart.pending = { type: state.tool, p1: { t: time, price: p.price }, p2: { t: time, price: p.price } };
      // Remember where the press started so a drag can finish the shape on
      // release, the way every other chart does it.
      drag = { kind: 'create', pane, startX: event.clientX, startY: event.clientY };
      scheduleDraw();
      return;
    }
    pane.chart.pending.p2 = pane.chart.pending.p3 ? pane.chart.pending.p2 : { t: time, price: p.price };
    if (tool.points === 3 && !pane.chart.pending.p3) {
      // A three-point shape: the second click fixes p2, the third places p3.
      pane.chart.pending.p3 = { t: time, price: p.price };
      scheduleDraw();
      return;
    }
    if (pane.chart.pending.p3) pane.chart.pending.p3 = { t: time, price: p.price };
    addDrawing(pane, pane.chart.pending);
    pane.chart.pending = null;
    setTool('cursor');
    return;
  }

  const hit = pane.chart.hitTest(p.x, p.y);
  if (hit) {
    pushHistory(pane);
    pane.chart.selectedId = hit.drawing.id;
    drag = {
      kind: 'draw',
      pane,
      drawing: hit.drawing,
      handle: hit.handle,
      originPrice: p.price,
      start: JSON.parse(JSON.stringify(hit.drawing)),
    };
  } else {
    pane.chart.selectedId = null;
    drag = { kind: 'pan', pane, lastX: p.x };
  }
  scheduleDraw();
}

function onPointerMove(pane, event) {
  const p = pointerPoint(pane, event);
  pane.chart.crosshair = { x: p.x, y: p.y };
  const time = candleTimeAt(pane, p.index);
  for (const other of state.panes) {
    if (other !== pane) other.chart.linkedTime = state.linkPanes ? time ?? null : null;
  }

  if (pane.chart.pending && pane.chart.pending.type === 'brush' && time) {
    pane.chart.pending.points.push({ t: time, price: p.price });
  } else if (pane.chart.pending && time) {
    if (pane.chart.pending.p3) pane.chart.pending.p3 = { t: time, price: p.price };
    else pane.chart.pending.p2 = { t: time, price: p.price };
  } else if (drag && drag.kind === 'brush' && drag.pane === pane && pane.chart.pending) {
    pane.chart.pending.points.push({ t: time, price: p.price });
  } else if (drag && drag.kind === 'draw' && drag.pane === pane) {
    const d = drag.drawing;
    const deltaPrice = p.price - drag.originPrice;
    if (d.type === 'hlevel') d.price = p.price;
    else if (d.type === 'vline') d.p1 = { t: time, price: d.p1.price };
    else if (d.type === 'text') d.p1 = { t: time, price: p.price };
    else if (d.type === 'brush') {
      const dt = time - drag.start.points[0].t;
      d.points = drag.start.points.map((pt) => ({ t: pt.t + dt, price: pt.price + deltaPrice }));
    } else if (drag.handle === 2 && d.type === 'position') d.stop = p.price;
    else if (drag.handle === 2 && d.type === 'channel') d.offset = p.price - (d.p1.price + d.p2.price) / 2;
    else if (drag.handle === 2 && (d.type === 'pitchfork' || d.type === 'fibext')) d.p3 = { t: time, price: p.price };
    else if (drag.handle === 0) d.p1 = { t: time, price: p.price };
    else if (drag.handle === 1) d.p2 = { t: time, price: p.price };
    else {
      d.p1 = { t: drag.start.p1.t, price: drag.start.p1.price + deltaPrice };
      d.p2 = { t: drag.start.p2.t, price: drag.start.p2.price + deltaPrice };
      if (drag.start.p3) d.p3 = { t: drag.start.p3.t, price: drag.start.p3.price + deltaPrice };
      // A position's stop is an absolute price: it moves with the box.
      if (d.type === 'position' && Number.isFinite(drag.start.stop)) d.stop = drag.start.stop + deltaPrice;
    }
  } else if (drag && drag.kind === 'pan' && drag.pane === pane) {
    const L = pane.chart.layout();
    const bars = Math.round((drag.lastX - p.x) / L.barW);
    if (bars !== 0) {
      pane.chart.panBy(bars);
      drag.lastX = p.x;
    }
  }
  scheduleDraw();
}

function onPointerUp(pane, event) {
  // Two ways to draw a two-point shape: drag it out, or click once for the
  // first point and again for the second. A press that moved is a drag.
  if (drag && drag.kind === 'create' && drag.pane === pane && pane.chart.pending && event) {
    const moved = Math.hypot(event.clientX - drag.startX, event.clientY - drag.startY);
    const tool = TOOLS.find((t) => t.id === pane.chart.pending.type);
    if (moved > 4 && tool && tool.points === 3 && !pane.chart.pending.p3) {
      // Dragged out the first leg: the next click places the third point.
      pane.chart.pending.p3 = { ...pane.chart.pending.p2 };
      drag = null;
      return;
    }
    if (moved > 4) {
      addDrawing(pane, pane.chart.pending);
      pane.chart.pending = null;
      setTool('cursor');
      drag = null;
      return;
    }
  }
  if (drag && drag.kind === 'draw' && drag.pane === pane) {
    // A click that only selected a drawing changed nothing: drop its undo step.
    if (pane.undo && pane.undo[pane.undo.length - 1] === JSON.stringify(pane.drawings)) pane.undo.pop();
    persistDrawings(pane);
  }
  if (drag && drag.kind === 'brush' && drag.pane === pane && pane.chart.pending) {
    if (pane.chart.pending.points.length > 2) addDrawing(pane, pane.chart.pending);
    pane.chart.pending = null;
    setTool('cursor');
  }
  drag = null;
}

window.addEventListener('keydown', (event) => {
  if (event.target instanceof HTMLInputElement || event.target instanceof HTMLTextAreaElement) return;
  const key = event.key.toLowerCase();
  if ((event.ctrlKey || event.metaKey) && (key === 'z' || key === 'y')) {
    event.preventDefault();
    if (key === 'y' || event.shiftKey) restoreHistory(activePane(), 'redo', 'undo');
    else restoreHistory(activePane(), 'undo', 'redo');
    return;
  }
  // Ctrl/Cmd shortcuts belong to the browser (copy, find...), not to the tool keys.
  if (event.ctrlKey || event.metaKey || event.altKey) return;
  if (key === 'escape') {
    if ($('#shortcuts') && !$('#shortcuts').hidden) toggleShortcuts(false);
    for (const pane of state.panes) pane.chart.pending = null;
    setTool('cursor');
    return;
  }
  if (key === 'delete' || key === 'backspace') {
    event.preventDefault();
    deleteSelected();
    return;
  }
  if (key === 'arrowleft' || key === 'arrowright') {
    activePane().chart.panBy(key === 'arrowleft' ? 3 : -3);
    scheduleDraw();
    return;
  }
  if (key === '?') {
    toggleShortcuts();
    return;
  }
  const match = TOOLS.find((t) => t.key && t.key.toLowerCase() === key && t.id !== 'cursor');
  if (match) setTool(match.id);
});

// "?" (or the Keys button) lists every shortcut, built from the tool list so
// it cannot drift from what the keys actually do.
function toggleShortcuts(force) {
  let box = $('#shortcuts');
  if (!box) {
    box = document.createElement('div');
    box.id = 'shortcuts';
    box.className = 'shortcut-sheet';
    box.hidden = true;
    box.setAttribute('role', 'dialog');
    box.setAttribute('aria-label', 'Keyboard shortcuts');
    const rows = [
      ...TOOLS.filter((t) => t.key && t.id !== 'cursor').map((t) => [t.key, t.label]),
      ['Esc', 'Cancel the drawing, back to the cursor'],
      ['Delete', 'Remove the selected drawing'],
      ['Ctrl+Z / Ctrl+Shift+Z', 'Undo / redo drawings'],
      ['\u2190 \u2192', 'Pan'],
      ['Wheel / pinch', 'Zoom'],
      ['?', 'This list'],
    ];
    box.innerHTML = `<div class="shortcuts-card"><h3>Keyboard shortcuts</h3><table>${rows
      .map(([k, label]) => `<tr><td><kbd>${esc(k)}</kbd></td><td>${esc(label)}</td></tr>`)
      .join('')}</table><button id="shortcuts-close">Close</button></div>`;
    document.body.appendChild(box);
    box.addEventListener('click', (event) => {
      if (event.target === box || event.target.id === 'shortcuts-close') toggleShortcuts(false);
    });
  }
  box.hidden = force === undefined ? !box.hidden : !force;
}

// --- bar replay ------------------------------------------------------------

function updateReplayStatus() {
  const pane = activePane();
  const i = state.replay.index;
  const total = pane.candles.length;
  const bar = pane.candles[i];
  $('#replay-status').textContent = bar ? `bar ${i + 1} / ${total} · ${formatTime(bar.t, pane.interval, true)}` : `bar - / ${total}`;
}

function startReplay() {
  const pane = activePane();
  if (state.tick.active) return;
  if (pane.candles.length < 60) {
    setStatus('not enough history to replay', 'error');
    return;
  }
  const start = Math.max(30, pane.candles.length - 120);
  state.replay.active = true;
  state.replay.index = start;
  state.replay.pane = pane;
  state.replay.fired = new Set();
  pane.chart.setReplay(start);
  recomputeIndicators(pane);
  $('#replay-toggle').hidden = true;
  $('#tick-toggle').hidden = true;
  $('#replay-controls').hidden = false;
  $('#replay-bar').classList.add('armed');
  $('#replay-note').textContent = t(uiLang(), 'replay_note_hidden');
  setStreamBadge('polling', 'replay');
  updateReplayStatus();
  updatePaneQuote(pane);
  updateHeaderQuote();
  updatePaperPanel();
  scheduleDraw();
}

function stopReplay(silent = false) {
  if (state.replay.timer) clearInterval(state.replay.timer);
  const wasActive = state.replay.active;
  const replayPane = state.replay.pane;
  state.replay.timer = null;
  state.replay.active = false;
  state.replay.index = null;
  state.replay.pane = null;
  state.replay.fired = new Set();
  for (const pane of state.panes) pane.chart.setReplay(null);
  // Bring the indicators back to the full history the replay was hiding.
  if (wasActive && !silent && replayPane && replayPane.candles.length) recomputeIndicators(replayPane);
  $('#replay-toggle').hidden = false;
  $('#tick-toggle').hidden = false;
  $('#replay-controls').hidden = true;
  $('#replay-bar').classList.remove('armed');
  $('#replay-play').textContent = '\u25b6 Play';
  $('#replay-note').textContent = t(uiLang(), 'replay_hint');
  if (!silent) {
    setStreamBadge(state.streamMode === 'websocket' ? 'live' : 'polling', state.streamMode === 'websocket' ? 'live ws' : 'live');
    updateHeaderQuote();
    updatePaperPanel();
    scheduleDraw();
  }
}

function stepReplay(delta) {
  if (!state.replay.active) return;
  // The replay belongs to the pane it started on, even if another pane is clicked meanwhile.
  const pane = state.replay.pane || activePane();
  const next = clamp(state.replay.index + delta, 29, pane.candles.length - 1);
  if (next === state.replay.index && delta > 0) {
    if (state.replay.timer) clearInterval(state.replay.timer);
    state.replay.timer = null;
    $('#replay-play').textContent = '\u25b6 Play';
  }
  const before = state.replay.index;
  state.replay.index = next;
  pane.chart.setReplay(next);
  recomputeIndicators(pane);
  // Each bar the replay reveals is a bar that can fill pending orders and brackets.
  for (let i = before + 1; i <= next; i++) processPaperOrders(pane, pane.candles[i]);
  updateReplayStatus();
  // The pane header quote has to move with the replay bar, or it sits there
  // showing the live close while the chart is 100 bars back.
  updatePaneQuote(pane);
  updateHeaderQuote();
  updatePaperPanel();
  scheduleDraw();
}

// --- tick replay -----------------------------------------------------------

async function startTickReplay() {
  if (state.tick.active) return;
  const pane = activePane();
  setStatus('loading trades...');
  try {
    const body = await data.ticks({ symbol: pane.symbol, pages: 8 });
    const ticks = body.ticks || [];
    if (ticks.length < 20) throw new Error('not enough trades to replay yet');
    const ms = INTERVAL_MS[pane.interval];
    const firstBucket = Math.floor(ticks[0].t / ms) * ms;
    const base = pane.candles.filter((c) => c.t < firstBucket);
    if (base.length < 30) throw new Error('not enough candles before the trades');
    stopReplay(true);

    state.tick.active = true;
    state.tick.ticks = ticks;
    state.tick.index = 0;
    state.tick.ms = ms;
    state.tick.last = null;

    pane.chart.setData(base);
    pane.candles = pane.chart.candles;
    recomputeIndicators(pane);
    pane.chart.setReplay(base.length - 1);
    state.replay.active = true;
    state.replay.index = base.length - 1;
    state.replay.pane = pane;
    state.replay.fired = new Set();

    $('#tick-toggle').hidden = true;
    $('#replay-toggle').hidden = true;
    $('#tick-controls').hidden = false;
    $('#replay-bar').classList.add('armed');
    $('#replay-note').textContent = t(uiLang(), 'replay_note_ticks');
    setStreamBadge('polling', 'tick replay');
    applyTick();
    setStatus(`${ticks.length} trades`);
  } catch (err) {
    setStatus(err.message, 'error');
  }
}

function applyTick() {
  if (!state.tick.active) return false;
  if (state.tick.index >= state.tick.ticks.length) {
    stopTickReplay();
    return false;
  }
  const pane = state.replay.pane || activePane();
  const tick = state.tick.ticks[state.tick.index++];
  state.tick.last = tick;
  const bucket = Math.floor(tick.t / state.tick.ms) * state.tick.ms;
  const candles = pane.chart.candles;
  const last = candles[candles.length - 1];
  if (!last || bucket > last.t) {
    pane.chart.upsertCandle({ t: bucket, o: tick.price, h: tick.price, l: tick.price, c: tick.price, v: tick.qty });
    pane.candles = pane.chart.candles;
    state.replay.index = pane.candles.length - 1;
    recomputeIndicators(pane);
  } else {
    last.h = Math.max(last.h, tick.price);
    last.l = Math.min(last.l, tick.price);
    last.c = tick.price;
    last.v = (last.v || 0) + tick.qty;
  }
  state.replay.index = pane.chart.candles.length - 1;
  pane.chart.setReplay(state.replay.index);
  const forming = pane.chart.candles[state.replay.index];
  // A tick is a one-price bar: test pending orders against the trade price itself.
  processPaperOrders(pane, { t: tick.t, o: tick.price, h: tick.price, l: tick.price, c: tick.price, v: tick.qty }, forming && forming.t);
  updatePaneQuote(pane);
  updateHeaderQuote();
  updatePaperPanel();
  updateTickStatus();
  scheduleDraw();
  return true;
}

function updateTickStatus() {
  const tick = state.tick.last;
  $('#tick-status').textContent = tick
    ? `tick ${state.tick.index} / ${state.tick.ticks.length} \u00b7 ${formatPrice(tick.price)} \u00b7 ${new Date(tick.t).toLocaleTimeString('en-GB')}`
    : '-';
}

/** Stop the tick replay's timer and controls without reloading anything. */
function haltTicks() {
  if (!state.tick.active) return false;
  if (state.tick.timer) clearInterval(state.tick.timer);
  state.tick.timer = null;
  state.tick.active = false;
  $('#tick-play').textContent = '\u25b6 Play';
  $('#tick-controls').hidden = true;
  $('#tick-toggle').hidden = false;
  $('#replay-toggle').hidden = false;
  $('#replay-bar').classList.remove('armed');
  $('#replay-note').textContent = t(uiLang(), 'replay_hint');
  state.replay.active = false;
  state.replay.index = null;
  state.replay.pane = null;
  return true;
}

function stopTickReplay() {
  if (!state.tick.active) return;
  const pane = state.replay.pane || activePane();
  haltTicks();
  setStreamBadge(state.streamMode === 'websocket' ? 'live' : 'polling', state.streamMode === 'websocket' ? 'live ws' : 'live');
  loadPane(pane);
}

// --- paper trading ---------------------------------------------------------

const money = (v) =>
  Number.isFinite(v) ? (Math.abs(v) < 0.005 ? 0 : v).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) : '-';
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
  const pane = activePane();
  const last = pane.chart.lastVisible();
  return last ? last.c : null;
}

function currentAccount() {
  return accountFor(activePane().symbol);
}

function syncPosition(pane) {
  const acct = accountFor(pane.symbol);
  pane.chart.setPosition({ position: acct.position, avgEntry: acct.avgEntry, orders: acct.orders || [], bracket: acct.bracket || null });
  pane.chart.setTrades(acct.trades);
}

function syncAllPositions() {
  for (const pane of state.panes) syncPosition(pane);
}

const QUOTE_SUFFIXES = ['FDUSD', 'USDT', 'USDC', 'BUSD', 'TUSD', 'USD', 'EUR', 'TRY', 'BTC', 'ETH', 'BNB'];

function baseAsset(symbol) {
  const raw = String(symbol || '').toUpperCase();
  for (const quote of QUOTE_SUFFIXES) {
    if (raw.length > quote.length && raw.endsWith(quote)) return raw.slice(0, -quote.length);
  }
  return raw;
}

function updatePaperPanel() {
  const mark = currentMark();
  const acct = currentAccount();
  $('#p-equity').textContent = mark == null ? '-' : money(acct.equity(mark));
  $('#p-cash').textContent = money(acct.cash);
  $('#p-position').textContent = acct.position === 0 ? 'flat' : `${acct.position > 0 ? 'long' : 'short'} ${qtyText(Math.abs(acct.position))}`;
  $('#p-entry').textContent = acct.position === 0 ? '-' : formatPrice(acct.avgEntry);
  setSigned('#p-unrealized', mark == null ? NaN : acct.unrealizedPnl(mark));
  setSigned('#p-realized', acct.realizedPnl);
  $('#p-fees').textContent = money(acct.feesPaid);
  setSigned('#p-total', mark == null ? NaN : acct.totalPnl(mark));
  $('#paper-symbol').textContent = activePane().symbol;
  // The order box takes a base-asset amount, so name the asset instead of
  // leaving "quantity in BTC" in front of someone trading ETH.
  $('#order-qty').placeholder = `quantity in ${baseAsset(activePane().symbol)}`;
  syncAllPositions();
  scheduleDraw();
}

function renderTradeLog() {
  const wrap = $('#trade-log');
  const trades = currentAccount().trades;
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
        <div class="trade-meta">${time} &middot; fee ${money(t.fee)} &middot; ${pos}${t.note ? ` &middot; ${esc(t.note)}` : ''}</div>
      </div>`;
    })
    .join('');
}

const numberOrNull = (sel) => {
  const raw = $(sel).value.trim();
  if (raw === '') return null;
  const v = Number(raw);
  return Number.isFinite(v) && v > 0 ? v : NaN;
};

/** Time to stamp on an order or a fill: the replay bar while replaying, the wall clock otherwise. */
function orderTime(pane) {
  return state.replay.active && state.replay.index != null && pane.candles[state.replay.index] ? pane.candles[state.replay.index].t : Date.now();
}

function placeOrder(side) {
  const mark = currentMark();
  if (mark == null) {
    setStatus('no price yet', 'error');
    return;
  }
  const pane = activePane();
  const symbol = pane.symbol;
  const acct = currentAccount();
  const type = $('#order-type').value;
  const stopLoss = numberOrNull('#order-sl');
  const takeProfit = numberOrNull('#order-tp');
  if (Number.isNaN(stopLoss) || Number.isNaN(takeProfit)) {
    setStatus('stop loss and take profit must be positive prices', 'error');
    return;
  }
  const input = $('#order-qty');
  try {
    if (type === 'market') {
      let qty = Number(input.value);
      if (!Number.isFinite(qty) || qty <= 0) qty = side === 'buy' ? acct.maxBuyable(mark) : Math.abs(acct.position);
      if (!(qty > 0)) {
        setStatus(side === 'sell' ? 'nothing to sell' : 'no cash left', 'error');
        return;
      }
      const trade = acct.marketOrder({
        side,
        qty,
        price: mark,
        time: orderTime(pane),
        note: state.replay.active ? `replay bar ${state.replay.index + 1}` : 'live',
      });
      // A market order with SL / TP attaches them to the position it leaves behind.
      if ((stopLoss != null || takeProfit != null) && acct.position !== 0) {
        acct.setBracket({ stopLoss, takeProfit, mark, time: orderTime(pane) });
      }
      setStatus(`${trade.side} ${qtyText(trade.qty)} @ ${formatPrice(trade.price)}`);
    } else {
      const price = numberOrNull('#order-price');
      if (!(price > 0)) {
        setStatus(`a ${type} order needs a price`, 'error');
        return;
      }
      let qty = Number(input.value);
      if (!Number.isFinite(qty) || qty <= 0) qty = side === 'buy' ? acct.maxBuyable(price) : Math.abs(acct.position);
      if (!(qty > 0)) {
        setStatus('enter a quantity', 'error');
        return;
      }
      const order = acct.placeOrder({
        type,
        side,
        qty,
        price,
        stopLoss,
        takeProfit,
        mark,
        time: orderTime(pane),
        note: state.replay.active ? `replay bar ${state.replay.index + 1}` : 'live',
      });
      setStatus(`${order.type} ${order.side} ${qtyText(order.qty)} @ ${formatPrice(order.price)} placed`);
    }
    input.value = '';
    persistAccount(symbol);
    updatePaperPanel();
    renderTradeLog();
    renderOrders();
  } catch (err) {
    setStatus(err.message, 'error');
  }
}

/** Feed one bar to the pane's paper account, so pending orders and brackets can fill. */
function processPaperOrders(pane, candle, barTime = null) {
  if (!candle) return;
  const acct = accountFor(pane.symbol);
  if (!(acct.orders && acct.orders.length) && !acct.bracket) return;
  const events = acct.processCandle(candle, barTime != null ? { time: barTime } : {});
  if (!events.length) return;
  persistAccount(pane.symbol);
  for (const event of events) {
    const what = event.kind === 'stop' ? 'stop loss' : event.kind === 'target' ? 'take profit' : event.kind === 'rejected' ? 'order rejected' : 'order filled';
    const detail = event.trade ? `${event.trade.side} ${qtyText(event.trade.qty)} @ ${formatPrice(event.trade.price)}` : event.reason || '';
    showToast(`<strong>${esc(pane.symbol)} ${esc(what)}</strong> ${esc(detail)}`);
  }
  if (pane === activePane()) {
    updatePaperPanel();
    renderTradeLog();
    renderOrders();
  } else syncPosition(pane);
}

function renderOrders() {
  const wrap = $('#order-list');
  if (!wrap) return;
  const acct = currentAccount();
  const rows = [];
  if (acct.bracket && acct.position) {
    const b = acct.bracket;
    rows.push(`<div class="order-row"><span>${b.trailPct != null ? `trailing ${esc(String(b.trailPct))}%` : 'bracket'}</span><span>${b.stopLoss != null ? `SL ${esc(formatPrice(b.stopLoss))}` : ''} ${b.takeProfit != null ? `TP ${esc(formatPrice(b.takeProfit))}` : ''}</span><button data-clear-bracket="1" title="Remove stop loss and take profit">x</button></div>`);
  }
  for (const order of acct.orders || []) {
    const extras = [order.stopLoss != null && `SL ${formatPrice(order.stopLoss)}`, order.takeProfit != null && `TP ${formatPrice(order.takeProfit)}`].filter(Boolean).join(' ');
    rows.push(`<div class="order-row"><span class="side ${esc(order.side)}">${esc(order.type)} ${esc(order.side)}</span><span>${esc(qtyText(order.qty))} @ ${esc(formatPrice(order.price))} ${esc(extras)}</span><button data-cancel-order="${esc(order.id)}" title="Cancel">x</button></div>`);
  }
  wrap.innerHTML = rows.length ? rows.join('') : '<p class="empty">No pending orders.</p>';
  for (const button of wrap.querySelectorAll('[data-cancel-order]')) {
    button.addEventListener('click', () => {
      currentAccount().cancelOrder(Number(button.dataset.cancelOrder));
      persistAccount(activePane().symbol);
      renderOrders();
      updatePaperPanel();
    });
  }
  for (const button of wrap.querySelectorAll('[data-clear-bracket]')) {
    button.addEventListener('click', () => {
      currentAccount().clearBracket();
      persistAccount(activePane().symbol);
      renderOrders();
      updatePaperPanel();
    });
  }
}

function setBracketFromInputs() {
  const acct = currentAccount();
  const stopLoss = numberOrNull('#order-sl');
  const takeProfit = numberOrNull('#order-tp');
  if (Number.isNaN(stopLoss) || Number.isNaN(takeProfit) || (stopLoss == null && takeProfit == null)) {
    setStatus('enter a stop loss and/or take profit price first', 'error');
    return;
  }
  try {
    acct.setBracket({ stopLoss, takeProfit, mark: currentMark(), time: orderTime(activePane()) });
    persistAccount(activePane().symbol);
    renderOrders();
    updatePaperPanel();
    setStatus('stop loss / take profit set');
  } catch (err) {
    setStatus(err.message, 'error');
  }
}

// --- alerts ----------------------------------------------------------------

const ALERT_LOG_KEY = 'opencandle.alertlog';

function alertLog() {
  if (!state.alertLog) state.alertLog = readJSON(ALERT_LOG_KEY, []);
  return state.alertLog;
}

function pushAlertLog(entry) {
  const log = alertLog();
  log.unshift(entry);
  state.alertLog = log.slice(0, 100);
  writeJSON(ALERT_LOG_KEY, state.alertLog);
  renderAlertLog();
}

function renderAlertLog() {
  const wrap = $('#alert-log');
  if (!wrap) return;
  const log = alertLog();
  if (!log.length) {
    wrap.innerHTML = '<p class="empty">Nothing has fired yet.</p>';
    return;
  }
  wrap.innerHTML = log
    .map((entry) => {
      const when = new Date(entry.at).toLocaleString('en-GB', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' });
      return `<div class="alert-log-row"><span class="when">${when}</span><span>${esc(entry.message)}</span></div>`;
    })
    .join('');
}

/** Newest value of one configured indicator on a pane, or null. */
function indicatorValue(pane, id) {
  const cfg = state.indicatorConfig[id];
  const candles = knownCandles(pane);
  if (!cfg || !candles.length) return null;
  const computed = computeIndicator(id, candles.map((c) => c.c), cfg, candles);
  const line = computed.lines && computed.lines[0];
  if (!line) return null;
  for (let i = line.values.length - 1; i >= 0; i--) if (line.values[i] != null) return line.values[i];
  return null;
}

function fireAlert(pane, alert, text) {
  // An alert crossed during replay is shown, but stays armed for the live market:
  // a level hit 100 bars ago must not use up the alert set for tomorrow.
  if (state.replay.active) {
    state.replay.fired.add(alert.id);
    showToast(`<strong>Alert (replay)</strong> ${esc(text)}`);
    return;
  }
  alert.triggered = true;
  alert.triggeredAt = Date.now();
  persistAlerts(pane.symbol);
  pane.chart.setAlerts(alertsFor(pane.symbol));
  showToast(`<strong>Alert</strong> ${esc(text)}`);
  try {
    if (typeof Notification !== 'undefined' && Notification.permission === 'granted') {
      new Notification('OpenCandle alert', { body: text });
    }
  } catch {
    /* notifications are a nicety, not a dependency */
  }
  pushAlertLog({ at: Date.now(), symbol: pane.symbol, message: text });
  setStatus('alert fired');
  renderAlerts();
  scheduleDraw();
}

/** Alert when the price crosses a drawing: a level, a trendline or ray, a channel or a zone edge. */
function addDrawingAlert(pane, drawingId) {
  const drawing = pane.drawings.find((d) => d.id === drawingId);
  const last = pane.chart.lastVisible();
  if (!drawing || !last) return;
  const levels = drawingLevelsAt(drawing, last.t);
  if (!levels.length) {
    setStatus('that drawing has no price at the current bar yet', 'error');
    return;
  }
  const list = alertsFor(pane.symbol);
  list.push({
    id: `a${Date.now().toString(36)}${Math.random().toString(36).slice(2, 5)}`,
    kind: 'drawing',
    drawingId,
    interval: pane.interval,
    label: DRAWING_LABELS[drawing.type] || drawing.type,
    direction: 'cross',
    sides: levels.map((level) => Math.sign(last.c - level)),
    createdAt: Date.now(),
    triggered: false,
  });
  persistAlerts(pane.symbol);
  renderAlerts();
  setStatus(`alert set: price crossing the ${(DRAWING_LABELS[drawing.type] || drawing.type).toLowerCase()}`);
}

function checkAlerts(pane, price) {
  const list = alertsFor(pane.symbol);
  if (!list.length) return;
  let fired = false;

  const bar = pane.chart.lastVisible();
  for (const alert of list) {
    if (alert.kind !== 'drawing' || alert.triggered || alert.interval !== pane.interval || !bar || !Number.isFinite(price)) continue;
    if (state.replay.active && state.replay.fired.has(alert.id)) continue;
    const drawing = pane.drawings.find((d) => d.id === alert.drawingId);
    if (!drawing) continue;
    const levels = drawingLevelsAt(drawing, bar.t);
    const sides = levels.map((level) => Math.sign(price - level));
    const before = Array.isArray(alert.sides) ? alert.sides : [];
    const crossed = sides.findIndex((side, i) => side !== 0 && before[i] != null && before[i] !== 0 && side !== before[i]);
    if (!state.replay.active) alert.sides = sides;
    if (crossed >= 0) {
      fireAlert(pane, alert, `${pane.symbol} crossed the ${alert.label.toLowerCase()} at ${formatPrice(levels[crossed])}, now ${formatPrice(price)}`);
      fired = true;
    }
  }

  if (Number.isFinite(price)) {
    const priceAlert = list.find(
      (a) => !a.triggered && !(state.replay.active && state.replay.fired.has(a.id)) && (!a.kind || a.kind === 'price') && ((a.direction === 'above' && price >= a.price) || (a.direction === 'below' && price <= a.price)),
    );
    if (priceAlert) {
      fireAlert(pane, priceAlert, `${pane.symbol} crossed ${formatPrice(priceAlert.price)} (${priceAlert.direction}), now ${formatPrice(price)}`);
      fired = true;
    }
  }

  for (const alert of list) {
    if (alert.triggered || alert.kind !== 'indicator') continue;
    if (state.replay.active && state.replay.fired.has(alert.id)) continue;
    const value = indicatorValue(pane, alert.indicator);
    if (value == null) continue;
    const hit = alert.direction === 'above' ? value >= alert.level : value <= alert.level;
    if (!hit) continue;
    const label = (INDICATOR_DEFS[alert.indicator] && INDICATOR_DEFS[alert.indicator].label) || alert.indicator;
    fireAlert(pane, alert, `${pane.symbol} ${label} ${alert.direction === 'above' ? 'rose above' : 'fell below'} ${alert.level} (now ${value.toFixed(2)})`);
    fired = true;
  }
  void fired;
}

function addAlert() {
  const pane = activePane();
  const kind = $('#alert-kind').value;
  const level = Number($('#alert-price').value);
  if (!Number.isFinite(level)) {
    setStatus('enter a price or a level for the alert', 'error');
    return;
  }
  const list = alertsFor(pane.symbol);
  if (kind === 'indicator') {
    const indicator = $('#alert-indicator').value;
    if (!indicator) {
      setStatus('pick an indicator first', 'error');
      return;
    }
    const direction = $('#alert-direction').value;
    list.push({ id: `a${Date.now().toString(36)}`, kind: 'indicator', indicator, level, direction, triggered: false, createdAt: Date.now() });
    setStatus(`alert set: ${indicator} ${direction} ${level}`);
  } else {
    const mark = currentMark();
    const direction = mark != null && level < mark ? 'below' : 'above';
    list.push({ id: `a${Date.now().toString(36)}`, kind: 'price', price: level, direction, triggered: false, createdAt: Date.now() });
    setStatus(`alert set ${direction} ${formatPrice(level)}`);
  }
  $('#alert-price').value = '';
  persistAlerts(pane.symbol);
  pane.chart.setAlerts(list);
  if (typeof Notification !== 'undefined' && Notification.permission === 'default') Notification.requestPermission().catch(() => {});
  renderAlerts();
  scheduleDraw();
}

function renderAlerts() {
  const wrap = $('#alert-list');
  const list = alertsFor(activePane().symbol);
  if (!list.length) {
    wrap.innerHTML = '<p class="empty">No alerts for this symbol.</p>';
    return;
  }
  wrap.innerHTML = [...list]
    .reverse()
    .map((a) => {
      const label =
        a.kind === 'indicator' ? `${(INDICATOR_DEFS[a.indicator] && INDICATOR_DEFS[a.indicator].label) || a.indicator}` : a.kind === 'drawing' ? `${a.label || 'drawing'} (${a.interval})` : 'price';
      const level = a.kind === 'indicator' ? a.level : a.kind === 'drawing' ? '' : formatPrice(a.price);
      return `<div class="alert-item ${a.triggered ? 'done' : ''}">
        <span class="dir">${esc(a.direction)}</span>
        <span class="px">${esc(label)} ${esc(level)}</span>
        <span class="state">${a.triggered ? 'triggered' : 'watching'}</span>
        <button data-alert="${esc(a.id)}">x</button>
      </div>`;
    })
    .join('');
  for (const button of $$('#alert-list button[data-alert]')) {
    button.addEventListener('click', () => {
      const symbol = activePane().symbol;
      const next = alertsFor(symbol).filter((a) => a.id !== button.dataset.alert);
      state.alertsBySymbol.set(symbol, next);
      persistAlerts(symbol);
      for (const pane of state.panes) if (pane.symbol === symbol) pane.chart.setAlerts(next);
      renderAlerts();
      scheduleDraw();
    });
  }
}

// --- order book ------------------------------------------------------------

let bookTimer = null;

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

async function refreshBook() {
  // Nobody is looking: skip the request instead of polling an exchange every 2s.
  if (typeof document !== 'undefined' && document.hidden) return;
  if (!state.bookVisible) return;
  try {
    const body = await data.depth({ symbol: activePane().symbol, limit: 20 });
    renderBook(body);
  } catch (err) {
    $('#book').innerHTML = `<p class="empty">${esc(err.message)}</p>`;
  }
}

function renderBook(book) {
  const maxQty = Math.max(...book.bids.map((b) => b[1]), ...book.asks.map((a) => a[1]), 0) || 1;
  const size = (v) => v.toLocaleString('en-US', { maximumFractionDigits: v >= 100 ? 2 : 4 });
  const row = (side, price, qty) => {
    const width = Math.max(2, Math.round((qty / maxQty) * 100));
    return `<div class="book-row ${side}"><div class="bar" style="width:${width}%"></div><span>${formatPrice(price)}</span><span>${size(qty)}</span></div>`;
  };
  const asks = book.asks.slice(0, 10).reverse();
  const bids = book.bids.slice(0, 10);
  const spread = book.spread == null ? '-' : formatPrice(book.spread);
  const spreadPct = book.spread == null || !book.mid ? '-' : ((book.spread / book.mid) * 100).toFixed(3);
  $('#book').innerHTML = [
    ...asks.map(([p, q]) => row('ask', p, q)),
    `<div class="book-spread"><span>spread ${spread}</span><span>${spreadPct}%</span></div>`,
    ...bids.map(([p, q]) => row('bid', p, q)),
  ].join('');
  $('#book-note').textContent = `${book.label} · ${book.symbol} · refreshes every 2s while this tab is open`;
}

// --- token security ---------------------------------------------------------
// The panel answers one question: is the token behind this ticker a trap? It
// only ever prints what a source said, and prints "unknown" when none answered.

const securityCache = new Map();
let securityBusy = false;

const securityTabOpen = () => {
  const panel = document.querySelector('.panel[data-panel="security"]');
  return Boolean(panel && !panel.hidden);
};

const VERDICT_TEXT = { ok: 'No red flags', caution: 'Caution', danger: 'Danger', unknown: 'Unknown' };
const CHECK_MARK = { ok: '\u2713', warn: '!', bad: '\u2715', unknown: '?' };

function lastCloseOf(pane) {
  const candles = pane && pane.chart ? pane.chart.candles : [];
  const last = candles[candles.length - 1];
  if (!last) return null;
  // While a new symbol is still loading, the chart holds the previous symbol's
  // candles. Comparing the token against that price would be nonsense, so send
  // no reference price at all until the pane has caught up.
  const label = String(pane.chart.symbolLabel || '').toUpperCase();
  if (label && !label.includes(String(pane.symbol || '').toUpperCase())) return null;
  return last.c;
}

async function loadSecurity(pane = activePane(), { force = false } = {}) {
  if (!pane || securityBusy) return;
  const symbol = pane.symbol;
  const price = lastCloseOf(pane);
  const key = `${symbol}:${price || ''}`;
  const cached = securityCache.get(key);
  if (!force && cached && Date.now() - cached.at < 5 * 60 * 1000) {
    applySecurity(pane, cached.report);
    return;
  }
  securityBusy = true;
  const body = $('#sec-body');
  if (body) body.innerHTML = '<p class="hint">Asking DexScreener, GoPlus and honeypot.is...</p>';
  try {
    const report = await data.security({ symbol, price, force });
    securityCache.set(key, { at: Date.now(), report });
    // The symbol changed while this check ran: the report belongs to the old one.
    if (pane.symbol !== symbol) {
      if (securityTabOpen()) setTimeout(() => loadSecurity(pane), 0);
      return;
    }
    applySecurity(pane, report);
  } catch (err) {
    if (body) body.innerHTML = `<p class="sec-summary">Could not check ${esc(symbol)}: ${esc(err.message)}</p>`;
  } finally {
    securityBusy = false;
  }
}

function applySecurity(pane, report) {
  pane.security = report;
  pane.chart.setSecurity(report);
  if (pane === activePane()) renderSecurity(report);
}

function renderSecurity(report) {
  const body = $('#sec-body');
  const tag = $('#sec-symbol');
  if (!body) return;
  if (!report) {
    body.innerHTML = '<p class="hint">No report yet.</p>';
    return;
  }
  if (tag) tag.textContent = report.symbol || '';
  const token = report.token;
  const checks = (report.checks || [])
    .map(
      (check) =>
        `<div class="sec-check" data-status="${esc(check.status)}"><span class="sec-mark">${CHECK_MARK[check.status] || '?'}</span><span class="sec-label">${esc(check.label)}</span><span class="sec-value">${esc(check.value)}</span></div>`,
    )
    .join('');
  const sources = (report.sources || [])
    .map((source) => `${esc(source.name)}: ${source.ok ? 'answered' : 'no answer'}`)
    .join(' \u00b7 ');
  const when = new Date(report.checkedAt || Date.now()).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  body.innerHTML = `
    <div class="sec-verdict" data-verdict="${esc(report.verdict)}">
      <b>${esc(VERDICT_TEXT[report.verdict] || report.verdict)}</b>
      <span>${esc(report.summary)}</span>
    </div>
    ${
      token
        ? `<div class="sec-token"><b>${esc(token.name || report.symbol)}</b> on ${esc(chainName(token.chain))}${
            token.dex ? ` \u00b7 ${esc(token.dex)}` : ''
          }${token.bridgedNote ? `<br /><em>${esc(token.bridgedNote)}</em>` : ''}<br /><code>${esc(token.address)}</code></div>`
        : '<div class="sec-token">The token behind this symbol was not identified, so the contract checks below have nothing to read.</div>'
    }
    <div class="sec-checks">${checks}</div>
    ${renderLocalEngine(report.localEngine)}
    <p class="hint">${sources} \u00b7 checked ${when}</p>
    <p class="hint">${esc(report.disclaimer || '')}</p>`;
}

function renderLocalEngine(engine) {
  if (!engine) return '';
  if (engine.status !== 'ok') {
    const why = engine.error || 'not installed';
    return `<div class="sec-local" data-status="${esc(engine.status)}">
      <div class="sec-local-head"><b>Local engine</b><span>saferico-audit-mcp</span></div>
      <p class="hint">${engine.status === 'unavailable' ? 'Not available here' : 'The scan did not finish'}: ${esc(why)}. The public checks above still apply.</p>
    </div>`;
  }
  const counts = engine.counts || {};
  const chips = ['critical', 'high', 'medium', 'low']
    .filter((severity) => Number(counts[severity]) > 0)
    .map((severity) => `<span class="sev sev-${severity}">${esc(counts[severity])} ${severity}</span>`)
    .join('');
  const findings = (engine.findings || [])
    .slice(0, 5)
    .map((finding) => `<li><span class="sev sev-${esc(finding.severity)}">${esc(finding.severity)}</span> ${esc(finding.title)}</li>`)
    .join('');
  return `<div class="sec-local" data-status="ok">
    <div class="sec-local-head"><b>Local engine</b><span>saferico-audit-mcp${engine.score != null ? ` \u00b7 code score ${esc(engine.score)}` : ''}</span></div>
    <div class="sec-chips">${chips || '<span class="sev sev-none">no findings</span>'}</div>
    ${findings ? `<ul class="sec-findings">${findings}</ul>` : ''}
    <p class="hint">Static analysis of the verified source, run on this machine. It reads code, not the market, so it does not change the verdict above.</p>
  </div>`;
}

// A shareable PNG: the chart as it stands, with the verdict printed on it.
// chainInfo labels read "chain tron"; on screen that is just TRON.
const chainName = (chain) => String(chain || '').replace(/^chain\s+/i, '');

function saveShareCard() {
  const pane = activePane();
  const report = pane && pane.security;
  if (!report) {
    setStatus('check the token before making a card', 'error');
    return;
  }
  const source = pane.chart.canvas;
  const card = document.createElement('canvas');
  card.width = 1200;
  card.height = 630;
  const ctx = card.getContext('2d');
  const colors = { ok: '#15803d', caution: '#b45309', danger: '#b91c1c', unknown: '#4b5563' };
  ctx.fillStyle = '#0b0e14';
  ctx.fillRect(0, 0, card.width, card.height);

  const top = 96;
  const chartHeight = 400;
  // The chart draws its own legend and security badge in the first few pixels.
  // On the card they collide with the title and get clipped at the edge, so
  // skip that band and keep the image's own aspect instead of squashing it.
  const srcTop = Math.round(source.height * 0.035);
  const inset = 10;
  const scale = (card.width - inset * 2) / source.width;
  const cropH = Math.min(source.height - srcTop, Math.round(chartHeight / scale));
  ctx.drawImage(source, 0, srcTop, source.width, cropH, inset, top, card.width - inset * 2, Math.round(cropH * scale));

  ctx.fillStyle = '#e5e7eb';
  ctx.font = '600 26px ui-sans-serif, system-ui, -apple-system, sans-serif';
  ctx.fillText(`${report.symbol} \u00b7 ${pane.interval}`, 40, 56);

  const verdict = (VERDICT_TEXT[report.verdict] || report.verdict).toUpperCase();
  ctx.font = '700 18px ui-sans-serif, system-ui, -apple-system, sans-serif';
  const width = ctx.measureText(verdict).width + 32;
  ctx.fillStyle = colors[report.verdict] || colors.unknown;
  ctx.fillRect(card.width - width - 40, 32, width, 40);
  ctx.fillStyle = '#ffffff';
  ctx.fillText(verdict, card.width - width - 24, 59);

  ctx.fillStyle = '#cbd5e1';
  ctx.font = '16px ui-sans-serif, system-ui, -apple-system, sans-serif';
  wrapText(ctx, report.summary, 40, top + chartHeight + 40, card.width - 80, 22);
  const token = report.token;
  ctx.fillStyle = '#94a3b8';
  ctx.font = '13px ui-sans-serif, system-ui, -apple-system, sans-serif';
  ctx.fillText(
    token
      ? `${token.name || report.symbol} \u00b7 ${chainName(token.chain)} \u00b7 ${token.address}${
          token.bridgedNote ? ` \u00b7 ${token.bridgedNote}` : ''
        }`
      : 'token not identified',
    40,
    card.height - 62,
  );
  ctx.fillText('opencandle \u00b7 free public checks, not an audit \u00b7 saferico.com', 40, card.height - 38);

  const link = document.createElement('a');
  link.download = `opencandle-${report.symbol}-security.png`;
  link.href = card.toDataURL('image/png');
  link.click();
  setStatus('share card saved');
}

function wrapText(ctx, text, x, y, maxWidth, lineHeight) {
  const words = String(text || '').split(/\s+/);
  let line = '';
  let cursor = y;
  for (const word of words) {
    const test = line ? `${line} ${word}` : word;
    if (ctx.measureText(test).width > maxWidth && line) {
      ctx.fillText(line, x, cursor);
      cursor += lineHeight;
      line = word;
    } else {
      line = test;
    }
  }
  if (line) ctx.fillText(line, x, cursor);
}

function refreshPanels() {
  updatePaperPanel();
  renderTradeLog();
  renderOrders();
  renderAlerts();
  if (state.bookVisible) refreshBook();
}


// --- watchlist -------------------------------------------------------------

const WATCH_KEY = 'opencandle.watchlist';
const DEFAULT_WATCH = ['BTCUSDT', 'ETHUSDT', 'SOLUSDT', 'BNBUSDT'];

function loadWatchlist() {
  const saved = readJSON(WATCH_KEY, null);
  state.watchlist = Array.isArray(saved) && saved.length ? saved.filter((s) => typeof s === 'string' && s) : [...DEFAULT_WATCH];
}

function persistWatchlist() {
  writeJSON(WATCH_KEY, state.watchlist);
}

function renderWatchlist(quotes = new Map()) {
  const wrap = $('#watch-list');
  if (!wrap) return;
  if (!state.watchlist.length) {
    wrap.innerHTML = '<p class="empty">Nothing on the list yet.</p>';
    return;
  }
  wrap.innerHTML = state.watchlist
    .map((symbol) => {
      const quote = quotes.get(symbol);
      const change = quote && Number.isFinite(quote.changePct) ? quote.changePct : null;
      const price = quote && Number.isFinite(quote.price) ? formatPrice(quote.price) : '-';
      return `<div class="watch-row" data-symbol="${esc(symbol)}">
        <span class="watch-symbol">${esc(symbol)}</span>
        <span class="watch-price">${price}</span>
        <span class="watch-change ${change == null ? '' : change >= 0 ? 'up' : 'down'}">${change == null ? '-' : `${change >= 0 ? '+' : ''}${change.toFixed(2)}%`}</span>
        <button class="watch-remove" data-remove="${esc(symbol)}" title="Remove ${esc(symbol)}">x</button>
      </div>`;
    })
    .join('');
  for (const row of wrap.querySelectorAll('.watch-row')) {
    row.addEventListener('click', (event) => {
      if (event.target.closest('.watch-remove')) return;
      const pane = activePane();
      pane.symbol = row.dataset.symbol;
      syncHeader();
      persistSettings();
      loadPane(pane);
    });
  }
  for (const button of wrap.querySelectorAll('.watch-remove')) {
    button.addEventListener('click', () => {
      state.watchlist = state.watchlist.filter((s) => s !== button.dataset.remove);
      persistWatchlist();
      renderWatchlist(quotes);
    });
  }
}

async function refreshWatchlist() {
  if (!state.watchlist.length) {
    renderWatchlist();
    return;
  }
  try {
    const body = await data.quotes(state.watchlist);
    const quotes = new Map((body.quotes || []).map((q) => [q.symbol, q]));
    state.watchQuotes = quotes;
    renderWatchlist(quotes);
  } catch (err) {
    const wrap = $('#watch-list');
    if (wrap && !wrap.querySelector('.watch-row')) wrap.innerHTML = `<p class="empty">${esc(err.message)}</p>`;
  }
}

function setWatchVisible(visible) {
  if (visible) {
    renderWatchlist(state.watchQuotes || new Map());
    refreshWatchlist();
    if (!state.watchTimer) state.watchTimer = setInterval(refreshWatchlist, 10000);
  } else if (state.watchTimer) {
    clearInterval(state.watchTimer);
    state.watchTimer = null;
  }
}

function addToWatchlist() {
  const input = $('#watch-symbol');
  const symbol = (input.value || '').trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
  if (!symbol) return;
  if (!state.watchlist.includes(symbol)) {
    state.watchlist.push(symbol);
    persistWatchlist();
  }
  input.value = '';
  refreshWatchlist();
}

// --- theme, language, export -----------------------------------------------

const PREF_KEYS = { theme: 'opencandle.theme', lang: 'opencandle.lang' };

function applyTheme(mode) {
  const chosen = mode === 'light' ? 'light' : 'dark';
  document.documentElement.dataset.theme = chosen;
  setChartTheme(chosen);
  writeJSON(PREF_KEYS.theme, chosen);
  for (const pane of state.panes) pane.chart.render();
  const button = $('#theme-toggle');
  if (button) button.textContent = chosen === 'light' ? '\u263e' : '\u2600';
}

const uiLang = () => document.body.dataset.lang || 'en';

function applyLang(lang) {
  const chosen = applyLanguage(lang);
  writeJSON(PREF_KEYS.lang, chosen);
  const button = $('#lang-toggle');
  if (button) button.textContent = chosen === 'ar' ? 'EN' : 'AR';
  // Chart axis labels are canvas text, so they need the language handed over.
  setChartLocale(chosen);
  for (const pane of state.panes) pane.chart.render();
  return chosen;
}

function downloadFile(name, mime, text) {
  const blob = new Blob([text], { type: mime });
  const link = document.createElement('a');
  link.href = URL.createObjectURL(blob);
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 4000);
}

function exportTrades() {
  const symbol = activePane().symbol;
  const trades = currentAccount().trades;
  if (!trades.length) {
    setStatus('no trades to export', 'error');
    return;
  }
  const header = 'time,iso,symbol,side,qty,price,fee,cash_after,position_after,realized_pnl,note';
  // Spreadsheets show 1e-12 as a broken number, so write plain decimals.
  const num = (value, dp) => (Number.isFinite(value) ? value.toFixed(dp).replace(/\.?0+$/, '') || '0' : '');
  const rows = trades.map((t) =>
    [
      t.time,
      new Date(t.time).toISOString(),
      symbol,
      t.side,
      num(t.qty, 8),
      num(t.price, 8),
      num(t.fee, 4),
      num(Math.abs(t.cashAfter) < 1e-6 ? 0 : t.cashAfter, 4),
      num(t.positionAfter, 8),
      num(t.realizedPnl || 0, 4),
      (t.note || '').replace(/,/g, ';'),
    ].join(','),
  );
  downloadFile(`opencandle-${symbol}-trades.csv`, 'text/csv', [header, ...rows].join('\n'));
  setStatus(`exported ${trades.length} trades`);
}

function exportDrawings() {
  const payload = {
    exportedAt: new Date().toISOString(),
    panes: state.panes.map((pane) => ({ symbol: pane.symbol, interval: pane.interval, drawings: pane.drawings })),
  };
  downloadFile('opencandle-drawings.json', 'application/json', JSON.stringify(payload, null, 2));
  const count = state.panes.reduce((sum, pane) => sum + pane.drawings.length, 0);
  setStatus(`exported ${count} drawings`);
}

// --- strategy backtest ------------------------------------------------------

const bt = { last: null };

function buildBacktestUI() {
  const select = $('#bt-strategy');
  select.innerHTML =
    Object.entries(STRATEGIES).map(([id, def]) => `<option value="${esc(id)}">${esc(def.label)}</option>`).join('') +
    '<option value="script">custom script</option>';
  $('#bt-script').value = STRATEGY_SCRIPT_EXAMPLE;
  select.addEventListener('change', renderBacktestParams);
  renderBacktestParams();
}

function renderBacktestParams() {
  const id = $('#bt-strategy').value;
  const def = STRATEGIES[id];
  $('#bt-script').hidden = id !== 'script';
  $('#bt-optimize').disabled = id === 'script';
  const wrap = $('#bt-params');
  if (!def) {
    wrap.innerHTML = '';
    return;
  }
  wrap.innerHTML = def.params
    .map((param) => {
      const value = def.defaults[param.key];
      if (Array.isArray(param.options)) {
        return `<label>${esc(param.label)} <select data-bt-param="${esc(param.key)}">${param.options
          .map((o) => `<option value="${esc(o)}" ${o === value ? 'selected' : ''}>${esc(o)}</option>`)
          .join('')}</select></label>`;
      }
      return `<label>${esc(param.label)} <input type="number" data-bt-param="${esc(param.key)}" value="${esc(value)}" min="${esc(param.min)}" max="${esc(param.max)}" step="${esc(param.step || 1)}" /></label>`;
    })
    .join('');
}

function backtestOptions() {
  const id = $('#bt-strategy').value;
  const params = {};
  for (const input of $$('#bt-params [data-bt-param]')) {
    params[input.dataset.btParam] = input.tagName === 'SELECT' ? input.value : Number(input.value);
  }
  const pct = (sel) => {
    const v = Number($(sel).value);
    return $(sel).value.trim() !== '' && v > 0 ? v : null;
  };
  return {
    strategy: id === 'script' ? 'maCross' : id,
    script: id === 'script' ? $('#bt-script').value : null,
    params,
    capital: Number($('#bt-capital').value) || 10000,
    feeRate: Math.max(0, Number($('#bt-fee').value) || 0) / 100,
    slippage: Math.max(0, Number($('#bt-slip').value) || 0) / 100,
    sizePct: Math.min(100, Math.max(1, Number($('#bt-size').value) || 100)),
    allowShort: $('#bt-short').checked,
    stopLossPct: pct('#bt-sl'),
    takeProfitPct: pct('#bt-tp'),
    trailingStopPct: pct('#bt-trail'),
  };
}

function clearBacktestView() {
  bt.last = null;
  const results = $('#bt-results');
  if (results) results.innerHTML = '';
  const error = $('#bt-error');
  if (error) error.textContent = '';
}

const pctText = (v, dp = 2) => (Number.isFinite(v) ? `${v >= 0 ? '+' : ''}${v.toFixed(dp)}%` : '-');
const signedClass = (v) => (Number.isFinite(v) ? (v >= 0 ? 'up' : 'down') : '');

let backtestRun = 0;

async function runBacktestNow() {
  const pane = activePane();
  const candles = knownCandles(pane);
  const options = backtestOptions();
  const run = ++backtestRun;
  if (options.script != null) {
    // A custom strategy runs in the sandbox; the engine then trades its signals here.
    const res = await runInSandbox('signals', options.script, candles);
    if (run !== backtestRun) return; // a newer run started meanwhile
    if (!res.ok) {
      $('#bt-error').textContent = res.error;
      return;
    }
    options.signals = res.signals;
  }
  const result = runBacktest(candles, options);
  if (!result.ok) {
    $('#bt-error').textContent = result.error;
    return;
  }
  $('#bt-error').textContent = '';
  bt.last = result;
  pane.chart.setBacktest(result);
  $('#bt-symbol').textContent = `${pane.symbol} ${pane.interval}`;
  renderBacktestResult(pane, result, candles);
  scheduleDraw();
}

function renderBacktestResult(pane, result, candles) {
  const st = result.stats;
  const cell = (label, value, cls = '') => `<div><span>${esc(label)}</span><b class="${cls}">${esc(value)}</b></div>`;
  const first = candles[0];
  const last = candles[candles.length - 1];
  const tradeRows = [...result.trades]
    .reverse()
    .slice(0, 60)
    .map(
      (tr) => `<tr>
        <td>${esc(tr.side)}${tr.open ? ' (open)' : ''}</td>
        <td>${esc(formatTime(tr.entryTime, pane.interval, true))}</td>
        <td>${esc(formatPrice(tr.entryPrice))}</td>
        <td>${esc(tr.exitPrice == null ? '-' : formatPrice(tr.exitPrice))}</td>
        <td class="${signedClass(tr.pnlPct)}">${esc(pctText(tr.pnlPct))}</td>
        <td>${esc(tr.reason)}</td>
      </tr>`,
    )
    .join('');
  const pf = st.profitFactor == null ? (st.wins ? 'no losses' : '-') : Number.isFinite(st.profitFactor) ? st.profitFactor.toFixed(2) : '-';
  $('#bt-results').innerHTML = `
    <p class="hint">${esc(pane.symbol)} ${esc(pane.interval)} · ${candles.length} bars · ${esc(formatTime(first.t, pane.interval, true))} to ${esc(formatTime(last.t, pane.interval, true))}</p>
    <canvas class="bt-equity" id="bt-equity" width="600" height="140"></canvas>
    <div class="bt-stats">
      ${cell('Net profit', pctText(st.netProfitPct), signedClass(st.netProfitPct))}
      ${cell('Buy & hold', pctText(st.buyHoldPct), signedClass(st.buyHoldPct))}
      ${cell('Max drawdown', Number.isFinite(st.maxDrawdownPct) ? `-${st.maxDrawdownPct.toFixed(2)}%` : '-', 'down')}
      ${cell('Closed trades', String(st.trades))}
      ${cell('Win rate', Number.isFinite(st.winRate) ? `${st.winRate.toFixed(1)}%` : '-')}
      ${cell('Profit factor', pf)}
      ${cell('Avg trade', pctText(st.avgTradePct), signedClass(st.avgTradePct))}
      ${cell('Sharpe', Number.isFinite(st.sharpe) ? st.sharpe.toFixed(2) : '-')}
      ${cell('Exposure', Number.isFinite(st.exposurePct) ? `${st.exposurePct.toFixed(0)}%` : '-')}
      ${cell('Fees paid', money(st.feesPaid))}
      ${cell('Final equity', money(st.finalEquity))}
      ${cell('Largest loss', pctText(st.largestLossPct), signedClass(st.largestLossPct))}
    </div>
    <div class="script-actions"><button id="bt-export">Export trades (CSV)</button></div>
    <div class="bt-trades"><table><thead><tr><th>side</th><th>entry</th><th>in</th><th>out</th><th>P&amp;L</th><th>exit</th></tr></thead><tbody>${
      tradeRows || '<tr><td colspan="6">No trades on this history.</td></tr>'
    }</tbody></table></div>`;
  $('#bt-export').addEventListener('click', () => {
    downloadFile(`opencandle-${pane.symbol}-${pane.interval}-backtest.csv`, 'text/csv', tradesToCSV(result.trades));
  });
  drawEquityCurve($('#bt-equity'), result.equity, candles);
}

/** A small equity curve against buy & hold, both starting from the same capital. */
function drawEquityCurve(canvas, equity, candles) {
  if (!canvas) return;
  const ctx = canvas.getContext('2d');
  const w = canvas.width;
  const h = canvas.height;
  ctx.clearRect(0, 0, w, h);
  const values = equity.filter((v) => Number.isFinite(v));
  if (values.length < 2 || !candles.length || !candles[0].c) return;
  const start = values[0];
  const hold = candles.map((c) => (start * c.c) / candles[0].c);
  const all = [...values, ...hold];
  const min = Math.min(...all);
  const max = Math.max(...all);
  const y = (v) => h - 6 - ((v - min) / (max - min || 1)) * (h - 30);
  const x = (i) => (i / Math.max(1, equity.length - 1)) * w;
  const line = (series, color) => {
    ctx.strokeStyle = color;
    ctx.lineWidth = 2;
    ctx.beginPath();
    let started = false;
    series.forEach((v, i) => {
      if (!Number.isFinite(v)) return;
      if (!started) {
        ctx.moveTo(x(i), y(v));
        started = true;
      } else ctx.lineTo(x(i), y(v));
    });
    ctx.stroke();
  };
  ctx.strokeStyle = 'rgba(127,127,127,0.35)';
  ctx.setLineDash([4, 4]);
  ctx.beginPath();
  ctx.moveTo(0, y(start));
  ctx.lineTo(w, y(start));
  ctx.stroke();
  ctx.setLineDash([]);
  line(hold, 'rgba(139,151,168,0.7)');
  line(equity, '#f0b90b');
  ctx.font = '20px ui-monospace, monospace';
  ctx.fillStyle = '#f0b90b';
  ctx.fillText('strategy', 8, 20);
  ctx.fillStyle = 'rgba(139,151,168,0.9)';
  ctx.fillText('buy & hold', 130, 20);
}

/** Grid search over the first two numeric parameters, around their current values. */
function runOptimizeNow() {
  const pane = activePane();
  const options = backtestOptions();
  const def = options.script ? null : STRATEGIES[options.strategy];
  if (!def) return;
  const numeric = def.params.filter((param) => !Array.isArray(param.options)).slice(0, 2);
  const grid = {};
  for (const param of numeric) {
    const base = Number(options.params[param.key]) || def.defaults[param.key];
    const integer = !param.step || param.step >= 1;
    const values = [0.5, 0.75, 1, 1.25, 1.5, 2]
      .map((f) => base * f)
      .map((v) => (integer ? Math.round(v) : Number(v.toFixed(2))))
      .map((v) => Math.min(param.max ?? v, Math.max(param.min ?? v, v)));
    grid[param.key] = [...new Set(values)];
  }
  const { script, params, ...rest } = options;
  void script;
  const fixed = { ...params };
  for (const key of Object.keys(grid)) delete fixed[key];
  const candles = knownCandles(pane);
  const out = optimize(candles, { ...rest, params: fixed, grid });
  if (!out.ok) {
    $('#bt-error').textContent = out.error;
    return;
  }
  $('#bt-error').textContent = '';
  const keys = Object.keys(grid);
  const rows = out.results
    .slice(0, 12)
    .map(
      (r, i) => `<tr data-opt="${i}">${keys.map((k) => `<td>${esc(r.params[k])}</td>`).join('')}
        <td class="${signedClass(r.stats.netProfitPct)}">${esc(pctText(r.stats.netProfitPct))}</td>
        <td>${esc(Number.isFinite(r.stats.maxDrawdownPct) ? `-${r.stats.maxDrawdownPct.toFixed(1)}%` : '-')}</td>
        <td>${esc(String(r.stats.trades))}</td></tr>`,
    )
    .join('');
  $('#bt-results').innerHTML = `<p class="hint">${out.results.length} combinations on ${candles.length} bars of ${esc(pane.symbol)} ${esc(pane.interval)}. The best result on past data is often overfitted, so check it on another symbol or timeframe before trusting it. Click a row to run it.</p>
    <div class="bt-opt"><table><thead><tr>${keys.map((k) => `<th>${esc(k)}</th>`).join('')}<th>net</th><th>max DD</th><th>trades</th></tr></thead><tbody>${rows}</tbody></table></div>`;
  for (const row of $$('#bt-results tr[data-opt]')) {
    row.addEventListener('click', () => {
      const chosen = out.results[Number(row.dataset.opt)];
      for (const [key, value] of Object.entries(chosen.params)) {
        const input = $(`#bt-params [data-bt-param="${key}"]`);
        if (input) input.value = value;
      }
      runBacktestNow();
    });
  }
}

// --- screener -----------------------------------------------------------------

const screener = { rows: [], sortKey: 'changePct', descending: true, running: false, interval: null };

const SCREEN_COLUMNS = [
  ['symbol', 'symbol'],
  ['price', 'price'],
  ['changePct', 'chg'],
  ['rsi', 'RSI'],
  ['volumeRatio', 'vol x'],
  ['atrPct', 'ATR %'],
  ['trend', 'trend'],
];

function buildScreenerUI() {
  $('#sc-screen').innerHTML = Object.entries(SCREENS)
    .map(([id, def]) => `<option value="${esc(id)}">${esc(def.label)}</option>`)
    .join('');
  $('#sc-screen').addEventListener('change', renderScreener);
}

async function runScreener() {
  if (screener.running) return;
  screener.running = true;
  const status = $('#sc-status');
  const interval = $('#sc-interval').value;
  try {
    let symbols;
    let note = '';
    if ($('#sc-universe').value === 'watch') symbols = [...state.watchlist];
    else {
      status.textContent = 'finding the most traded pairs...';
      const top = await data.top(30);
      symbols = (top.symbols || []).map((row) => row.symbol);
      if (top.fallback) note = ' (the volume ranking did not answer, so this is a fixed list of large pairs)';
    }
    if (!symbols.length) {
      status.textContent = 'no symbols to scan';
      return;
    }
    let done = 0;
    const results = await mapLimit(symbols, 4, async (symbol) => {
      const body = await data.candles({ symbol, interval, limit: 300 });
      done += 1;
      status.textContent = `scanned ${done} / ${symbols.length}`;
      return { symbol, metrics: screenMetrics(body.candles), candles: body.candles };
    });
    screener.rows = results.filter((row) => row && row.metrics);
    screener.series = Object.fromEntries(screener.rows.map((row) => [row.symbol, row.candles]));
    for (const row of screener.rows) delete row.candles;
    renderBreadth();
    $('#sc-corr-out').innerHTML = '';
    screener.interval = interval;
    const failed = symbols.length - screener.rows.length;
    status.textContent = `${screener.rows.length} scanned on ${interval}${failed ? `, ${failed} did not load` : ''}${note}`;
    renderScreener();
  } catch (err) {
    status.textContent = err.message;
  } finally {
    screener.running = false;
  }
}

function renderScreener() {
  const wrap = $('#sc-results');
  if (!screener.rows.length) {
    wrap.innerHTML = '';
    return;
  }
  const bySymbol = screener.sortKey === 'symbol';
  const rows = applyScreen(screener.rows, $('#sc-screen').value, bySymbol ? 'changePct' : screener.sortKey, screener.descending);
  if (bySymbol) rows.sort((a, b) => (screener.descending ? b.symbol.localeCompare(a.symbol) : a.symbol.localeCompare(b.symbol)));
  const fmt = (key, m) => {
    const v = m[key];
    if (key === 'price') return formatPrice(v);
    if (key === 'changePct') return pctText(v);
    if (key === 'rsi') return Number.isFinite(v) ? v.toFixed(1) : '-';
    if (key === 'volumeRatio') return Number.isFinite(v) ? `${v.toFixed(2)}x` : '-';
    if (key === 'atrPct') return Number.isFinite(v) ? `${v.toFixed(2)}%` : '-';
    return v == null ? '-' : String(v);
  };
  const cls = (key, m) => (key === 'changePct' ? signedClass(m.changePct) : key === 'trend' ? (m.trend === 'up' ? 'up' : m.trend === 'down' ? 'down' : '') : '');
  const head = SCREEN_COLUMNS.map(
    ([key, label]) => `<th data-sort="${esc(key)}">${esc(label)}${screener.sortKey === key ? (screener.descending ? ' \u25be' : ' \u25b4') : ''}</th>`,
  ).join('');
  const body =
    rows
      .map(
        (row) =>
          `<tr data-symbol="${esc(row.symbol)}">${SCREEN_COLUMNS.map(([key]) =>
            key === 'symbol' ? `<td>${esc(row.symbol)}</td>` : `<td class="${cls(key, row.metrics)}">${esc(fmt(key, row.metrics))}</td>`,
          ).join('')}</tr>`,
      )
      .join('') || `<tr><td colspan="${SCREEN_COLUMNS.length}">Nothing matches this filter right now.</td></tr>`;
  wrap.innerHTML = `<table class="sc-table"><thead><tr>${head}</tr></thead><tbody>${body}</tbody></table>`;
  for (const th of wrap.querySelectorAll('th[data-sort]')) {
    th.addEventListener('click', () => {
      if (screener.sortKey === th.dataset.sort) screener.descending = !screener.descending;
      else {
        screener.sortKey = th.dataset.sort;
        screener.descending = th.dataset.sort !== 'symbol';
      }
      renderScreener();
    });
  }
  for (const tr of wrap.querySelectorAll('tbody tr[data-symbol]')) {
    tr.addEventListener('click', () => {
      const pane = activePane();
      pane.symbol = tr.dataset.symbol;
      if (screener.interval) pane.interval = screener.interval;
      syncHeader();
      persistSettings();
      loadPane(pane);
    });
  }
}

// --- workspace export / import ------------------------------------------------
// Everything OpenCandle keeps lives in localStorage under "opencandle.". A
// workspace file is those keys and values, so a whole setup moves between
// browsers or machines in one file.


function exportWorkspace() {
  const entries = {};
  for (let i = 0; i < localStorage.length; i++) {
    const key = localStorage.key(i);
    if (key && key.startsWith(WORKSPACE_PREFIX)) entries[key] = localStorage.getItem(key);
  }
  const payload = { app: 'opencandle', kind: 'workspace', version: 1, exportedAt: new Date().toISOString(), entries };
  downloadFile(`opencandle-workspace-${new Date().toISOString().slice(0, 10)}.json`, 'application/json', JSON.stringify(payload, null, 2));
  setStatus(`exported ${Object.keys(entries).length} saved items`);
}

let importArmed = null;
function importWorkspaceFile(file) {
  if (!file) return;
  const reader = new FileReader();
  reader.onload = () => {
    try {
      const { entries, scripts } = readWorkspace(String(reader.result));
      const count = Object.keys(entries).length;
      if (!count) throw new Error('the workspace file holds nothing to load');
      // Importing replaces what is saved here, so ask with a second click, like the account reset.
      importArmed = { entries, scripts };
      const button = $('#import-workspace');
      button.textContent = `Replace ${count} items? Click again`;
      setTimeout(() => {
        if (importArmed && importArmed.entries === entries) {
          importArmed = null;
          button.textContent = 'Import workspace';
        }
      }, 6000);
    } catch (err) {
      setStatus(err.message, 'error');
    }
  };
  reader.readAsText(file);
}

function applyImportedWorkspace() {
  const { entries, scripts } = importArmed;
  importArmed = null;
  for (let i = localStorage.length - 1; i >= 0; i--) {
    const key = localStorage.key(i);
    if (key && key.startsWith(WORKSPACE_PREFIX)) localStorage.removeItem(key);
  }
  for (const [key, value] of Object.entries(entries)) {
    try {
      localStorage.setItem(key, value);
    } catch {
      /* storage full: keep what fits */
    }
  }
  if (scripts) {
    try {
      sessionStorage.setItem('opencandle-import-note', `${scripts} custom script(s) were imported switched off. Read each one in the Script tab before turning it on.`);
    } catch {
      /* no session storage: the scripts are still off */
    }
  }
  location.reload();
}

// --- robust backtest: walk-forward, Monte Carlo, many symbols ------------------

function runWalkForwardNow() {
  const pane = activePane();
  const options = backtestOptions();
  const def = options.script ? null : STRATEGIES[options.strategy];
  if (!def) {
    $('#bt-error').textContent = 'walk-forward works on the built-in strategies';
    return;
  }
  const numeric = def.params.filter((param) => !Array.isArray(param.options)).slice(0, 2);
  const grid = {};
  for (const param of numeric) {
    const base = Number(options.params[param.key]) || def.defaults[param.key];
    const integer = !param.step || param.step >= 1;
    grid[param.key] = [...new Set([0.5, 0.75, 1, 1.25, 1.5, 2].map((f) => base * f).map((v) => (integer ? Math.round(v) : Number(v.toFixed(2)))).map((v) => Math.min(param.max ?? v, Math.max(param.min ?? v, v))))];
  }
  const { script, params, ...rest } = options;
  void script;
  const fixed = { ...params };
  for (const key of Object.keys(grid)) delete fixed[key];
  const candles = knownCandles(pane);
  const out = walkForward(candles, { ...rest, params: fixed, grid, splitPct: Number($('#bt-split').value) || 70 });
  if (!out.ok) {
    $('#bt-error').textContent = out.error;
    return;
  }
  $('#bt-error').textContent = '';
  const ins = out.best.inSample;
  const oos = out.outOfSample;
  const verdict =
    out.degradation == null
      ? 'The best settings did not make money even on the part they were picked on.'
      : out.degradation >= 0.7
        ? 'The edge mostly held on data the optimizer never saw.'
        : out.degradation > 0
          ? 'Some of the edge survived, but much less than the optimization promised.'
          : 'The edge did not survive: on unseen data the best settings lost money.';
  const keys = Object.keys(out.best.params).filter((k) => k in grid);
  $('#bt-results').innerHTML = `
    <p class="hint">${esc(pane.symbol)} ${esc(pane.interval)}: optimized on the first ${out.splitIndex} bars, tested on the last ${candles.length - out.splitIndex} (from ${esc(formatTime(out.splitTime, pane.interval, true))}).</p>
    <div class="bt-stats">
      <div><span>Best settings</span><b>${esc(keys.map((k) => `${k} ${out.best.params[k]}`).join(', '))}</b></div>
      <div><span>Degradation</span><b>${esc(out.degradation == null ? '-' : out.degradation.toFixed(2))}</b></div>
      <div><span>In-sample net</span><b class="${signedClass(ins.netProfitPct)}">${esc(pctText(ins.netProfitPct))}</b></div>
      <div><span>Out-of-sample net</span><b class="${signedClass(oos.netProfitPct)}">${esc(pctText(oos.netProfitPct))}</b></div>
      <div><span>Out-of-sample buy &amp; hold</span><b class="${signedClass(oos.buyHoldPct)}">${esc(pctText(oos.buyHoldPct))}</b></div>
      <div><span>Out-of-sample max DD</span><b class="down">${esc(Number.isFinite(oos.maxDrawdownPct) ? `-${oos.maxDrawdownPct.toFixed(2)}%` : '-')}</b></div>
      <div><span>Out-of-sample trades</span><b>${esc(String(oos.trades))}</b></div>
      <div><span>Out-of-sample win rate</span><b>${esc(Number.isFinite(oos.winRate) ? `${oos.winRate.toFixed(1)}%` : '-')}</b></div>
    </div>
    <p class="hint">${esc(verdict)} Degradation is the out-of-sample growth rate divided by the in-sample one: 1 means it held, 0 means nothing survived.</p>`;
  pane.chart.setBacktest({ trades: out.oosTrades || [] });
  scheduleDraw();
}

function runMonteCarloNow() {
  if (!bt.last) {
    $('#bt-error').textContent = 'run a backtest first';
    return;
  }
  const out = monteCarlo(bt.last.trades, { runs: 1000, capital: Number($('#bt-capital').value) || 10000, seed: 7 });
  if (!out.ok) {
    $('#bt-error').textContent = out.error;
    return;
  }
  $('#bt-error').textContent = '';
  const box = document.createElement('div');
  box.className = 'bt-mc';
  box.innerHTML = `<h3 style="margin-top: 10px">Monte Carlo, ${out.runs} reshuffles of ${out.trades} trades</h3>
    <div class="bt-stats">
      <div><span>Final equity, bad case (5%)</span><b>${esc(money(out.finalEquity.p5))}</b></div>
      <div><span>Final equity, median</span><b>${esc(money(out.finalEquity.p50))}</b></div>
      <div><span>Final equity, good case (95%)</span><b>${esc(money(out.finalEquity.p95))}</b></div>
      <div><span>Chance of ending at a loss</span><b>${esc(`${(out.probLoss * 100).toFixed(1)}%`)}</b></div>
      <div><span>Max drawdown, median</span><b class="down">${esc(`-${out.maxDrawdownPct.p50.toFixed(1)}%`)}</b></div>
      <div><span>Max drawdown, 1 in 20</span><b class="down">${esc(`-${out.maxDrawdownPct.p95.toFixed(1)}%`)}</b></div>
    </div>
    <p class="hint">The same trades in a different order. It shows how much of the result is the order the trades happened to come in, assuming each trade uses the whole account.</p>`;
  const old = $('#bt-results .bt-mc');
  if (old) old.remove();
  $('#bt-results').appendChild(box);
}

let scanRunning = false;
async function runStrategyScanNow() {
  if (scanRunning) return;
  const pane = activePane();
  const options = backtestOptions();
  scanRunning = true;
  const status = $('#bt-error');
  try {
    let symbols;
    if ($('#bt-universe').value === 'watch') symbols = [...state.watchlist];
    else symbols = ((await data.top(30)).symbols || []).map((row) => row.symbol);
    const series = {};
    let done = 0;
    await mapLimit(symbols, 4, async (symbol) => {
      const body = await data.candles({ symbol, interval: pane.interval, limit: 800 });
      series[symbol] = body.candles;
      done += 1;
      status.textContent = `loaded ${done} / ${symbols.length}`;
    });
    status.textContent = '';
    const out = scanStrategy(series, options);
    if (!out.ok) throw new Error(out.error);
    const rows = out.rows
      .map((row) =>
        row.ok
          ? `<tr data-symbol="${esc(row.symbol)}"><td>${esc(row.symbol)}</td><td class="${signedClass(row.stats.netProfitPct)}">${esc(pctText(row.stats.netProfitPct))}</td><td class="${signedClass(row.stats.buyHoldPct)}">${esc(pctText(row.stats.buyHoldPct))}</td><td>${esc(Number.isFinite(row.stats.maxDrawdownPct) ? `-${row.stats.maxDrawdownPct.toFixed(1)}%` : '-')}</td><td>${esc(String(row.stats.trades))}</td></tr>`
          : `<tr><td>${esc(row.symbol)}</td><td colspan="4">${esc(row.error)}</td></tr>`,
      )
      .join('');
    const good = out.rows.filter((row) => row.ok);
    const beat = good.filter((row) => row.stats.netProfitPct > row.stats.buyHoldPct).length;
    $('#bt-results').innerHTML = `<p class="hint">The same strategy and settings on ${good.length} symbols, ${esc(pane.interval)}. It beat buy &amp; hold on ${beat} of them. Click a row to open that symbol.</p>
      <div class="bt-opt"><table><thead><tr><th>symbol</th><th>net</th><th>hold</th><th>max DD</th><th>trades</th></tr></thead><tbody>${rows}</tbody></table></div>`;
    for (const tr of $$('#bt-results tr[data-symbol]')) {
      tr.addEventListener('click', () => {
        pane.symbol = tr.dataset.symbol;
        syncHeader();
        persistSettings();
        loadPane(pane);
      });
    }
  } catch (err) {
    status.textContent = err.message;
  } finally {
    scanRunning = false;
  }
}

// --- server alerts (checked by the Node process, tab open or not) ------------

const serverApi = async (method, path, body) => {
  const res = await fetch(path, {
    method,
    headers: { 'content-type': 'application/json', 'x-opencandle': '1' },
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  let parsed = null;
  try {
    parsed = text ? JSON.parse(text) : null;
  } catch {
    /* not JSON */
  }
  if (!res.ok) throw new Error((parsed && parsed.error) || `HTTP ${res.status}`);
  return parsed;
};

async function refreshServerAlerts() {
  if (dataMode !== 'server') {
    $('#srv-alerts-box').hidden = true;
    $('#srv-unavailable').hidden = false;
    return;
  }
  try {
    const body = await serverApi('GET', '/api/server-alerts');
    const list = body.alerts || [];
    $('#srv-list').innerHTML = list.length
      ? [...list]
          .reverse()
          .map(
            (a) => `<div class="alert-item ${a.triggered ? 'done' : ''}">
        <span class="dir">${esc(a.direction)}</span>
        <span class="px">${esc(a.symbol)} ${esc(formatPrice(a.price))}${a.note ? ` · ${esc(a.note)}` : ''}</span>
        <span class="state">${a.triggered ? 'sent' : 'watching'}</span>
        <button data-srv-alert="${esc(a.id)}">x</button>
      </div>`,
          )
          .join('')
      : '<p class="empty">No server alerts yet.</p>';
    for (const button of $$('#srv-list [data-srv-alert]')) {
      button.addEventListener('click', async () => {
        try {
          await serverApi('DELETE', `/api/server-alerts?id=${encodeURIComponent(button.dataset.srvAlert)}`);
          refreshServerAlerts();
        } catch (err) {
          setStatus(err.message, 'error');
        }
      });
    }
    const ch = body.channels || {};
    const set = Object.entries(ch).filter(([, v]) => v).map(([k, v]) => `${k} (${v})`);
    $('#ch-status').textContent = set.length ? `Sending to: ${set.join(', ')}` : 'No channel set yet: alerts are kept and marked sent, but go nowhere.';
  } catch (err) {
    $('#srv-list').innerHTML = `<p class="empty">${esc(err.message)}</p>`;
  }
}

async function addServerAlert() {
  const pane = activePane();
  const price = Number($('#srv-price').value);
  if (!(price > 0)) {
    setStatus('enter the price for the server alert', 'error');
    return;
  }
  const last = pane.chart.lastVisible();
  try {
    await serverApi('POST', '/api/server-alerts', {
      symbol: pane.symbol,
      direction: $('#srv-direction').value,
      price,
      note: $('#srv-note').value,
      lastPrice: last ? last.c : null,
    });
    $('#srv-price').value = '';
    $('#srv-note').value = '';
    setStatus(`server alert set on ${pane.symbol}`);
    refreshServerAlerts();
  } catch (err) {
    setStatus(err.message, 'error');
  }
}

async function saveChannels() {
  const body = {};
  const field = (sel, key) => {
    const el = $(sel);
    // An untouched field keeps what the server has; an emptied one removes it.
    if (el.dataset.touched === '1') body[key] = el.value.trim();
  };
  field('#ch-webhook', 'webhookUrl');
  field('#ch-discord', 'discordUrl');
  field('#ch-slack', 'slackUrl');
  if ($('#ch-tg-token').dataset.touched === '1' || $('#ch-tg-chat').dataset.touched === '1') {
    body.telegramToken = $('#ch-tg-token').value.trim();
    body.telegramChatId = $('#ch-tg-chat').value.trim();
  }
  try {
    await serverApi('POST', '/api/notify/config', body);
    for (const sel of ['#ch-webhook', '#ch-discord', '#ch-slack', '#ch-tg-token', '#ch-tg-chat']) {
      $(sel).value = '';
      $(sel).dataset.touched = '';
    }
    refreshServerAlerts();
    setStatus('alert delivery saved');
  } catch (err) {
    $('#ch-status').textContent = err.message;
  }
}

async function testChannels() {
  try {
    const body = await serverApi('POST', '/api/notify/test', {});
    $('#ch-status').textContent = (body.results || []).map((r) => `${r.channel}: ${r.ok ? 'sent' : `failed (${r.error})`}`).join(' · ');
  } catch (err) {
    $('#ch-status').textContent = err.message;
  }
}

// --- patterns and levels on the chart -----------------------------------------

function applyChartStudies(pane, candles) {
  pane.chart.setPatterns(state.showPatterns ? candlePatterns(candles) : []);
  pane.chart.setLevels(state.showLevels ? supportResistance(candles) : []);
}

// --- correlation and breadth (screener) -----------------------------------------

function renderBreadth() {
  const el = $('#sc-breadth');
  if (!screener.rows.length) {
    el.textContent = '';
    return;
  }
  const b = marketBreadth(screener.rows.map((row) => ({ symbol: row.symbol, changePct: row.metrics.changePct, aboveSma200: row.metrics.aboveSma200 })));
  el.textContent = `Breadth: ${b.advancers} up, ${b.decliners} down${b.unchanged ? `, ${b.unchanged} flat` : ''} on the last bar · median ${pctText(b.medianChangePct)}${
    b.pctAbove200 != null ? ` · ${b.pctAbove200.toFixed(0)}% above their 200-bar average` : ''
  }`;
}

function renderCorrelation() {
  const out = $('#sc-corr-out');
  const series = screener.series || {};
  const symbols = Object.keys(series).slice(0, 20);
  if (symbols.length < 2) {
    out.innerHTML = '<p class="empty">Scan first: the correlation uses the scanned symbols (up to 20).</p>';
    return;
  }
  const picked = Object.fromEntries(symbols.map((s) => [s, series[s]]));
  const m = correlationMatrix(picked);
  const color = (r) => {
    if (r == null) return 'transparent';
    const a = Math.min(0.85, Math.abs(r) * 0.85).toFixed(2);
    return r >= 0 ? `rgba(38,166,154,${a})` : `rgba(239,83,80,${a})`;
  };
  const short = (s) => s.replace(/USDT$|USDC$|FDUSD$/, '');
  out.innerHTML = `<table class="corr-table"><thead><tr><th></th>${m.symbols.map((s) => `<th>${esc(short(s))}</th>`).join('')}</tr></thead><tbody>${m.symbols
    .map(
      (s, i) =>
        `<tr><th>${esc(short(s))}</th>${m.matrix[i]
          .map((r) => `<td style="background:${color(r)}">${r == null ? '-' : esc(r.toFixed(2))}</td>`)
          .join('')}</tr>`,
    )
    .join('')}</tbody></table><p class="hint">Correlation of per-bar returns on ${esc(screener.interval || '')}, matched by candle time. Near 1 they move together, near 0 they don't, below 0 they move opposite. Pairs with too little shared history show a dash.</p>`;
}

// --- all paper accounts -----------------------------------------------------------

async function renderPortfolio() {
  const out = $('#portfolio-out');
  const accounts = new Map();
  for (let i = 0; i < localStorage.length; i++) {
    const key = localStorage.key(i);
    if (!key || !key.startsWith('opencandle.account.')) continue;
    const symbol = key.slice('opencandle.account.'.length);
    accounts.set(symbol, accountFor(symbol));
  }
  for (const [symbol, acct] of state.accounts) accounts.set(symbol, acct);
  const used = [...accounts.entries()].filter(([, a]) => a.trades.length || a.position || (a.orders && a.orders.length));
  if (!used.length) {
    out.innerHTML = '<p class="empty">No paper trades on any symbol yet.</p>';
    return;
  }
  out.innerHTML = '<p class="hint">pricing...</p>';
  let quotes = new Map();
  try {
    const body = await data.quotes(used.map(([s]) => s));
    quotes = new Map((body.quotes || []).map((q) => [q.symbol, q.price]));
  } catch {
    /* priced at entry below */
  }
  let totalStart = 0;
  let totalEquity = 0;
  const rows = used.map(([symbol, acct]) => {
    const mark = quotes.get(symbol) ?? (acct.position ? acct.avgEntry : null);
    const equity = acct.equity(mark ?? undefined);
    totalStart += acct.startingBalance;
    totalEquity += equity;
    const pnl = equity - acct.startingBalance;
    return `<tr data-symbol="${esc(symbol)}"><td>${esc(symbol)}</td><td>${esc(acct.position === 0 ? 'flat' : `${acct.position > 0 ? 'long' : 'short'} ${qtyText(Math.abs(acct.position))}`)}</td><td>${esc(money(equity))}</td><td class="${signedClass(pnl)}">${esc(`${pnl >= 0 ? '+' : ''}${money(pnl)}`)}</td><td>${esc(String(acct.trades.length))}</td></tr>`;
  });
  const total = totalEquity - totalStart;
  out.innerHTML = `<div class="bt-opt"><table><thead><tr><th>symbol</th><th>position</th><th>equity</th><th>P&amp;L</th><th>trades</th></tr></thead><tbody>${rows.join('')}</tbody></table></div>
    <p class="hint">${used.length} accounts · equity ${esc(money(totalEquity))} on ${esc(money(totalStart))} started · <b class="${signedClass(total)}">${esc(`${total >= 0 ? '+' : ''}${money(total)} (${pctText((total / totalStart) * 100)})`)}</b>. Open positions are valued at the latest public price.</p>`;
  for (const tr of $$('#portfolio-out tr[data-symbol]')) {
    tr.addEventListener('click', () => {
      const pane = activePane();
      pane.symbol = tr.dataset.symbol;
      syncHeader();
      persistSettings();
      loadPane(pane);
    });
  }
}

// --- wiring ----------------------------------------------------------------

function buildIntervalButtons() {
  const wrap = $('#intervals');
  wrap.innerHTML = '';
  for (const interval of INTERVAL_LIST) {
    const button = document.createElement('button');
    button.textContent = interval;
    button.dataset.interval = interval;
    button.addEventListener('click', () => {
      const pane = activePane();
      if (pane.interval === interval) return;
      pane.interval = interval;
      for (const other of pane.els.intervals.querySelectorAll('button')) {
        other.classList.toggle('active', other.dataset.interval === interval);
      }
      syncHeader();
      persistSettings();
      loadPane(pane);
    });
    wrap.appendChild(button);
  }
}

for (const button of $$('#layout button')) {
  button.addEventListener('click', () => setLayout(Number(button.dataset.layout)));
}

for (const button of $$('#tabs button')) {
  button.addEventListener('click', () => {
    for (const other of $$('#tabs button')) other.classList.toggle('active', other === button);
    for (const panel of $$('.panel')) panel.hidden = panel.dataset.panel !== button.dataset.panel;
    setBookVisible(button.dataset.panel === 'book');
    setWatchVisible(button.dataset.panel === 'watch');
    if (button.dataset.panel === 'indicators') renderCompareList();
    if (button.dataset.panel === 'objects') renderObjectList();
    if (button.dataset.panel === 'alerts') refreshServerAlerts();
    if (button.dataset.panel === 'backtest') $('#bt-symbol').textContent = `${activePane().symbol} ${activePane().interval}`;
    if (button.dataset.panel === 'security' && !activePane().loading) loadSecurity(activePane());
  });
}

for (const [id, key] of [['#obj-color', 'color'], ['#obj-width', 'width'], ['#obj-style', 'style']]) {
  $(id).addEventListener('change', (event) => {
    drawingStyle[key] = key === 'width' ? Number(event.target.value) || 1.5 : event.target.value;
    applyDrawingStyle();
  });
}

$('#objects-clear').addEventListener('click', () => {
  const pane = activePane();
  pane.drawings = [];
  pane.chart.setDrawings(pane.drawings);
  pane.chart.selectedId = null;
  persistDrawings(pane);
  renderObjectList(pane);
  scheduleDraw();
});

$('#compare-add').addEventListener('click', addCompare);
$('#compare-symbol').addEventListener('keydown', (event) => {
  if (event.key === 'Enter') addCompare();
});

$('#watch-add').addEventListener('click', addToWatchlist);
$('#watch-symbol').addEventListener('keydown', (event) => {
  if (event.key === 'Enter') addToWatchlist();
});
$('#export-trades').addEventListener('click', exportTrades);
$('#export-drawings').addEventListener('click', exportDrawings);
$('#export-workspace').addEventListener('click', exportWorkspace);
$('#import-workspace').addEventListener('click', () => {
  if (importArmed) applyImportedWorkspace();
  else $('#import-file').click();
});
$('#import-file').addEventListener('change', (event) => {
  importWorkspaceFile(event.target.files && event.target.files[0]);
  event.target.value = '';
});
$('#bt-walk').addEventListener('click', runWalkForwardNow);
$('#bt-mc').addEventListener('click', runMonteCarloNow);
$('#bt-scan').addEventListener('click', runStrategyScanNow);
$('#patterns-toggle').addEventListener('click', () => {
  state.showPatterns = !state.showPatterns;
  $('#patterns-toggle').classList.toggle('active', state.showPatterns);
  for (const pane of state.panes) applyChartStudies(pane, knownCandles(pane));
  persistSettings();
  scheduleDraw();
});
$('#levels-toggle').addEventListener('click', () => {
  state.showLevels = !state.showLevels;
  $('#levels-toggle').classList.toggle('active', state.showLevels);
  for (const pane of state.panes) applyChartStudies(pane, knownCandles(pane));
  persistSettings();
  scheduleDraw();
});
$('#sc-corr').addEventListener('click', renderCorrelation);
$('#portfolio-btn').addEventListener('click', renderPortfolio);
$('#srv-add').addEventListener('click', addServerAlert);
$('#ch-save').addEventListener('click', saveChannels);
$('#ch-test').addEventListener('click', testChannels);
for (const sel of ['#ch-webhook', '#ch-discord', '#ch-slack', '#ch-tg-token', '#ch-tg-chat']) {
  $(sel).addEventListener('input', () => {
    $(sel).dataset.touched = '1';
  });
}
$('#log-toggle').addEventListener('click', () => {
  state.logScale = !state.logScale;
  $('#log-toggle').classList.toggle('active', state.logScale);
  for (const pane of state.panes) pane.chart.logScale = state.logScale;
  persistSettings();
  scheduleDraw();
});

$('#theme-toggle').addEventListener('click', () => {
  applyTheme(document.documentElement.dataset.theme === 'light' ? 'dark' : 'light');
});

$('#lang-toggle').addEventListener('click', () => {
  const next = (document.body.dataset.lang || 'en') === 'ar' ? 'en' : 'ar';
  applyLang(next);
});

$('#sec-refresh').addEventListener('click', () => loadSecurity(activePane(), { force: true }));
$('#sec-card').addEventListener('click', saveShareCard);

$('#symbol-form').addEventListener('submit', (event) => {
  event.preventDefault();
  const value = $('#symbol-input').value.trim().toUpperCase();
  if (!value) return;
  const pane = activePane();
  pane.symbol = value;
  persistSettings();
  loadPane(pane);
});

let symbolTimer = null;
let symbolResults = [];
let symbolActive = -1;

function renderSymbolMenu() {
  const menu = $('#symbol-menu');
  if (!menu) return;
  if (!symbolResults.length) {
    menu.hidden = true;
    menu.innerHTML = '';
    return;
  }
  menu.innerHTML = symbolResults
    .map(
      (item, index) =>
        `<div class="symbol-row ${index === symbolActive ? 'active' : ''}" data-symbol="${esc(item.symbol)}">
          <span class="symbol-code">${esc(item.symbol)}</span>
          <span class="symbol-pair">${esc(item.base || '')}${item.quote ? ` / ${esc(item.quote)}` : ''}</span>
        </div>`,
    )
    .join('');
  menu.hidden = false;
  for (const row of menu.querySelectorAll('.symbol-row')) {
    row.addEventListener('mousedown', (event) => {
      event.preventDefault();
      pickSymbol(row.dataset.symbol);
    });
  }
}

function pickSymbol(symbol) {
  if (!symbol) return;
  $('#symbol-input').value = symbol;
  symbolResults = [];
  symbolActive = -1;
  renderSymbolMenu();
  $('#symbol-form').requestSubmit();
}

function moveSymbolActive(delta) {
  if (!symbolResults.length) return;
  symbolActive = (symbolActive + delta + symbolResults.length) % symbolResults.length;
  renderSymbolMenu();
}

$('#symbol-input').addEventListener('input', (event) => {
  clearTimeout(symbolTimer);
  const query = event.target.value.trim();
  if (query.length < 1) {
    symbolResults = [];
    renderSymbolMenu();
    return;
  }
  symbolTimer = setTimeout(async () => {
    try {
      const body = await data.symbols(query);
      const list = (body.symbols || []).slice(0, 8);
      // Put the most liquid quote first so the obvious pair is the first row.
      const rank = (item) => ['USDT', 'USDC', 'FDUSD', 'USD', 'BTC', 'ETH', 'EUR', 'TRY'].indexOf(item.quote);
      symbolResults = list.sort((a, b) => (rank(a) + 99) % 99 - ((rank(b) + 99) % 99)).slice(0, 8);
      symbolActive = symbolResults.length ? 0 : -1;
      renderSymbolMenu();
    } catch {
      /* suggestions are a convenience, not a dependency */
    }
  }, 140);
});

$('#symbol-input').addEventListener('keydown', (event) => {
  if (event.key === 'ArrowDown') {
    event.preventDefault();
    moveSymbolActive(1);
  } else if (event.key === 'ArrowUp') {
    event.preventDefault();
    moveSymbolActive(-1);
  } else if (event.key === 'Enter' && symbolActive >= 0 && symbolResults[symbolActive]) {
    event.preventDefault();
    pickSymbol(symbolResults[symbolActive].symbol);
  } else if (event.key === 'Escape') {
    symbolResults = [];
    renderSymbolMenu();
  }
});

$('#symbol-input').addEventListener('blur', () => {
  setTimeout(() => {
    symbolResults = [];
    renderSymbolMenu();
  }, 150);
});

$('#chart-type').addEventListener('change', (event) => {
  state.chartType = event.target.value;
  for (const pane of state.panes) pane.chart.setChartType(state.chartType);
  persistSettings();
  scheduleDraw();
});

$('#sessions-toggle').addEventListener('click', () => {
  state.sessions = !state.sessions;
  $('#sessions-toggle').classList.toggle('active', state.sessions);
  for (const pane of state.panes) pane.chart.showSessions = state.sessions;
  persistSettings();
  scheduleDraw();
});

$('#tz-select').addEventListener('change', (event) => {
  state.timeZone = event.target.value;
  for (const pane of state.panes) {
    pane.chart.timeZone = state.timeZone === 'local' ? null : state.timeZone;
  }
  persistSettings();
  scheduleDraw();
});

$('#replay-speed').addEventListener('change', (event) => {
  state.replay.speed = Number(event.target.value) || 1;
  if (state.replay.timer) {
    clearInterval(state.replay.timer);
    state.replay.timer = null;
    $('#replay-play').textContent = '\u25b6 Play';
    $('#replay-play').click();
  }
});

$('#replay-jump').addEventListener('click', () => {
  const pane = activePane();
  const value = $('#replay-date').value;
  if (!value || !pane.candles.length) {
    setStatus('pick a date to jump to', 'error');
    return;
  }
  const target = new Date(`${value}T00:00:00`).getTime();
  let index = pane.candles.findIndex((c) => c.t >= target);
  if (index < 0) {
    setStatus('that date is past the loaded history', 'error');
    return;
  }
  index = Math.max(30, index);
  if (!state.replay.active) startReplay();
  state.replay.index = index;
  pane.chart.setReplay(index);
  updateReplayStatus();
  updateHeaderQuote();
  updatePaperPanel();
  scheduleDraw();
  setStatus(`jumped to ${formatTime(pane.candles[index].t, pane.interval, true)}`);
});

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
  const tickMs = Math.max(60, 650 * (state.replay.speed || 1));
  state.replay.timer = setInterval(() => stepReplay(1), tickMs);
});

$('#tick-toggle').addEventListener('click', startTickReplay);
$('#tick-step').addEventListener('click', () => applyTick());
$('#tick-exit').addEventListener('click', () => stopTickReplay());
$('#tick-play').addEventListener('click', () => {
  if (state.tick.timer) {
    clearInterval(state.tick.timer);
    state.tick.timer = null;
    $('#tick-play').textContent = '\u25b6 Play';
    return;
  }
  $('#tick-play').textContent = '\u275a\u275a Pause';
  state.tick.timer = setInterval(() => {
    for (let i = 0; i < 4; i++) if (!applyTick()) break;
  }, 100);
});

$('#buy').addEventListener('click', () => placeOrder('buy'));
$('#order-type').addEventListener('change', () => {
  const market = $('#order-type').value === 'market';
  $('#order-price').hidden = market;
  if (!market && currentMark() != null) $('#order-price').placeholder = `price (now ${formatPrice(currentMark())})`;
});
$('#set-bracket').addEventListener('click', setBracketFromInputs);
$('#set-trail').addEventListener('click', () => {
  const acct = currentAccount();
  const percent = Number($('#order-trail').value);
  try {
    acct.setTrailingStop({ percent, mark: currentMark(), time: orderTime(activePane()) });
    persistAccount(activePane().symbol);
    renderOrders();
    updatePaperPanel();
    setStatus(`trailing stop ${percent}% set at ${formatPrice(acct.bracket.stopLoss)}`);
  } catch (err) {
    setStatus(err.message, 'error');
  }
});
$('#bt-run').addEventListener('click', runBacktestNow);
$('#bt-optimize').addEventListener('click', runOptimizeNow);
$('#bt-clear').addEventListener('click', () => {
  activePane().chart.setBacktest(null);
  clearBacktestView();
  scheduleDraw();
});
$('#sc-run').addEventListener('click', runScreener);
$('#vp-toggle').addEventListener('click', () => {
  state.volumeProfile = !state.volumeProfile;
  $('#vp-toggle').classList.toggle('active', state.volumeProfile);
  for (const pane of state.panes) pane.chart.showVolumeProfile = state.volumeProfile;
  persistSettings();
  scheduleDraw();
});

$('#sell').addEventListener('click', () => placeOrder('sell'));
for (const button of $$('.order .quick button')) {
  button.addEventListener('click', () => {
    const mark = currentMark();
    if (mark == null) return;
    $('#order-qty').value = (currentAccount().maxBuyable(mark) * Number(button.dataset.frac)).toFixed(6);
  });
}

let resetArmed = null;
$('#reset-account').addEventListener('click', (event) => {
  const button = event.currentTarget;
  if (resetArmed) {
    clearTimeout(resetArmed);
    resetArmed = null;
    currentAccount().reset();
    persistAccount(activePane().symbol);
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

function fillAlertIndicators() {
  const select = $('#alert-indicator');
  if (!select) return;
  const options = Object.entries(INDICATOR_DEFS).filter(([id]) => state.indicatorConfig[id]);
  select.innerHTML = options.map(([id, def]) => `<option value="${id}">${def.label}</option>`).join('');
}

$('#alert-kind').addEventListener('change', () => {
  const indicator = $('#alert-kind').value === 'indicator';
  $('#alert-indicator-row').hidden = !indicator;
  $('#alert-price').placeholder = indicator ? 'level' : 'price';
});

$('#alert-log-clear').addEventListener('click', () => {
  state.alertLog = [];
  writeJSON(ALERT_LOG_KEY, []);
  renderAlertLog();
});

$('#add-alert').addEventListener('click', addAlert);
$('#alert-price').addEventListener('keydown', (event) => {
  if (event.key === 'Enter') addAlert();
});

$('#shortcuts-toggle').addEventListener('click', () => toggleShortcuts());
$('#sidebar-close').addEventListener('click', () => $('#sidebar').classList.remove('open'));
$('#sidebar-toggle').addEventListener('click', () => {
  $('#sidebar').classList.toggle('open');
});

window.addEventListener('resize', () => {
  for (const pane of state.panes) pane.chart.resize();
  scheduleDraw();
});

setInterval(() => {
  if (state.bookVisible) refreshBook();
}, 30000);

// The bar-close countdown on the price axis ticks once a second.
setInterval(() => {
  if (typeof document !== 'undefined' && document.hidden) return;
  if (state.replay.active) return;
  scheduleDraw();
}, 1000);

// --- boot ------------------------------------------------------------------

loadWatchlist();
applyTheme(readJSON(PREF_KEYS.theme, 'dark'));
applyLang(readJSON(PREF_KEYS.lang, 'en'));

const saved = loadSettings();
state.scripts = readJSON('opencandle.scripts', []).filter((s) => s && s.id && s.name && s.source);
buildScriptUI();
buildBacktestUI();
buildScreenerUI();
buildToolRail();
fillAlertIndicators();
renderAlertLog();
buildIndicatorUI();
buildIntervalButtons();
$('#chart-type').value = state.chartType;
$('#sessions-toggle').classList.toggle('active', state.sessions);
$('#vp-toggle').classList.toggle('active', Boolean(state.volumeProfile));
$('#log-toggle').classList.toggle('active', Boolean(state.logScale));
$('#link-toggle').classList.toggle('active', Boolean(state.linkPanes));
$('#link-toggle').addEventListener('click', () => {
  state.linkPanes = !state.linkPanes;
  $('#link-toggle').classList.toggle('active', state.linkPanes);
  linkKey = '';
  if (!state.linkPanes) for (const pane of state.panes) pane.chart.linkedTime = null;
  persistSettings();
  scheduleDraw();
});
$('#patterns-toggle').classList.toggle('active', Boolean(state.showPatterns));
$('#levels-toggle').classList.toggle('active', Boolean(state.showLevels));
try {
  const note = sessionStorage.getItem('opencandle-import-note');
  if (note) {
    sessionStorage.removeItem('opencandle-import-note');
    setStatus(note);
  }
} catch {
  /* no session storage */
}
// Installable as an app when served over http(s); the single file from disk has no worker to register.
if ('serviceWorker' in navigator && /^https?:$/.test(location.protocol) && dataMode === 'server') {
  navigator.serviceWorker.register('/sw.js').catch(() => {
    /* not available here: the app works the same without it */
  });
}
$('#tz-select').value = state.timeZone;

const initialPanes = saved.panes && saved.panes.length ? saved.panes.slice(0, 4) : [{ symbol: saved.symbol, interval: saved.interval }];
(async () => {
  for (const [index, preset] of initialPanes.entries()) {
    const pane = createPane({ symbol: preset.symbol || 'BTCUSDT', interval: preset.interval || '1h' });
    pane.chart.setChartType(state.chartType);
    pane.compares = Array.isArray(preset.compares) ? preset.compares.filter((c) => c && c.symbol).slice(0, 4) : [];
    pane.chart.showSessions = state.sessions;
    pane.chart.timeZone = state.timeZone === 'local' ? null : state.timeZone;
    const ok = await loadPane(pane);
    // A saved symbol that no longer resolves must not leave the app on a dead pane.
    if (!ok && index === 0 && pane.symbol !== 'BTCUSDT') {
      const failedSymbol = pane.symbol;
      pane.symbol = 'BTCUSDT';
      await loadPane(pane);
      // Say the swap out loud, and save it so the dead ticker is not retried on
      // every reload.
      setStatus(`${failedSymbol} did not load, showing BTCUSDT instead`, 'error');
      persistSettings();
    }
    // Panes 2-4 are created after an await, so the grid has to follow each one.
    state.layout = state.panes.length;
    applyLayoutClass();
  }
})();
state.layout = state.panes.length;
applyLayoutClass();
state.active = 0;
setActive(state.panes[0]);
refreshPanels();

window.opencandle = {
  dataMode,
  indicatorValue,
  renderAlertLog,
  renderObjectList,
  applyDrawingStyle,
  addCompare,
  loadCompares,
  refreshWatchlist,
  addToWatchlist,
  applyTheme,
  applyLang,
  exportTrades,
  exportDrawings,
  loadSecurity,
  state,
  activePane,
  setLayout,
  setActive,
  loadPane,
  setTool,
  startReplay,
  stopReplay,
  stepReplay,
  startTickReplay,
  stopTickReplay,
  applyTick,
  addAlert,
  refreshBook,
};
