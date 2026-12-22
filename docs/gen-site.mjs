#!/usr/bin/env node
/**
 * Build the documentation site in site/ from this repository's own markdown.
 *
 * The source of truth is the repository: README.md, docs/, CHANGELOG.md,
 * CONTRIBUTING.md, SECURITY.md, CODE_OF_CONDUCT.md and ROADMAP.md. Nothing on
 * the site is written twice, so the docs cannot drift from the repository.
 *
 * There is no static-site framework and no dependency: this file is a small
 * markdown renderer, a layout and a copy step. It also draws the module graph
 * from the same import scan docs/gen-architecture.mjs uses, so the architecture
 * page has a real diagram instead of a picture someone drew.
 *
 *   node docs/gen-site.mjs
 *
 * Writes site/. Commit the output; GitHub Pages serves it from main /site.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { scanModules } from './gen-architecture.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const out = path.join(root, 'site');
const REPO = 'https://github.com/Saferico/opencandle';
const SITE = 'https://saferico.github.io/opencandle/';

/* ------------------------------------------------------------------ pages */

const PAGES = [
  {
    file: 'index.html', src: 'README.md', nav: 'Overview', section: 'Start',
    title: 'OpenCandle — self-hosted candlestick charts, replay and paper trading',
    description: 'A charting workbench you run yourself: 31 indicators, eight chart types, bar replay, paper trading and a token security panel. No account, no API key, no cloud.',
  },
  {
    file: 'quickstart.html', src: 'docs/GUIDE.md', nav: 'Quickstart', section: 'Start',
    title: 'Quickstart and guide — OpenCandle',
    description: 'Install in one command, a worked example of replaying a day and paper trading it, the FAQ and troubleshooting.',
  },
  {
    file: 'architecture.html', src: 'docs/ARCHITECTURE.md', nav: 'Architecture', section: 'Reference',
    title: 'Architecture — OpenCandle',
    description: 'The module map and line counts, generated from the import statements in the repository.',
  },
  {
    file: 'comparison.html', src: 'docs/COMPARISON.md', nav: 'Comparison', section: 'Reference',
    title: 'Comparison with the alternatives — OpenCandle',
    description: 'How OpenCandle compares with TradingView, FX Replay, OpenTerminalUI, Freqtrade and others, with a source for every claim.',
  },
  {
    file: 'changelog.html', src: 'CHANGELOG.md', nav: 'Changelog', section: 'Reference',
    title: 'Changelog — OpenCandle',
    description: 'Every release, what changed in it and what was fixed.',
  },
  {
    file: 'roadmap.html', src: 'ROADMAP.md', nav: 'Roadmap', section: 'Reference',
    title: 'Roadmap — OpenCandle',
    description: 'What is being worked on, what is not planned, and why.',
  },
  {
    file: 'contributing.html', src: 'CONTRIBUTING.md', nav: 'Contributing', section: 'Project',
    title: 'Contributing — OpenCandle',
    description: 'How to run it, test it and send a change that fits the project.',
  },
  {
    file: 'security.html', src: 'SECURITY.md', nav: 'Security', section: 'Project',
    title: 'Security policy — OpenCandle',
    description: 'Supported versions, what is in scope, how to report a vulnerability privately, and what is already hardened.',
  },
  {
    file: 'code-of-conduct.html', src: 'CODE_OF_CONDUCT.md', nav: 'Code of conduct', section: 'Project',
    title: 'Code of conduct — OpenCandle',
    description: 'The Contributor Covenant 2.1, as adopted by this project.',
  },
];

const SECTIONS = ['Start', 'Reference', 'Project'];

/* ------------------------------------------------------- link rewriting */

const PAGE_FOR = new Map(PAGES.map((p) => [p.src, p.file]));

function rewrite(url) {
  if (/^(?:[a-z]+:)?\/\//i.test(url) || url.startsWith('#') || url.startsWith('mailto:')) return url;

  const [target, hash] = url.split('#');
  const anchor = hash ? `#${hash}` : '';
  const clean = target.replace(/^\.\//, '');

  if (PAGE_FOR.has(clean)) return PAGE_FOR.get(clean) + anchor;

  // The README exists in seven languages on GitHub; the site is English only.
  if (/^README\.[a-z-]+\.md$/i.test(clean)) return `${REPO}/blob/main/${clean}${anchor}`;

  // Screenshots, the hero recording and the demo video live next to the site.
  if (/^docs\/[\w.-]+\.(png|gif|jpe?g|mp4|webp)$/i.test(clean)) return `assets/${path.basename(clean)}${anchor}`;

  // The single-file build is published next to the site as well, so the link
  // opens the app instead of showing its source.
  if (clean === 'dist/opencandle.html') return `opencandle.html${anchor}`;

  if (clean === 'LICENSE') return `${REPO}/blob/main/LICENSE${anchor}`;

  return url;
}

/* ------------------------------------------------------------ inline md */

const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

// Escape text but leave tag-shaped HTML alone: the READMEs use <img>, <br> and
// <https://…> autolinks, and those are meant to be markup.
function escapeText(s) {
  return s
    .replace(/&(?!(?:#\d+|[a-z][a-z0-9]*);)/gi, '&amp;')
    .replace(/<(?![a-zA-Z/!])/g, '&lt;');
}

function inline(text) {
  const codes = [];
  let s = text.replace(/`([^`]+)`/g, (_, code) => {
    codes.push(code);
    return `\u0000${codes.length - 1}\u0000`;
  });

  s = escapeText(s);

  s = s.replace(/!\[([^\]]*)\]\(([^)\s]+)(?:\s+"[^"]*")?\)/g,
    (_, alt, url) => `<img src="${esc(rewrite(url))}" alt="${esc(alt.replace(/\u0000(\d+)\u0000/g, (m, n) => codes[n]))}" loading="lazy">`);

  s = s.replace(/\[((?:[^\[\]]|\[[^\]]*\])+)\]\(([^)\s]+)(?:\s+"[^"]*")?\)/g, (_, label, url) => {
    const href = rewrite(url);
    const external = /^https?:/i.test(href) ? ' rel="noopener"' : '';
    return `<a href="${esc(href)}"${external}>${label}</a>`;
  });

  s = s.replace(/<((?:https?|mailto):[^>\s]+)>/g, (_, url) => `<a href="${esc(url)}" rel="noopener">${esc(url)}</a>`);
  s = s.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
  s = s.replace(/(^|[\s(])\*([^*\n]+)\*(?=[\s).,;:!?]|$)/g, '$1<em>$2</em>');
  s = s.replace(/~~([^~]+)~~/g, '<del>$1</del>');

  return s.replace(/\u0000(\d+)\u0000/g, (_, n) => `<code>${esc(codes[n])}</code>`);
}

/* ------------------------------------------------------------ block md */

function slug(text) {
  return text
    .replace(/`([^`]+)`/g, '$1')
    .replace(/!\[[^\]]*\]\([^)]*\)/g, '')
    .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
    .toLowerCase()
    .replace(/[^a-z0-9\s-]/g, '')
    .trim()
    .replace(/\s+/g, '-');
}

const BLOCK_START = /^\s*(?:#{1,6}\s|```|~~~|>|[-*+]\s|\d+\.\s|<)/;

function renderBlocks(lines, ctx) {
  const html = [];
  const used = ctx.usedIds;
  let i = 0;

  while (i < lines.length) {
    const line = lines[i];

    if (/^\s*$/.test(line)) { i++; continue; }

    const fence = line.match(/^\s*(```+|~~~+)\s*([\w+#-]*)/);
    if (fence) {
      const marker = fence[1][0].repeat(fence[1].length);
      const lang = fence[2];
      const buf = [];
      i++;
      while (i < lines.length && !lines[i].trim().startsWith(marker)) { buf.push(lines[i]); i++; }
      i++;
      if (lang === 'mermaid' && ctx.graph) {
        html.push(ctx.graph);
      } else {
        const cls = lang ? ` class="language-${esc(lang)}"` : '';
        html.push(`<pre class="code"><code${cls}>${esc(buf.join('\n'))}</code></pre>`);
      }
      continue;
    }

    const heading = line.match(/^(#{1,6})\s+(.*?)\s*#*\s*$/);
    if (heading) {
      const level = heading[1].length;
      const text = heading[2];
      let id = slug(text) || `section-${used.size + 1}`;
      if (used.has(id)) {
        let n = 2;
        while (used.has(`${id}-${n}`)) n++;
        id = `${id}-${n}`;
      }
      used.add(id);
      html.push(`<h${level} id="${id}">${inline(text)}<a class="anchor" href="#${id}" aria-label="Link to this section">#</a></h${level}>`);
      i++;
      continue;
    }

    if (/^\s*(?:-{3,}|\*{3,}|_{3,})\s*$/.test(line)) { html.push('<hr>'); i++; continue; }

    if (/^\s*>/.test(line)) {
      const buf = [];
      while (i < lines.length && /^\s*>/.test(lines[i])) { buf.push(lines[i].replace(/^\s*>\s?/, '')); i++; }
      html.push(`<blockquote>${renderBlocks(buf, ctx)}</blockquote>`);
      continue;
    }

    // table: a header row, then a separator row of dashes and colons
    if (line.includes('|') && i + 1 < lines.length && /^\s*\|?[\s:|-]*-[\s:|-]*\|?\s*$/.test(lines[i + 1])) {
      const split = (row) => row.trim().replace(/^\|/, '').replace(/\|$/, '').split('|').map((cell) => cell.trim());
      const head = split(line);
      const align = split(lines[i + 1]).map((cell) => {
        const left = cell.startsWith(':');
        const right = cell.endsWith(':');
        if (left && right) return 'center';
        if (right) return 'right';
        return '';
      });
      i += 2;
      const rows = [];
      while (i < lines.length && lines[i].includes('|') && !/^\s*$/.test(lines[i])) {
        rows.push(split(lines[i]));
        i++;
      }
      const th = head.map((cell, n) => `<th${align[n] ? ` style="text-align:${align[n]}"` : ''}>${inline(cell)}</th>`).join('');
      const tb = rows.map((row) => `<tr>${row.map((cell, n) => `<td${align[n] ? ` style="text-align:${align[n]}"` : ''}>${inline(cell)}</td>`).join('')}</tr>`).join('\n');
      html.push(`<div class="table-wrap"><table><thead><tr>${th}</tr></thead><tbody>\n${tb}\n</tbody></table></div>`);
      continue;
    }

    const list = line.match(/^(\s*)([-*+]|\d+\.)\s+/);
    if (list) {
      const ordered = /\d/.test(list[2]);
      const items = [];
      let current = null;
      const baseIndent = list[1].length;
      while (i < lines.length) {
        const row = lines[i];
        const m = row.match(/^(\s*)([-*+]|\d+\.)\s+(.*)$/);
        if (m && m[1].length <= baseIndent + 2) {
          if (current !== null) items.push(current);
          current = m[3];
          i++;
          continue;
        }
        if (/^\s*$/.test(row) || !current) break;
        if (!/^\s{2,}\S/.test(row) && !/^\s{2,}/.test(row)) break;
        current += ` ${row.trim()}`;
        i++;
      }
      if (current !== null) items.push(current);
      const tag = ordered ? 'ol' : 'ul';
      const body = items.map((item) => {
        const task = item.match(/^\[([ xX])\]\s+(.*)$/);
        if (task) {
          const checked = task[1].toLowerCase() === 'x' ? ' checked' : '';
          return `<li class="task"><input type="checkbox" disabled${checked}> ${inline(task[2])}</li>`;
        }
        return `<li>${inline(item)}</li>`;
      }).join('\n');
      html.push(`<${tag}>\n${body}\n</${tag}>`);
      continue;
    }

    if (/^\s*</.test(line)) {
      const buf = [];
      while (i < lines.length && !/^\s*$/.test(lines[i])) { buf.push(lines[i]); i++; }
      html.push(buf.join('\n'));
      continue;
    }

    const buf = [];
    while (i < lines.length && !/^\s*$/.test(lines[i]) && !(buf.length && BLOCK_START.test(lines[i]))) {
      buf.push(lines[i]);
      i++;
    }
    html.push(`<p>${inline(buf.join(' '))}</p>`);
  }

  return html.join('\n');
}

/* -------------------------------------------------------- module graph */

const FOLDER_COLOR = { root: '#475569', public: '#2563eb', lib: '#059669', scripts: '#b45309' };

function graphSvg(mods) {
  const byFile = new Map(mods.map((m) => [m.file, m]));
  const level = new Map();

  const visit = (file, stack = new Set()) => {
    if (level.has(file)) return level.get(file);
    if (stack.has(file)) return 0;
    stack.add(file);
    const m = byFile.get(file);
    let value = 0;
    for (const dep of m.deps) {
      if (byFile.has(dep)) value = Math.max(value, visit(dep, stack) + 1);
    }
    stack.delete(file);
    level.set(file, value);
    return value;
  };
  for (const m of mods) visit(m.file);

  const maxLevel = Math.max(...[...level.values()]);
  const columns = new Map();
  for (const m of mods) {
    const col = maxLevel - level.get(m.file);
    if (!columns.has(col)) columns.set(col, []);
    columns.get(col).push(m);
  }

  const nodeW = 170;
  const nodeH = 32;
  const gapY = 14;
  const gapX = 54;
  const pad = 18;
  const rows = Math.max(...[...columns.values()].map((list) => list.length));
  const width = pad * 2 + (maxLevel + 1) * nodeW + maxLevel * gapX;
  const height = pad * 2 + rows * (nodeH + gapY) - gapY;

  // Order each column by the average position of the modules it imports, so
  // the arrows cross as little as possible. Right to left, because every
  // arrow points from a module to something in a column further right.
  const rowOf = new Map();
  for (const col of [...columns.keys()].sort((a, b) => b - a)) {
    const list = columns.get(col);
    const centre = (m) => {
      const rows = m.deps.map((dep) => rowOf.get(dep)).filter((row) => row !== undefined);
      return rows.length ? rows.reduce((total, row) => total + row, 0) / rows.length : Number.MAX_SAFE_INTEGER;
    };
    list.sort((a, b) => centre(a) - centre(b) || a.file.localeCompare(b.file));
    list.forEach((m, row) => rowOf.set(m.file, row));
  }

  const pos = new Map();
  for (const [col, list] of columns) {
    const x = pad + col * (nodeW + gapX);
    const total = list.length * (nodeH + gapY) - gapY;
    const top = pad + (height - pad * 2 - total) / 2;
    list.forEach((m, n) => pos.set(m.file, { x, y: top + n * (nodeH + gapY) }));
  }

  const parts = [];
  parts.push(`<svg class="graph" viewBox="0 0 ${width} ${height}" role="img" aria-labelledby="graph-title" xmlns="http://www.w3.org/2000/svg">`);
  parts.push('<title id="graph-title">Module map: files in this repository and the imports between them, generated from the source</title>');

  for (const m of mods) {
    const from = pos.get(m.file);
    for (const dep of m.deps) {
      const to = pos.get(dep);
      if (!to) continue;
      const x1 = from.x + nodeW;
      const y1 = from.y + nodeH / 2;
      const x2 = to.x;
      const y2 = to.y + nodeH / 2;
      const mid = (x1 + x2) / 2;
      parts.push(`<path class="edge" d="M${x1} ${y1} C${mid} ${y1} ${mid} ${y2} ${x2} ${y2}" fill="none" stroke="currentColor" stroke-width="1.2" opacity="0.35"/>`);
    }
  }

  for (const m of mods) {
    const { x, y } = pos.get(m.file);
    const folder = m.file.includes('/') ? m.file.split('/')[0] : 'root';
    const color = FOLDER_COLOR[folder] || '#475569';
    const label = m.file.split('/').pop();
    parts.push(`<g><rect x="${x}" y="${y}" width="${nodeW}" height="${nodeH}" rx="6" fill="var(--bg-soft)" stroke="${color}" stroke-width="1.3"/>`);
    parts.push(`<text x="${x + nodeW / 2}" y="${y + nodeH / 2 + 4}" text-anchor="middle" font-family="ui-monospace, SFMono-Regular, Menlo, monospace" font-size="12" fill="currentColor">${esc(label)}</text></g>`);
  }

  parts.push('</svg>');
  return parts.join('\n');
}

/* ---------------------------------------------------------------- layout */

function layout(page, body, ctx) {
  const nav = SECTIONS.map((section) => {
    const items = PAGES.filter((p) => p.section === section)
      .map((p) => `<li><a href="${p.file}"${p.file === page.file ? ' class="on" aria-current="page"' : ''}>${esc(p.nav)}</a></li>`)
      .join('');
    return `<div class="nav-group"><p class="nav-title">${section}</p><ul>${items}</ul></div>`;
  }).join('\n');

  const index = PAGES.findIndex((p) => p.file === page.file);
  const prev = index > 0 ? PAGES[index - 1] : null;
  const next = index < PAGES.length - 1 ? PAGES[index + 1] : null;
  const pager = `<nav class="pager">
  ${prev ? `<a class="prev" href="${prev.file}"><span>Previous</span>${esc(prev.nav)}</a>` : '<span></span>'}
  ${next ? `<a class="next" href="${next.file}"><span>Next</span>${esc(next.nav)}</a>` : '<span></span>'}
</nav>`;

  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(page.title)}</title>
<meta name="description" content="${esc(page.description)}">
<link rel="canonical" href="${SITE}${page.file}">
<link rel="icon" href="assets/favicon.svg">
<link rel="stylesheet" href="style.css">
<meta name="color-scheme" content="light dark">
</head>
<body>
<header class="top">
  <a class="brand" href="index.html"><img src="assets/favicon.svg" alt="" width="22" height="22"> OpenCandle</a>
  <nav class="top-nav">
    <a href="quickstart.html">Quickstart</a>
    <a href="architecture.html">Architecture</a>
    <a href="${REPO}">GitHub</a>
  </nav>
</header>
<div class="shell">
  <aside class="side">
    ${nav}
    <p class="side-note">MIT licensed. No account, no API key, no cloud.</p>
  </aside>
  <main class="content">
    <article class="md">
${body}
    </article>
    ${pager}
    <footer class="foot">
      <p>Generated from <a href="${REPO}">the repository</a> by <code>node docs/gen-site.mjs</code>.
      Edit the markdown, not this page. <a href="${REPO}/blob/main/${page.src}">Source of this page</a>.</p>
      <p>OpenCandle is MIT licensed. Before you trade a token, check the contract: <a href="https://saferico.com">SaferICO</a> reviews token and protocol code.</p>
    </footer>
  </main>
</div>
</body>
</html>
`;
}

/* ------------------------------------------------------------------ css */

const CSS = `:root {
  --bg: #ffffff;
  --bg-soft: #f6f7f9;
  --bg-code: #f4f5f7;
  --fg: #17191c;
  --fg-soft: #5b6169;
  --line: #e3e5e9;
  --accent: #1f6feb;
  --accent-soft: #e8f0fe;
  --green: #1a7f37;
}
@media (prefers-color-scheme: dark) {
  :root {
    --bg: #0d1117;
    --bg-soft: #12181f;
    --bg-code: #161d26;
    --fg: #e6e9ee;
    --fg-soft: #9aa4b2;
    --line: #232a34;
    --accent: #6ea8fe;
    --accent-soft: #16233a;
    --green: #3fb950;
  }
}
* { box-sizing: border-box; }
html { -webkit-text-size-adjust: 100%; }
body {
  margin: 0;
  background: var(--bg);
  color: var(--fg);
  font: 16px/1.65 -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif;
}
a { color: var(--accent); text-decoration: none; }
a:hover { text-decoration: underline; }
code, pre, kbd { font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; font-size: 0.9em; }
code { background: var(--bg-code); padding: 0.12em 0.35em; border-radius: 4px; }
pre.code {
  background: var(--bg-code);
  border: 1px solid var(--line);
  border-radius: 8px;
  padding: 14px 16px;
  overflow-x: auto;
  line-height: 1.5;
}
pre.code code { background: none; padding: 0; font-size: 0.88em; }
.top {
  position: sticky; top: 0; z-index: 10;
  display: flex; align-items: center; justify-content: space-between;
  gap: 16px; padding: 12px 24px;
  background: color-mix(in srgb, var(--bg) 88%, transparent);
  backdrop-filter: blur(8px);
  border-bottom: 1px solid var(--line);
}
.brand { display: flex; align-items: center; gap: 8px; font-weight: 650; color: var(--fg); letter-spacing: -0.01em; }
.brand:hover { text-decoration: none; }
.top-nav { display: flex; gap: 18px; font-size: 0.92rem; }
.shell {
  display: grid;
  grid-template-columns: 230px minmax(0, 1fr);
  gap: 44px;
  max-width: 1180px;
  margin: 0 auto;
  padding: 32px 24px 80px;
}
.side { position: sticky; top: 72px; align-self: start; font-size: 0.92rem; }
.nav-group { margin-bottom: 22px; }
.nav-title { margin: 0 0 6px; font-size: 0.72rem; letter-spacing: 0.08em; text-transform: uppercase; color: var(--fg-soft); }
.side ul { list-style: none; margin: 0; padding: 0; }
.side li { margin: 2px 0; }
.side a { display: block; padding: 4px 10px; border-radius: 6px; color: var(--fg-soft); }
.side a:hover { background: var(--bg-soft); color: var(--fg); text-decoration: none; }
.side a.on { background: var(--accent-soft); color: var(--accent); font-weight: 600; }
.side-note { margin-top: 28px; font-size: 0.8rem; color: var(--fg-soft); border-top: 1px solid var(--line); padding-top: 14px; }
.content { min-width: 0; max-width: 860px; }
.md h1 { font-size: 2rem; line-height: 1.2; letter-spacing: -0.02em; margin: 0 0 16px; }
.md h2 { font-size: 1.42rem; line-height: 1.3; margin: 44px 0 14px; padding-bottom: 8px; border-bottom: 1px solid var(--line); letter-spacing: -0.01em; }
.md h3 { font-size: 1.12rem; margin: 28px 0 10px; }
.md h4 { font-size: 1rem; margin: 22px 0 8px; }
.md p { margin: 0 0 16px; }
.md ul, .md ol { margin: 0 0 18px; padding-left: 22px; }
.md li { margin: 5px 0; }
.md li.task { list-style: none; margin-left: -20px; }
.md img { max-width: 100%; height: auto; border-radius: 8px; }
.md hr { border: 0; border-top: 1px solid var(--line); margin: 32px 0; }
.md blockquote { margin: 0 0 18px; padding: 2px 16px; border-left: 3px solid var(--accent); color: var(--fg-soft); }
.md .anchor { margin-left: 8px; opacity: 0; font-weight: 400; color: var(--fg-soft); }
.md h2:hover .anchor, .md h3:hover .anchor, .md h1:hover .anchor { opacity: 1; }
.table-wrap { overflow-x: auto; margin: 0 0 20px; }
.md table { border-collapse: collapse; width: 100%; font-size: 0.94rem; }
.md th, .md td { border: 1px solid var(--line); padding: 8px 12px; vertical-align: top; text-align: left; }
.md th { background: var(--bg-soft); font-weight: 600; }
.md tbody tr:nth-child(even) { background: color-mix(in srgb, var(--bg-soft) 55%, transparent); }
.graph { width: 100%; height: auto; color: var(--fg-soft); background: var(--bg-soft); border: 1px solid var(--line); border-radius: 8px; padding: 10px; margin: 4px 0 20px; }
.pager { display: flex; justify-content: space-between; gap: 16px; margin: 48px 0 0; padding-top: 20px; border-top: 1px solid var(--line); font-size: 0.94rem; }
.pager a { display: flex; flex-direction: column; gap: 2px; }
.pager a span { font-size: 0.75rem; text-transform: uppercase; letter-spacing: 0.07em; color: var(--fg-soft); }
.pager .next { text-align: right; margin-left: auto; }
.foot { margin-top: 40px; font-size: 0.86rem; color: var(--fg-soft); }
.foot p { margin: 6px 0; }
@media (max-width: 880px) {
  .shell { grid-template-columns: 1fr; gap: 24px; padding: 20px 18px 60px; }
  .side { position: static; display: grid; grid-template-columns: repeat(auto-fit, minmax(140px, 1fr)); gap: 8px 18px; }
  .side-note { display: none; }
  .md h1 { font-size: 1.7rem; }
  .md h2 { font-size: 1.28rem; }
}
`;

/* ----------------------------------------------------------------- build */

const graph = graphSvg(scanModules());

fs.rmSync(out, { recursive: true, force: true });
fs.mkdirSync(path.join(out, 'assets'), { recursive: true });

let pages = 0;
for (const page of PAGES) {
  const srcPath = path.join(root, page.src);
  const markdown = fs.readFileSync(srcPath, 'utf8');
  const ctx = { usedIds: new Set(), graph: page.file === 'index.html' || page.file === 'architecture.html' ? graph : null };
  const body = renderBlocks(markdown.split('\n'), ctx)
    // Raw HTML in the markdown (the screenshot <img> tags) needs the same
    // rewriting as the markdown links, or the site points at docs/.
    .replace(/(\s(?:src|href))="([^"]*)"/g, (match, attr, url) => `${attr}="${rewrite(url)}"`);
  fs.writeFileSync(path.join(out, page.file), layout(page, body, ctx));
  pages++;
}

// Images, the hero recording and the demo video, straight from docs/.
let assets = 0;
for (const name of fs.readdirSync(path.join(root, 'docs'))) {
  if (!/\.(png|gif|jpe?g|mp4|webp|svg)$/i.test(name)) continue;
  fs.copyFileSync(path.join(root, 'docs', name), path.join(out, 'assets', name));
  assets++;
}
fs.copyFileSync(path.join(root, 'public', 'favicon.svg'), path.join(out, 'assets', 'favicon.svg'));
assets++;

// The single-file build, published beside the docs so "open it without Node"
// is one click instead of a clone.
const single = path.join(root, 'dist', 'opencandle.html');
if (fs.existsSync(single)) {
  fs.copyFileSync(single, path.join(out, 'opencandle.html'));
} else {
  console.warn('gen-site: dist/opencandle.html is missing, run `npm run build` first; the site links to it.');
}

fs.writeFileSync(path.join(out, 'style.css'), CSS);

// Pages runs Jekyll on a branch deploy unless it is told not to.
fs.writeFileSync(path.join(out, '.nojekyll'), '');

const urls = PAGES.map((p) => `  <url><loc>${SITE}${p.file}</loc><changefreq>weekly</changefreq></url>`).join('\n');
fs.writeFileSync(path.join(out, 'sitemap.xml'),
  `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls}\n</urlset>\n`);

fs.writeFileSync(path.join(out, '404.html'), layout(
  { file: '404.html', src: 'README.md', nav: 'Not found', title: 'Page not found — OpenCandle', description: 'That page is not here.' },
  '<h1>Page not found</h1><p>That page is not here. Start from the <a href="index.html">overview</a>, or the <a href="quickstart.html">quickstart</a>.</p>',
  { usedIds: new Set(), graph: null },
));

console.log(`gen-site: ${pages} pages, ${assets} assets and the single-file build in site/`);
