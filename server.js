#!/usr/bin/env node
// OpenCandle: one process, no dependencies, no account, no API key.
// Serves the app and proxies public market data so the browser never needs CORS
// headers from an exchange, and so a geo-blocked exchange can fall through to
// the next public source.

import http from 'node:http';
import os from 'node:os';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { getSecurity } from './lib/security.js';
import { createAlertEngine } from './lib/alert-engine.js';
import { resolveToken, isAuthorized, handleLogin, rejectUnauthorized } from './lib/auth.js';
import {
  INTERVALS,
  PROVIDERS,
  PROVIDER_ORDER,
  getCandles,
  getAggTrades,
  getQuotes,
  getDepth,
  isEquitySymbol,
  normalizeSymbol,
  resolveProvider,
  searchSymbols,
  topSymbols,
} from './lib/providers.js';

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const PUBLIC_DIR = path.join(ROOT, 'public');
const VERSION = JSON.parse(await readFile(path.join(ROOT, 'package.json'), 'utf8')).version;
const PORT = Number(process.env.PORT || 8787);
const HOST = process.env.HOST || '127.0.0.1';

// Off on loopback unless OPENCANDLE_TOKEN is set; on (with a token made for
// this run when none is given) as soon as the server binds to another address.
let AUTH;
try {
  AUTH = resolveToken({ host: HOST, envToken: process.env.OPENCANDLE_TOKEN });
} catch (err) {
  console.error(err.message);
  process.exit(1);
}
const TOKEN = AUTH.token;
// Reachable without the token: the login page and what the browser fetches to draw it.
const PUBLIC_PATHS = new Set(['/auth', '/favicon.svg', '/manifest.webmanifest']);

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
  '.webmanifest': 'application/manifest+json',
};

// Sent with every response: no MIME sniffing, no framing by other sites, no referrer leak.
const SECURITY_HEADERS = {
  'x-content-type-options': 'nosniff',
  'x-frame-options': 'DENY',
  'referrer-policy': 'no-referrer',
};

// The server binds to loopback, but a page on another site can still point a
// hostname it controls at 127.0.0.1 (DNS rebinding). Answer only to Host
// headers that name this machine, unless the operator chose a public bind.
const LOOPBACK_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]', '::1']);
function hostAllowed(req) {
  if (HOST !== '127.0.0.1' && HOST !== 'localhost' && HOST !== '::1') return true;
  const host = String(req.headers.host || '').toLowerCase().replace(/:\d+$/, '');
  return LOOPBACK_HOSTS.has(host);
}

function json(res, status, body) {
  const payload = JSON.stringify(body);
  res.writeHead(status, {
    ...SECURITY_HEADERS,
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store',
    'content-length': Buffer.byteLength(payload),
  });
  res.end(payload);
}

// The script sandbox's worker gets its own policy: it may load this server's
// modules and run new Function, and nothing else (no fetch, no import() from
// elsewhere, no fonts). A second wall behind the worker's own lockdown.
const WORKER_CSP = "default-src 'none'; script-src 'self' 'unsafe-eval'";

async function serveStatic(res, pathname) {
  const rel = pathname === '/' ? 'index.html' : pathname.replace(/^\/+/, '');
  const filePath = path.join(PUBLIC_DIR, rel);
  if (!filePath.startsWith(PUBLIC_DIR + path.sep)) {
    res.writeHead(403).end('forbidden');
    return;
  }
  try {
    const body = await readFile(filePath);
    res.writeHead(200, {
      ...SECURITY_HEADERS,
      'content-type': MIME[path.extname(filePath)] || 'application/octet-stream',
      'cache-control': 'no-cache',
      'content-length': body.length,
      ...(rel === 'script-worker.js' ? { 'content-security-policy': WORKER_CSP } : {}),
    });
    res.end(body);
  } catch {
    res.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' }).end('not found');
  }
}

async function handleCandles(url, res) {
  const params = url.searchParams;
  try {
    const result = await getCandles({
      symbol: params.get('symbol') || 'BTCUSDT',
      interval: params.get('interval') || '1h',
      limit: Math.min(Math.max(Math.floor(Number(params.get('limit'))) || 600, 1), 1000),
      provider: params.get('provider') || 'auto',
    });
    json(res, 200, result);
  } catch (err) {
    json(res, 502, { error: err.message });
  }
}

// Live candle updates over Server-Sent Events. The server talks to the exchange
// (WebSocket when the provider has one, otherwise it polls the REST endpoint)
// and relays each update as one small event, so the browser stays a dumb client.
async function handleStream(req, res, url) {
  const symbol = url.searchParams.get('symbol') || 'BTCUSDT';
  const interval = url.searchParams.get('interval') || '1h';
  const requested = url.searchParams.get('provider') || 'auto';
  const sym = normalizeSymbol(symbol);

  res.writeHead(200, {
    'content-type': 'text/event-stream; charset=utf-8',
    'cache-control': 'no-store',
    connection: 'keep-alive',
    'x-accel-buffering': 'no',
  });

  let closed = false;
  let ws = null;
  let pollTimer = null;
  let heartbeat = null;

  const send = (event, data) => {
    if (closed) return;
    res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
  };
  const cleanup = () => {
    if (closed) return;
    closed = true;
    if (pollTimer) clearInterval(pollTimer);
    if (heartbeat) clearInterval(heartbeat);
    try {
      if (ws) ws.close();
    } catch {
      /* already gone */
    }
  };
  req.on('close', cleanup);
  res.on('close', cleanup);

  if (!sym) {
    send('error', { message: 'a symbol is required' });
    res.end();
    return;
  }

  // Stocks, FX and indices come from Yahoo, which has no socket: poll it gently.
  if (isEquitySymbol(symbol)) {
    send('ready', { provider: 'yahoo', label: 'Yahoo Finance', symbol: symbol.toUpperCase(), interval });
    send('status', { mode: 'polling' });
    const pollEquity = async () => {
      if (closed) return;
      try {
        const result = await getCandles({ symbol, interval, limit: 2 });
        const last = result.candles[result.candles.length - 1];
        if (last) send('candle', last);
      } catch {
        /* transient; the next tick retries */
      }
    };
    pollTimer = setInterval(pollEquity, 30000);
    heartbeat = setInterval(() => {
      if (!closed) res.write(': keep-alive\n\n');
    }, 20000);
    return;
  }

  let providerName;
  try {
    providerName = await resolveProvider({ symbol, interval, provider: requested });
  } catch (err) {
    send('error', { message: err.message });
    res.end();
    return;
  }

  const provider = PROVIDERS[providerName];
  let usingWs = false;

  send('ready', { provider: providerName, label: provider.label, symbol: sym.pair, interval });

  const poll = async () => {
    if (closed || usingWs) return;
    try {
      const result = await getCandles({ symbol, interval, limit: 2, provider: providerName });
      const last = result.candles[result.candles.length - 1];
      if (last) send('candle', last);
    } catch {
      /* transient; the next tick retries */
    }
  };

  if (typeof provider.streamUrl === 'function' && typeof WebSocket === 'function') {
    try {
      ws = new WebSocket(provider.streamUrl(sym, interval));
      ws.addEventListener('open', () => {
        usingWs = true;
        send('status', { mode: 'websocket' });
      });
      ws.addEventListener('message', (event) => {
        try {
          const parsed = provider.parseStream(JSON.parse(event.data));
          if (parsed) send('candle', parsed);
        } catch {
          /* ignore malformed frame */
        }
      });
      const dropToPolling = () => {
        if (!usingWs) return;
        usingWs = false;
        send('status', { mode: 'polling' });
      };
      ws.addEventListener('error', dropToPolling);
      ws.addEventListener('close', dropToPolling);
    } catch {
      usingWs = false;
    }
  }

  send('status', { mode: usingWs ? 'websocket' : 'polling' });
  pollTimer = setInterval(poll, 5000);
  poll();
  heartbeat = setInterval(() => {
    if (!closed) res.write(': keep-alive\n\n');
  }, 20000);
}

async function handleSymbols(url, res) {
  try {
    const list = await searchSymbols(url.searchParams.get('q') || '', url.searchParams.get('limit') || 12);
    json(res, 200, { symbols: list });
  } catch (err) {
    json(res, 502, { error: err.message });
  }
}

// Server alerts are checked here, every minute, with the tab closed or open.
const alertEngine = createAlertEngine({
  priceOf: async (symbol) => {
    const { candles } = await getCandles({ symbol, interval: '1m', limit: 2 });
    const last = candles[candles.length - 1];
    return last ? last.c : NaN;
  },
});
alertEngine.start();

/**
 * Writes must come from this app's own page. A page on another site can send a
 * simple POST to localhost, but it cannot add a custom header without a CORS
 * preflight, which this server never approves; the Origin check covers
 * browsers that send one.
 */
function writeAllowed(req) {
  if (req.headers['x-opencandle'] !== '1') return false;
  if (!String(req.headers['content-type'] || '').startsWith('application/json')) return false;
  const origin = req.headers.origin;
  if (!origin) return true;
  try {
    const host = new URL(origin).host;
    return host === String(req.headers.host || '');
  } catch {
    return false;
  }
}

function readBody(req, limit = 16 * 1024) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > limit) {
        reject(new Error('request body too large'));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      try {
        resolve(chunks.length ? JSON.parse(Buffer.concat(chunks).toString('utf8')) : {});
      } catch {
        reject(new Error('the body is not JSON'));
      }
    });
    req.on('error', reject);
  });
}

async function handleServerAlerts(req, res, url) {
  if (req.method === 'GET') return json(res, 200, { ...(await alertEngine.list()), ...alertEngine.status() });
  if (!writeAllowed(req)) return json(res, 403, { error: 'this request did not come from the OpenCandle page' });
  try {
    if (url.pathname === '/api/server-alerts' && req.method === 'POST') return json(res, 200, { alert: await alertEngine.add(await readBody(req)) });
    if (url.pathname === '/api/server-alerts' && req.method === 'DELETE') return json(res, 200, { removed: await alertEngine.remove(url.searchParams.get('id') || '') });
    if (url.pathname === '/api/notify/config' && req.method === 'POST') return json(res, 200, { channels: await alertEngine.configure(await readBody(req)) });
    if (url.pathname === '/api/notify/test' && req.method === 'POST') return json(res, 200, { results: await alertEngine.test() });
  } catch (err) {
    return json(res, 400, { error: err.message });
  }
  return json(res, 405, { error: 'method not allowed' });
}

const server = http.createServer(async (req, res) => {
  if (!hostAllowed(req)) {
    res.writeHead(421, { ...SECURITY_HEADERS, 'content-type': 'text/plain; charset=utf-8' }).end('unexpected host');
    return;
  }
  const url = new URL(req.url, 'http://localhost');
  try {
    if (url.pathname === '/auth') return handleLogin(req, res, TOKEN, url);
    if (!PUBLIC_PATHS.has(url.pathname) && !isAuthorized(req, TOKEN)) return rejectUnauthorized(req, res, url);
    if (url.pathname === '/api/server-alerts' || url.pathname.startsWith('/api/notify/')) return await handleServerAlerts(req, res, url);
    if (url.pathname === '/api/candles') return await handleCandles(url, res);
    if (url.pathname === '/api/stream') return await handleStream(req, res, url);
    if (url.pathname === '/api/symbols') return await handleSymbols(url, res);
    if (url.pathname === '/api/quotes') {
      try {
        const symbols = (url.searchParams.get('symbols') || '').split(',').map((s) => s.trim()).filter(Boolean);
        const result = await getQuotes(symbols);
        return json(res, 200, result);
      } catch (err) {
        return json(res, 502, { error: err.message });
      }
    }
    if (url.pathname === '/api/security') {
      try {
        const report = await getSecurity({
          symbol: url.searchParams.get('symbol') || 'BTCUSDT',
          referencePrice: Number(url.searchParams.get('price')) || null,
          force: url.searchParams.get('force') === '1',
        });
        return json(res, 200, report);
      } catch (err) {
        return json(res, 502, { error: err.message });
      }
    }
    if (url.pathname === '/api/ticks') {
      try {
        const result = await getAggTrades({
          symbol: url.searchParams.get('symbol') || 'BTCUSDT',
          pages: Number(url.searchParams.get('pages') || 6),
        });
        return json(res, 200, result);
      } catch (err) {
        return json(res, 502, { error: err.message });
      }
    }
    if (url.pathname === '/api/depth') {
      try {
        const book = await getDepth({
          symbol: url.searchParams.get('symbol') || 'BTCUSDT',
          limit: Number(url.searchParams.get('limit') || 20),
          provider: url.searchParams.get('provider') || 'auto',
        });
        return json(res, 200, { ...book, ts: Date.now() });
      } catch (err) {
        return json(res, 502, { error: err.message });
      }
    }
    if (url.pathname === '/api/top') {
      try {
        return json(res, 200, await topSymbols(url.searchParams.get('limit') || 30));
      } catch (err) {
        return json(res, 502, { error: err.message });
      }
    }
    if (url.pathname === '/api/meta') {
      return json(res, 200, {
        intervals: INTERVALS,
        providers: PROVIDER_ORDER.map((name) => ({ id: name, label: PROVIDERS[name].label })),
        defaultSymbol: 'BTCUSDT',
        defaultInterval: '1h',
        version: VERSION,
      });
    }
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      return json(res, 405, { error: 'method not allowed' });
    }
    return await serveStatic(res, url.pathname);
  } catch (err) {
    if (res.headersSent) res.end();
    else json(res, 500, { error: err.message });
  }
});

// Addresses to print in the login link: the bind address itself, or for a
// wildcard bind this machine's LAN addresses.
function loginHosts() {
  if (HOST !== '0.0.0.0' && HOST !== '::') return [HOST.includes(':') ? `[${HOST}]` : HOST];
  const found = [];
  for (const list of Object.values(os.networkInterfaces())) {
    for (const addr of list || []) {
      if (addr.internal) continue;
      if (addr.family === 'IPv4' || addr.family === 4) found.push(addr.address);
    }
  }
  return found.length ? found : ['localhost'];
}

server.listen(PORT, HOST, () => {
  const shown = HOST === '0.0.0.0' ? 'localhost' : HOST;
  console.log(`OpenCandle running at http://${shown}:${PORT}`);
  if (TOKEN && AUTH.generated) {
    console.log('Access token required. Open this link once on each device to sign in:');
    for (const where of loginHosts()) console.log(`  http://${where}:${PORT}/auth?token=${TOKEN}`);
    console.log('This token changes on every start. Set OPENCANDLE_TOKEN (16+ characters) to keep it stable.');
  } else if (TOKEN) {
    console.log(`Access token required (OPENCANDLE_TOKEN). Sign in at http://${shown}:${PORT}/auth`);
  }
  console.log('Paper trading only. No exchange keys, no real orders, ever.');
});
