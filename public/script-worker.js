// The worker that runs custom indicator and strategy scripts, away from the
// page. sandbox.js starts one per run and stops it when the run is done or too
// slow. Before any user code runs, the worker global loses everything that can
// reach the network, storage, other contexts or other workers.
//
// One source of truth for two worlds: in server mode this file is loaded as a
// module worker; build.mjs bundles it (with indicators.js and scripts.js) into
// a classic script for the single-file build. Imported in Node it only exports
// the two pure functions below, so they can be tested.

import { runScript, runSignalScript } from './scripts.js';

// Names removed from the global (and its prototype chain). Each is replaced by
// a getter that throws, so neither calling nor reading it gets anywhere.
export const BLOCKED_GLOBALS = [
  // network
  'fetch', 'fetchLater', 'XMLHttpRequest', 'XMLHttpRequestUpload', 'WebSocket', 'WebSocketStream', 'WebTransport',
  'EventSource', 'importScripts', 'FontFace', 'fonts', 'RTCPeerConnection', 'webkitRTCPeerConnection', 'RTCDataChannel',
  // storage
  'indexedDB', 'caches', 'cookieStore', 'webkitRequestFileSystem', 'webkitRequestFileSystemSync', 'requestFileSystemSync',
  // other contexts and workers
  'Worker', 'SharedWorker', 'BroadcastChannel', 'Notification',
  // the reply channel: only the handler below may answer the page
  'postMessage', 'close',
];

// Names removed from the global's navigator.
export const BLOCKED_NAVIGATOR = ['sendBeacon', 'storage', 'locks', 'serviceWorker', 'permissions'];

function block(target, name) {
  // Drop own copies all the way up the chain, so a descriptor on a prototype
  // cannot hand the original back.
  for (let o = target; o && o !== Object.prototype; o = Object.getPrototypeOf(o)) {
    if (Object.prototype.hasOwnProperty.call(o, name)) {
      try {
        delete o[name];
      } catch {
        /* non-configurable: shadowed below */
      }
    }
  }
  const fail = () => {
    throw new Error(`${name} is not available to scripts`);
  };
  try {
    Object.defineProperty(target, name, { get: fail, set: fail, configurable: false, enumerable: false });
    return true;
  } catch {
    // A non-configurable own property we could not delete: overwrite if we can.
    try {
      target[name] = fail;
      return target[name] === fail;
    } catch {
      return false;
    }
  }
}

/**
 * Strip network, storage and messaging access from a worker global. Returns
 * the names that were blocked. Pure apart from the global it is given, so a
 * plain object can stand in for it in tests.
 */
export function hardenGlobal(global) {
  const blocked = [];
  if (!global || (typeof global !== 'object' && typeof global !== 'function')) return blocked;
  let nav = null;
  try {
    nav = global.navigator && typeof global.navigator === 'object' ? global.navigator : null;
  } catch {
    nav = null;
  }
  if (nav) {
    for (const name of BLOCKED_NAVIGATOR) if (block(nav, name)) blocked.push(`navigator.${name}`);
  }
  for (const name of BLOCKED_GLOBALS) if (block(global, name)) blocked.push(name);
  return blocked;
}

const MAX_SOURCE = 200000;

/**
 * Answer one request from sandbox.js. msg = { id, kind: 'indicator' | 'signals',
 * source, candles, options: { color, label } }. Returns { id, result } where
 * result is exactly what runScript or runSignalScript return. Never throws.
 */
export function handleMessage(msg) {
  if (!msg || typeof msg !== 'object' || Array.isArray(msg)) return { id: null, result: { ok: false, error: 'the sandbox got a malformed request' } };
  const id = typeof msg.id === 'number' || typeof msg.id === 'string' ? msg.id : null;
  const reply = (result) => ({ id, result });
  const { kind, source, candles } = msg;
  if (kind !== 'indicator' && kind !== 'signals') return reply({ ok: false, error: `the sandbox does not run "${String(kind).slice(0, 40)}" scripts` });
  if (typeof source !== 'string') return reply({ ok: false, error: 'the script must be text' });
  if (source.length > MAX_SOURCE) return reply({ ok: false, error: `the script is longer than ${MAX_SOURCE} characters` });
  if (!Array.isArray(candles)) return reply({ ok: false, error: 'no candles loaded' });
  try {
    if (kind === 'indicator') {
      const options = msg.options && typeof msg.options === 'object' ? msg.options : {};
      const color = typeof options.color === 'string' ? options.color : undefined;
      const label = typeof options.label === 'string' ? options.label : undefined;
      return reply(runScript(source, candles, { color, label }));
    }
    return reply(runSignalScript(source, candles));
  } catch (err) {
    let text = 'unknown error';
    try {
      text = String(err && err.message ? err.message : err).slice(0, 300);
    } catch {
      /* keep the generic text */
    }
    return reply({ ok: false, error: `the script failed: ${text}` });
  }
}

// Only inside a real worker: wire the handler and lock the global down. Done at
// load, before any message (and so before any user code) arrives.
if (typeof WorkerGlobalScope !== 'undefined' && typeof self !== 'undefined' && self instanceof WorkerGlobalScope) {
  const post = self.postMessage.bind(self);
  hardenGlobal(self);
  self.onmessage = (event) => {
    const answer = handleMessage(event.data);
    try {
      post(answer);
    } catch (err) {
      post({ id: answer.id, result: { ok: false, error: 'the script returned something that cannot be sent back' } });
    }
  };
}
