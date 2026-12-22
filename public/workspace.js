// Workspace files: everything OpenCandle keeps in localStorage, in one JSON
// file, so a setup can move between browsers. Pure, so it is tested in Node.

export const WORKSPACE_PREFIX = 'opencandle.';
export const WORKSPACE_MAX_BYTES = 5 * 1024 * 1024;

/**
 * Check a workspace file before anything is written. Only "opencandle." keys
 * with JSON string values are taken, and custom scripts come in switched off:
 * a script is code, and code from a file someone sent you should not run
 * until you have read it and turned it on yourself.
 */
export function readWorkspace(text) {
  if (typeof text !== 'string' || text.length > WORKSPACE_MAX_BYTES) throw new Error('the file is too large to be a workspace');
  let payload;
  try {
    payload = JSON.parse(text);
  } catch {
    throw new Error('the file is not JSON');
  }
  if (!payload || payload.app !== 'opencandle' || payload.kind !== 'workspace' || !payload.entries || typeof payload.entries !== 'object') {
    throw new Error('this is not an OpenCandle workspace file');
  }
  const entries = {};
  let scripts = 0;
  for (const [key, value] of Object.entries(payload.entries)) {
    if (!key.startsWith(WORKSPACE_PREFIX) || typeof value !== 'string') continue;
    let parsed;
    try {
      parsed = JSON.parse(value);
    } catch {
      continue;
    }
    if (key === 'opencandle.scripts' && Array.isArray(parsed)) {
      parsed = parsed.filter((s) => s && typeof s.source === 'string').map((s) => ({ ...s, on: false }));
      scripts = parsed.length;
      entries[key] = JSON.stringify(parsed);
      continue;
    }
    entries[key] = value;
  }
  return { entries, scripts };
}

