// Public market-data providers. No API key, no account, no paid plan.
// Every provider is normalised to the same candle shape: { t, o, h, l, c, v }
// where t is the candle open time in milliseconds (UTC) and v is base-asset volume.

export const INTERVALS = ['1m', '5m', '15m', '30m', '1h', '4h', '1d', '1w'];

const REQUEST_TIMEOUT_MS = 9000;
const USER_AGENT = 'opencandle/0.1 (+https://github.com/Saferico/opencandle)';

// Longest first: USDT must win over USD, FDUSD over USD, and so on.
const QUOTES = ['FDUSD', 'USDT', 'USDC', 'BUSD', 'TUSD', 'USD', 'EUR', 'TRY', 'BTC', 'ETH', 'BNB'];

export function normalizeSymbol(input) {
  if (typeof input !== 'string') return null;
  const raw = input.trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
  if (!raw) return null;
  for (const quote of QUOTES) {
    if (raw.length > quote.length && raw.endsWith(quote)) {
      return { base: raw.slice(0, -quote.length), quote, pair: raw };
    }
  }
  // A bare base asset ("ETH") is read as a USDT pair, which is what most people mean.
  return { base: raw, quote: 'USDT', pair: raw + 'USDT' };
}

const num = (value) => {
  if (value == null || value === '') return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
};

function candle(t, o, h, l, c, v) {
  const out = { t: num(t), o: num(o), h: num(h), l: num(l), c: num(c), v: num(v) ?? 0 };
  if (out.t == null || out.o == null || out.h == null || out.l == null || out.c == null) return null;
  return out;
}

function sortAndTrim(candles, limit) {
  const seen = new Set();
  const out = [];
  for (const c of candles) {
    if (!c || seen.has(c.t)) continue;
    seen.add(c.t);
    out.push(c);
  }
  out.sort((a, b) => a.t - b.t);
  return limit && out.length > limit ? out.slice(-limit) : out;
}

// --- Binance ---------------------------------------------------------------
// data-api.binance.vision is Binance's public market-data host (no key, no
// account, not geo-blocked the way api.binance.com can be). api.binance.com is
// the fallback.

export function parseBinanceKlines(rows) {
  if (!Array.isArray(rows)) return [];
  return sortAndTrim(rows.map((r) => (Array.isArray(r) ? candle(r[0], r[1], r[2], r[3], r[4], r[5]) : null)));
}

const BINANCE_HOSTS = ['https://data-api.binance.vision', 'https://api.binance.com'];

const binance = {
  label: 'Binance',
  intervals: { '1m': '1m', '5m': '5m', '15m': '15m', '30m': '30m', '1h': '1h', '4h': '4h', '1d': '1d', '1w': '1w' },
  maxLimit: 1000,
  market: (sym) => sym.base + sym.quote,
  async fetch(sym, interval, limit) {
    const market = binance.market(sym);
    let lastError;
    for (const host of BINANCE_HOSTS) {
      const url = `${host}/api/v3/klines?symbol=${encodeURIComponent(market)}&interval=${interval}&limit=${limit}`;
      try {
        const res = await fetch(url, { headers: { 'user-agent': USER_AGENT }, signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS) });
        if (!res.ok) {
          lastError = new Error(`binance ${host} HTTP ${res.status}`);
          continue;
        }
        const candles = parseBinanceKlines(await res.json());
        if (candles.length) return candles;
        lastError = new Error('binance returned no candles');
      } catch (err) {
        lastError = err;
      }
    }
    throw lastError ?? new Error('binance unreachable');
  },
  async depth(sym, limit) {
    const market = binance.market(sym);
    let lastError;
    for (const host of BINANCE_HOSTS) {
      try {
        const res = await fetch(`${host}/api/v3/depth?symbol=${encodeURIComponent(market)}&limit=${limit}`, {
          headers: { 'user-agent': USER_AGENT },
          signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
        });
        if (!res.ok) {
          lastError = new Error(`binance depth HTTP ${res.status}`);
          continue;
        }
        return parseBook(await res.json());
      } catch (err) {
        lastError = err;
      }
    }
    throw lastError ?? new Error('binance depth unreachable');
  },
  streamUrl(sym, interval) {
    return `wss://data-stream.binance.vision/ws/${(sym.base + sym.quote).toLowerCase()}@kline_${interval}`;
  },
  parseStream(payload) {
    const k = payload && payload.k;
    if (!k) return null;
    return candle(k.t, k.o, k.h, k.l, k.c, k.v);
  },
};

// --- OKX -------------------------------------------------------------------

export function parseOkx(data) {
  if (!Array.isArray(data)) return [];
  // OKX returns newest first: [ts, o, h, l, c, vol, volCcy, volCcyQuote, confirm]
  return sortAndTrim(data.map((r) => (Array.isArray(r) ? candle(r[0], r[1], r[2], r[3], r[4], r[5]) : null)));
}

const okx = {
  label: 'OKX',
  async depth(sym, limit) {
    const url = `https://www.okx.com/api/v5/market/books?instId=${encodeURIComponent(okx.market(sym))}&sz=${limit}`;
    const res = await fetch(url, { headers: { 'user-agent': USER_AGENT }, signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS) });
    if (!res.ok) throw new Error(`okx depth HTTP ${res.status}`);
    const body = await res.json();
    if (body.code !== '0' || !body.data || !body.data[0]) throw new Error(`okx depth error ${body.code}`);
    return parseBook({ bids: body.data[0].bids, asks: body.data[0].asks });
  },
  intervals: { '1m': '1m', '5m': '5m', '15m': '15m', '30m': '30m', '1h': '1H', '4h': '4H', '1d': '1D', '1w': '1W' },
  maxLimit: 300,
  market: (sym) => `${sym.base}-${sym.quote}`,
  async fetch(sym, interval, limit) {
    const bar = okx.intervals[interval];
    const url = `https://www.okx.com/api/v5/market/candles?instId=${encodeURIComponent(okx.market(sym))}&bar=${bar}&limit=${limit}`;
    const res = await fetch(url, { headers: { 'user-agent': USER_AGENT }, signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS) });
    if (!res.ok) throw new Error(`okx HTTP ${res.status}`);
    const body = await res.json();
    if (body.code !== '0') throw new Error(`okx error ${body.code}: ${body.msg || 'unknown'}`);
    const candles = parseOkx(body.data);
    if (!candles.length) throw new Error('okx returned no candles');
    return candles;
  },
};

// --- Bybit (spot, v5 public market API) ----------------------------------
// https://bybit-exchange.github.io/docs/v5/market/kline
// list rows: [startTime(ms), open, high, low, close, volume(base), turnover(quote)],
// sorted newest first. retCode 0 means ok; a bad symbol comes back as HTTP 200
// with retCode 10001. No streamUrl: Bybit's socket needs a subscribe message, so
// the live view falls back to polling for this provider.

export function parseBybit(body) {
  const list = Array.isArray(body) ? body : body && body.result && body.result.list;
  if (!Array.isArray(list)) return [];
  return sortAndTrim(list.map((r) => (Array.isArray(r) ? candle(r[0], r[1], r[2], r[3], r[4], r[5]) : null)));
}

const BYBIT_HOST = 'https://api.bybit.com';
const BYBIT_QUOTES = new Set(['USDT', 'USDC', 'BTC', 'ETH', 'EUR']);

function bybitError(what, body) {
  const code = body && body.retCode;
  const msg = (body && body.retMsg) || 'unknown';
  // 10001 is Bybit's "params error", which is what an unlisted symbol returns.
  if (code === 10001 || /symbol/i.test(msg)) return new Error(`bybit ${what}: pair not supported (retCode ${code}: ${msg})`);
  return new Error(`bybit ${what} error ${code}: ${msg}`);
}

const bybit = {
  label: 'Bybit',
  intervals: { '1m': '1', '5m': '5', '15m': '15', '30m': '30', '1h': '60', '4h': '240', '1d': 'D', '1w': 'W' },
  maxLimit: 1000,
  market: (sym) => sym.base + sym.quote,
  supported(sym) {
    return BYBIT_QUOTES.has(sym.quote);
  },
  async fetch(sym, interval, limit) {
    const url = `${BYBIT_HOST}/v5/market/kline?category=spot&symbol=${encodeURIComponent(bybit.market(sym))}&interval=${bybit.intervals[interval]}&limit=${limit}`;
    const res = await fetch(url, { headers: { 'user-agent': USER_AGENT }, signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS) });
    if (!res.ok) throw new Error(`bybit HTTP ${res.status}`);
    const body = await res.json();
    if (!body || body.retCode !== 0) throw bybitError('kline', body);
    const candles = parseBybit(body);
    if (!candles.length) throw new Error('bybit returned no candles');
    return candles.slice(-limit);
  },
  async depth(sym, limit) {
    // Spot book takes 1..1000 levels; the caller asks for at most 50.
    const url = `${BYBIT_HOST}/v5/market/orderbook?category=spot&symbol=${encodeURIComponent(bybit.market(sym))}&limit=${limit}`;
    const res = await fetch(url, { headers: { 'user-agent': USER_AGENT }, signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS) });
    if (!res.ok) throw new Error(`bybit depth HTTP ${res.status}`);
    const body = await res.json();
    if (!body || body.retCode !== 0 || !body.result) throw bybitError('depth', body);
    return parseBook({ bids: body.result.b, asks: body.result.a });
  },
};

// --- Gate.io (spot, API v4) -----------------------------------------------
// https://www.gate.com/docs/apiv4/ (GET /spot/candlesticks)
// Rows are NOT in OHLC order:
// [t(sec), quote volume, close, high, low, open, base volume, window closed?]
// oldest first, at most 1000 points per request. An unknown pair is HTTP 400
// with label INVALID_CURRENCY_PAIR.

export function parseGateio(rows) {
  if (!Array.isArray(rows)) return [];
  return sortAndTrim(
    rows.map((r) => {
      if (!Array.isArray(r)) return null;
      const t = num(r[0]);
      if (t == null) return null;
      return candle(t * 1000, r[5], r[3], r[4], r[2], r[6]);
    }),
  );
}

const GATEIO_HOST = 'https://api.gateio.ws/api/v4';
const GATEIO_QUOTES = new Set(['USDT', 'USDC', 'BTC', 'ETH']);

async function gateioError(what, res) {
  let label = '';
  try {
    const body = await res.json();
    label = (body && (body.label || body.message)) || '';
  } catch {
    /* body was not JSON */
  }
  return new Error(`gateio ${what} HTTP ${res.status}${label ? ` ${label}` : ''}`);
}

const gateio = {
  label: 'Gate.io',
  intervals: { '1m': '1m', '5m': '5m', '15m': '15m', '30m': '30m', '1h': '1h', '4h': '4h', '1d': '1d', '1w': '7d' },
  maxLimit: 1000,
  market: (sym) => `${sym.base}_${sym.quote}`,
  supported(sym) {
    return GATEIO_QUOTES.has(sym.quote);
  },
  async fetch(sym, interval, limit) {
    const url = `${GATEIO_HOST}/spot/candlesticks?currency_pair=${encodeURIComponent(gateio.market(sym))}&interval=${gateio.intervals[interval]}&limit=${limit}`;
    const res = await fetch(url, {
      headers: { 'user-agent': USER_AGENT, accept: 'application/json' },
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
    if (!res.ok) throw await gateioError('candles', res);
    const candles = parseGateio(await res.json());
    if (!candles.length) throw new Error('gateio returned no candles');
    return candles.slice(-limit);
  },
  async depth(sym, limit) {
    const url = `${GATEIO_HOST}/spot/order_book?currency_pair=${encodeURIComponent(gateio.market(sym))}&limit=${limit}`;
    const res = await fetch(url, {
      headers: { 'user-agent': USER_AGENT, accept: 'application/json' },
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
    if (!res.ok) throw await gateioError('depth', res);
    const body = await res.json();
    return parseBook({ bids: body && body.bids, asks: body && body.asks });
  },
};

// --- Kraken ----------------------------------------------------------------

export function parseKraken(result) {
  if (!result || typeof result !== 'object') return [];
  const rows = Object.values(result).find((value) => Array.isArray(value) && Array.isArray(value[0]));
  if (!rows) return [];
  // [time(sec), open, high, low, close, vwap, volume, count]
  return sortAndTrim(rows.map((r) => (Array.isArray(r) ? candle(num(r[0]) * 1000, r[1], r[2], r[3], r[4], r[6]) : null)));
}

const KRAKEN_BASE = { BTC: 'XBT' };
const KRAKEN_QUOTES = new Set(['USD', 'USDT', 'EUR']);

const kraken = {
  label: 'Kraken',
  async depth(sym, limit) {
    const url = `https://api.kraken.com/0/public/Depth?pair=${encodeURIComponent(kraken.market(sym))}&count=${limit}`;
    const res = await fetch(url, { headers: { 'user-agent': USER_AGENT }, signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS) });
    if (!res.ok) throw new Error(`kraken depth HTTP ${res.status}`);
    const body = await res.json();
    if (Array.isArray(body.error) && body.error.length) throw new Error(`kraken depth error: ${body.error[0]}`);
    const book = Object.values(body.result || {}).find((v) => v && Array.isArray(v.bids));
    if (!book) throw new Error('kraken depth empty');
    return parseBook({ bids: book.bids, asks: book.asks });
  },
  intervals: { '1m': 1, '5m': 5, '15m': 15, '30m': 30, '1h': 60, '4h': 240, '1d': 1440, '1w': 10080 },
  maxLimit: 720,
  market: (sym) => (KRAKEN_BASE[sym.base] || sym.base) + sym.quote,
  supported(sym) {
    return KRAKEN_QUOTES.has(sym.quote);
  },
  async fetch(sym, interval, limit) {
    const pair = kraken.market(sym);
    const url = `https://api.kraken.com/0/public/OHLC?pair=${encodeURIComponent(pair)}&interval=${kraken.intervals[interval]}`;
    const res = await fetch(url, { headers: { 'user-agent': USER_AGENT }, signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS) });
    if (!res.ok) throw new Error(`kraken HTTP ${res.status}`);
    const body = await res.json();
    if (Array.isArray(body.error) && body.error.length) throw new Error(`kraken error: ${body.error[0]}`);
    const candles = parseKraken(body.result);
    if (!candles.length) throw new Error('kraken returned no candles');
    return candles.slice(-limit);
  },
};

// --- Coinbase --------------------------------------------------------------

export function parseCoinbase(candles) {
  if (!Array.isArray(candles)) return [];
  return sortAndTrim(
    candles.map((r) => (r ? candle(num(r.start) * 1000, r.open, r.high, r.low, r.close, r.volume) : null)),
  );
}

const coinbase = {
  label: 'Coinbase',
  intervals: {
    '1m': 'ONE_MINUTE',
    '5m': 'FIVE_MINUTE',
    '15m': 'FIFTEEN_MINUTE',
    '30m': 'THIRTY_MINUTE',
    '1h': 'ONE_HOUR',
    '1d': 'ONE_DAY',
  },
  maxLimit: 300,
  market: (sym) => `${sym.base}-${sym.quote}`,
  supported(sym) {
    return sym.quote === 'USD' || sym.quote === 'USDC' || sym.quote === 'USDT' || sym.quote === 'EUR';
  },
  async fetch(sym, interval, limit) {
    const granularity = coinbase.intervals[interval];
    if (!granularity) throw new Error('coinbase has no 4h candles');
    const url = `https://api.coinbase.com/api/v3/brokerage/market/products/${encodeURIComponent(coinbase.market(sym))}/candles?granularity=${granularity}&limit=${limit}`;
    const res = await fetch(url, { headers: { 'user-agent': USER_AGENT }, signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS) });
    if (!res.ok) throw new Error(`coinbase HTTP ${res.status}`);
    const body = await res.json();
    const candles = parseCoinbase(body.candles);
    if (!candles.length) throw new Error('coinbase returned no candles');
    return candles;
  },
};

/** Normalise a book payload: [[price, size], ...] for bids (desc) and asks (asc). */
export function parseBook(raw) {
  const clean = (rows, descending) => {
    const out = [];
    for (const row of Array.isArray(rows) ? rows : []) {
      if (!Array.isArray(row)) continue;
      const price = num(row[0]);
      const size = num(row[1]);
      if (price == null || size == null || price <= 0 || size <= 0) continue;
      out.push([price, size]);
    }
    out.sort((a, b) => (descending ? b[0] - a[0] : a[0] - b[0]));
    return out;
  };
  const bids = clean(raw && raw.bids, true);
  const asks = clean(raw && raw.asks, false);
  const bestBid = bids.length ? bids[0][0] : null;
  const bestAsk = asks.length ? asks[0][0] : null;
  return {
    bids,
    asks,
    bestBid,
    bestAsk,
    spread: bestBid != null && bestAsk != null ? bestAsk - bestBid : null,
    mid: bestBid != null && bestAsk != null ? (bestBid + bestAsk) / 2 : null,
  };
}

/** Normalise Binance aggregate trades into { t, price, qty, side }. */
export function parseAggTrades(rows) {
  if (!Array.isArray(rows)) return [];
  const out = [];
  for (const row of rows) {
    const t = num(row && row.T);
    const price = num(row && row.p);
    const qty = num(row && row.q);
    if (t == null || price == null || qty == null) continue;
    out.push({ id: num(row.a), t, price, qty, side: row.m ? 'sell' : 'buy' });
  }
  out.sort((a, b) => a.t - b.t);
  return out;
}

/**
 * Recent tick-by-tick trades, walking backwards from the newest aggregate trade.
 * Binance serves 1000 per request, so `pages` x 1000 trades is the ceiling.
 */
export async function getAggTrades({ symbol, pages = 6 } = {}) {
  const sym = normalizeSymbol(symbol);
  if (!sym) throw new Error('a symbol is required, for example BTCUSDT');
  const wanted = Math.min(Math.max(Number(pages) || 6, 1), 20);
  const market = sym.base + sym.quote;
  let fromId = null;
  const collected = [];
  let lastError;
  for (let page = 0; page < wanted; page++) {
    let rows = null;
    for (const host of BINANCE_HOSTS) {
      const qs = fromId == null ? `symbol=${encodeURIComponent(market)}&limit=1000` : `symbol=${encodeURIComponent(market)}&limit=1000&fromId=${fromId}`;
      try {
        const res = await fetch(`${host}/api/v3/aggTrades?${qs}`, {
          headers: { 'user-agent': USER_AGENT },
          signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
        });
        if (!res.ok) {
          lastError = new Error(`binance aggTrades HTTP ${res.status}`);
          continue;
        }
        rows = await res.json();
        break;
      } catch (err) {
        lastError = err;
      }
    }
    if (!Array.isArray(rows) || !rows.length) break;
    const ticks = parseAggTrades(rows);
    collected.push(...ticks);
    const firstId = num(rows[0].a);
    if (firstId == null || firstId <= 1000) break;
    fromId = firstId - 1000;
  }
  if (!collected.length) throw lastError ?? new Error('no trades returned');
  const seen = new Set();
  const ticks = collected.filter((t) => (seen.has(t.id) ? false : (seen.add(t.id), true))).sort((a, b) => a.t - b.t);
  return { provider: 'binance', label: binance.label, symbol: sym.pair, ticks };
}


// --- equities, FX and indices ---------------------------------------------
// Yahoo's public chart endpoint, no key. It is unofficial, so it may rate-limit;
// when it does the caller gets a plain error instead of an empty chart.

const YAHOO_HOSTS = ['https://query2.finance.yahoo.com', 'https://query1.finance.yahoo.com'];
const YAHOO_UA = 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120 Safari/537.36';

const YAHOO_RANGES = {
  '1m': { interval: '1m', range: '5d', ms: 60e3 },
  '5m': { interval: '5m', range: '1mo', ms: 300e3 },
  '15m': { interval: '15m', range: '1mo', ms: 900e3 },
  '30m': { interval: '30m', range: '1mo', ms: 1800e3 },
  '1h': { interval: '60m', range: '3mo', ms: 3600e3 },
  '4h': { interval: '60m', range: '2y', ms: 14400e3 },
  '1d': { interval: '1d', range: '5y', ms: 86400e3 },
  '1w': { interval: '1wk', range: '10y', ms: 604800e3 },
};

/**
 * True when a symbol should go to Yahoo rather than an exchange.
 * A ticker is treated as a stock, index or FX pair when it carries the shapes
 * those use (`=`, `^`, `.`, `-`) or is a short plain ticker such as AAPL. A long
 * plain string like NOTAREALCOIN is not a ticker, and must not be sent to
 * Yahoo, where it would come back as a rate-limit error.
 */
// Bare tickers people type for coins. "SOL" or "DOGE" fit the shape of a stock
// ticker, but in a crypto-first app they mean the coin, so they stay on the
// exchanges. A listed company that shares one of these can still be reached
// with its exchange suffix (for example SOL.TO style tickers).
const CRYPTO_BASES = new Set([
  'BTC', 'ETH', 'SOL', 'BNB', 'XRP', 'DOGE', 'ADA', 'AVAX', 'LINK', 'TON', 'DOT', 'MATIC', 'POL', 'LTC', 'TRX',
  'ATOM', 'NEAR', 'SHIB', 'PEPE', 'ARB', 'OP', 'SUI', 'APT', 'UNI', 'AAVE', 'INJ', 'TIA', 'SEI', 'WIF', 'BONK',
  'FLOKI', 'FIL', 'ETC', 'BCH', 'XLM', 'HBAR', 'ICP', 'RENDER', 'FET', 'GRT', 'IMX', 'LDO', 'CRV', 'ALGO',
  'VET', 'EGLD', 'JUP', 'PYTH', 'ENA', 'WLD', 'STX', 'RUNE', 'KAS', 'TAO', 'ONDO', 'TRUMP',
]);

export function isEquitySymbol(symbol) {
  const raw = String(symbol || '').toUpperCase().replace(/[^A-Z0-9=.^-]/g, '');
  if (!raw) return false;
  if (CRYPTO_BASES.has(raw)) return false;
  if (/(USDT|USDC|FDUSD|BUSD|TUSD|BTC|ETH|BNB|TRY|EUR|GBP|JPY)$/.test(raw)) return false;
  if (/[=.^-]/.test(raw)) return true;
  return /^[A-Z]{1,5}$/.test(raw);
}

export function parseYahooChart(payload, interval) {
  const result = payload && payload.chart && payload.chart.result && payload.chart.result[0];
  if (!result) return null;
  const stamps = result.timestamp || [];
  const quote = (result.indicators && result.indicators.quote && result.indicators.quote[0]) || {};
  const bars = [];
  for (let i = 0; i < stamps.length; i++) {
    const o = quote.open ? quote.open[i] : null;
    const h = quote.high ? quote.high[i] : null;
    const l = quote.low ? quote.low[i] : null;
    const c = quote.close ? quote.close[i] : null;
    if (o == null || h == null || l == null || c == null) continue;
    bars.push({ t: stamps[i] * 1000, o, h, l, c, v: (quote.volume && quote.volume[i]) || 0 });
  }
  if (!bars.length) return null;
  const meta = result.meta || {};
  const spec = YAHOO_RANGES[interval] || YAHOO_RANGES['1d'];
  const aggregated = spec.interval === '60m' && interval === '4h' ? aggregateBars(bars, 4) : bars;
  return {
    provider: 'yahoo',
    label: meta.fullExchangeName || meta.exchangeName || 'Yahoo Finance',
    symbol: meta.symbol || '',
    currency: meta.currency || null,
    candles: aggregated.slice(-800),
  };
}

function aggregateBars(bars, size) {
  const out = [];
  for (let i = 0; i < bars.length; i += size) {
    const slice = bars.slice(i, i + size);
    if (!slice.length) continue;
    out.push({
      t: slice[0].t,
      o: slice[0].o,
      h: Math.max(...slice.map((b) => b.h)),
      l: Math.min(...slice.map((b) => b.l)),
      c: slice[slice.length - 1].c,
      v: slice.reduce((sum, b) => sum + (b.v || 0), 0),
    });
  }
  return out;
}

export async function getEquityCandles({ symbol, interval = '1d' }) {
  const spec = YAHOO_RANGES[interval];
  if (!spec) throw new Error(`${interval} is not available for ${symbol}; try 1h, 4h, 1d or 1w`);
  const ticker = encodeURIComponent(String(symbol).toUpperCase());
  let lastError = null;
  for (const host of YAHOO_HOSTS) {
    try {
      const res = await fetch(`${host}/v8/finance/chart/${ticker}?range=${spec.range}&interval=${spec.interval}&includePrePost=false`, {
        headers: { 'user-agent': YAHOO_UA, accept: 'application/json' },
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      });
      if (res.status === 429) {
        lastError = new Error('Yahoo is rate-limiting right now; try again in a minute');
        continue;
      }
      if (res.status === 404) {
        lastError = new Error(`no such symbol: ${symbol}`);
        continue;
      }
      if (!res.ok) {
        lastError = new Error(`Yahoo HTTP ${res.status}`);
        continue;
      }
      const parsed = parseYahooChart(await res.json(), interval);
      if (!parsed || !parsed.candles.length) {
        lastError = new Error(`no price history for ${symbol}`);
        continue;
      }
      return parsed;
    } catch (err) {
      lastError = err;
    }
  }
  throw lastError || new Error(`could not load ${symbol}`);
}

/**
 * Last price and 24 hour change for a list of symbols, from the exchange ticker
 * (with a candle fallback when the ticker is unavailable).
 */
export async function getQuotes(symbols = []) {
  const raw = (symbols || []).map((s) => String(s || '').trim()).filter(Boolean).slice(0, 40);
  const equities = raw.filter((s) => isEquitySymbol(s));
  const list = [...new Set(raw.filter((s) => !isEquitySymbol(s)).map((s) => normalizeSymbol(s)).filter(Boolean).map((s) => s.base + s.quote))];
  // A watchlist can mix stocks and coins: quote both and merge, so AAPL is not
  // silently dropped because BTCUSDT is on the same list.
  if (equities.length && list.length) {
    const [crypto, stocks] = await Promise.all([getQuotes(list), getQuotes(equities)]);
    return { provider: crypto.provider, label: `${crypto.label} + ${stocks.label}`, quotes: [...crypto.quotes, ...stocks.quotes] };
  }
  if (equities.length && !list.length) {
    const quotes = [];
    for (const symbol of equities) {
      try {
        const { candles } = await getCandles({ symbol, interval: '1d', limit: 2 });
        const last = candles[candles.length - 1];
        const prev = candles.length > 1 ? candles[candles.length - 2] : null;
        if (last) quotes.push({ symbol, price: last.c, changePct: prev && prev.c ? ((last.c - prev.c) / prev.c) * 100 : null, volume: last.v || null });
      } catch {
        /* a symbol that will not answer is left out */
      }
    }
    return { provider: 'yahoo', label: 'Yahoo Finance', quotes };
  }
  if (!list.length) return { provider: 'binance', label: binance.label, quotes: [] };
  const encoded = encodeURIComponent(JSON.stringify(list));
  for (const host of BINANCE_HOSTS) {
    try {
      const res = await fetch(`${host}/api/v3/ticker/24hr?symbols=${encoded}`, {
        headers: { 'user-agent': USER_AGENT },
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      });
      if (!res.ok) continue;
      const rows = await res.json();
      if (!Array.isArray(rows)) continue;
      const quotes = rows.map((row) => ({
        symbol: row.symbol,
        price: num(row.lastPrice),
        changePct: num(row.priceChangePercent),
        volume: num(row.quoteVolume),
      }));
      if (quotes.length) return { provider: 'binance', label: binance.label, quotes };
    } catch {
      /* try the next host */
    }
  }
  // Fallback: derive the same numbers from the daily candles we already know how to read.
  // Non-crypto symbols come from Yahoo here, since the ticker above is Binance-only.
  const quotes = [];
  for (const symbol of list) {
    try {
      const { candles } = await getCandles({ symbol, interval: '1d', limit: 2 });
      if (!candles.length) continue;
      const last = candles[candles.length - 1];
      const prev = candles.length > 1 ? candles[candles.length - 2] : null;
      quotes.push({
        symbol,
        price: last.c,
        changePct: prev && prev.c ? ((last.c - prev.c) / prev.c) * 100 : null,
        volume: last.v || null,
      });
    } catch {
      /* skip a symbol that will not answer */
    }
  }
  return { provider: 'binance', label: binance.label, quotes };
}

export const PROVIDERS = { binance, okx, bybit, gateio, kraken, coinbase };
export const PROVIDER_ORDER = ['binance', 'okx', 'bybit', 'gateio', 'kraken', 'coinbase'];

function usable(name, sym, interval) {
  const provider = PROVIDERS[name];
  if (!provider) return false;
  if (!provider.intervals[interval]) return false;
  if (provider.supported && !provider.supported(sym)) return false;
  return true;
}

/**
 * Fetch candles, trying providers in order until one answers.
 * @returns {Promise<{provider:string,label:string,symbol:string,interval:string,candles:object[],tried:object[]}>}
 */
export async function getCandles({ symbol, interval = '1h', limit = 500, provider = 'auto' } = {}) {
  if (isEquitySymbol(symbol)) {
    const equity = await getEquityCandles({ symbol, interval });
    return { ...equity, interval, candles: equity.candles.slice(-Math.max(30, Number(limit) || 500)) };
  }
  const sym = normalizeSymbol(symbol);
  if (!sym) throw new Error('a symbol is required, for example BTCUSDT');
  if (!INTERVALS.includes(interval)) throw new Error(`unsupported interval "${interval}"`);
  const wanted = Math.min(Math.max(Math.floor(Number(limit)) || 500, 1), 1000);

  const candidates = provider && provider !== 'auto' ? [provider] : PROVIDER_ORDER;
  const tried = [];
  for (const name of candidates) {
    if (!usable(name, sym, interval)) {
      tried.push({ provider: name, ok: false, error: 'not supported for this symbol or interval' });
      continue;
    }
    const p = PROVIDERS[name];
    const lim = Math.min(wanted, p.maxLimit);
    try {
      const candles = await p.fetch(sym, interval, lim);
      return { provider: name, label: p.label, symbol: sym.pair, interval, candles, tried };
    } catch (err) {
      tried.push({ provider: name, ok: false, error: err.message });
    }
  }
  const detail = tried.map((t) => `${t.provider}: ${t.error}`).join('; ');
  // Distinguish "this pair does not exist" from "the network said no".
  const unknownPair = tried.every((t) => !t.ok && /exist|unknown asset|HTTP 4\d\d|not supported/i.test(String(t.error || '')));
  if (unknownPair) {
    throw new Error(`no pair found for ${sym.base} — check the ticker, or pick one from the search box`);
  }
  throw new Error(`no provider could serve ${sym.pair} ${interval} (${detail})`);
}

/** Order book depth, trying providers in order until one answers. */
export async function getDepth({ symbol, limit = 20, provider = 'auto' } = {}) {
  const sym = normalizeSymbol(symbol);
  if (!sym) throw new Error('a symbol is required, for example BTCUSDT');
  const wanted = Math.min(Math.max(Number(limit) || 20, 5), 50);
  const candidates = provider && provider !== 'auto' ? [provider] : PROVIDER_ORDER;
  const tried = [];
  for (const name of candidates) {
    const p = PROVIDERS[name];
    if (!p || typeof p.depth !== 'function') continue;
    if (p.supported && !p.supported(sym)) continue;
    try {
      const book = await p.depth(sym, wanted);
      if (!book.bids.length && !book.asks.length) throw new Error('empty book');
      return { provider: name, label: p.label, symbol: sym.pair, ...book, tried };
    } catch (err) {
      tried.push({ provider: name, ok: false, error: err.message });
    }
  }
  throw new Error(`no provider could serve the book for ${sym.pair} (${tried.map((t) => `${t.provider}: ${t.error}`).join('; ')})`);
}

/** The provider that actually answered, so the live stream can use the same one. */
export async function resolveProvider({ symbol, interval, provider = 'auto' }) {
  const sym = normalizeSymbol(symbol);
  if (!sym) throw new Error('a symbol is required');
  const candidates = provider && provider !== 'auto' ? [provider] : PROVIDER_ORDER;
  for (const name of candidates) {
    if (!usable(name, sym, interval)) continue;
    try {
      await PROVIDERS[name].fetch(sym, interval, 2);
      return name;
    } catch {
      /* try the next one */
    }
  }
  throw new Error('no provider reachable');
}

// --- symbol search ---------------------------------------------------------

const POPULAR = [
  'BTCUSDT', 'ETHUSDT', 'SOLUSDT', 'BNBUSDT', 'XRPUSDT', 'DOGEUSDT', 'ADAUSDT', 'AVAXUSDT',
  'LINKUSDT', 'TONUSDT', 'DOTUSDT', 'MATICUSDT', 'LTCUSDT', 'TRXUSDT', 'ATOMUSDT', 'NEARUSDT',
];

let symbolCache = { at: 0, list: null };

async function binanceSymbols() {
  if (symbolCache.list && Date.now() - symbolCache.at < 10 * 60 * 1000) return symbolCache.list;
  const res = await fetch(`${BINANCE_HOSTS[0]}/api/v3/exchangeInfo?permissions=SPOT`, {
    headers: { 'user-agent': USER_AGENT },
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
  });
  if (!res.ok) throw new Error(`binance exchangeInfo HTTP ${res.status}`);
  const body = await res.json();
  const list = (body.symbols || [])
    .filter((s) => s.status === 'TRADING' && QUOTES.includes(s.quoteAsset))
    .map((s) => ({ symbol: s.symbol, base: s.baseAsset, quote: s.quoteAsset }));
  symbolCache = { at: Date.now(), list };
  return list;
}

export async function searchSymbols(query = '', rawLimit = 12) {
  const limit = Math.min(Math.max(Math.floor(Number(rawLimit)) || 12, 1), 50);
  const q = String(query || '').trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
  let list;
  try {
    list = await binanceSymbols();
  } catch {
    list = POPULAR.map((s) => normalizeSymbol(s));
  }
  if (!q) return list.slice(0, limit);
  const scored = [];
  for (const s of list) {
    const symbol = s.symbol || s.pair;
    if (symbol === q) scored.push([0, s]);
    else if (symbol.startsWith(q)) scored.push([1, s]);
    else if (symbol.includes(q)) scored.push([2, s]);
    else if ((s.base || '').startsWith(q)) scored.push([3, s]);
  }
  scored.sort((a, b) => a[0] - b[0] || (a[1].symbol || '').length - (b[1].symbol || '').length);
  return scored.slice(0, limit).map(([, s]) => s);
}

// Stablecoins and leveraged tokens trade a lot but say nothing about the market.
const NOT_A_MARKET = /^(USDC|FDUSD|TUSD|BUSD|DAI|USDP|EUR|AEUR|PAXG|WBTC|WBETH)USDT$|(UP|DOWN|BULL|BEAR)USDT$/;

/**
 * The most traded USDT pairs right now, from Binance's public 24h ticker, for
 * the screener. Falls back to a fixed list of large pairs when the ticker is
 * unreachable, and says so in `fallback`.
 */
export async function topSymbols(limit = 30) {
  const wanted = Math.min(Math.max(Math.floor(Number(limit)) || 30, 1), 100);
  for (const host of BINANCE_HOSTS) {
    try {
      const res = await fetch(`${host}/api/v3/ticker/24hr`, {
        headers: { 'user-agent': USER_AGENT },
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      });
      if (!res.ok) continue;
      const rows = await res.json();
      if (!Array.isArray(rows)) continue;
      const list = rows
        .filter((row) => typeof row.symbol === 'string' && row.symbol.endsWith('USDT') && !NOT_A_MARKET.test(row.symbol))
        .map((row) => ({ symbol: row.symbol, quoteVolume: num(row.quoteVolume) || 0, changePct: num(row.priceChangePercent) }))
        .filter((row) => row.quoteVolume > 0)
        .sort((a, b) => b.quoteVolume - a.quoteVolume)
        .slice(0, wanted);
      if (list.length) return { provider: 'binance', fallback: false, symbols: list };
    } catch {
      /* try the next host */
    }
  }
  return { provider: 'builtin', fallback: true, symbols: POPULAR.slice(0, wanted).map((symbol) => ({ symbol, quoteVolume: null, changePct: null })) };
}

export const _internals = { sortAndTrim, candle, usable };
