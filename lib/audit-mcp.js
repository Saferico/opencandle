// Bridge to the local SaferICO audit engine (saferico-audit-mcp), spoken over
// stdio with the Model Context Protocol. Nothing leaves the machine: the engine
// runs here, and only the chain and address go to Sourcify to fetch the source.
//
// The engine is optional and is never fetched at runtime: a fetch from a
// private repository fails as a git exit code, which reads like a crash. We
// look for it on PATH (or at OPENCANDLE_AUDIT_ENGINE), and when it is not
// there the caller gets one plain sentence and the public API checks carry on.

import { spawn } from 'node:child_process';
import { accessSync, constants } from 'node:fs';
import { delimiter, join } from 'node:path';

const PACKAGE = 'github:Saferico/saferico-audit-mcp';
const NOT_INSTALLED = 'the local engine is not installed here (set OPENCANDLE_AUDIT_ENGINE to its command, or put saferico-audit-mcp on PATH)';
const TIMEOUT_MS = 120000;
const CACHE_TTL_MS = 10 * 60 * 1000;
const FAIL_TTL_MS = 5 * 60 * 1000;

const cache = new Map();
let unavailableReason = null;
let unavailableAt = 0;

const CACHE_MAX = 200;

function remember(key, value) {
  // Bounded: an address-keyed cache must not grow for as long as the server runs.
  while (cache.size >= CACHE_MAX) cache.delete(cache.keys().next().value);
  cache.set(key, { at: Date.now(), value });
  return value;
}

/** The engine command, or null when it is not installed on this machine. */
export function findEngine() {
  const override = process.env.OPENCANDLE_AUDIT_ENGINE;
  if (override && override.trim()) {
    const text = override.trim();
    // A JSON array keeps paths with spaces intact: ["C:\\Program Files\\engine.exe", "--stdio"].
    if (text.startsWith('[')) {
      try {
        const list = JSON.parse(text);
        if (Array.isArray(list) && list.length && list.every((x) => typeof x === 'string')) {
          return { command: list[0], args: list.slice(1) };
        }
      } catch {
        /* fall back to splitting on spaces */
      }
    }
    const parts = text.split(/\s+/);
    return { command: parts[0], args: parts.slice(1) };
  }
  const isExecutable = (path) => {
    try {
      accessSync(path, constants.X_OK);
      return true;
    } catch {
      return false;
    }
  };
  for (const dir of String(process.env.PATH || '').split(delimiter)) {
    if (!dir) continue;
    for (const name of ['saferico-audit-mcp', 'saferico-audit-mcp.cmd']) {
      const candidate = join(dir, name);
      if (isExecutable(candidate)) return { command: candidate, args: [] };
    }
  }
  return null;
}

/** One MCP session: initialize, then call one tool, then hang up. */
function callTool(name, args) {
  return new Promise((resolve) => {
    const engine = findEngine();
    if (!engine) {
      resolve({ ok: false, status: 'unavailable', error: NOT_INSTALLED });
      return;
    }
    let child;
    try {
      // Node refuses to spawn a .cmd/.bat without a shell (EINVAL). The command and its
      // arguments come only from the operator's environment, never from a request.
      child = spawn(engine.command, engine.args, {
        stdio: ['pipe', 'pipe', 'pipe'],
        env: { ...process.env },
        shell: /\.(cmd|bat)$/i.test(engine.command),
      });
    } catch (err) {
      resolve({ ok: false, status: 'unavailable', error: `could not start the local engine: ${err.message}` });
      return;
    }

    let buffer = '';
    let settled = false;
    let ready = false;
    const finish = (result) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      try {
        child.kill();
      } catch {
        /* already gone */
      }
      resolve(result);
    };

    const timer = setTimeout(() => finish({ ok: false, status: 'error', error: `the local engine did not answer within ${Math.round(TIMEOUT_MS / 1000)}s` }), TIMEOUT_MS);

    const send = (message) => {
      try {
        child.stdin.write(`${JSON.stringify(message)}\n`);
      } catch {
        /* the pipe closed; the close handler reports it */
      }
    };

    child.on('error', (err) => {
      if (err.code === 'ENOENT') finish({ ok: false, status: 'unavailable', error: NOT_INSTALLED });
      else finish({ ok: false, status: 'error', error: `could not start the local engine: ${err.message}` });
    });
    child.on('close', () => {
      // No exit codes reach the screen: they read like a crash rather than a
      // missing tool.
      if (!settled) finish({ ok: false, status: 'error', error: 'the local engine stopped before it answered' });
    });

    child.stdout.on('data', (chunk) => {
      buffer += chunk.toString();
      let index;
      while ((index = buffer.indexOf('\n')) >= 0) {
        const line = buffer.slice(0, index).trim();
        buffer = buffer.slice(index + 1);
        if (!line) continue;
        let message;
        try {
          message = JSON.parse(line);
        } catch {
          continue;
        }
        if (message.id === 1 && message.result && !ready) {
          ready = true;
          send({ jsonrpc: '2.0', method: 'notifications/initialized' });
          send({ jsonrpc: '2.0', id: 2, method: 'tools/call', params: { name, arguments: args } });
        } else if (message.id === 2) {
          if (message.error) {
            finish({ ok: false, status: 'error', error: message.error.message || 'the engine returned an error' });
            return;
          }
          const content = (message.result && message.result.content) || [];
          const text = content.map((part) => part.text || '').join('\n');
          let parsed = null;
          try {
            parsed = JSON.parse(text);
          } catch {
            parsed = null;
          }
          finish({ ok: true, status: 'ok', text, parsed });
        }
      }
    });

    send({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2024-11-05', capabilities: {}, clientInfo: { name: 'opencandle', version: '0.1' } } });
  });
}

/** Pull the useful numbers out of whatever shape the engine answered with. */
export function summariseAudit(raw) {
  const data = raw && raw.parsed ? raw.parsed : {};
  const counts = data.counts || data.summary || data.severityCounts || {};
  const pick = (key) => {
    const value = counts[key] ?? data[key];
    return Number.isFinite(Number(value)) ? Number(value) : null;
  };
  const findings = Array.isArray(data.findings) ? data.findings : Array.isArray(data.worstFindings) ? data.worstFindings : [];
  return {
    status: 'ok',
    scanId: data.scan_id || data.scanId || null,
    score: Number.isFinite(Number(data.score)) ? Number(data.score) : null,
    gate: data.gate || data.verdict || null,
    counts: {
      critical: pick('critical'),
      high: pick('high'),
      medium: pick('medium'),
      low: pick('low'),
      info: pick('info'),
    },
    findings: findings.slice(0, 8).map((f) => ({
      severity: f.severity || f.level || 'info',
      title: f.title || f.detector || f.name || 'finding',
      file: f.file || f.path || null,
      line: f.line || null,
    })),
    text: raw && raw.text ? String(raw.text).slice(0, 4000) : '',
  };
}

/** Scan one deployed contract with the local engine, cached. */
export async function scanAddress({ chain, address }) {
  const chainKey = String(chain || 'ethereum').toLowerCase();
  const key = `${chainKey}:${String(address).toLowerCase()}`;
  const cached = cache.get(key);
  if (cached && Date.now() - cached.at < (cached.value.status === 'ok' ? CACHE_TTL_MS : FAIL_TTL_MS)) {
    return { ...cached.value, cached: true };
  }
  if (unavailableReason && Date.now() - unavailableAt < FAIL_TTL_MS) {
    return { status: 'unavailable', error: unavailableReason, cached: true };
  }

  const result = await callTool('saferico_scan_address', { address, chain: chainKey });
  if (!result.ok) {
    if (result.status === 'unavailable') {
      unavailableReason = result.error;
      unavailableAt = Date.now();
    }
    return remember(key, { status: result.status, error: result.error, findings: [], counts: {} });
  }
  return remember(key, summariseAudit(result));
}

export const AUDIT_PACKAGE = PACKAGE;
