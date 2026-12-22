import { test, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import {
  PROVIDERS,
  PROVIDER_ORDER,
  INTERVALS,
  normalizeSymbol,
  parseBybit,
  parseGateio,
  getCandles,
  getDepth,
} from '../lib/providers.js';

const realFetch = globalThis.fetch;
afterEach(() => {
  globalThis.fetch = realFetch;
});

const json = (body, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

// Shaped exactly like https://bybit-exchange.github.io/docs/v5/market/kline (newest first).
const BYBIT_KLINE = {
  retCode: 0,
  retMsg: 'OK',
  result: {
    symbol: 'BTCUSDT',
    category: 'spot',
    list: [
      ['1670608800000', '17071', '17073', '17027', '17055.5', '268611', '15.74462667'],
      ['1670605200000', '17071.5', '17071.5', '17061', '17071', '4177', '0.24469757'],
      ['1670601600000', '17086.5', '17088', '16978', '17071.5', '6356', '0.37288112'],
    ],
  },
  retExtInfo: {},
  time: 1672025956592,
};

// Gate.io v4 /spot/candlesticks:
// [t(sec), quote volume, close, high, low, open, base volume, closed]
const GATE_ROWS = [
  ['1539852480', '971519.677', '0.0021724', '0.0021922', '0.0021700', '0.0021737', '447.2', 'true'],
  ['1539852540', '12000.5', '0.0021800', '0.0021850', '0.0021710', '0.0021724', '5.5', 'false'],
];

test('provider order puts bybit and gateio between okx and kraken', () => {
  assert.deepEqual(PROVIDER_ORDER, ['binance', 'okx', 'bybit', 'gateio', 'kraken', 'coinbase']);
  for (const name of PROVIDER_ORDER) assert.ok(PROVIDERS[name], `${name} is registered`);
  assert.equal(PROVIDERS.bybit.label, 'Bybit');
  assert.equal(PROVIDERS.gateio.label, 'Gate.io');
});

test('bybit list arrives newest first and is flipped to oldest first', () => {
  const candles = parseBybit(BYBIT_KLINE);
  assert.equal(candles.length, 3);
  assert.deepEqual(candles.map((c) => c.t), [1670601600000, 1670605200000, 1670608800000]);
  assert.deepEqual(candles[2], { t: 1670608800000, o: 17071, h: 17073, l: 17027, c: 17055.5, v: 268611 });
  // the turnover column is quote volume and must not be used as volume
  assert.equal(candles[0].v, 6356);
});

test('bybit parser accepts a bare list and drops malformed rows', () => {
  const candles = parseBybit([
    ['1670605200000', '1', '2', '0.5', '1.5', '10', '15'],
    null,
    'nope',
    ['bad', '1', '2', '0.5', '1.5', '10'],
    ['1670601600000', '1', '', '0.5', '1.5', '10'],
    ['1670601600000', '1', '2', '0.5', '1.2', '7'],
    ['1670605200000', '9', '9', '9', '9', '9'], // duplicate start time
  ]);
  assert.deepEqual(candles.map((c) => c.t), [1670601600000, 1670605200000]);
  assert.equal(candles[1].c, 1.5);
  assert.deepEqual(parseBybit({ retCode: 0, result: {} }), []);
  assert.deepEqual(parseBybit(null), []);
});

test('gate.io columns are read as t, quote vol, close, high, low, open, base vol', () => {
  const candles = parseGateio(GATE_ROWS);
  assert.equal(candles.length, 2);
  assert.deepEqual(candles[0], { t: 1539852480000, o: 0.0021737, h: 0.0021922, l: 0.00217, c: 0.0021724, v: 447.2 });
  assert.equal(candles[1].o, 0.0021724);
  assert.equal(candles[1].c, 0.00218);
  assert.ok(candles.every((c) => c.h >= c.o && c.h >= c.c && c.l <= c.o && c.l <= c.c));
});

test('gate.io parser sorts, drops malformed rows, and tolerates a missing base volume', () => {
  const candles = parseGateio([
    ['1539852540', '1', '2', '3', '1', '2', '4'],
    ['x', '1', '2', '3', '1', '2', '4'],
    ['1539852600', '1', null, '3', '1', '2', '4'],
    {},
    ['1539852480', '971519.677', '0.0021724', '0.0021922', '0.0021724', '0.0021737'],
  ]);
  assert.deepEqual(candles.map((c) => c.t), [1539852480000, 1539852540000]);
  assert.equal(candles[0].v, 0);
  assert.deepEqual(parseGateio({ label: 'INVALID_CURRENCY_PAIR' }), []);
});

test('interval maps cover every app interval with the documented codes', () => {
  assert.deepEqual(PROVIDERS.bybit.intervals, {
    '1m': '1', '5m': '5', '15m': '15', '30m': '30', '1h': '60', '4h': '240', '1d': 'D', '1w': 'W',
  });
  assert.deepEqual(PROVIDERS.gateio.intervals, {
    '1m': '1m', '5m': '5m', '15m': '15m', '30m': '30m', '1h': '1h', '4h': '4h', '1d': '1d', '1w': '7d',
  });
  for (const i of INTERVALS) {
    assert.ok(PROVIDERS.bybit.intervals[i], `bybit ${i}`);
    assert.ok(PROVIDERS.gateio.intervals[i], `gateio ${i}`);
  }
  assert.equal(PROVIDERS.bybit.maxLimit, 1000);
  assert.equal(PROVIDERS.gateio.maxLimit, 1000);
});

test('market symbols and supported quotes', () => {
  const btc = normalizeSymbol('btc/usdt');
  assert.equal(PROVIDERS.bybit.market(btc), 'BTCUSDT');
  assert.equal(PROVIDERS.gateio.market(btc), 'BTC_USDT');
  assert.equal(PROVIDERS.gateio.market(normalizeSymbol('ETHBTC')), 'ETH_BTC');
  assert.ok(PROVIDERS.bybit.supported(normalizeSymbol('SOLUSDC')));
  assert.ok(PROVIDERS.bybit.supported(normalizeSymbol('BTCEUR')));
  assert.ok(!PROVIDERS.bybit.supported(normalizeSymbol('BTCTRY')));
  assert.ok(PROVIDERS.gateio.supported(normalizeSymbol('ETHBTC')));
  assert.ok(!PROVIDERS.gateio.supported(normalizeSymbol('BTCUSD')));
});

test('neither new provider claims a websocket it cannot drive', () => {
  assert.equal(PROVIDERS.bybit.streamUrl, undefined);
  assert.equal(PROVIDERS.gateio.streamUrl, undefined);
});

test('bybit fetch builds the documented URL and returns oldest-first candles', async () => {
  const seen = [];
  globalThis.fetch = async (url) => {
    seen.push(String(url));
    return json(BYBIT_KLINE);
  };
  const candles = await PROVIDERS.bybit.fetch(normalizeSymbol('BTCUSDT'), '1h', 2);
  assert.equal(seen[0], 'https://api.bybit.com/v5/market/kline?category=spot&symbol=BTCUSDT&interval=60&limit=2');
  assert.deepEqual(candles.map((c) => c.t), [1670605200000, 1670608800000]);
});

test('gate.io fetch builds the documented URL', async () => {
  const seen = [];
  globalThis.fetch = async (url) => {
    seen.push(String(url));
    return json(GATE_ROWS);
  };
  const candles = await PROVIDERS.gateio.fetch(normalizeSymbol('BTCUSDT'), '1w', 500);
  assert.equal(seen[0], 'https://api.gateio.ws/api/v4/spot/candlesticks?currency_pair=BTC_USDT&interval=7d&limit=500');
  assert.equal(candles.length, 2);
});

test('bybit depth parses result.b and result.a', async () => {
  globalThis.fetch = async (url) => {
    assert.match(String(url), /\/v5\/market\/orderbook\?category=spot&symbol=BTCUSDT&limit=20$/);
    return json({
      retCode: 0,
      retMsg: 'OK',
      result: {
        s: 'BTCUSDT',
        a: [['65560', '1'], ['65557.7', '16.606555']],
        b: [['65480', '2'], ['65485.47', '47.081829'], ['0', '1']],
        ts: 1716863719031,
        u: 230704,
      },
    });
  };
  const book = await PROVIDERS.bybit.depth(normalizeSymbol('BTCUSDT'), 20);
  assert.deepEqual(book.bids, [[65485.47, 47.081829], [65480, 2]]);
  assert.deepEqual(book.asks, [[65557.7, 16.606555], [65560, 1]]);
  assert.equal(book.bestBid, 65485.47);
  assert.equal(book.bestAsk, 65557.7);
  assert.ok(Math.abs(book.spread - 72.23) < 1e-6);
});

test('gate.io depth parses bids and asks', async () => {
  globalThis.fetch = async (url) => {
    assert.match(String(url), /\/spot\/order_book\?currency_pair=BTC_USDT&limit=10$/);
    return json({
      id: 123456,
      current: 1623898993123,
      update: 1623898993121,
      asks: [['1.52', '1.151'], ['1.53', '1.218']],
      bids: [['1.17', '201.863'], ['1.16', '725.464']],
    });
  };
  const book = await PROVIDERS.gateio.depth(normalizeSymbol('BTCUSDT'), 10);
  assert.equal(book.bestBid, 1.17);
  assert.equal(book.bestAsk, 1.52);
  assert.equal(book.bids.length, 2);
  assert.equal(book.asks.length, 2);
});

test('getDepth falls through to bybit when binance and okx fail', async () => {
  globalThis.fetch = async (url) => {
    const u = String(url);
    if (u.includes('bybit')) return json({ retCode: 0, result: { b: [['100', '1']], a: [['101', '1']] } });
    return json({}, 503);
  };
  const book = await getDepth({ symbol: 'BTCUSDT', limit: 10 });
  assert.equal(book.provider, 'bybit');
  assert.equal(book.mid, 100.5);
});

test('getCandles falls back to bybit when binance and okx fail', async () => {
  const hosts = [];
  globalThis.fetch = async (url) => {
    const u = new URL(String(url));
    hosts.push(u.host);
    if (u.host === 'api.bybit.com') return json(BYBIT_KLINE);
    if (u.host === 'www.okx.com') return json({ code: '50011', msg: 'busy' }, 429);
    throw new TypeError('fetch failed');
  };
  const out = await getCandles({ symbol: 'BTCUSDT', interval: '1h', limit: 100 });
  assert.equal(out.provider, 'bybit');
  assert.equal(out.label, 'Bybit');
  assert.equal(out.candles.length, 3);
  assert.deepEqual(out.tried.map((t) => t.provider), ['binance', 'okx']);
  assert.ok(!hosts.includes('api.gateio.ws'), 'stops at the first provider that answers');
});

test('getCandles reaches gate.io when bybit says the pair is not listed', async () => {
  globalThis.fetch = async (url) => {
    const u = new URL(String(url));
    if (u.host === 'api.bybit.com') return json({ retCode: 10001, retMsg: 'Not supported symbols', result: {} });
    if (u.host === 'api.gateio.ws') return json(GATE_ROWS);
    return json({ code: -1121, msg: 'Invalid symbol.' }, 400);
  };
  const out = await getCandles({ symbol: 'ABCUSDT', interval: '1h', limit: 50 });
  assert.equal(out.provider, 'gateio');
  const bybitTry = out.tried.find((t) => t.provider === 'bybit');
  assert.match(bybitTry.error, /not supported/);
});

test('every provider saying the pair is unknown gives the "no pair found" error', async () => {
  globalThis.fetch = async (url) => {
    const u = new URL(String(url));
    if (u.host === 'api.bybit.com') return json({ retCode: 10001, retMsg: 'params error', result: {} });
    if (u.host === 'api.gateio.ws') return json({ label: 'INVALID_CURRENCY_PAIR', message: 'Invalid currency pair' }, 400);
    if (u.host === 'www.okx.com') return json({ code: '51001', msg: "Instrument ID doesn't exist" });
    if (u.host === 'api.kraken.com') return json({ error: ['EQuery:Unknown asset pair'] });
    return json({ code: -1121, msg: 'Invalid symbol.' }, 400);
  };
  await assert.rejects(
    getCandles({ symbol: 'NOTAREALCOINUSDT', interval: '1h', limit: 50 }),
    /no pair found for NOTAREALCOIN/,
  );
});

test('a network outage on every provider is not reported as an unknown pair', async () => {
  globalThis.fetch = async () => {
    throw new TypeError('fetch failed');
  };
  await assert.rejects(getCandles({ symbol: 'BTCUSDT', interval: '1h', limit: 50 }), /no provider could serve BTCUSDT/);
});
