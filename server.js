#!/usr/bin/env node
// OpenCandle: one process, no dependencies, no account, no API key.
// Serves the app and proxies public market data so the browser never needs CORS
// headers from an exchange, and so a geo-blocked exchange can fall through to
// the next public source.

import http from 'node:http';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { getSecurity } from './lib/security.js';
import {
  INTERVALS,
  PROVIDERS,
  PROVIDER_ORDER,
  getCandles,
  getAggTrades,
  getQuotes,
  getDepth,
  normalizeSymbol,
  resolveProvider,
  searchSymbols,
} from './lib/providers.js';

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const PUBLIC_DIR = path.join(ROOT, 'public');
const PORT = Number(process.env.PORT || 8787);
const HOST = process.env.HOST || '127.0.0.1';

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
};

function json(res, status, body) {
  const payload = JSON.stringify(body);
  res.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store',
    'content-length': Buffer.byteLength(payload),
  });
  res.end(payload);
}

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
      'content-type': MIME[path.extname(filePath)] || 'application/octet-stream',
      'cache-control': 'no-cache',
      'content-length': body.length,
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
      limit: Math.min(Number(params.get('limit') || 600), 1000),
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
    const list = await searchSymbols(url.searchParams.get('q') || '', Number(url.searchParams.get('limit') || 12));
    json(res, 200, { symbols: list });
  } catch (err) {
    json(res, 502, { error: err.message });
  }
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
  try {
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
    if (url.pathname === '/api/meta') {
      return json(res, 200, {
        intervals: INTERVALS,
        providers: PROVIDER_ORDER.map((name) => ({ id: name, label: PROVIDERS[name].label })),
        defaultSymbol: 'BTCUSDT',
        defaultInterval: '1h',
        version: '0.1.0',
      });
    }
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      return json(res, 405, { error: 'method not allowed' });
    }
    return await serveStatic(res, url.pathname);
  } catch (err) {
    json(res, 500, { error: err.message });
  }
});

server.listen(PORT, HOST, () => {
  const shown = HOST === '0.0.0.0' ? 'localhost' : HOST;
  console.log(`OpenCandle running at http://${shown}:${PORT}`);
  console.log('Paper trading only. No exchange keys, no real orders, ever.');
});
