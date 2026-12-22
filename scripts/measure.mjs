#!/usr/bin/env node
/**
 * Re-measure the numbers in the README's "Measured numbers" table.
 *
 * Every figure in that table has a method next to it. This script is the method,
 * so the table can be checked instead of believed:
 *
 *   node scripts/measure.mjs          # prints the table
 *   node scripts/measure.mjs --json   # prints the raw numbers
 *
 * It needs Node 20+, and for the page-load row a Chrome or Chromium binary
 * (set CHROME_PATH if it is not on PATH). No npm packages are used: the browser
 * is driven over the DevTools protocol with Node's own WebSocket client.
 */
import { spawn } from 'node:child_process';
import { existsSync, readdirSync, readFileSync, statSync, mkdtempSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const json = process.argv.includes('--json');
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const median = (values) => {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
};
const round = (value, digits = 1) => Number(value.toFixed(digits));

function get(port, pathname) {
  return new Promise((resolve, reject) => {
    const started = process.hrtime.bigint();
    const req = http.request({ host: '127.0.0.1', port, path: pathname, method: 'GET' }, (res) => {
      let bytes = 0;
      res.on('data', (chunk) => { bytes += chunk.length; });
      res.on('end', () => resolve({
        status: res.statusCode,
        bytes,
        ms: Number(process.hrtime.bigint() - started) / 1e6,
        body: res.statusCode === 200 ? null : '',
      }));
    });
    req.on('error', reject);
    req.setTimeout(30000, () => req.destroy(new Error(`timeout on ${pathname}`)));
    req.end();
  });
}

function startServer(port) {
  const started = process.hrtime.bigint();
  const child = spawn(process.execPath, [path.join(root, 'server.js')], {
    cwd: root,
    env: { ...process.env, PORT: String(port), HOST: '127.0.0.1' },
    stdio: ['ignore', 'ignore', 'ignore'],
  });
  return { child, started };
}

async function waitForMeta(port, timeoutMs = 20000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const res = await get(port, '/api/meta');
      if (res.status === 200) return;
    } catch {
      // not listening yet
    }
    await sleep(25);
  }
  throw new Error(`server on port ${port} never answered /api/meta`);
}

/* ------------------------------------------------------------- measures */

async function coldStart() {
  const runs = [];
  for (let i = 0; i < 5; i++) {
    const port = 8811 + i;
    const { child, started } = startServer(port);
    try {
      const deadline = Date.now() + 20000;
      let done = false;
      while (Date.now() < deadline && !done) {
        try {
          const res = await get(port, '/api/meta');
          if (res.status === 200) done = true;
        } catch {
          await sleep(5);
        }
      }
      if (!done) throw new Error('cold start timed out');
      runs.push(Number(process.hrtime.bigint() - started) / 1e6);
    } finally {
      child.kill();
      await sleep(120);
    }
  }
  return { runs: runs.map((v) => round(v)), median: round(median(runs)) };
}

async function candlesOverHttp(port) {
  await waitForMeta(port);
  const first = await get(port, '/api/candles?symbol=BTCUSDT&interval=1h&limit=1000');
  if (first.status !== 200) throw new Error(`/api/candles answered ${first.status}`);
  const warm = [];
  for (let i = 0; i < 5; i++) {
    const res = await get(port, '/api/candles?symbol=BTCUSDT&interval=1h&limit=1000');
    if (res.status !== 200) throw new Error(`/api/candles answered ${res.status} on a warm request`);
    warm.push(res.ms);
  }
  return { cold: round(first.ms), median: round(median(warm)), bytes: first.bytes };
}

function findChrome() {
  const candidates = [
    process.env.CHROME_PATH,
    '/usr/bin/google-chrome',
    '/usr/bin/google-chrome-stable',
    '/usr/bin/chromium',
    '/usr/bin/chromium-browser',
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  ].filter(Boolean);
  return candidates.find((candidate) => existsSync(candidate)) || null;
}

async function pageLoad(port, runs = 5) {
  const chrome = findChrome();
  if (!chrome) return { skipped: 'no Chrome or Chromium found; set CHROME_PATH' };

  const profile = mkdtempSync(path.join(os.tmpdir(), 'opencandle-measure-'));
  const debugPort = 9411;
  const browser = spawn(chrome, [
    '--headless=new',
    '--disable-gpu',
    '--no-first-run',
    '--no-default-browser-check',
    '--remote-debugging-port=' + debugPort,
    '--user-data-dir=' + profile,
    'about:blank',
  ], { stdio: 'ignore' });

  try {
    let target = null;
    const deadline = Date.now() + 30000;
    while (Date.now() < deadline && !target) {
      try {
        const list = await new Promise((resolve, reject) => {
          const req = http.request({ host: '127.0.0.1', port: debugPort, path: '/json/list' }, (res) => {
            let body = '';
            res.on('data', (chunk) => { body += chunk; });
            res.on('end', () => resolve(JSON.parse(body)));
          });
          req.on('error', reject);
          req.end();
        });
        target = list.find((entry) => entry.type === 'page' && entry.webSocketDebuggerUrl);
      } catch {
        await sleep(200);
      }
    }
    if (!target) throw new Error('Chrome never exposed a page target');

    const ws = new WebSocket(target.webSocketDebuggerUrl);
    await new Promise((resolve, reject) => {
      ws.onopen = resolve;
      ws.onerror = () => reject(new Error('DevTools websocket failed'));
    });

    let nextId = 1;
    const pending = new Map();
    ws.onmessage = (event) => {
      const message = JSON.parse(event.data);
      if (message.id && pending.has(message.id)) {
        const { resolve, reject } = pending.get(message.id);
        pending.delete(message.id);
        if (message.error) reject(new Error(message.error.message));
        else resolve(message.result);
      }
    };
    const send = (method, params = {}) => new Promise((resolve, reject) => {
      const id = nextId++;
      pending.set(id, { resolve, reject });
      ws.send(JSON.stringify({ id, method, params }));
    });

    await send('Page.enable');
    await send('Runtime.enable');

    const times = [];
    for (let i = 0; i < runs; i++) {
      const started = Date.now();
      await send('Page.navigate', { url: `http://127.0.0.1:${port}/` });
      const until = Date.now() + 30000;
      let label = '';
      while (Date.now() < until) {
        const { result } = await send('Runtime.evaluate', {
          expression: "document.querySelector('#source-badge')?.textContent || ''",
          returnByValue: true,
        });
        label = String(result.value || '');
        if (label.includes('·')) break;
        await sleep(40);
      }
      if (!label.includes('·')) throw new Error('the provider label never appeared');
      times.push(Date.now() - started);
    }
    ws.close();
    return { runs: times, median: median(times), cold: times[0] };
  } finally {
    browser.kill();
    await sleep(300);
    rmSync(profile, { recursive: true, force: true });
  }
}

async function indicators() {
  const { INDICATOR_DEFS, computeIndicator } = await import(path.join(root, 'public', 'indicators.js'));
  const ids = Object.keys(INDICATOR_DEFS);
  const bars = 1000;
  const candles = [];
  let price = 100;
  for (let i = 0; i < bars; i++) {
    price *= 1 + (Math.sin(i / 7) * 0.004 + Math.cos(i / 23) * 0.002);
    const open = price * 0.999;
    const close = price;
    candles.push({ t: i * 3600000, o: open, h: Math.max(open, close) * 1.002, l: Math.min(open, close) * 0.998, c: close, v: 100 + (i % 17) });
  }
  const closes = candles.map((bar) => bar.c);

  const perIndicator = [];
  for (const id of ids) {
    const runs = [];
    for (let i = 0; i < 20; i++) {
      const started = process.hrtime.bigint();
      computeIndicator(id, closes, {}, candles);
      runs.push(Number(process.hrtime.bigint() - started) / 1e6);
    }
    perIndicator.push({ id, ms: median(runs) });
  }

  const passes = [];
  for (let i = 0; i < 20; i++) {
    const started = process.hrtime.bigint();
    for (const id of ids) computeIndicator(id, closes, {}, candles);
    passes.push(Number(process.hrtime.bigint() - started) / 1e6);
  }

  perIndicator.sort((a, b) => b.ms - a.ms);
  return {
    count: ids.length,
    total: round(median(passes), 2),
    slowest: perIndicator.slice(0, 3).map((entry) => ({ id: entry.id, ms: round(entry.ms, 2) })),
  };
}

async function testSuite() {
  const child = spawn(process.execPath, ['--test'], { cwd: root, stdio: ['ignore', 'pipe', 'pipe'] });
  let output = '';
  child.stdout.on('data', (chunk) => { output += chunk; });
  child.stderr.on('data', (chunk) => { output += chunk; });
  const code = await new Promise((resolve) => child.on('close', resolve));
  const tests = /# tests (\d+)/.exec(output);
  const duration = /# duration_ms ([\d.]+)/.exec(output);
  return {
    passed: code === 0,
    count: tests ? Number(tests[1]) : null,
    ms: duration ? Math.round(Number(duration[1])) : null,
  };
}

function codeSize() {
  const list = (dir, filter) => readdirSync(path.join(root, dir)).filter(filter).map((name) => path.join(root, dir, name));
  const count = (files) => files.reduce((total, file) => total + readFileSync(file, 'utf8').split('\n').length - 1, 0);
  const js = [
    ...list('public', (name) => name.endsWith('.js')),
    ...list('lib', (name) => name.endsWith('.js')),
    path.join(root, 'server.js'),
    path.join(root, 'build.mjs'),
  ];
  const tests = list('test', (name) => name.endsWith('.test.js'));
  return {
    js: count(js),
    css: count([path.join(root, 'public', 'style.css')]),
    html: count([path.join(root, 'public', 'index.html')]),
    tests: count(tests),
  };
}

/* ------------------------------------------------------------------ main */

const results = {};
const serverPort = 8791;
const { child: server } = startServer(serverPort);

try {
  results.coldStart = await coldStart();
  results.candles = await candlesOverHttp(serverPort);
  results.indicators = await indicators();
  results.code = codeSize();
  results.dist = statSync(path.join(root, 'dist', 'opencandle.html')).size;
  results.pageLoad = await pageLoad(serverPort);
  results.tests = await testSuite();
} finally {
  server.kill();
}

if (json) {
  console.log(JSON.stringify(results, null, 2));
} else {
  const rows = [
    ['Server cold start', `${results.coldStart.median} ms (median of 5)`, `runs: ${results.coldStart.runs.join(', ')} ms`],
    ['1,000 candles over HTTP', `${results.candles.median} ms, ${(results.candles.bytes / 1024).toFixed(1)} KB`, `cold: ${results.candles.cold} ms`],
    ['Page load to a drawn chart', results.pageLoad.skipped ? 'not measured' : `${results.pageLoad.median} ms (median of 5)`, results.pageLoad.skipped || `runs: ${results.pageLoad.runs.join(', ')} ms`],
    [`All ${results.indicators.count} indicators, 1,000 bars`, `${results.indicators.total} ms`, `slowest: ${results.indicators.slowest.map((s) => `${s.id} ${s.ms} ms`).join(', ')}`],
    ['Test suite', `${results.tests.count} tests, ${results.tests.ms} ms`, results.tests.passed ? 'npm test passed' : 'npm test FAILED'],
    ['Single-file build', `${results.dist.toLocaleString('en-US')} bytes`, 'stat dist/opencandle.html'],
    ['Code', `${results.code.js.toLocaleString('en-US')} lines of JS, ${results.code.css} CSS, ${results.code.html} HTML, ${results.code.tests.toLocaleString('en-US')} of tests`, 'wc -l over public/, lib/, server.js and build.mjs'],
  ];
  const width = Math.max(...rows.map((row) => row[0].length));
  for (const [label, value, note] of rows) {
    console.log(`${label.padEnd(width)}  ${value.padEnd(46)}  ${note}`);
  }
}
