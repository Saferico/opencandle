// Optional access token. On loopback (the default) there is no login at all:
// only this machine can reach the server. Bound to a LAN address, every
// request needs the token, either as `Authorization: Bearer <token>` (scripts)
// or as the `oc_session` cookie that /auth?token=... sets (browsers).
// Plain functions, no state but the failed-login counter, so they test cleanly.

import crypto from 'node:crypto';

export const COOKIE_NAME = 'oc_session';
export const MIN_TOKEN_LENGTH = 16;
const COOKIE_MAX_AGE = 60 * 60 * 24 * 30; // 30 days

// The same three names server.js treats as loopback for its Host-header check:
// any other bind (127.0.0.2 included) is answered for every Host, so it gets a token.
const LOOPBACK = new Set(['127.0.0.1', 'localhost', '::1']);

export function isLoopbackHost(host) {
  return LOOPBACK.has(String(host || '').toLowerCase());
}

/**
 * Decides whether auth is on and with which token.
 * - OPENCANDLE_TOKEN set: use it (at least 16 characters).
 * - Non-loopback bind and no token: make a random one for this run.
 * - Loopback and no token: auth off (token null), as before.
 */
export function resolveToken({ host, envToken, randomBytes = crypto.randomBytes } = {}) {
  if (envToken !== undefined && envToken !== null && envToken !== '') {
    const token = String(envToken);
    if (token.length < MIN_TOKEN_LENGTH) {
      throw new Error(`OPENCANDLE_TOKEN must be at least ${MIN_TOKEN_LENGTH} characters long (got ${token.length}).`);
    }
    if (/[\s\x00-\x1f\x7f]/.test(token)) {
      throw new Error('OPENCANDLE_TOKEN must not contain spaces or control characters.');
    }
    return { token, generated: false };
  }
  if (isLoopbackHost(host || '127.0.0.1')) return { token: null, generated: false };
  return { token: Buffer.from(randomBytes(32)).toString('base64url'), generated: true };
}

// Hashing both sides first gives equal-length buffers whatever was sent, so
// timingSafeEqual never throws and the comparison time says nothing about length.
function safeEqual(given, expected) {
  if (typeof given !== 'string' || typeof expected !== 'string') return false;
  const a = crypto.createHash('sha256').update(given, 'utf8').digest();
  const b = crypto.createHash('sha256').update(expected, 'utf8').digest();
  return crypto.timingSafeEqual(a, b);
}

export function readCookie(req, name) {
  const header = String(req.headers?.cookie || '');
  for (const part of header.split(';')) {
    const eq = part.indexOf('=');
    if (eq === -1) continue;
    if (part.slice(0, eq).trim() !== name) continue;
    const raw = part.slice(eq + 1).trim();
    try {
      return decodeURIComponent(raw);
    } catch {
      return raw;
    }
  }
  return null;
}

export function isAuthorized(req, token) {
  if (!token) return true;
  const authz = String(req.headers?.authorization || '');
  const m = /^Bearer\s+(\S+)\s*$/i.exec(authz);
  if (m && safeEqual(m[1], token)) return true;
  const cookie = readCookie(req, COOKIE_NAME);
  if (cookie !== null && safeEqual(cookie, token)) return true;
  return false;
}

/** Failed logins per remote address in a sliding one-minute window. */
export function createRateLimiter({ max = 10, windowMs = 60_000, now = Date.now } = {}) {
  const hits = new Map();
  let lastSweep = now();
  const sweep = (t) => {
    if (t - lastSweep < windowMs && hits.size < 10_000) return;
    lastSweep = t;
    for (const [key, entry] of hits) if (entry.resetAt <= t) hits.delete(key);
  };
  return {
    blocked(key) {
      const t = now();
      sweep(t);
      const entry = hits.get(key);
      return Boolean(entry && entry.resetAt > t && entry.count >= max);
    },
    fail(key) {
      const t = now();
      const entry = hits.get(key);
      if (!entry || entry.resetAt <= t) hits.set(key, { count: 1, resetAt: t + windowMs });
      else entry.count += 1;
    },
    clear(key) {
      hits.delete(key);
    },
    size() {
      return hits.size;
    },
  };
}

const defaultLimiter = createRateLimiter();

const PAGE_HEADERS = {
  'x-content-type-options': 'nosniff',
  'x-frame-options': 'DENY',
  'referrer-policy': 'no-referrer',
  'cache-control': 'no-store',
  // No script, no style, nothing loaded: the form only submits back here.
  'content-security-policy': "default-src 'none'; form-action 'self'; frame-ancestors 'none'; base-uri 'none'",
};

function escapeHtml(s) {
  return String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
}

export function loginPage(message = '') {
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>OpenCandle: sign in</title>
</head>
<body>
<h1>OpenCandle</h1>
<p>This server needs its access token. Open the login link printed in the server's console, or paste the token here.</p>
${message ? `<p><strong>${escapeHtml(message)}</strong></p>\n` : ''}<form method="get" action="/auth">
<label for="token">Access token</label>
<input id="token" name="token" type="password" autocomplete="current-password" required minlength="${MIN_TOKEN_LENGTH}">
<button type="submit">Sign in</button>
</form>
</body>
</html>
`;
}

export function sendLoginPage(res, status = 401, message = '', { head = false } = {}) {
  const body = loginPage(message);
  res.writeHead(status, {
    ...PAGE_HEADERS,
    'content-type': 'text/html; charset=utf-8',
    'content-length': Buffer.byteLength(body),
  });
  res.end(head ? undefined : body);
}

export function sendUnauthorizedJson(res) {
  const body = JSON.stringify({ error: 'unauthorized' });
  res.writeHead(401, {
    ...PAGE_HEADERS,
    'content-type': 'application/json; charset=utf-8',
    'content-length': Buffer.byteLength(body),
    'www-authenticate': 'Bearer realm="opencandle"',
  });
  res.end(body);
}

/**
 * Answers for anything the token does not cover: JSON 401 under /api/, the
 * login page for a browser GET, a bare 401 otherwise.
 */
export function rejectUnauthorized(req, res, url) {
  if (url.pathname.startsWith('/api/')) return sendUnauthorizedJson(res);
  if (req.method === 'GET' || req.method === 'HEAD') return sendLoginPage(res, 401, '', { head: req.method === 'HEAD' });
  res.writeHead(401, { ...PAGE_HEADERS, 'content-type': 'text/plain; charset=utf-8' });
  res.end('unauthorized');
}

function remoteKey(req) {
  return String(req.socket?.remoteAddress || req.connection?.remoteAddress || 'unknown');
}

/**
 * GET /auth?token=...: right token sets the session cookie and goes to `/`;
 * wrong token is a 401 with the form; too many wrong tries from one address
 * in a minute is a 429. The cookie has no `Secure` flag because a LAN server
 * speaks plain http, and a Secure cookie would never be sent back.
 */
export function handleLogin(req, res, token, url, { limiter = defaultLimiter } = {}) {
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    res.writeHead(405, { ...PAGE_HEADERS, allow: 'GET, HEAD', 'content-type': 'text/plain; charset=utf-8' });
    res.end('method not allowed');
    return;
  }
  if (!token) {
    res.writeHead(303, { ...PAGE_HEADERS, location: '/' });
    res.end();
    return;
  }
  const key = remoteKey(req);
  if (limiter.blocked(key)) {
    const body = 'too many sign-in attempts, wait a minute and try again';
    res.writeHead(429, { ...PAGE_HEADERS, 'retry-after': '60', 'content-type': 'text/plain; charset=utf-8', 'content-length': Buffer.byteLength(body) });
    res.end(body);
    return;
  }
  const given = url.searchParams.get('token');
  if (given === null || given === '') {
    sendLoginPage(res, 401, '', { head: req.method === 'HEAD' });
    return;
  }
  if (!safeEqual(given, token)) {
    limiter.fail(key);
    sendLoginPage(res, 401, 'That token is not right.', { head: req.method === 'HEAD' });
    return;
  }
  limiter.clear(key);
  res.writeHead(303, {
    ...PAGE_HEADERS,
    location: '/',
    'set-cookie': `${COOKIE_NAME}=${encodeURIComponent(token)}; HttpOnly; SameSite=Strict; Path=/; Max-Age=${COOKIE_MAX_AGE}`,
  });
  res.end();
}
