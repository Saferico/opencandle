// The installed app (service worker) and the single-file build must carry every
// module the page loads, or one of them breaks when a file is added.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile, readdir } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));

test('the service worker caches every module in public/', async () => {
  const sw = await readFile(path.join(root, 'public/sw.js'), 'utf8');
  const files = (await readdir(path.join(root, 'public'))).filter((f) => f.endsWith('.js') && f !== 'sw.js');
  for (const file of files) assert.ok(sw.includes(`'/${file}'`), `sw.js does not cache /${file}`);
});

test('the build bundles every module app.js imports', async () => {
  const build = await readFile(path.join(root, 'build.mjs'), 'utf8');
  const app = await readFile(path.join(root, 'public/app.js'), 'utf8');
  for (const [, from] of app.matchAll(/^import\s+\{[^}]+\}\s+from\s+'\.\/([^']+)';?$/gm)) {
    assert.ok(build.includes(`'public/${from}'`), `build.mjs does not bundle public/${from}`);
  }
});
