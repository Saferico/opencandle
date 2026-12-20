import test from 'node:test';
import assert from 'node:assert/strict';
import {
  normalizeSymbol,
  parseBinanceKlines,
  parseOkx,
  parseKraken,
  parseCoinbase,
  getCandles,
  INTERVALS,
} from '../lib/providers.js';

test('symbols are normalised from the ways people actually type them', () => {
  assert.deepEqual(normalizeSymbol('btc/usdt'), { base: 'BTC', quote: 'USDT', pair: 'BTCUSDT' });
  assert.deepEqual(normalizeSymbol(' ETH-USD '), { base: 'ETH', quote: 'USD', pair: 'ETHUSD' });
  assert.deepEqual(normalizeSymbol('sol'), { base: 'SOL', quote: 'USDT', pair: 'SOLUSDT' });
  assert.deepEqual(normalizeSymbol('ethbtc'), { base: 'ETH', quote: 'BTC', pair: 'ETHBTC' });
  assert.equal(normalizeSymbol('   '), null);
  assert.equal(normalizeSymbol(null), null);
});

test('binance klines parse to numbers, sorted and deduped', () => {
  const rows = [
    [2000, '1.5', '2.0', '1.0', '1.8', '10'],
    [1000, '1.0', '1.6', '0.9', '1.5', '8'],
    [2000, '1.5', '2.0', '1.0', '1.8', '10'],
  ];
  const candles = parseBinanceKlines(rows);
  assert.equal(candles.length, 2);
  assert.deepEqual(candles[0], { t: 1000, o: 1, h: 1.6, l: 0.9, c: 1.5, v: 8 });
  assert.deepEqual(parseBinanceKlines(null), []);
});

test('okx candles arrive newest first and are flipped to oldest first', () => {
  const data = [
    ['2000', '2', '3', '1', '2.5', '4'],
    ['1000', '1', '2', '0.5', '1.5', '3'],
  ];
  const candles = parseOkx(data);
  assert.deepEqual(candles.map((c) => c.t), [1000, 2000]);
  assert.equal(candles[1].c, 2.5);
});

test('kraken seconds become milliseconds and volume is taken from the volume column', () => {
  const result = {
    XXBTZUSD: [
      [1000, '1', '2', '0.5', '1.5', '1.4', '30', 12],
      [1060, '1.5', '2.5', '1.4', '2.4', '2.0', '40', 15],
    ],
    last: 1060,
  };
  const candles = parseKraken(result);
  assert.equal(candles.length, 2);
  assert.equal(candles[0].t, 1000 * 1000);
  assert.equal(candles[0].v, 30);
  assert.equal(candles[1].c, 2.4);
});

test('coinbase candles parse and sort', () => {
  const candles = parseCoinbase([
    { start: '2000', open: '2', high: '3', low: '1', close: '2.5', volume: '4' },
    { start: '1000', open: '1', high: '2', low: '0.5', close: '1.5', volume: '3' },
  ]);
  assert.deepEqual(candles.map((c) => c.t), [2000000, 1000000].sort((a, b) => a - b));
  assert.equal(candles[0].c, 1.5);
});

test('bad input never produces a fake candle', () => {
  assert.deepEqual(parseBinanceKlines([[1, 'x', '2', '3', '4', '5']]), []);
  assert.deepEqual(parseOkx([['1', null, '2', '3', '4', '5']]), []);
  assert.deepEqual(parseCoinbase([{ start: '1000' }]), []);
});

test('intervals are the ones the app advertises', () => {
  assert.deepEqual(INTERVALS, ['1m', '5m', '15m', '30m', '1h', '4h', '1d', '1w']);
});

test('an unsupported interval or empty symbol fails loudly', async () => {
  await assert.rejects(() => getCandles({ symbol: 'BTCUSDT', interval: '3s' }), /unsupported interval/);
  await assert.rejects(() => getCandles({ symbol: '', interval: '1h' }), /symbol is required/);
});

test('a book is normalised: bids descending, asks ascending, spread and mid computed', async () => {
  const { parseBook } = await import('../lib/providers.js');
  const book = parseBook({
    bids: [['100', '1'], ['101', '2'], ['99.5', '0.5'], ['bad', '1'], ['98', '0']],
    asks: [['103', '1.5'], ['102', '1'], ['104', '2']],
  });
  assert.deepEqual(book.bids.map((b) => b[0]), [101, 100, 99.5]);
  assert.deepEqual(book.asks.map((a) => a[0]), [102, 103, 104]);
  assert.equal(book.bestBid, 101);
  assert.equal(book.bestAsk, 102);
  assert.equal(book.spread, 1);
  assert.equal(book.mid, 101.5);
  assert.equal(book.bids.length, 3); // the row with a zero size is dropped
});

test('an empty book is not treated as data', async () => {
  const { getDepth } = await import('../lib/providers.js');
  await assert.rejects(() => getDepth({ symbol: '' }), /symbol is required/);
});

test('aggregate trades parse into ticks with a side', async () => {
  const { parseAggTrades } = await import('../lib/providers.js');
  const ticks = parseAggTrades([
    { a: 1, T: 2000, p: '100.5', q: '0.2', m: false },
    { a: 2, T: 1000, p: '100.1', q: '0.1', m: true },
    { a: 3, T: 3000, p: 'bad', q: '0.1', m: true },
  ]);
  assert.equal(ticks.length, 2);
  assert.deepEqual(ticks[0], { id: 2, t: 1000, price: 100.1, qty: 0.1, side: 'sell' });
  assert.equal(ticks[1].side, 'buy');
});

test('Yahoo chart payloads parse into candles, and 4h aggregates from 60m', async () => {
  const { parseYahooChart, isEquitySymbol } = await import('../lib/providers.js');
  const base = 1700000000;
  const payload = {
    chart: {
      result: [
        {
          meta: { symbol: 'AAPL', fullExchangeName: 'NasdaqGS', currency: 'USD' },
          timestamp: [base, base + 3600, base + 7200, base + 10800, base + 14400],
          indicators: {
            quote: [
              {
                open: [100, 101, 102, null, 104],
                high: [101, 102, 103, 104, 105],
                low: [99, 100, 101, 102, 103],
                close: [100.5, 101.5, 102.5, 103.5, 104.5],
                volume: [10, 20, 30, 40, 50],
              },
            ],
          },
        },
      ],
    },
  };
  const daily = parseYahooChart(payload, '1d');
  assert.equal(daily.label, 'NasdaqGS');
  assert.equal(daily.candles.length, 4, 'the bar with a null open is dropped');
  assert.deepEqual(daily.candles[0], { t: base * 1000, o: 100, h: 101, l: 99, c: 100.5, v: 10 });

  const fourHour = parseYahooChart(payload, '4h');
  assert.equal(fourHour.candles.length, 1);
  assert.equal(fourHour.candles[0].o, 100);
  assert.equal(fourHour.candles[0].c, 104.5);
  assert.equal(fourHour.candles[0].h, 105);
  assert.equal(fourHour.candles[0].v, 110, 'the dropped bar takes its volume with it');

  assert.equal(isEquitySymbol('AAPL'), true);
  assert.equal(isEquitySymbol('EURUSD=X'), true);
  assert.equal(isEquitySymbol('^GSPC'), true);
  assert.equal(isEquitySymbol('BTCUSDT'), false);
  assert.equal(isEquitySymbol('ETHUSDC'), false);
});
