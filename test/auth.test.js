import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import http from 'node:http';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { mkdtemp, rm } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { resolveToken, isAuthorized, handleLogin, createRateLimiter, COOKIE_NAME } from '../lib/auth.js';

const GOOD = 'correct-horse-battery-staple-42';

test('resolveToken: loopback without a token leaves auth off', () => {
  for (const host of ['127.0.0.1', 'localhost', '::1', undefined]) {
    assert.deepEqual(resolveToken({ host, envToken: undefined }), { token: null, generated: false });
  }
  assert.deepEqual(resolveToken({ host: '127.0.0.1', envToken: '' }), { token: null, generated: false });
});

test('resolveToken: a LAN bind without a token gets a random 32-byte base64url token', () => {
  const a = resolveToken({ host: '0.0.0.0' });
  assert.equal(a.generated, true);
  assert.equal(a.token.length, 43);
  assert.match(a.token, /^[A-Za-z0-9_-]{43}$/);
  const b = resolveToken({ host: '192.168.1.20' });
  assert.notEqual(a.token, b.token);
  const fixed = resolveToken({ host: '10.0.0.5', randomBytes: (n) => Buffer.alloc(n, 0xff) });
  assert.equal(fixed.token, Buffer.alloc(32, 0xff).toString('base64url'));
});

test('resolveToken: a short OPENCANDLE_TOKEN is refused with a clear message', () => {
  assert.throws(() => resolveToken({ host: '0.0.0.0', envToken: 'short' }), /OPENCANDLE_TOKEN must be at least 16 characters/);
  assert.throws(() => resolveToken({ host: '127.0.0.1', envToken: '123456789012345' }), /at least 16/);
});

test('resolveToken: OPENCANDLE_TOKEN is used as given, on loopback and LAN', () => {
  assert.deepEqual(resolveToken({ host: '0.0.0.0', envToken: GOOD }), { token: GOOD, generated: false });
  assert.deepEqual(resolveToken({ host: '127.0.0.1', envToken: GOOD }), { token: GOOD, generated: false });
});

const reqWith = (headers = {}, remoteAddress = '10.0.0.9', method = 'GET') => ({ method, headers, socket: { remoteAddress } });

test('isAuthorized: no token means everything is allowed', () => {
  assert.equal(isAuthorized(reqWith(), null), true);
});

test('isAuthorized: bearer header and session cookie', () => {
  assert.equal(isAuthorized(reqWith(), GOOD), false);
  assert.equal(isAuthorized(reqWith({ authorization: `Bearer ${GOOD}` }), GOOD), true);
  assert.equal(isAuthorized(reqWith({ authorization: `bearer ${GOOD}` }), GOOD), true);
  assert.equal(isAuthorized(reqWith({ authorization: `Bearer ${GOOD}x` }), GOOD), false);
  assert.equal(isAuthorized(reqWith({ authorization: `Basic ${GOOD}` }), GOOD), false);
  assert.equal(isAuthorized(reqWith({ cookie: `theme=dark; ${COOKIE_NAME}=${GOOD}` }), GOOD), true);
  assert.equal(isAuthorized(reqWith({ cookie: `${COOKIE_NAME}=nope-nope-nope-nope` }), GOOD), false);
  assert.equal(isAuthorized(reqWith({ cookie: `x${COOKIE_NAME}=${GOOD}` }), GOOD), false);
});

test('isAuthorized: a token of another length is refused without throwing', () => {
  assert.doesNotThrow(() => isAuthorized(reqWith({ authorization: 'Bearer a' }), GOOD));
  assert.equal(isAuthorized(reqWith({ authorization: 'Bearer a' }), GOOD), false);
  assert.equal(isAuthorized(reqWith({ cookie: `${COOKIE_NAME}=${'z'.repeat(500)}` }), GOOD), false);
  assert.equal(isAuthorized(reqWith({ cookie: `${COOKIE_NAME}=%E0%A4%A` }), GOOD), false);
});

function mockRes() {
  return {
    status: 0,
    headers: {},
    body: '',
    writeHead(status, headers = {}) {
      this.status = status;
      this.headers = Object.fromEntries(Object.entries(headers).map(([k, v]) => [k.toLowerCase(), v]));
      return this;
    },
    end(chunk) {
      if (chunk) this.body += chunk;
      return this;
    },
  };
}

const loginUrl = (token) => new URL(`/auth?token=${encodeURIComponent(token)}`, 'http://localhost');

test('handleLogin: the right token sets the cookie and redirects home', () => {
  const res = mockRes();
  handleLogin(reqWith(), res, GOOD, loginUrl(GOOD), { limiter: createRateLimiter() });
  assert.equal(res.status, 303);
  assert.equal(res.headers.location, '/');
  const cookie = res.headers['set-cookie'];
  assert.match(cookie, new RegExp(`^${COOKIE_NAME}=${GOOD};`));
  for (const part of ['HttpOnly', 'SameSite=Strict', 'Path=/', 'Max-Age=2592000']) assert.ok(cookie.includes(part), part);
  assert.ok(!/Secure/.test(cookie));
});

test('handleLogin: a wrong token is a 401 with the login form and no script', () => {
  const res = mockRes();
  handleLogin(reqWith(), res, GOOD, loginUrl('wrong-wrong-wrong-wrong'), { limiter: createRateLimiter() });
  assert.equal(res.status, 401);
  assert.equal(res.headers['set-cookie'], undefined);
  assert.match(res.headers['content-type'], /text\/html/);
  assert.match(res.body, /<form method="get" action="\/auth">/);
  assert.match(res.body, /type="password"/);
  assert.match(res.body, /name="token"/);
  assert.ok(!/<script/i.test(res.body));
  assert.match(res.headers['content-security-policy'], /default-src 'none'/);
});

test('handleLogin: too many wrong tries from one address is a 429, others unaffected', () => {
  let t = 1_000_000;
  const limiter = createRateLimiter({ max: 10, windowMs: 60_000, now: () => t });
  for (let i = 0; i < 10; i++) {
    const res = mockRes();
    handleLogin(reqWith({}, '10.0.0.66'), res, GOOD, loginUrl(`bad-${i}-bad-bad-bad-bad`), { limiter });
    assert.equal(res.status, 401);
  }
  const blocked = mockRes();
  handleLogin(reqWith({}, '10.0.0.66'), blocked, GOOD, loginUrl(GOOD), { limiter });
  assert.equal(blocked.status, 429);
  assert.equal(blocked.headers['set-cookie'], undefined);
  const other = mockRes();
  handleLogin(reqWith({}, '10.0.0.67'), other, GOOD, loginUrl(GOOD), { limiter });
  assert.equal(other.status, 303);
  t += 60_001;
  const later = mockRes();
  handleLogin(reqWith({}, '10.0.0.66'), later, GOOD, loginUrl(GOOD), { limiter });
  assert.equal(later.status, 303);
  assert.equal(limiter.size(), 0);
});

function freePort() {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.unref();
    srv.on('error', reject);
    srv.listen(0, '127.0.0.1', () => {
      const { port } = srv.address();
      srv.close(() => resolve(port));
    });
  });
}

test('the server asks for the token when OPENCANDLE_TOKEN is set', async () => {
  const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
  const dir = await mkdtemp(path.join(os.tmpdir(), 'oc-auth-'));
  const port = await freePort();
  const token = 'integration-token-0123456789abcdef';
  const env = { ...process.env, PORT: String(port), HOST: '127.0.0.1', OPENCANDLE_DATA: dir, OPENCANDLE_TOKEN: token };
  const child = spawn(process.execPath, [path.join(root, 'server.js')], { env, stdio: 'ignore', shell: false, windowsHide: true });
  const request = (p, headers = {}) =>
    new Promise((resolve, reject) => {
      const req = http.request({ host: '127.0.0.1', port, path: p, method: 'GET', headers: { host: `127.0.0.1:${port}`, ...headers } }, (res) => {
        let text = '';
        res.setEncoding('utf8');
        res.on('data', (c) => (text += c));
        res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body: text }));
      });
      req.on('error', reject);
      req.setTimeout(5000, () => req.destroy(new Error('timeout')));
      req.end();
    });
  try {
    let up = false;
    for (let i = 0; i < 100 && !up; i++) {
      try {
        await request('/favicon.svg');
        up = true;
      } catch {
        await new Promise((r) => setTimeout(r, 100));
      }
    }
    assert.ok(up, 'server did not start');

    const page = await request('/');
    assert.equal(page.status, 401);
    assert.match(page.body, /action="\/auth"/);

    const api = await request('/api/meta');
    assert.equal(api.status, 401);
    assert.deepEqual(JSON.parse(api.body), { error: 'unauthorized' });

    assert.equal((await request('/favicon.svg')).status, 200);
    assert.equal((await request(`/auth?token=wrong-${token}`)).status, 401);

    const login = await request(`/auth?token=${encodeURIComponent(token)}`);
    assert.equal(login.status, 303);
    assert.equal(login.headers.location, '/');
    const setCookie = [].concat(login.headers['set-cookie'] || [])[0] || '';
    assert.match(setCookie, /HttpOnly/);
    const cookie = setCookie.split(';')[0];

    const home = await request('/', { cookie });
    assert.equal(home.status, 200);
    assert.match(home.body, /<html/i);
    assert.equal((await request('/sw.js', { cookie })).status, 200);
    const meta = await request('/api/meta', { authorization: `Bearer ${token}` });
    assert.equal(meta.status, 200);
    assert.ok(JSON.parse(meta.body).version);
  } finally {
    child.kill();
    await rm(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
  }
});
