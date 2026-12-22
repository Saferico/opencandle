// Runs custom indicator and strategy scripts in a Web Worker, so a script can
// neither freeze the page nor read it: no DOM, no localStorage (paper accounts,
// workspace), no network, and a time limit.
//
// One fresh worker per run. It costs a few milliseconds to start, but nothing a
// script leaves behind (a patched prototype, a timer, a listener) can reach the
// next script, and a run that is too slow is simply terminated. At most
// MAX_WORKERS run at once; the rest queue, and their clock starts when their
// worker does.
//
// Where the worker code comes from:
// - single-file build: build.mjs puts a classic-script copy of script-worker.js
//   (bundled with indicators.js and scripts.js) in window.__OC_WORKER_SRC, and
//   it runs from a Blob URL;
// - server mode: the module worker /script-worker.js, which imports
//   indicators.js and scripts.js from the server.
// Without Worker support at all (Node, very old browsers) the run falls back to
// this thread and the result says { sandboxed: false }.

import { runScript, runSignalScript, normalizeScriptResult, checkSignals } from './scripts.js';

export const SANDBOX_TIMEOUT_MS = 1500;
const MAX_WORKERS = 4;

export function sandboxAvailable() {
  return (
    typeof Worker === 'function' &&
    typeof Blob === 'function' &&
    typeof URL === 'function' &&
    typeof URL.createObjectURL === 'function'
  );
}

let blobUrl = null;
let moduleWorkers = null;

// Older browsers ignore { type: 'module' } and would load the file as a
// classic script, which fails on its first import. Ask the options bag.
function moduleWorkersSupported() {
  if (moduleWorkers !== null) return moduleWorkers;
  moduleWorkers = false;
  try {
    const probe = {
      get type() {
        moduleWorkers = true;
        return 'module';
      },
    };
    // The options are read before the URL is parsed, and this URL does not
    // parse, so no worker is ever started by the probe.
    new Worker('http://[', probe).terminate();
  } catch {
    /* expected: the getter ran or it did not, and that is the answer */
  }
  return moduleWorkers;
}

/** Start a worker, or return null when no worker can be made here. */
function startWorker() {
  const inlined = typeof globalThis.__OC_WORKER_SRC === 'string' ? globalThis.__OC_WORKER_SRC : null;
  try {
    if (inlined) {
      if (!blobUrl) blobUrl = URL.createObjectURL(new Blob([inlined], { type: 'text/javascript' }));
      return new Worker(blobUrl, { name: 'opencandle-script' });
    }
    if (moduleWorkersSupported()) return new Worker('/script-worker.js', { type: 'module', name: 'opencandle-script' });
  } catch {
    /* a page policy or the browser refused: fall back below */
  }
  return null;
}

const timeoutText = (ms) => `the script ran longer than ${Number((ms / 1000).toFixed(2))} s and was stopped`;

function sameThread(kind, source, candles, options) {
  let result;
  try {
    result = kind === 'indicator' ? runScript(source, candles, options) : runSignalScript(source, candles);
  } catch (err) {
    result = { ok: false, error: `the script failed: ${String(err && err.message ? err.message : err).slice(0, 300)}` };
  }
  return { ...result, sandboxed: false };
}

// Re-check what came back from the worker the same way the worker checked it.
// The worker is trusted code, but a script could in principle reach the reply
// channel, and the page should never draw something it did not validate.
function accept(kind, raw, candles, options) {
  if (!raw || typeof raw !== 'object') return { ok: false, error: 'the sandbox sent back nothing usable' };
  if (raw.ok !== true) return { ok: false, error: typeof raw.error === 'string' ? raw.error.slice(0, 300) : 'the script failed' };
  if (kind === 'indicator') return normalizeScriptResult({ pane: raw.pane, lines: raw.lines }, candles.length, options);
  return checkSignals(raw.signals, candles.length, 'signals()');
}

let nextId = 1;
let running = 0;
const queue = [];

function pump() {
  while (running < MAX_WORKERS && queue.length) {
    const job = queue.shift();
    running += 1;
    job(() => {
      running -= 1;
      pump();
    });
  }
}

/**
 * Run a script away from the page.
 * @param {'indicator'|'signals'} kind  indicator: calc() like runScript; signals: signals() like runSignalScript
 * @returns {Promise<object>} what runScript / runSignalScript return, plus sandboxed: true|false
 */
export function runInSandbox(kind, source, candles, { timeoutMs = SANDBOX_TIMEOUT_MS, color, label } = {}) {
  const options = {};
  if (typeof color === 'string') options.color = color;
  if (typeof label === 'string') options.label = label;
  if (kind !== 'indicator' && kind !== 'signals') return Promise.resolve({ ok: false, error: `unknown script kind "${String(kind)}"`, sandboxed: false });
  if (!sandboxAvailable()) return Promise.resolve(sameThread(kind, source, candles, options));
  // Cheap checks first: no worker needed to say there is nothing to run.
  if (typeof source !== 'string' || !source.trim()) {
    return Promise.resolve({ ok: false, error: kind === 'signals' ? 'the strategy script is empty' : 'the script is empty', sandboxed: true });
  }
  if (!Array.isArray(candles) || (kind === 'indicator' && !candles.length)) {
    return Promise.resolve({ ok: false, error: 'no candles loaded', sandboxed: true });
  }

  return new Promise((resolve) => {
    queue.push((release) => {
      const worker = startWorker();
      if (!worker) {
        // Worker exists but cannot start here (e.g. a page policy): same thread.
        release();
        resolve(sameThread(kind, source, candles, options));
        return;
      }
      const id = nextId++;
      let done = false;
      const finish = (result) => {
        if (done) return;
        done = true;
        clearTimeout(timer);
        worker.terminate();
        release();
        resolve({ ...result, sandboxed: true });
      };
      const timer = setTimeout(() => finish({ ok: false, error: timeoutText(timeoutMs) }), timeoutMs);
      worker.onmessage = (event) => {
        const data = event.data;
        if (!data || data.id !== id) return finish({ ok: false, error: 'the sandbox sent back a reply to another request' });
        try {
          finish(accept(kind, data.result, candles, options));
        } catch {
          finish({ ok: false, error: 'the sandbox sent back nothing usable' });
        }
      };
      worker.onerror = (event) => {
        if (event && typeof event.preventDefault === 'function') event.preventDefault();
        const detail = event && typeof event.message === 'string' && event.message ? `: ${event.message.slice(0, 200)}` : '';
        finish({ ok: false, error: `the script sandbox stopped${detail}` });
      };
      worker.onmessageerror = () => finish({ ok: false, error: 'the sandbox reply could not be read' });
      try {
        worker.postMessage({ id, kind, source, candles, options });
      } catch {
        finish({ ok: false, error: 'the candles could not be sent to the sandbox' });
      }
    });
    pump();
  });
}
