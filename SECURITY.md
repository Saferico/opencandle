# Security policy

OpenCandle runs on your machine and holds no accounts, no keys and no funds. That lowers the stakes but does not remove them: it serves a page, proxies market data, renders third-party strings into the DOM, and can start a local process. Problems in those paths are worth reporting.

## Supported versions

| Version | Supported |
| --- | --- |
| 0.3.x | Yes, the current release |
| 0.2.x | Fixes are made on the current release only; a report that also affects 0.3.x is fixed there |
| 0.1.x and older | No |

The `main` branch is where fixes land, and every release is tagged. If you are running a clone, check that the commit you reproduced on is in a supported release.

## Reporting a vulnerability

Report privately through GitHub's private vulnerability reporting on this repository:

<https://github.com/Saferico/opencandle/security/advisories/new>

Do not open a public issue for a security problem, and do not post a working exploit anywhere public before a fix is out. A private advisory is visible only to you and the maintainers.

Useful in the report:

- the version or commit, the Node version and the browser you used;
- what you did, step by step, and what you expected;
- what actually happened, and the impact as you see it;
- the smallest reproduction you have, and whether it needs a hostile exchange, a hostile scanner answer, a malicious `localStorage` value, or only a normal visit.

If the problem is in a third-party API whose answer OpenCandle displays (DexScreener, GoPlus, honeypot.is, an exchange), report it to that service. If OpenCandle mishandles their answer, that part is ours.

## What happens next

- We aim to answer within seven days. That is a best effort from a small project, not a service level.
- We reproduce first. A report that cannot be reproduced gets a question, not a fix.
- A fix ships with a regression test where the behaviour can be tested, and the advisory names the version that carries it.
- You are credited in the advisory unless you ask not to be.

There is no bug bounty. This is an unpaid, self-hosted project with no revenue attached to it, and saying so is more honest than implying a payout that does not exist.

## Scope

In scope:

- `server.js`: request routing, static file serving, the candle proxy, the Server-Sent Events relay, Host header handling.
- `lib/providers.js`: the exchange adapters and the symbol search.
- `lib/security.js` and `lib/audit-mcp.js`: the token checks, the caching, and the optional local engine invocation.
- `public/`: the chart, indicators, paper ledger, script runner and the page that renders third-party strings.
- `build.mjs` and `dist/opencandle.html`: the single-file build.
- `.github/workflows/`: the CI and publish pipelines.

Out of scope:

- Anything that needs an attacker who already runs code on your machine or has your filesystem.
- Rate limits and availability of third-party APIs.
- The correctness or freshness of third-party data. The panel says `unknown` when its sources do not answer; a wrong answer from a source is that source's bug.
- Missing browser security headers that are documented rather than fixed, unless you can show a concrete exploit path.
- Self-XSS, and findings that require pasting an exploit into your own console.

## Hardening that already exists

These are the properties a report should not be able to break. If you can break one, that is a vulnerability:

- Exchange and scanner strings are escaped before they reach the page.
- The server answers only to `localhost` and `127.0.0.1` Host headers when bound to loopback, and sends `nosniff`, `DENY` framing and `no-referrer`.
- Only well-formed contract addresses are sent to the external checkers, URL-encoded.
- The local audit engine is looked up and executed as a program you configured. It is never downloaded at runtime.
- The app cannot place a real order: there is no exchange key, no signed request and no code path that sends one.
