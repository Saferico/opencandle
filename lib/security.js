// Token risk checks from free, keyless public APIs:
//   DexScreener  - which token is this symbol, on which chain, how liquid, how old
//   GoPlus       - contract and holder risk (honeypot flags, taxes, mint, LP lock)
//   honeypot.is  - a buy/sell simulation with taxes and flags
// Nothing here is a security audit and nothing is invented: a check that no
// source answered is reported as "unknown".

const TIMEOUT_MS = 12000;
const CACHE_TTL_MS = 5 * 60 * 1000;
const RESOLVE_TTL_MS = 10 * 60 * 1000;
const USER_AGENT = 'opencandle/0.1 (+https://github.com/Saferico/opencandle)';

// DexScreener names chains; GoPlus wants numbers (or the solana endpoint).
export const CHAINS = {
  ethereum: { id: 1, label: 'Ethereum' },
  bsc: { id: 56, label: 'BNB Chain' },
  polygon: { id: 137, label: 'Polygon' },
  arbitrum: { id: 42161, label: 'Arbitrum' },
  optimism: { id: 10, label: 'Optimism' },
  base: { id: 8453, label: 'Base' },
  avalanche: { id: 43114, label: 'Avalanche' },
  fantom: { id: 250, label: 'Fantom' },
  gnosis: { id: 100, label: 'Gnosis' },
  zksync: { id: 324, label: 'zkSync' },
  linea: { id: 59144, label: 'Linea' },
  mantle: { id: 5000, label: 'Mantle' },
  scroll: { id: 534352, label: 'Scroll' },
  blast: { id: 81457, label: 'Blast' },
  cronos: { id: 25, label: 'Cronos' },
  sonic: { id: 146, label: 'Sonic' },
  berachain: { id: 80094, label: 'Berachain' },
  unichain: { id: 130, label: 'Unichain' },
  worldchain: { id: 480, label: 'World Chain' },
  solana: { id: null, label: 'Solana' },
};

export function chainInfo(chainId) {
  return CHAINS[String(chainId || '').toLowerCase()] || { id: null, label: `chain ${chainId}` };
}

const cache = new Map();
const resolveCache = new Map();
const CACHE_MAX = 500;

/** Set a cache entry, dropping expired entries and the oldest one when full, so memory stays bounded. */
function put(map, key, value, ttl) {
  const now = Date.now();
  for (const [k, v] of map) if (now - v.at > ttl) map.delete(k);
  while (map.size >= CACHE_MAX) map.delete(map.keys().next().value);
  map.set(key, { at: now, ...value });
}

/** GoPlus flags are '1' / '0' on EVM and { status: '1' } on Solana; anything else is unknown, never 'no'. */
export function flag(value) {
  const s = value && typeof value === 'object' ? value.status : value;
  if (s === '1' || s === 1 || s === true) return true;
  if (s === '0' || s === 0 || s === false) return false;
  return null;
}

/** A contract address worth sending to a scanner: 0x + 40 hex, or a base58 Solana mint. */
export function isContractAddress(address) {
  const a = String(address || '');
  return /^0x[0-9a-fA-F]{40}$/.test(a) || /^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(a);
}

const BURN_ADDRESSES = [
  '0x0000000000000000000000000000000000000000',
  '0x000000000000000000000000000000000000dead',
  '0xdead000000000000000042069420694206942069',
];

const num = (v) => {
  if (v === null || v === undefined || v === '') return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
};

async function getJSON(url) {
  const res = await fetch(url, { headers: { 'user-agent': USER_AGENT }, signal: AbortSignal.timeout(TIMEOUT_MS) });
  if (res.status === 429) throw Object.assign(new Error('rate limited'), { rateLimited: true });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json();
}

/** Strip a quote asset from an exchange symbol: PEPEUSDT -> PEPE. */
export function baseAsset(symbol) {
  const raw = String(symbol || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
  for (const quote of ['FDUSD', 'USDT', 'USDC', 'BUSD', 'TUSD', 'USD', 'EUR', 'TRY', 'BTC', 'ETH', 'BNB']) {
    if (raw.length > quote.length && raw.endsWith(quote)) return raw.slice(0, -quote.length);
  }
  return raw;
}

/** Choose the deepest pair whose base token matches the symbol we are charting. */
export function pickPair(pairs, base) {
  if (!Array.isArray(pairs) || !pairs.length) return null;
  const matching = pairs.filter((p) => p && p.baseToken && String(p.baseToken.symbol || '').toUpperCase() === String(base).toUpperCase());
  const pool = matching.length ? matching : pairs;
  const scored = pool
    .map((p) => ({ pair: p, liquidity: num(p.liquidity && p.liquidity.usd) || 0 }))
    .sort((a, b) => b.liquidity - a.liquidity);
  return scored.length ? scored[0].pair : null;
}

export function parseGoPlus(payload, address) {
  const result = payload && payload.result;
  if (!result || typeof result !== 'object') return null;
  const key = Object.keys(result).find((k) => k.toLowerCase() === String(address).toLowerCase());
  const data = key ? result[key] : Object.values(result)[0];
  if (!data || typeof data !== 'object') return null;
  const holders = Array.isArray(data.holders) ? data.holders : [];
  const top10 = holders.slice(0, 10).reduce((sum, h) => sum + (num(h.percent) || 0), 0);
  const lpHolders = Array.isArray(data.lp_holders) ? data.lp_holders : [];
  const lpTotal = lpHolders.reduce((sum, h) => sum + (num(h.percent) || 0), 0);
  // LP sent to a burn address is as good as locked: nobody can pull it.
  const burned = (address) => BURN_ADDRESSES.includes(String(address || '').toLowerCase());
  const lpLocked = lpHolders
    .filter((h) => String(h.is_locked) === '1' || burned(h.address) || burned(h.holder))
    .reduce((sum, h) => sum + (num(h.percent) || 0), 0);
  return {
    source: 'GoPlus',
    isHoneypot: flag(data.is_honeypot),
    buyTax: num(data.buy_tax),
    sellTax: num(data.sell_tax),
    mintable: flag(data.is_mintable ?? data.mintable),
    canTakeBackOwnership: flag(data.can_take_back_ownership),
    ownerChangeBalance: flag(data.owner_change_balance ?? data.balance_mutable_authority),
    hiddenOwner: flag(data.hidden_owner),
    pausable: flag(data.transfer_pausable ?? data.freezable),
    proxy: flag(data.is_proxy),
    openSource: flag(data.is_open_source),
    holderCount: num(data.holder_count),
    top10Percent: holders.length ? top10 : null,
    lpLockedPercent: lpTotal > 0 ? (lpLocked / lpTotal) * 100 : null,
    creatorPercent: num(data.creator_percent),
    buyTaxLabel: data.buy_tax == null ? 'unknown' : `${(Number(data.buy_tax) * 100).toFixed(1)}%`,
  };
}

export function parseHoneypot(payload) {
  if (!payload || typeof payload !== 'object') return null;
  const simulation = payload.simulationResult || {};
  const honeypotResult = payload.honeypotResult || {};
  return {
    source: 'honeypot.is',
    isHoneypot: honeypotResult.isHoneypot === true,
    simulationSuccess: payload.simulationSuccess === true,
    buyTax: num(simulation.buyTax),
    sellTax: num(simulation.sellTax),
    risk: (payload.summary && payload.summary.risk) || null,
    flags: Array.isArray(payload.flags) ? payload.flags.map((f) => String(f)) : [],
    openSource: payload.contractCode ? payload.contractCode.openSource === true : null,
    proxy: payload.contractCode ? payload.contractCode.isProxy === true : null,
    holders: num(payload.token && payload.token.totalHolders),
  };
}

export function parseDexScreener(payload) {
  const pair = payload && payload.pair;
  if (!pair) return null;
  return {
    chainId: pair.chainId,
    dexId: pair.dexId,
    pairAddress: pair.pairAddress,
    baseSymbol: pair.baseToken && pair.baseToken.symbol,
    baseName: pair.baseToken && pair.baseToken.name,
    address: pair.baseToken && pair.baseToken.address,
    quoteSymbol: pair.quoteToken && pair.quoteToken.symbol,
    liquidityUsd: num(pair.liquidity && pair.liquidity.usd),
    volume24h: num(pair.volume && pair.volume.h24),
    priceUsd: num(pair.priceUsd),
    createdAt: num(pair.pairCreatedAt),
  };
}

function check(id, label, status, value, source) {
  return { id, label, status, value, source };
}

const pct = (v, digits = 1) => (v == null ? 'unknown' : `${(v * 100).toFixed(digits)}%`);

/** Turn the raw sources into one report with a plain verdict. */
export function composeReport({ symbol, dex, goplus, honeypot, errors = [], checkedAt = Date.now(), referencePrice = null }) {
  const checks = [];
  const notes = [];

  // A symbol like BTCUSDT has no DEX contract of its own, and the name search
  // will happily return somebody else's "BTC" token. Reporting that token's
  // taxes and holders as if they described the charted asset is worse than
  // saying nothing, so a price mismatch ends the report here.
  if (dex && dex.priceMatched === false) {
    const chain = chainInfo(dex.chainId).label;
    return {
      symbol,
      token: {
        address: dex.address,
        chainId: dex.chainId,
        chain,
        name: dex.baseName,
        dex: dex.dexId,
        pairAddress: dex.pairAddress,
        priceUsd: dex.priceUsd,
        liquidityUsd: dex.liquidityUsd,
        createdAt: dex.createdAt,
      },
      verdict: 'unknown',
      identityMismatch: true,
      summary: `The closest DEX match is ${dex.baseName || 'a token'} on ${chain}, trading at ${dex.priceUsd ?? 'an unknown price'}. That is not the price on your chart (${referencePrice ?? 'unknown'}), so it is a different token and nothing here was checked. This panel only checks tokens that have a DEX pair trading at the chart price.`,
      checks: [
        check('identity', 'Same token as the chart', 'warn', `pair price ${dex.priceUsd ?? 'unknown'} does not match the chart price ${referencePrice ?? 'unknown'}`, 'DexScreener'),
      ],
      sources: [
        { name: 'DexScreener', ok: true },
        { name: 'GoPlus', ok: false, error: 'not run: the DEX match is a different token' },
        { name: 'honeypot.is', ok: false, error: 'not run: the DEX match is a different token' },
      ],
      notes,
      checkedAt,
      disclaimer: 'Free public checks, not an audit. Unknown means no source answered.',
    };
  }

  if (dex) {
    checks.push(
      check(
        'identity',
        'Same token as the chart',
        dex.priceMatched === false ? 'warn' : dex.priceMatched === true ? 'ok' : 'unknown',
        dex.priceMatched === false
          ? `pair price ${dex.priceUsd ?? 'unknown'} does not match the chart price ${referencePrice ?? 'unknown'}`
          : dex.priceMatched === true
            ? `pair price ${dex.priceUsd} matches the chart`
            : 'no reference price to compare',
        'DexScreener',
      ),
    );
  }

  const honeypotFlag = (honeypot && honeypot.isHoneypot) || (goplus && goplus.isHoneypot === true) || false;
  // A failed simulation or a missing GoPlus flag is no answer, not a pass.
  const honeypotKnown = honeypotFlag || (honeypot && honeypot.simulationSuccess) || (goplus && goplus.isHoneypot != null);
  if (honeypotKnown) {
    checks.push(
      check(
        'honeypot',
        'Honeypot (can you sell?)',
        honeypotFlag ? 'bad' : 'ok',
        honeypotFlag ? 'simulated sell blocked' : honeypot && honeypot.simulationSuccess ? 'a sell went through in simulation' : 'not flagged as a honeypot',
        [honeypot && (honeypot.simulationSuccess || honeypot.isHoneypot) && honeypot.source, goplus && goplus.isHoneypot != null && goplus.source].filter(Boolean).join(', '),
      ),
    );
  } else {
    checks.push(check('honeypot', 'Honeypot (can you sell?)', 'unknown', 'no source answered', '-'));
  }

  const sellTax = honeypot && honeypot.sellTax != null ? honeypot.sellTax / 100 : goplus && goplus.sellTax != null ? goplus.sellTax : null;
  const buyTax = honeypot && honeypot.buyTax != null ? honeypot.buyTax / 100 : goplus && goplus.buyTax != null ? goplus.buyTax : null;
  if (sellTax != null || buyTax != null) {
    const worst = Math.max(sellTax ?? 0, buyTax ?? 0);
    checks.push(
      check(
        'taxes',
        'Buy / sell tax',
        worst >= 0.1 ? 'bad' : worst >= 0.03 ? 'warn' : 'ok',
        `buy ${pct(buyTax)} · sell ${pct(sellTax)}`,
        [honeypot && (honeypot.sellTax != null || honeypot.buyTax != null) && honeypot.source, goplus && (goplus.sellTax != null || goplus.buyTax != null) && goplus.source]
          .filter(Boolean)
          .join(', '),
      ),
    );
  } else {
    checks.push(check('taxes', 'Buy / sell tax', 'unknown', 'no source answered', '-'));
  }

  if (goplus) {
    const dangerous = [
      goplus.canTakeBackOwnership && 'ownership can be taken back',
      goplus.ownerChangeBalance && 'owner can change balances',
      goplus.hiddenOwner && 'hidden owner',
    ].filter(Boolean);
    const soft = [goplus.pausable && 'transfers can be paused'].filter(Boolean);
    const ownerKnown = [goplus.canTakeBackOwnership, goplus.ownerChangeBalance, goplus.hiddenOwner, goplus.pausable].some((v) => v != null);
    checks.push(
      check(
        'owner',
        'Owner privileges',
        dangerous.length ? 'bad' : soft.length ? 'warn' : ownerKnown ? 'ok' : 'unknown',
        [...dangerous, ...soft].join(', ') || (ownerKnown ? 'none reported' : 'not reported'),
        goplus.source,
      ),
    );
    checks.push(
      check('mint', 'Mint authority', goplus.mintable == null ? 'unknown' : goplus.mintable ? 'warn' : 'ok', goplus.mintable == null ? 'not reported' : goplus.mintable ? 'owner can mint new tokens' : 'no mint authority', goplus.source),
    );
    if (goplus.top10Percent != null) {
      checks.push(
        check(
          'holders',
          'Top 10 holders',
          goplus.top10Percent > 0.5 ? 'warn' : 'ok',
          `${(goplus.top10Percent * 100).toFixed(1)}%${goplus.holderCount ? ` of ${goplus.holderCount.toLocaleString('en-US')} holders` : ''}`,
          goplus.source,
        ),
      );
    } else {
      checks.push(check('holders', 'Top 10 holders', 'unknown', 'no holder data', goplus.source));
    }
    checks.push(
      check(
        'lp',
        'Liquidity locked',
        goplus.lpLockedPercent == null ? 'unknown' : goplus.lpLockedPercent >= 50 ? 'ok' : 'warn',
        goplus.lpLockedPercent == null ? 'no LP holder data' : `${goplus.lpLockedPercent.toFixed(0)}% of LP locked or burned`,
        goplus.source,
      ),
    );
    checks.push(
      check('verified', 'Contract verified', goplus.openSource == null ? 'unknown' : goplus.openSource ? 'ok' : 'warn', goplus.openSource == null ? 'not reported' : goplus.openSource ? 'source published' : 'source not published', goplus.source),
    );
  } else {
    for (const id of ['owner', 'mint', 'holders', 'lp', 'verified']) {
      checks.push(check(id, { owner: 'Owner privileges', mint: 'Mint authority', holders: 'Top 10 holders', lp: 'Liquidity locked', verified: 'Contract verified' }[id], 'unknown', 'GoPlus did not answer', 'GoPlus'));
    }
  }

  if (dex) {
    const ageDays = dex.createdAt ? (checkedAt - dex.createdAt) / 86400000 : null;
    checks.push(
      check(
        'age',
        'Pair age',
        ageDays == null ? 'unknown' : ageDays < 2 ? 'warn' : 'ok',
        ageDays == null ? 'unknown' : ageDays < 1 ? `${(ageDays * 24).toFixed(1)} hours old` : `${ageDays.toFixed(0)} days old`,
        'DexScreener',
      ),
    );
    checks.push(
      check(
        'liquidity',
        'Liquidity',
        dex.liquidityUsd == null ? 'unknown' : dex.liquidityUsd < 25000 ? 'warn' : 'ok',
        dex.liquidityUsd == null ? 'unknown' : `$${Math.round(dex.liquidityUsd).toLocaleString('en-US')}${dex.dexId ? ` on ${dex.dexId}` : ''}`,
        'DexScreener',
      ),
    );
  } else {
    checks.push(check('age', 'Pair age', 'unknown', 'DexScreener did not answer', 'DexScreener'));
    checks.push(check('liquidity', 'Liquidity', 'unknown', 'DexScreener did not answer', 'DexScreener'));
  }

  const bad = checks.filter((c) => c.status === 'bad');
  const warn = checks.filter((c) => c.status === 'warn');
  const unknown = checks.filter((c) => c.status === 'unknown');
  const answered = checks.length - unknown.length;
  let verdict = 'unknown';
  let summary = 'No source answered, so there is no verdict.';
  if (bad.length) {
    verdict = 'danger';
    summary = `${bad.map((c) => c.label.toLowerCase()).join(', ')}: do not trade this without checking it yourself.`;
  } else if (warn.length) {
    verdict = 'caution';
    summary = `${warn.map((c) => c.label.toLowerCase()).join(', ')}. Trade small or not at all.`;
  } else if (answered === 0) {
    verdict = 'unknown';
    summary = 'No source answered, so there is no verdict.';
  } else if (unknown.length) {
    verdict = 'caution';
    // Do not let a mostly-unanswered report read as reassurance: name what
    // answered and say plainly that the rest is unknown.
    const answered = checks.length - unknown.length;
    summary = `${unknown.length} of ${checks.length} checks could not be answered (${unknown
      .map((c) => c.label.toLowerCase())
      .join(', ')}). ${answered} answered; everything else is unknown, not clean.`;
  } else {
    verdict = 'ok';
    summary = 'No red flags in the free sources. That is not an audit: it does not prove the token is safe.';
  }

  // Every symbol this app charts is a Binance pair. When the only contract the
  // free sources can see sits on a chain they do not cover, that contract is a
  // bridged or wrapped stand-in for the asset, not the asset: say so, or a
  // reader takes "Bitcoin - chain tron" to mean we audited Bitcoin.
  const uncoveredChain = dex && !goplus && !honeypot;
  return {
    symbol,
    token: dex
      ? {
          address: dex.address,
          chainId: dex.chainId,
          chain: chainInfo(dex.chainId).label,
          name: dex.baseName,
          dex: dex.dexId,
          pairAddress: dex.pairAddress,
          priceUsd: dex.priceUsd,
          liquidityUsd: dex.liquidityUsd,
          createdAt: dex.createdAt,
          bridgedNote: uncoveredChain
            ? `bridged contract on ${chainInfo(dex.chainId).label.replace(/^chain\s+/i, '').toUpperCase()}, not the asset itself`
            : null,
        }
      : null,
    verdict,
    summary,
    checks,
    sources: [
      { name: 'DexScreener', ok: Boolean(dex), error: errors.find((e) => e.source === 'DexScreener')?.error },
      { name: 'GoPlus', ok: Boolean(goplus), error: errors.find((e) => e.source === 'GoPlus')?.error },
      { name: 'honeypot.is', ok: Boolean(honeypot), error: errors.find((e) => e.source === 'honeypot.is')?.error },
    ],
    notes,
    checkedAt,
    disclaimer: 'Free public checks, not an audit. Unknown means no source answered.',
  };
}

async function resolveToken(symbol, referencePrice) {
  const base = baseAsset(symbol);
  const cacheKey = `${base}:${referencePrice ? referencePrice.toPrecision(2) : ''}`;
  const cached = resolveCache.get(cacheKey);
  if (cached && Date.now() - cached.at < RESOLVE_TTL_MS) return cached.dex;
  const payload = await getJSON(`https://api.dexscreener.com/latest/dex/search?q=${encodeURIComponent(base)}`);
  const pairs = (payload && payload.pairs) || [];
  const matching = pairs.filter((p) => p && p.baseToken && String(p.baseToken.symbol || '').toUpperCase() === base);
  let chosen = pickPair(matching.length ? matching : pairs, base);
  let priceMatched = null;
  if (chosen && referencePrice) {
    // The symbol alone can point at a lookalike. If the pair's USD price is
    // nowhere near the price on the chart, prefer a pair that agrees.
    const close = (pair) => {
      const p = num(pair.priceUsd);
      return p != null && referencePrice > 0 ? Math.abs(p - referencePrice) / referencePrice : Infinity;
    };
    const agreeing = (matching.length ? matching : pairs)
      .filter((pair) => close(pair) < 0.25)
      .sort((a, b) => (num(b.liquidity && b.liquidity.usd) || 0) - (num(a.liquidity && a.liquidity.usd) || 0));
    if (agreeing.length) {
      chosen = agreeing[0];
      priceMatched = true;
    } else {
      priceMatched = false;
    }
  }
  if (!chosen) throw new Error(`no pair found for ${base}`);
  const dex = parseDexScreener({ pair: chosen });
  dex.priceMatched = priceMatched;
  put(resolveCache, cacheKey, { dex }, RESOLVE_TTL_MS);
  return dex;
}

/** The whole report, cached for a few minutes, tolerant of a source being down. */
export async function getSecurity({ symbol, force = false, referencePrice = null } = {}) {
  const base = baseAsset(symbol);
  if (!base) throw new Error('a symbol is required');
  const ref = Number(referencePrice) > 0 ? Number(referencePrice) : null;
  // Keyed by price too, so a report built without the identity check is not served to a request that has one.
  const cacheKey = `${base}:${ref ? ref.toPrecision(2) : ''}`;
  const cached = cache.get(cacheKey);
  if (!force && cached && Date.now() - cached.at < CACHE_TTL_MS) return { ...cached.report, cached: true };

  const errors = [];
  let dex = null;
  try {
    dex = await resolveToken(symbol, ref);
  } catch (err) {
    errors.push({ source: 'DexScreener', error: err.message });
  }

  let goplus = null;
  let honeypot = null;
  // Only scan the contract when the DEX pair actually looks like the token on
  // the chart; otherwise the checks describe a stranger's token.
  if (dex && isContractAddress(dex.address) && dex.chainId && dex.priceMatched !== false) {
    const address = encodeURIComponent(dex.address);
    const info = chainInfo(dex.chainId);
    const goPlusUrl = info.id
      ? `https://api.gopluslabs.io/api/v1/token_security/${info.id}?contract_addresses=${address}`
      : String(dex.chainId).toLowerCase() === 'solana'
        ? `https://api.gopluslabs.io/api/v1/solana/token_security?contract_addresses=${address}`
        : null;
    const honeypotUrl = info.id
      ? `https://api.honeypot.is/v2/IsHoneypot?address=${address}&chainID=${info.id}`
      : null;
    const [gp, hp] = await Promise.allSettled([
      goPlusUrl ? getJSON(goPlusUrl) : Promise.reject(new Error(`GoPlus does not cover ${chainInfo(dex.chainId).label}`)),
      honeypotUrl ? getJSON(honeypotUrl) : Promise.reject(new Error(`honeypot.is does not cover ${chainInfo(dex.chainId).label}`)),
    ]);
    if (gp.status === 'fulfilled') goplus = parseGoPlus(gp.value, dex.address);
    else errors.push({ source: 'GoPlus', error: gp.reason?.message || 'failed' });
    if (hp.status === 'fulfilled') honeypot = parseHoneypot(hp.value);
    else errors.push({ source: 'honeypot.is', error: hp.reason?.message || 'failed' });
  }

  const report = composeReport({ symbol: String(symbol).toUpperCase(), dex, goplus, honeypot, errors, referencePrice: ref });

  // The user's own engine, when it is installed, runs alongside the public APIs.
  // It needs Node to spawn npx, so a browser-only build reports it unavailable.
  if (!dex || !isContractAddress(dex.address) || dex.priceMatched === false) {
    report.localEngine = { status: 'unavailable', error: 'no contract address to scan', findings: [], counts: {} };
  } else if (typeof process === 'undefined' || !process.versions || !process.versions.node) {
    report.localEngine = {
      status: 'unavailable',
      error: 'the local engine needs the Node server (npx saferico-audit-mcp); this build runs without one',
      findings: [],
      counts: {},
    };
  } else {
    try {
      const { scanAddress } = await import('./audit-mcp.js');
      report.localEngine = await scanAddress({ chain: dex.chainId, address: dex.address });
    } catch (err) {
      report.localEngine = { status: 'error', error: err.message, findings: [], counts: {} };
    }
  }
  put(cache, cacheKey, { report }, CACHE_TTL_MS);
  return { ...report, cached: false };
}
