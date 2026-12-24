// Regression tests for the bugs fixed in 0.2.0. Each test names the behaviour
// that was wrong, so a failure here reads as "this came back".
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { PaperAccount } from '../public/paper.js';
import { psar, mfi, vwap, adx } from '../public/indicators.js';
import { buildSeries, formatPrice } from '../public/chart.js';
import { flag, isContractAddress, parseGoPlus, composeReport } from '../lib/security.js';
import { isEquitySymbol } from '../lib/providers.js';

const close = (a, b, eps = 1e-6) => assert.ok(Math.abs(a - b) <= eps, `${a} != ${b}`);

test('a losing short can be partly covered', () => {
  const acct = new PaperAccount({ balance: 100, feeRate: 0.001 });
  acct.marketOrder({ side: 'sell', qty: 1, price: 100, time: 1 });
  // Price ran against the short. Buying half back reduces risk and must be allowed.
  acct.marketOrder({ side: 'buy', qty: 0.5, price: 150, time: 2 });
  close(acct.position, -0.5);
  // Growing the same losing short is still refused.
  assert.throws(() => acct.marketOrder({ side: 'sell', qty: 5, price: 150, time: 3 }), /collateral/);
});

test('Parabolic SAR never sits inside the previous two bars', () => {
  let seed = 7;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  const candles = [];
  let price = 100;
  for (let i = 0; i < 500; i++) {
    const o = price;
    price = Math.max(1, price + (rnd() - 0.5) * 4);
    candles.push({ o, c: price, h: Math.max(o, price) + rnd(), l: Math.min(o, price) - rnd() });
  }
  const { values } = { values: psar(candles) };
  let breaks = 0;
  for (let i = 2; i < candles.length; i++) {
    const v = values[i];
    if (v == null) continue;
    const below = v <= candles[i].l;
    // While the SAR is below price it may not exceed the prior two lows.
    if (below && v > Math.min(candles[i - 1].l, candles[i - 2].l) + 1e-9) breaks++;
  }
  assert.equal(breaks, 0);
});

test('MFI on flat, volumeless data is unknown, not overbought', () => {
  const flat = Array.from({ length: 20 }, (_, i) => ({ t: i, o: 1, h: 1, l: 1, c: 1, v: 0 }));
  assert.equal(mfi(flat, 14)[19], null);
});

test('VWAP starts again at each UTC day', () => {
  const day = 86400000;
  const candles = [
    { t: 0, h: 10, l: 10, c: 10, v: 1 },
    { t: day / 2, h: 20, l: 20, c: 20, v: 1 },
    { t: day, h: 30, l: 30, c: 30, v: 1 },
  ];
  const out = vwap(candles);
  close(out[1], 15);
  close(out[2], 30);
});

test('ADX gives its first value with exactly two periods of data', () => {
  const candles = Array.from({ length: 10 }, (_, i) => ({ o: 10 + i, h: 11 + i, l: 9 + i, c: 10.5 + i }));
  assert.notEqual(adx(candles, 5).adx[9], null);
});

test('Point & Figure only fills boxes the price actually reached', () => {
  const candles = [];
  for (let i = 0; i < 40; i++) candles.push({ t: i, o: 100, h: 100.5, l: 99.5, c: 100 });
  candles.push({ t: 40, o: 100, h: 100.6, l: 100, c: 100.6 });
  const series = buildSeries('pnf', candles);
  const last = series[series.length - 1];
  if (last) assert.ok(last.c <= 100.6 + 1e-9, `column reached ${last.c} on a close of 100.6`);
});

test('tiny prices keep their digits', () => {
  assert.equal(formatPrice(1.234e-8), '0.00000001234');
  assert.equal(formatPrice(0.0051234), '0.005123');
  assert.equal(formatPrice(65000.1), '65,000.10');
});

test('GoPlus flags are yes, no or unknown, on EVM and Solana', () => {
  assert.equal(flag('1'), true);
  assert.equal(flag('0'), false);
  assert.equal(flag({ status: '1' }), true);
  assert.equal(flag(undefined), null);
  const solana = parseGoPlus({ result: { Mint111: { mintable: { status: '1' } } } }, 'Mint111');
  assert.equal(solana.mintable, true);
  const empty = parseGoPlus({ result: { '0xabc': {} } }, '0xabc');
  assert.equal(empty.mintable, null);
  assert.equal(empty.openSource, null);
});

test('a failed honeypot simulation and missing flags read as unknown, not ok', () => {
  const report = composeReport({
    symbol: 'XUSDT',
    dex: null,
    goplus: parseGoPlus({ result: { '0xabc': {} } }, '0xabc'),
    honeypot: { source: 'honeypot.is', isHoneypot: false, simulationSuccess: false, buyTax: 5, sellTax: null },
  });
  const byId = Object.fromEntries(report.checks.map((c) => [c.id, c]));
  assert.equal(byId.honeypot.status, 'unknown');
  assert.equal(byId.mint.status, 'unknown');
  assert.equal(byId.verified.status, 'unknown');
  assert.equal(byId.owner.status, 'unknown');
  // Only honeypot.is gave a tax: the report must not crash reading GoPlus.
  assert.match(byId.taxes.source, /honeypot\.is/);
});

test('only real contract addresses are sent to the scanners', () => {
  assert.equal(isContractAddress('0x' + 'a'.repeat(40)), true);
  assert.equal(isContractAddress('EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v'), true);
  assert.equal(isContractAddress('0xabc&chainID=1'), false);
  assert.equal(isContractAddress('<img src=x>'), false);
});

test('bare coin tickers stay on the exchanges, stocks go to Yahoo', () => {
  assert.equal(isEquitySymbol('SOL'), false);
  assert.equal(isEquitySymbol('DOGE'), false);
  assert.equal(isEquitySymbol('AAPL'), true);
});

test('the server refuses foreign Host headers and sends security headers', async () => {
  const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
  const port = 20000 + Math.floor(Math.random() * 20000);
  const child = spawn(process.execPath, [path.join(root, 'server.js')], {
    env: { ...process.env, PORT: String(port), HOST: '127.0.0.1', OPENCANDLE_TOKEN: '' },
    stdio: 'ignore',
  });
  try {
    let res;
    for (let i = 0; i < 50; i++) {
      try {
        res = await fetch(`http://127.0.0.1:${port}/api/meta`);
        break;
      } catch {
        await new Promise((r) => setTimeout(r, 100));
      }
    }
    assert.ok(res, 'server did not start');
    assert.equal(res.status, 200);
    assert.equal(res.headers.get('x-content-type-options'), 'nosniff');
    const meta = await res.json();
    assert.match(meta.version, /^\d+\.\d+\.\d+$/);

    const http = await import('node:http');
    const status = await new Promise((resolve, reject) => {
      const req = http.request({ host: '127.0.0.1', port, path: '/api/meta', headers: { host: 'evil.example' } }, (r) => {
        r.resume();
        resolve(r.statusCode);
      });
      req.on('error', reject);
      req.end();
    });
    assert.equal(status, 421);
  } finally {
    child.kill();
  }
});
