// One data interface, two backends.
//  - "server": the Node process proxies the public exchanges (default when the
//    page is served over http).
//  - "direct": the page talks to the public exchanges itself, which is what the
//    single-file build uses when you open it from disk. No server, no key.
//
// Both return the same shapes, so the rest of the app never knows which is live.

const isDirect = () => typeof location !== 'undefined' && (location.protocol === 'file:' || window.OPEN_CANDLE_DIRECT === true);

async function getJSON(url, timeoutMs = 20000) {
  const res = await fetch(url, { signal: AbortSignal.timeout(timeoutMs) });
  const text = await res.text();
  let body = null;
  try {
    body = text ? JSON.parse(text) : null;
  } catch {
    /* not JSON: an HTML error page from a proxy, or a truncated body */
  }
  if (!res.ok) throw new Error((body && body.error) || `HTTP ${res.status}`);
  if (body == null) throw new Error('the server answered with something that is not JSON');
  return body;
}

// --- server backend --------------------------------------------------------

const serverBackend = {
  name: 'server',
  candles: (params) => {
    const qs = new URLSearchParams({ symbol: params.symbol, interval: params.interval, limit: String(params.limit || 800) });
    return getJSON(`/api/candles?${qs}`);
  },
  depth: (params) => getJSON(`/api/depth?${new URLSearchParams({ symbol: params.symbol, limit: String(params.limit || 20) })}`),
  ticks: (params) => getJSON(`/api/ticks?${new URLSearchParams({ symbol: params.symbol, pages: String(params.pages || 8) })}`),
  symbols: (query) => getJSON(`/api/symbols?q=${encodeURIComponent(query || '')}`),
  quotes: (symbols) => getJSON(`/api/quotes?symbols=${encodeURIComponent(symbols.join(','))}`),
  top: (limit = 30) => getJSON(`/api/top?limit=${encodeURIComponent(String(limit))}`),
  security: (params) =>
    getJSON(
      `/api/security?${new URLSearchParams({
        symbol: params.symbol,
        ...(params.price ? { price: String(params.price) } : {}),
        ...(params.force ? { force: '1' } : {}),
      })}`,
      // The optional local engine may take up to 120 s on a large contract.
      135000,
    ),
  stream({ symbol, interval }, handlers) {
    const url = `/api/stream?${new URLSearchParams({ symbol, interval })}`;
    const source = new EventSource(url);
    source.addEventListener('ready', (event) => handlers.onReady && handlers.onReady(JSON.parse(event.data)));
    source.addEventListener('status', (event) => handlers.onStatus && handlers.onStatus(JSON.parse(event.data).mode));
    source.addEventListener('candle', (event) => handlers.onCandle(JSON.parse(event.data)));
    source.addEventListener('error', (event) => {
      // An 'error' event with data is the server saying no (no provider, bad
      // symbol). Close it, or EventSource reconnects and asks again every 3 s.
      if (event && event.data) source.close();
      handlers.onStatus && handlers.onStatus('error');
    });
    return { close: () => source.close() };
  },
};

// --- direct backend --------------------------------------------------------

let providersPromise = null;
function providers() {
  if (!providersPromise) providersPromise = import('../lib/providers.js');
  return providersPromise;
}

const directBackend = {
  name: 'direct',
  async candles(params) {
    const p = await providers();
    if (p.isEquitySymbol && p.isEquitySymbol(params.symbol)) {
      throw new Error('stocks, indices and FX need the Node server; this single-file build is crypto-only');
    }
    return p.getCandles({ symbol: params.symbol, interval: params.interval, limit: params.limit || 800 });
  },
  async depth(params) {
    const p = await providers();
    return p.getDepth({ symbol: params.symbol, limit: params.limit || 20 });
  },
  async ticks(params) {
    const p = await providers();
    return p.getAggTrades({ symbol: params.symbol, pages: params.pages || 8 });
  },
  async symbols(query) {
    const p = await providers();
    const symbols = await p.searchSymbols(query, 12);
    return { symbols };
  },
  async quotes(symbols) {
    const p = await providers();
    return p.getQuotes(symbols);
  },
  async top(limit = 30) {
    const p = await providers();
    return p.topSymbols(limit);
  },
  async security(params) {
    // Same checks as the server route, run in the page. If a source refuses a
    // cross-origin read, that check comes back "unknown" rather than guessed.
    const s = await import('../lib/security.js');
    const report = await s.getSecurity({ symbol: params.symbol, referencePrice: params.price || null, force: Boolean(params.force) });
    // The local engine is a Node process; a page opened from disk cannot start it.
    report.localEngine = {
      status: 'unavailable',
      error: 'the local engine needs the Node server (npx saferico-audit-mcp); this single-file build runs without one',
      findings: [],
      counts: {},
    };
    return report;
  },
  stream({ symbol, interval }, handlers) {
    // Returns a handle straight away; the socket and the poller attach when the
    // module import resolves, so callers can always call close().
    let closed = false;
    let socket = null;
    let pollTimer = null;
    const handle = {
      close() {
        closed = true;
        if (pollTimer) clearInterval(pollTimer);
        try {
          if (socket) socket.close();
        } catch {
          /* already gone */
        }
      },
    };
    (async () => {
      const p = await providers();
      if (closed) return;
      const sym = p.normalizeSymbol(symbol);
      const poll = async () => {
        if (closed) return;
        try {
          const result = await p.getCandles({ symbol, interval, limit: 2 });
          const last = result.candles[result.candles.length - 1];
          if (last) handlers.onCandle(last);
        } catch {
          /* transient */
        }
      };
      if (sym) {
        handlers.onReady && handlers.onReady({ provider: 'binance', label: 'Binance', symbol: sym.pair, interval });
        try {
          socket = new WebSocket(`wss://data-stream.binance.vision/ws/${(sym.base + sym.quote).toLowerCase()}@kline_${interval}`);
          socket.addEventListener('open', () => handlers.onStatus && handlers.onStatus('websocket'));
          socket.addEventListener('message', (event) => {
            try {
              const parsed = JSON.parse(event.data);
              const k = parsed && parsed.k;
              if (k) handlers.onCandle({ t: Number(k.t), o: Number(k.o), h: Number(k.h), l: Number(k.l), c: Number(k.c), v: Number(k.v) });
            } catch {
              /* ignore malformed frame */
            }
          });
          const fallback = () => handlers.onStatus && handlers.onStatus('polling');
          socket.addEventListener('error', fallback);
          socket.addEventListener('close', fallback);
        } catch {
          handlers.onStatus && handlers.onStatus('polling');
        }
      }
      pollTimer = setInterval(poll, 6000);
    })();
    return handle;
  },
};

export const data = isDirect() ? directBackend : serverBackend;
export const dataMode = data.name;
