#!/usr/bin/env node
// Builds dist/opencandle.html: the whole app in one file, no server, no Node.
// Open it in a browser and it talks to the public exchange APIs directly.

import { readFile, writeFile, mkdir } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const MODULES = [
  'lib/providers.js',
  'lib/security.js',
  'public/indicators.js',
  'public/paper.js',
  'public/scripts.js',
  'public/sandbox.js',
  'public/backtest.js',
  'public/screener.js',
  'public/workspace.js',
  'public/patterns.js',
  'public/chart.js',
  'public/i18n.js',
  'public/data.js',
  'public/app.js',
];

// The script sandbox's worker, as a classic script: the same modules, bundled
// the same way, run from a Blob URL (see public/sandbox.js). script-worker.js is
// the one source of the worker's logic in both modes.
const WORKER_MODULES = ['public/indicators.js', 'public/scripts.js', 'public/script-worker.js'];

const EXPORT_PATTERNS = [
  [/^export\s+(async\s+)?function\s+([A-Za-z0-9_$]+)/gm, (m, asyncKw, name) => `${asyncKw || ''}function ${name}`],
  [/^export\s+const\s+([A-Za-z0-9_$]+)/gm, (m, name) => `const ${name}`],
  [/^export\s+let\s+([A-Za-z0-9_$]+)/gm, (m, name) => `let ${name}`],
  [/^export\s+class\s+([A-Za-z0-9_$]+)/gm, (m, name) => `class ${name}`],
];

function transform(source) {
  const imported = [];
  let body = source
    .replace(/^import\s+\{([^}]+)\}\s+from\s+'([^']+)';?$/gm, (m, names, from) => {
      imported.push({ names: names.split(',').map((n) => n.trim()).filter(Boolean), from });
      return '';
    })
    .replace(/import\('\.\.\/lib\/providers\.js'\)/g, "Promise.resolve(__m['lib/providers.js'])")
    .replace(/import\('\.\.\/lib\/security\.js'\)/g, "Promise.resolve(__m['lib/security.js'])");

  const exported = new Set();
  for (const [pattern, replace] of EXPORT_PATTERNS) {
    body = body.replace(pattern, (m, ...rest) => {
      const args = rest.slice(0, -2); // drop offset and the full string
      const name = args[args.length - 1];
      exported.add(name);
      return replace(m, ...args);
    });
  }
  body = body.replace(/^export\s+\{([^}]+)\};?$/gm, (m, names) => {
    names.split(',').forEach((n) => exported.add(n.trim().split(/\s+as\s+/).pop()));
    return '';
  });
  return { body, imported, exported: [...exported] };
}

function moduleKey(from, currentDir) {
  const resolved = path.normalize(path.join(currentDir, from)).replace(/\\/g, '/');
  return resolved;
}

async function bundleModules(files) {
  const parts = [];
  for (const file of files) {
    const source = await readFile(path.join(ROOT, file), 'utf8');
    const { body, imported, exported } = transform(source);
    const dir = path.dirname(file);
    const prelude = imported
      .map(({ names, from }) => `const { ${names.join(', ')} } = __m['${moduleKey(from, dir)}'];`)
      .join('\n');
    parts.push(`__m['${file}'] = (function () {\n${prelude}\n${body}\nreturn { ${exported.join(', ')} };\n})();`);
  }
  return parts;
}

async function build() {
  // Every module app.js pulls in has to be bundled, or the single file breaks
  // at load. Fail the build instead of shipping that.
  const appSource = await readFile(path.join(ROOT, 'public/app.js'), 'utf8');
  for (const [, from] of appSource.matchAll(/^import\s+\{[^}]+\}\s+from\s+'([^']+)';?$/gm)) {
    const key = moduleKey(from, 'public');
    if (!MODULES.includes(key)) throw new Error(`build.mjs: ${key} is imported by app.js but not in MODULES`);
  }
  const parts = await bundleModules(MODULES);
  const workerParts = await bundleModules(WORKER_MODULES);
  // A worker has to know what it imports, the same as the page does.
  for (const file of WORKER_MODULES) {
    const source = await readFile(path.join(ROOT, file), 'utf8');
    for (const { from } of transform(source).imported) {
      const key = moduleKey(from, path.dirname(file));
      if (!WORKER_MODULES.includes(key)) throw new Error(`build.mjs: ${key} is imported by ${file} but not in WORKER_MODULES`);
    }
  }
  const workerSource = `'use strict';\nconst __m = {};\n${workerParts.join('\n\n')}\n`;
  // As a string literal inside the page's <script>: escape "<" so nothing in it
  // can close the script element.
  const workerLiteral = JSON.stringify(workerSource).replace(/</g, '\\u003c');

  const css = await readFile(path.join(ROOT, 'public/style.css'), 'utf8');
  const html = await readFile(path.join(ROOT, 'public/index.html'), 'utf8');
  const favicon = await readFile(path.join(ROOT, 'public/favicon.svg'), 'utf8');

  const bundle = `window.OPEN_CANDLE_DIRECT = true;\nwindow.__OC_WORKER_SRC = ${workerLiteral};\nconst __m = {};\n${parts.join('\n\n')}`;

  // Replacer functions, not strings: a string replacement would eat "$$" and
  // other "$" sequences that the bundled source legitimately contains.
  const out = html
    .replace('<link rel="stylesheet" href="/style.css" />', () => `<style>\n${css}\n</style>`)
    .replace('<link rel="icon" href="/favicon.svg" />', () => `<link rel="icon" href="data:image/svg+xml;base64,${Buffer.from(favicon).toString('base64')}" />`)
    // The single file runs from disk: no manifest or service worker to load there.
    .replace(/\s*<link rel="manifest"[^>]*>/, '')
    .replace('<script type="module" src="/app.js"></script>', () => `<script type="module">\n${bundle}\n</script>`);

  await mkdir(path.join(ROOT, 'dist'), { recursive: true });
  const target = path.join(ROOT, 'dist/opencandle.html');
  await writeFile(target, out);
  console.log(`wrote ${path.relative(ROOT, target)} (${(Buffer.byteLength(out) / 1024).toFixed(0)} KB)`);
}

build().catch((err) => {
  console.error(err);
  process.exit(1);
});
