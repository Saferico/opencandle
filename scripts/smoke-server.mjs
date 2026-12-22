#!/usr/bin/env node
/**
 * Start the server, ask it for its own endpoints, stop it.
 *
 * This is the check that the app boots, not a test of the maths: the suites in
 * test/ cover that. It runs on Linux, macOS and Windows with nothing but Node,
 * which is why it replaces the curl-and-kill shell steps CI used to carry.
 *
 *   node scripts/smoke-server.mjs
 */
import { spawn } from 'node:child_process';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const host = '127.0.0.1';
const port = Number(process.env.SMOKE_PORT || 8899);

const server = spawn(process.execPath, [path.join(root, 'server.js')], {
  cwd: root,
  env: { ...process.env, PORT: String(port), HOST: host },
  stdio: ['ignore', 'pipe', 'pipe'],
});

let output = '';
server.stdout.on('data', (chunk) => { output += chunk; });
server.stderr.on('data', (chunk) => { output += chunk; });

let stopped = false;
function stop() {
  if (stopped) return;
  stopped = true;
  server.kill();
}
process.on('exit', stop);
for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => { stop(); process.exit(1); });

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

// A plain http request, so the Host header can be set: fetch refuses to send
// one, and the rebinding check is exactly a request with a foreign Host.
function request(pathname, headers = {}) {
  return new Promise((resolve, reject) => {
    const req = http.request(
      { host, port, path: pathname, method: 'GET', headers },
      (res) => {
        let body = '';
        res.setEncoding('utf8');
        res.on('data', (chunk) => { body += chunk; });
        res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body }));
      },
    );
    req.on('error', reject);
    req.setTimeout(8000, () => req.destroy(new Error(`timeout on ${pathname}`)));
    req.end();
  });
}

function fail(message) {
  stop();
  console.error(`smoke: ${message}`);
  if (output.trim()) console.error(`\nserver output:\n${output.trim()}`);
  process.exit(1);
}

// Wait for the listener instead of sleeping a fixed amount: on a loaded CI
// runner the first start can take a second, and on a fast one it is instant.
let meta;
const deadline = Date.now() + 20000;
while (Date.now() < deadline) {
  try {
    meta = await request('/api/meta');
    if (meta.status === 200) break;
  } catch {
    // not listening yet
  }
  if (server.exitCode !== null) fail(`the server exited with code ${server.exitCode} before answering`);
  await sleep(150);
}
if (!meta || meta.status !== 200) fail('/api/meta did not answer 200 within 20 s');

let parsed;
try {
  parsed = JSON.parse(meta.body);
} catch {
  fail('/api/meta did not answer with JSON');
}
if (!Array.isArray(parsed.intervals) || parsed.intervals.length === 0) fail('/api/meta answered without an intervals list');
if (!parsed.defaultSymbol || !parsed.defaultInterval) fail('/api/meta answered without a default symbol or interval');
if (!Array.isArray(parsed.providers) || parsed.providers.length === 0) fail('/api/meta answered without a provider chain');

const page = await request('/');
if (page.status !== 200) fail(`GET / answered ${page.status}`);
if (!/text\/html/.test(page.headers['content-type'] || '')) fail('GET / did not answer with HTML');
if (!page.body.includes('id="chart-type"')) fail('GET / did not return the app shell');
if (page.headers['x-content-type-options'] !== 'nosniff') fail('GET / is missing x-content-type-options: nosniff');
if (page.headers['x-frame-options'] !== 'DENY') fail('GET / is missing x-frame-options: DENY');

// DNS rebinding: a request whose Host header names another site must be refused.
const rebinding = await request('/', { host: `attacker.example:${port}` });
if (rebinding.status !== 421) fail(`a foreign Host header answered ${rebinding.status}, expected 421`);

// A file outside public/ must not be reachable by any path shape.
for (const probe of ['/package.json', '/../package.json', '/..%2fpackage.json', '/%2e%2e/package.json']) {
  const res = await request(probe);
  if (res.status === 200 && res.body.includes('"name": "opencandle"')) fail(`${probe} served package.json`);
}

stop();
console.log(
  `smoke: ok on port ${port} — /api/meta (${parsed.providers.length} providers, ${parsed.intervals.length} intervals), ` +
  'the app shell with its security headers, a foreign Host header refused with 421, no path reaching outside public/',
);
