// Server-side price alerts. The browser's alerts only fire while a tab is open;
// these live in the Node process, are checked every minute against the same
// public candles the chart uses, and are delivered to wherever you point them:
// Telegram, Discord, Slack or any HTTPS webhook. Nothing here trades, and the
// only things ever sent out are the alert texts, to the addresses you saved.

import { readFile, writeFile, mkdir, rename } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const MAX_ALERTS = 200;
const MAX_LOG = 100;
const SEND_TIMEOUT_MS = 8000;

export function dataDir() {
  return process.env.OPENCANDLE_DATA || path.join(os.homedir(), '.opencandle');
}

const storeFile = () => path.join(dataDir(), 'alerts.json');

const emptyStore = () => ({ alerts: [], channels: {}, log: [] });

/** Read the store; a missing or broken file is an empty store, never a crash. */
export async function loadStore() {
  try {
    const raw = await readFile(storeFile(), 'utf8');
    const parsed = JSON.parse(raw);
    return {
      alerts: Array.isArray(parsed.alerts) ? parsed.alerts.filter((a) => a && typeof a === 'object') : [],
      channels: parsed.channels && typeof parsed.channels === 'object' ? parsed.channels : {},
      log: Array.isArray(parsed.log) ? parsed.log.slice(-MAX_LOG) : [],
    };
  } catch {
    return emptyStore();
  }
}

/** Write atomically, readable only by this user: it can hold a bot token. */
export async function saveStore(store) {
  const dir = dataDir();
  if (!existsSync(dir)) await mkdir(dir, { recursive: true, mode: 0o700 });
  const tmp = `${storeFile()}.${process.pid}.tmp`;
  await writeFile(tmp, JSON.stringify(store, null, 2), { mode: 0o600 });
  await rename(tmp, storeFile());
}

// --- validation -------------------------------------------------------------

const SYMBOL_RE = /^[A-Z0-9=.^-]{2,20}$/;

/** A new alert from a request body, or an error message. */
export function makeAlert(body, now = Date.now()) {
  if (!body || typeof body !== 'object') return { error: 'send a JSON object' };
  const symbol = String(body.symbol || '').trim().toUpperCase();
  if (!SYMBOL_RE.test(symbol)) return { error: 'a symbol such as BTCUSDT is required' };
  const direction = String(body.direction || '');
  if (!['above', 'below', 'cross'].includes(direction)) return { error: "direction must be 'above', 'below' or 'cross'" };
  const price = Number(body.price);
  if (!Number.isFinite(price) || price <= 0) return { error: 'price must be a positive number' };
  const note = String(body.note || '').slice(0, 200);
  return {
    alert: {
      id: `s${now.toString(36)}${Math.random().toString(36).slice(2, 6)}`,
      symbol,
      direction,
      price,
      note,
      createdAt: now,
      triggered: false,
      triggeredAt: null,
      lastPrice: Number.isFinite(Number(body.lastPrice)) ? Number(body.lastPrice) : null,
    },
  };
}

const httpsUrl = (value, hosts = null) => {
  if (value == null || value === '') return null;
  let url;
  try {
    url = new URL(String(value));
  } catch {
    throw new Error('that is not a web address');
  }
  if (url.protocol !== 'https:') throw new Error('only https:// addresses are accepted');
  if (url.username || url.password) throw new Error('the address must not carry a user name or password');
  if (hosts && !hosts.includes(url.hostname)) throw new Error(`the address must be on ${hosts.join(' or ')}`);
  return url.toString();
};

/** Validate the delivery settings. Empty strings clear a channel. */
export function makeChannels(body, current = {}) {
  if (!body || typeof body !== 'object') throw new Error('send a JSON object');
  const next = { ...current };
  if ('webhookUrl' in body) next.webhookUrl = httpsUrl(body.webhookUrl);
  if ('discordUrl' in body) next.discordUrl = httpsUrl(body.discordUrl, ['discord.com', 'discordapp.com']);
  if ('slackUrl' in body) next.slackUrl = httpsUrl(body.slackUrl, ['hooks.slack.com']);
  if ('telegramToken' in body || 'telegramChatId' in body) {
    const token = 'telegramToken' in body ? String(body.telegramToken || '').trim() : current.telegram && current.telegram.token;
    const chatId = 'telegramChatId' in body ? String(body.telegramChatId || '').trim() : current.telegram && current.telegram.chatId;
    if (!token && !chatId) next.telegram = null;
    else {
      if (!/^\d{5,15}:[A-Za-z0-9_-]{20,60}$/.test(token || '')) throw new Error('the Telegram bot token looks wrong (it is the one BotFather gave you)');
      if (!/^-?\d{3,20}$|^@[A-Za-z0-9_]{4,40}$/.test(chatId || '')) throw new Error('the Telegram chat id must be a number or an @channel name');
      next.telegram = { token, chatId };
    }
  }
  for (const key of Object.keys(next)) if (next[key] == null) delete next[key];
  return next;
}

/** What the page is shown about the channels: enough to recognise them, never the secret parts. */
export function redactChannels(channels = {}) {
  const host = (u) => {
    try {
      return new URL(u).hostname;
    } catch {
      return null;
    }
  };
  return {
    webhook: channels.webhookUrl ? host(channels.webhookUrl) : null,
    discord: channels.discordUrl ? host(channels.discordUrl) : null,
    slack: channels.slackUrl ? host(channels.slackUrl) : null,
    telegram: channels.telegram ? `chat ${channels.telegram.chatId}` : null,
  };
}

// --- evaluation -------------------------------------------------------------

/**
 * Does `price` set off `alert`? 'above' and 'below' fire once the price is at
 * or past the level. 'cross' needs the previous price on the other side, so an
 * alert added right at the level does not fire on its first check.
 */
export function evaluateAlert(alert, price) {
  if (!alert || alert.triggered || !Number.isFinite(price)) return false;
  if (alert.direction === 'above') return price >= alert.price;
  if (alert.direction === 'below') return price <= alert.price;
  if (alert.direction === 'cross') {
    const prev = alert.lastPrice;
    if (!Number.isFinite(prev)) return false;
    return (prev < alert.price && price >= alert.price) || (prev > alert.price && price <= alert.price);
  }
  return false;
}

const fmt = (v) => (Math.abs(v) >= 1 ? v.toLocaleString('en-US', { maximumFractionDigits: 4 }) : Number(v.toPrecision(4)).toString());

export function alertText(alert, price, when = Date.now()) {
  const verb = alert.direction === 'above' ? 'rose to' : alert.direction === 'below' ? 'fell to' : 'crossed';
  const line = `OpenCandle alert: ${alert.symbol} ${verb} ${fmt(alert.price)}, now ${fmt(price)}`;
  return `${line}${alert.note ? `\n${alert.note}` : ''}\n${new Date(when).toISOString().replace('T', ' ').slice(0, 16)} UTC`;
}

// --- delivery ---------------------------------------------------------------

async function post(url, payload) {
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'user-agent': 'opencandle-alerts' },
    body: JSON.stringify(payload),
    signal: AbortSignal.timeout(SEND_TIMEOUT_MS),
    redirect: 'error',
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
}

/** Send one text to every configured channel. Returns [{ channel, ok, error? }]. */
export async function deliver(channels, text, alert = null) {
  const jobs = [];
  if (channels.webhookUrl) jobs.push(['webhook', () => post(channels.webhookUrl, { text, alert })]);
  if (channels.discordUrl) jobs.push(['discord', () => post(channels.discordUrl, { content: text.slice(0, 1900) })]);
  if (channels.slackUrl) jobs.push(['slack', () => post(channels.slackUrl, { text })]);
  if (channels.telegram) {
    const { token, chatId } = channels.telegram;
    jobs.push(['telegram', () => post(`https://api.telegram.org/bot${token}/sendMessage`, { chat_id: chatId, text, disable_web_page_preview: true })]);
  }
  const results = await Promise.allSettled(jobs.map(([, run]) => run()));
  return results.map((r, i) => ({ channel: jobs[i][0], ok: r.status === 'fulfilled', ...(r.status === 'rejected' ? { error: String(r.reason && r.reason.message).slice(0, 120) } : {}) }));
}

// --- the engine ---------------------------------------------------------------

/**
 * One pass: one price per symbol, then every alert on it. `priceOf(symbol)`
 * returns the last price or throws. Returns the alerts that fired.
 */
export async function checkOnce(store, priceOf, { now = Date.now(), send = deliver } = {}) {
  const open = store.alerts.filter((a) => !a.triggered);
  const symbols = [...new Set(open.map((a) => a.symbol))];
  const fired = [];
  for (const symbol of symbols) {
    let price;
    try {
      price = await priceOf(symbol);
    } catch {
      continue;
    }
    if (!Number.isFinite(price)) continue;
    for (const alert of open.filter((a) => a.symbol === symbol)) {
      if (evaluateAlert(alert, price)) {
        alert.triggered = true;
        alert.triggeredAt = now;
        const text = alertText(alert, price, now);
        const results = Object.keys(store.channels || {}).length ? await send(store.channels, text, { id: alert.id, symbol, direction: alert.direction, level: alert.price, price }) : [];
        store.log.push({ at: now, alertId: alert.id, text, results });
        fired.push(alert);
      }
      alert.lastPrice = price;
    }
  }
  store.log = store.log.slice(-MAX_LOG);
  return fired;
}

export function createAlertEngine({ priceOf, intervalMs = Number(process.env.OPENCANDLE_ALERT_INTERVAL_MS) || 60000 } = {}) {
  let timer = null;
  let running = false;
  let lastRun = null;
  // Requests and the timer share one queue, so two writes never race on the file.
  let queue = Promise.resolve();
  const serial = (fn) => {
    const next = queue.then(fn, fn);
    queue = next.catch(() => {});
    return next;
  };

  const tick = () =>
    serial(async () => {
      if (running) return;
      running = true;
      try {
        const store = await loadStore();
        if (!store.alerts.some((a) => !a.triggered)) return;
        await checkOnce(store, priceOf);
        await saveStore(store);
        lastRun = Date.now();
      } finally {
        running = false;
      }
    });

  return {
    start() {
      if (!timer) {
        timer = setInterval(() => tick().catch(() => {}), Math.max(15000, intervalMs));
        if (timer.unref) timer.unref();
      }
    },
    stop() {
      if (timer) clearInterval(timer);
      timer = null;
    },
    tick,
    status: () => ({ intervalMs: Math.max(15000, intervalMs), lastRun }),
    async list() {
      const store = await loadStore();
      return { alerts: store.alerts, channels: redactChannels(store.channels), log: store.log.slice(-20).map(({ at, text, results }) => ({ at, text, results })) };
    },
    add: (body) =>
      serial(async () => {
        const { alert, error } = makeAlert(body);
        if (error) throw new Error(error);
        const store = await loadStore();
        if (store.alerts.length >= MAX_ALERTS) throw new Error(`at most ${MAX_ALERTS} server alerts`);
        store.alerts.push(alert);
        await saveStore(store);
        return alert;
      }),
    remove: (id) =>
      serial(async () => {
        const store = await loadStore();
        const before = store.alerts.length;
        store.alerts = store.alerts.filter((a) => a.id !== id);
        await saveStore(store);
        return before !== store.alerts.length;
      }),
    configure: (body) =>
      serial(async () => {
        const store = await loadStore();
        store.channels = makeChannels(body, store.channels);
        await saveStore(store);
        return redactChannels(store.channels);
      }),
    async test() {
      const store = await loadStore();
      if (!Object.keys(store.channels).length) throw new Error('no delivery channel is set up yet');
      return deliver(store.channels, 'OpenCandle test message: alerts from this server will arrive here.');
    },
  };
}
