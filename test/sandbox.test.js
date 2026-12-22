import test from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { Worker as NodeWorker } from 'node:worker_threads';
import { runScript, runSignalScript, checkSignals, normalizeScriptResult, SCRIPT_HELPERS, SIGNAL_HELPERS, SCRIPT_EXAMPLES } from '../public/scripts.js';
import { runBacktest, optimize, walkForward, STRATEGIES, STRATEGY_SCRIPT_EXAMPLE } from '../public/backtest.js';
import { runInSandbox, sandboxAvailable, SANDBOX_TIMEOUT_MS } from '../public/sandbox.js';
import { handleMessage, hardenGlobal, BLOCKED_GLOBALS } from '../public/script-worker.js';

function walk(n, seed = 11) {
  let x = seed;
  const rand = () => ((x = (x * 1103515245 + 12345) % 2147483648) / 2147483648);
  let price = 100;
  return Array.from({ length: n }, (_, i) => {
    const o = price;
    price = Math.max(5, price * (1 + Math.sin(i / 7) * 0.012 + (rand() - 0.5) * 0.03));
    const c = price;
    return { t: i * 3600000, o, h: Math.max(o, c) * 1.004, l: Math.min(o, c) * 0.996, c, v: 100 + i };
  });
}
const candles = walk(240);
const INDICATOR = SCRIPT_EXAMPLES[0].source;

// --- fallback (no Worker in Node) -----------------------------------------

test('Node has no Worker global, so the sandbox reports itself unavailable', () => {
  assert.equal(typeof globalThis.Worker, 'undefined');
  assert.equal(sandboxAvailable(), false);
  assert.equal(SANDBOX_TIMEOUT_MS, 1500);
});

test('fallback: indicator results equal runScript, marked sandboxed: false', async () => {
  for (const source of [INDICATOR, 'function calc(d) { return d.close; }', 'function calc() { throw new Error("x"); }', 'nope(']) {
    const got = await runInSandbox('indicator', source, candles, { color: '#fff', label: 'L' });
    const { sandboxed, ...rest } = got;
    assert.equal(sandboxed, false);
    assert.deepEqual(rest, runScript(source, candles, { color: '#fff', label: 'L' }));
  }
});

test('fallback: strategy results equal runSignalScript', async () => {
  for (const source of [STRATEGY_SCRIPT_EXAMPLE, 'function signals(d) { return d.close.map(() => 2); }', '']) {
    const { sandboxed, ...rest } = await runInSandbox('signals', source, candles);
    assert.equal(sandboxed, false);
    assert.deepEqual(rest, runSignalScript(source, candles));
  }
});

test('unknown kinds are refused', async () => {
  const res = await runInSandbox('shell', 'x', candles);
  assert.equal(res.ok, false);
  assert.match(res.error, /unknown script kind/);
});

// --- helpers and validation ------------------------------------------------

test('helpers are frozen, so a script cannot patch them for the next one', () => {
  assert.ok(Object.isFrozen(SCRIPT_HELPERS));
  assert.ok(Object.isFrozen(SIGNAL_HELPERS));
  assert.ok(Object.isFrozen(SCRIPT_HELPERS.ema));
  const res = runScript('function calc(d, h) { h.ema = () => []; return d.close; }', candles);
  assert.equal(res.ok, false);
  assert.match(res.error, /calc threw/);
  const sig = runSignalScript('function signals(d, h) { h.donchian.x = 1; return d.close.map(() => null); }', candles);
  assert.equal(sig.ok, false);
  assert.ok(typeof SIGNAL_HELPERS.donchian === 'function' && typeof SIGNAL_HELPERS.supertrend === 'function');
});

test('normalizeScriptResult and checkSignals are idempotent on their own output', () => {
  const first = runScript(INDICATOR, candles, { color: '#abc', label: 'x' });
  assert.equal(first.ok, true);
  assert.deepEqual(normalizeScriptResult({ pane: first.pane, lines: first.lines }, candles.length, { color: '#abc', label: 'x' }), first);
  const sig = runSignalScript(STRATEGY_SCRIPT_EXAMPLE, candles);
  assert.deepEqual(checkSignals(sig.signals, candles.length, 'signals()'), sig);
});

test('a line label or colour that is not a string falls back to the default', () => {
  const res = runScript('function calc(d) { return { lines: [{ values: d.close, label: { x: 1 }, color: 5 }] }; }', candles, { color: '#111', label: 'mine' });
  assert.equal(res.ok, true);
  assert.equal(res.lines[0].label, 'mine');
  assert.equal(res.lines[0].color, '#111');
});

// --- runBacktest signals option ----------------------------------------------

test('runBacktest signals option equals the built-in strategy it came from', () => {
  for (const [id, def] of Object.entries(STRATEGIES)) {
    const signals = def.signals(candles, def.defaults);
    const opts = { capital: 5000, feeRate: 0.001, slippage: 0.0005, allowShort: true, stopLossPct: 4 };
    const viaStrategy = runBacktest(candles, { ...opts, strategy: id });
    const viaSignals = runBacktest(candles, { ...opts, signals });
    assert.equal(viaStrategy.ok, true, id);
    assert.deepEqual(viaSignals, viaStrategy, id);
  }
});

test('runBacktest signals option wins over a script and equals running that script', () => {
  const sig = runSignalScript(STRATEGY_SCRIPT_EXAMPLE, candles);
  const viaScript = runBacktest(candles, { script: STRATEGY_SCRIPT_EXAMPLE });
  const viaSignals = runBacktest(candles, { script: 'this would not even parse (', signals: sig.signals });
  assert.deepEqual(viaSignals, viaScript);
});

test('bad signals arrays are refused with a readable message', () => {
  const n = candles.length;
  const cases = [
    [[1, 0], new RegExp(`signals must be an array of exactly ${n} values`)],
    ['1,0,1', /must be an array/],
    [{ length: n }, /must be an array/],
    [Array.from({ length: n }, (_, i) => (i === 5 ? 2 : null)), /returned 2 at bar 5/],
    [Array.from({ length: n }, (_, i) => (i === 7 ? '1' : 0)), /returned 1 at bar 7/],
    [Array.from({ length: n }, (_, i) => (i === 9 ? NaN : 0)), /returned NaN at bar 9/],
  ];
  for (const [signals, pattern] of cases) {
    const res = runBacktest(candles, { signals });
    assert.equal(res.ok, false);
    assert.match(res.error, pattern);
  }
  // undefined holes count as null, like a script's.
  const holes = new Array(n);
  holes[3] = 1;
  assert.equal(runBacktest(candles, { signals: holes }).ok, true);
});

test('optimizer and walk-forward refuse precomputed signals', () => {
  const signals = candles.map(() => null);
  assert.match(optimize(candles, { strategy: 'maCross', grid: { fast: [5, 9] }, signals }).error, /built-in strategies only/);
  assert.match(walkForward(candles, { strategy: 'maCross', grid: { fast: [5, 9] }, signals }).error, /built-in strategies only/);
});

// --- the worker's message handler ------------------------------------------

test('handleMessage answers indicator and signals requests like the engine', () => {
  const ind = handleMessage({ id: 4, kind: 'indicator', source: INDICATOR, candles, options: { color: '#123', label: 'k' } });
  assert.equal(ind.id, 4);
  assert.deepEqual(ind.result, runScript(INDICATOR, candles, { color: '#123', label: 'k' }));
  const sig = handleMessage({ id: 'a', kind: 'signals', source: STRATEGY_SCRIPT_EXAMPLE, candles });
  assert.equal(sig.id, 'a');
  assert.deepEqual(sig.result, runSignalScript(STRATEGY_SCRIPT_EXAMPLE, candles));
});

test('handleMessage refuses non-objects, unknown kinds and bad fields', () => {
  for (const bad of [null, undefined, 'hi', 42, [1, 2]]) {
    const out = handleMessage(bad);
    assert.equal(out.result.ok, false);
    assert.match(out.result.error, /malformed/);
  }
  assert.match(handleMessage({ id: 1, kind: 'eval', source: 'x', candles }).result.error, /does not run "eval"/);
  assert.match(handleMessage({ id: 1, kind: 'indicator', source: 7, candles }).result.error, /must be text/);
  assert.match(handleMessage({ id: 1, kind: 'indicator', source: 'x', candles: 'no' }).result.error, /no candles/);
  assert.match(handleMessage({ id: 1, kind: 'indicator', source: 'x'.repeat(300000), candles }).result.error, /longer than/);
  assert.equal(handleMessage({ id: { evil: 1 }, kind: 'indicator', source: INDICATOR, candles }).id, null);
});

test('handleMessage never throws, even when a result getter does', () => {
  const source = `function calc(d) {
    return { lines: [{ get values() { throw { get message() { throw new Error('deeper'); } }; } }] };
  }`;
  const out = handleMessage({ id: 1, kind: 'indicator', source, candles });
  assert.equal(out.result.ok, false);
  assert.equal(typeof out.result.error, 'string');
});

// --- environment hardening -------------------------------------------------

test('hardenGlobal removes or blocks network, storage and messaging on a fake global', () => {
  const proto = { importScripts() { return 'loaded'; } };
  const nav = { sendBeacon() { return true; }, userAgent: 'x' };
  const fake = Object.assign(Object.create(proto), {
    fetch: async () => 'leak',
    XMLHttpRequest: function XMLHttpRequest() {},
    WebSocket: class {},
    indexedDB: {},
    caches: {},
    postMessage() {},
    navigator: nav,
    setTimeout,
    harmless: 1,
  });
  const blocked = hardenGlobal(fake);
  for (const name of ['fetch', 'XMLHttpRequest', 'WebSocket', 'importScripts', 'indexedDB', 'caches', 'postMessage', 'EventSource', 'Worker']) {
    assert.ok(blocked.includes(name), name);
    assert.throws(() => fake[name], /not available to scripts/, name);
    assert.throws(() => fake[name](), /not available to scripts/, name);
  }
  // Gone from the prototype too, so it cannot be fetched back from there.
  assert.equal(Object.prototype.hasOwnProperty.call(proto, 'importScripts'), false);
  // Cannot be put back.
  assert.throws(() => { fake.fetch = async () => 'again'; }, /not available/);
  assert.throws(() => Object.defineProperty(fake, 'fetch', { value: 1 }), TypeError);
  assert.ok(blocked.includes('navigator.sendBeacon'));
  assert.throws(() => nav.sendBeacon('https://example.com'), /not available/);
  assert.equal(nav.userAgent, 'x');
  assert.equal(fake.harmless, 1);
  assert.equal(fake.setTimeout, setTimeout);
  assert.ok(BLOCKED_GLOBALS.includes('fetch'));
  assert.deepEqual(hardenGlobal(null), []);
});

// --- a real worker thread standing in for the browser worker -----------------
//
// sandbox.js talks to a browser Worker; here a tiny adapter puts a Node worker
// thread behind that interface, gives it a WorkerGlobalScope and self, and loads
// the real script-worker.js. That runs the real wiring, hardening and the real
// timeout (terminate) end to end. It is not a browser, so it cannot prove what
// a browser exposes, but it does run every line of our code on both sides.

const WORKER_FILE = fileURLToPath(new URL('../public/script-worker.js', import.meta.url));
const BOOT = `
const { parentPort, workerData } = require('node:worker_threads');
const { pathToFileURL } = require('node:url');
globalThis.self = globalThis;
globalThis.WorkerGlobalScope = { [Symbol.hasInstance]: (o) => o === globalThis };
globalThis.postMessage = (data) => parentPort.postMessage(data);
parentPort.on('message', (data) => { if (typeof self.onmessage === 'function') self.onmessage({ data }); });
import(pathToFileURL(workerData.file).href).then(() => parentPort.postMessage({ __ready: true }));
`;

class ThreadWorker {
  constructor(url, options = {}) {
    void options.type; // read the options first, like a browser
    if (url === 'http://[') throw new SyntaxError('invalid URL');
    this.onmessage = null;
    this.onerror = null;
    this.queue = [];
    this.ready = false;
    this.thread = new NodeWorker(BOOT, { eval: true, workerData: { file: WORKER_FILE } });
    this.thread.on('message', (data) => {
      if (data && data.__ready) {
        this.ready = true;
        for (const msg of this.queue) this.thread.postMessage(msg);
        this.queue = [];
        return;
      }
      if (this.onmessage) this.onmessage({ data });
    });
    this.thread.on('error', (err) => this.onerror && this.onerror({ message: err.message, preventDefault() {} }));
    ThreadWorker.started += 1;
  }
  postMessage(msg) {
    if (this.ready) this.thread.postMessage(msg);
    else this.queue.push(msg);
  }
  terminate() {
    this.thread.terminate();
  }
}
ThreadWorker.started = 0;

test('in a worker thread: same results as the engine, sandboxed: true', async (t) => {
  globalThis.Worker = ThreadWorker;
  t.after(() => delete globalThis.Worker);
  assert.equal(sandboxAvailable(), true);
  const ind = await runInSandbox('indicator', INDICATOR, candles, { color: '#0f0', label: 'w', timeoutMs: 10000 });
  const { sandboxed, ...rest } = ind;
  assert.equal(sandboxed, true);
  assert.deepEqual(rest, runScript(INDICATOR, candles, { color: '#0f0', label: 'w' }));
  const sig = await runInSandbox('signals', STRATEGY_SCRIPT_EXAMPLE, candles, { timeoutMs: 10000 });
  assert.equal(sig.sandboxed, true);
  assert.deepEqual(sig.signals, runSignalScript(STRATEGY_SCRIPT_EXAMPLE, candles).signals);
  const viaSandbox = runBacktest(candles, { script: STRATEGY_SCRIPT_EXAMPLE, signals: sig.signals });
  assert.deepEqual(viaSandbox, runBacktest(candles, { script: STRATEGY_SCRIPT_EXAMPLE }));
});

test('in a worker thread: fetch, postMessage and importScripts are blocked before user code runs', async (t) => {
  globalThis.Worker = ThreadWorker;
  t.after(() => delete globalThis.Worker);
  const probe = (expr) => `function calc(d) { ${expr}; return d.close; }`;
  for (const expr of ['fetch("https://example.com")', 'postMessage({ id: 1, result: { ok: true } })', 'importScripts("x.js")', 'new XMLHttpRequest()', 'new Worker("x.js")', 'typeof indexedDB']) {
    const res = await runInSandbox('indicator', probe(expr), candles, { timeoutMs: 10000 });
    assert.equal(res.ok, false, expr);
    assert.match(res.error, /not available to scripts/, expr);
  }
});

test('in a worker thread: an endless loop is stopped at the time limit', async (t) => {
  globalThis.Worker = ThreadWorker;
  t.after(() => delete globalThis.Worker);
  const started = Date.now();
  const res = await runInSandbox('indicator', 'function calc() { while (true) {} }', candles, { timeoutMs: 400 });
  const took = Date.now() - started;
  assert.equal(res.ok, false);
  assert.equal(res.sandboxed, true);
  assert.equal(res.error, 'the script ran longer than 0.4 s and was stopped');
  assert.ok(took >= 380 && took < 5000, `took ${took} ms`);
  // The default limit reads as in the UI.
  const loop = await runInSandbox('signals', 'function signals() { for (;;) {} }', candles);
  assert.equal(loop.error, 'the script ran longer than 1.5 s and was stopped');
});

test('in a worker thread: every run gets a fresh worker, so globals do not leak between scripts', async (t) => {
  globalThis.Worker = ThreadWorker;
  t.after(() => delete globalThis.Worker);
  const before = ThreadWorker.started;
  await runInSandbox('indicator', 'function calc(d) { globalThis.__left = 1; Array.prototype.map = null; return d.close; }', candles, { timeoutMs: 10000 });
  const res = await runInSandbox('indicator', 'function calc(d) { if (globalThis.__left) throw new Error("leaked"); return d.close.map((c) => c); }', candles, { timeoutMs: 10000 });
  assert.equal(res.ok, true, res.error);
  assert.equal(ThreadWorker.started - before, 2);
});
