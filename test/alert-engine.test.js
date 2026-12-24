import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm, stat } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import http from 'node:http';
import { makeAlert, makeChannels, redactChannels, evaluateAlert, alertText, deliver, checkOnce, loadStore, saveStore } from '../lib/alert-engine.js';

const TOKEN = '123456789:ABCdefGhIJKlmnoPQRstuVWXyz_0123456';

test('alerts are validated before they are stored', () => {
  assert.ok(makeAlert({ symbol: 'btcusdt', direction: 'above', price: 70000 }).alert);
  assert.equal(makeAlert({ symbol: 'BTCUSDT', direction: 'above', price: 70000 }).alert.symbol, 'BTCUSDT');
  assert.match(makeAlert({ symbol: '<b>', direction: 'above', price: 1 }).error, /symbol/);
  assert.match(makeAlert({ symbol: 'BTCUSDT', direction: 'sideways', price: 1 }).error, /direction/);
  assert.match(makeAlert({ symbol: 'BTCUSDT', direction: 'below', price: -1 }).error, /positive/);
  assert.equal(makeAlert({ symbol: 'BTCUSDT', direction: 'below', price: 1, note: 'x'.repeat(500) }).alert.note.length, 200);
});

test('above and below fire at the level, cross needs the other side first', () => {
  assert.equal(evaluateAlert({ direction: 'above', price: 100 }, 100), true);
  assert.equal(evaluateAlert({ direction: 'above', price: 100 }, 99.9), false);
  assert.equal(evaluateAlert({ direction: 'below', price: 100 }, 99), true);
  assert.equal(evaluateAlert({ direction: 'cross', price: 100, lastPrice: null }, 101), false);
  assert.equal(evaluateAlert({ direction: 'cross', price: 100, lastPrice: 99 }, 101), true);
  assert.equal(evaluateAlert({ direction: 'cross', price: 100, lastPrice: 101 }, 99), true);
  assert.equal(evaluateAlert({ direction: 'cross', price: 100, lastPrice: 101 }, 102), false);
  assert.equal(evaluateAlert({ direction: 'above', price: 100, triggered: true }, 200), false);
});

test('delivery settings take only https addresses on the right hosts, and are shown redacted', () => {
  const ch = makeChannels({ webhookUrl: 'https://example.com/hook', discordUrl: 'https://discord.com/api/webhooks/1/abc', telegramToken: TOKEN, telegramChatId: '-1001234' });
  assert.equal(ch.webhookUrl, 'https://example.com/hook');
  assert.throws(() => makeChannels({ webhookUrl: 'http://example.com' }), /https/);
  assert.throws(() => makeChannels({ discordUrl: 'https://evil.example/api/webhooks/1' }), /discord.com/);
  assert.throws(() => makeChannels({ slackUrl: 'https://user:pw@hooks.slack.com/x' }), /user name/);
  assert.throws(() => makeChannels({ telegramToken: 'nope', telegramChatId: '1234' }), /token/);
  const shown = redactChannels(ch);
  assert.deepEqual(shown, { webhook: 'example.com', discord: 'discord.com', slack: null, telegram: 'chat -1001234' });
  assert.ok(!JSON.stringify(shown).includes(TOKEN));
  const cleared = makeChannels({ webhookUrl: '', telegramToken: '', telegramChatId: '' }, ch);
  assert.equal(cleared.webhookUrl, undefined);
  assert.equal(cleared.telegram, undefined);
  assert.ok(cleared.discordUrl);
});

test('delivery posts the right payload to each channel and reports failures', async () => {
  const saved = globalThis.fetch;
  const calls = [];
  globalThis.fetch = async (url, init) => {
    calls.push({ url: String(url), body: JSON.parse(init.body) });
    return { ok: !String(url).includes('slack'), status: String(url).includes('slack') ? 500 : 200 };
  };
  try {
    const results = await deliver(
      { webhookUrl: 'https://example.com/h', discordUrl: 'https://discord.com/api/webhooks/1/a', slackUrl: 'https://hooks.slack.com/x', telegram: { token: TOKEN, chatId: '42' } },
      'hello',
    );
    assert.deepEqual(results.map((r) => [r.channel, r.ok]), [['webhook', true], ['discord', true], ['slack', false], ['telegram', true]]);
    assert.equal(calls.find((c) => c.url.includes('discord')).body.content, 'hello');
    const tg = calls.find((c) => c.url.includes('telegram'));
    assert.equal(tg.url, `https://api.telegram.org/bot${TOKEN}/sendMessage`);
    assert.equal(tg.body.chat_id, '42');
  } finally {
    globalThis.fetch = saved;
  }
});

test('one pass fires each alert once, asks each symbol once, and keeps a log', async () => {
  const store = {
    alerts: [
      makeAlert({ symbol: 'BTCUSDT', direction: 'above', price: 100 }).alert,
      makeAlert({ symbol: 'BTCUSDT', direction: 'below', price: 50 }).alert,
      makeAlert({ symbol: 'ETHUSDT', direction: 'cross', price: 10 }).alert,
    ],
    channels: { webhookUrl: 'https://example.com/h' },
    log: [],
  };
  const asked = [];
  const prices = { BTCUSDT: 120, ETHUSDT: 9 };
  const sent = [];
  const send = async (channels, text) => {
    sent.push(text);
    return [{ channel: 'webhook', ok: true }];
  };
  let fired = await checkOnce(store, async (s) => (asked.push(s), prices[s]), { send });
  assert.deepEqual(fired.map((a) => a.direction), ['above']);
  assert.deepEqual(asked, ['BTCUSDT', 'ETHUSDT']);
  assert.match(sent[0], /BTCUSDT rose to 100, now 120/);
  prices.ETHUSDT = 11;
  fired = await checkOnce(store, async (s) => prices[s], { send });
  assert.deepEqual(fired.map((a) => a.symbol), ['ETHUSDT']);
  fired = await checkOnce(store, async (s) => prices[s], { send });
  assert.equal(fired.length, 0);
  assert.equal(store.log.length, 2);
});

test('a symbol that fails to price is skipped, not fatal', async () => {
  const store = { alerts: [makeAlert({ symbol: 'BTCUSDT', direction: 'above', price: 1 }).alert], channels: {}, log: [] };
  const fired = await checkOnce(store, async () => {
    throw new Error('offline');
  });
  assert.equal(fired.length, 0);
  assert.equal(store.alerts[0].triggered, false);
});

test('the store survives a round trip and is private to the user', async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'oc-alerts-'));
  process.env.OPENCANDLE_DATA = path.join(dir, 'data');
  try {
    assert.deepEqual(await loadStore(), { alerts: [], channels: {}, log: [] });
    await saveStore({ alerts: [{ id: 'a' }], channels: { webhookUrl: 'https://example.com' }, log: [] });
    const back = await loadStore();
    assert.equal(back.alerts[0].id, 'a');
    if (process.platform !== 'win32') {
      const mode = (await stat(path.join(dir, 'data', 'alerts.json'))).mode & 0o777;
      assert.equal(mode, 0o600);
    }
  } finally {
    delete process.env.OPENCANDLE_DATA;
    await rm(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
  }
});

test('alert text names the symbol, the level and the price', () => {
  assert.match(alertText({ symbol: 'PEPEUSDT', direction: 'cross', price: 0.0000123, note: 'take profit' }, 0.0000125, 0), /PEPEUSDT crossed 0.0000123, now 0.0000125\ntake profit\n1970-01-01 00:00 UTC/);
});

test('the server takes alert writes only from its own page', async () => {
  const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
  const dir = await mkdtemp(path.join(os.tmpdir(), 'oc-srv-'));
  const port = 20000 + Math.floor(Math.random() * 20000);
  const child = spawn(process.execPath, [path.join(root, 'server.js')], { env: { ...process.env, PORT: String(port), HOST: '127.0.0.1', OPENCANDLE_DATA: dir, OPENCANDLE_TOKEN: '' }, stdio: 'ignore' });
  const request = (method, p, { headers = {}, body } = {}) =>
    new Promise((resolve, reject) => {
      const req = http.request({ host: '127.0.0.1', port, path: p, method, headers: { host: `127.0.0.1:${port}`, ...headers } }, (res) => {
        let text = '';
        res.on('data', (c) => (text += c));
        res.on('end', () => resolve({ status: res.statusCode, body: text ? JSON.parse(text) : null }));
      });
      req.on('error', reject);
      if (body) req.write(body);
      req.end();
    });
  try {
    for (let i = 0; i < 50; i++) {
      try {
        await request('GET', '/api/meta');
        break;
      } catch {
        await new Promise((r) => setTimeout(r, 100));
      }
    }
    const body = JSON.stringify({ symbol: 'BTCUSDT', direction: 'above', price: 1e9 });
    const ok = { 'content-type': 'application/json', 'x-opencandle': '1' };
    assert.equal((await request('POST', '/api/server-alerts', { headers: { 'content-type': 'text/plain' }, body })).status, 403);
    assert.equal((await request('POST', '/api/server-alerts', { headers: { ...ok, origin: 'https://evil.example' }, body })).status, 403);
    const added = await request('POST', '/api/server-alerts', { headers: { ...ok, origin: `http://127.0.0.1:${port}` }, body });
    assert.equal(added.status, 200);
    const listed = await request('GET', '/api/server-alerts');
    assert.equal(listed.body.alerts.length, 1);
    const bad = await request('POST', '/api/notify/config', { headers: ok, body: JSON.stringify({ webhookUrl: 'http://x.example' }) });
    assert.equal(bad.status, 400);
    const removed = await request('DELETE', `/api/server-alerts?id=${added.body.alert.id}`, { headers: ok });
    assert.equal(removed.body.removed, true);
  } finally {
    child.kill();
    await rm(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
  }
});
