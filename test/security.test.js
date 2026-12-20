import test from 'node:test';
import assert from 'node:assert/strict';
import { baseAsset, pickPair, parseGoPlus, parseHoneypot, parseDexScreener, composeReport, chainInfo } from '../lib/security.js';

const goplusPayload = (overrides = {}) => ({
  code: 1,
  result: {
    '0xabc': {
      is_honeypot: '0',
      buy_tax: '0.01',
      sell_tax: '0.02',
      is_mintable: '0',
      can_take_back_ownership: '0',
      owner_change_balance: '0',
      hidden_owner: '0',
      transfer_pausable: '0',
      is_proxy: '0',
      is_open_source: '1',
      holder_count: '1200',
      holders: [{ percent: '0.3' }, { percent: '0.1' }],
      lp_holders: [
        { address: '0x1111', percent: '0.7', is_locked: '1' },
        { address: '0x2222', percent: '0.3', is_locked: '0' },
      ],
      creator_percent: '0.01',
      ...overrides,
    },
  },
});

const honeypotPayload = (overrides = {}) => ({
  simulationSuccess: true,
  honeypotResult: { isHoneypot: false },
  simulationResult: { buyTax: 1, sellTax: 2 },
  summary: { risk: 'low' },
  flags: [],
  contractCode: { openSource: true, isProxy: false },
  token: { totalHolders: 1200 },
  ...overrides,
});

const pair = {
  chainId: 'ethereum',
  dexId: 'uniswap',
  pairAddress: '0xpair',
  baseToken: { symbol: 'TEST', name: 'Test', address: '0xabc' },
  quoteToken: { symbol: 'WETH' },
  liquidity: { usd: 250000 },
  priceUsd: '1.0',
  pairCreatedAt: 1700000000000,
};

test('the base asset is stripped from the exchange symbol', () => {
  assert.equal(baseAsset('PEPEUSDT'), 'PEPE');
  assert.equal(baseAsset('eth/usdc'), 'ETH');
  assert.equal(baseAsset('BTCUSDT'), 'BTC');
  assert.equal(baseAsset('SOL'), 'SOL');
});

test('the deepest pair with the matching base token wins', () => {
  const pairs = [
    { baseToken: { symbol: 'TEST' }, liquidity: { usd: 10 } },
    { baseToken: { symbol: 'OTHER' }, liquidity: { usd: 999999 } },
    { baseToken: { symbol: 'TEST' }, liquidity: { usd: 5000 } },
  ];
  assert.equal(pickPair(pairs, 'TEST').liquidity.usd, 5000);
  assert.equal(pickPair([], 'TEST'), null);
});

test('goplus data is normalised, and LP in a burn address counts as locked', () => {
  const data = parseGoPlus(goplusPayload(), '0xabc');
  assert.equal(data.isHoneypot, false);
  assert.equal(data.sellTax, 0.02);
  assert.equal(data.top10Percent, 0.4);
  assert.equal(data.lpLockedPercent, 70);

  const burned = parseGoPlus(
    goplusPayload({
      lp_holders: [
        { address: '0x000000000000000000000000000000000000dEaD', percent: '1.0', is_locked: '0' },
      ],
    }),
    '0xabc',
  );
  assert.equal(burned.lpLockedPercent, 100);
});

test('honeypot.is and dexscreener data are normalised', () => {
  const hp = parseHoneypot(honeypotPayload());
  assert.equal(hp.isHoneypot, false);
  assert.equal(hp.sellTax, 2);
  const dex = parseDexScreener({ pair });
  assert.equal(dex.address, '0xabc');
  assert.equal(dex.liquidityUsd, 250000);
  assert.equal(chainInfo('ethereum').id, 1);
  assert.equal(chainInfo('solana').id, null);
});

test('a honeypot is danger', () => {
  const report = composeReport({
    symbol: 'TESTUSDT',
    dex: parseDexScreener({ pair }),
    goplus: parseGoPlus(goplusPayload({ is_honeypot: '1' }), '0xabc'),
    honeypot: parseHoneypot(honeypotPayload({ honeypotResult: { isHoneypot: true } })),
  });
  assert.equal(report.verdict, 'danger');
  assert.match(report.summary, /honeypot/);
});

test('a punishing sell tax is danger', () => {
  const report = composeReport({
    symbol: 'TESTUSDT',
    dex: parseDexScreener({ pair }),
    goplus: parseGoPlus(goplusPayload({ sell_tax: '0.25' }), '0xabc'),
    honeypot: null,
  });
  assert.equal(report.verdict, 'danger');
});

test('a clean token with every check answered is ok', () => {
  const report = composeReport({
    symbol: 'TESTUSDT',
    dex: { ...parseDexScreener({ pair }), priceMatched: true },
    goplus: parseGoPlus(
      goplusPayload({ buy_tax: '0', sell_tax: '0', holders: [{ percent: '0.02' }], lp_holders: [{ address: '0xdead', percent: '1', is_locked: '1' }] }),
      '0xabc',
    ),
    honeypot: parseHoneypot(honeypotPayload({ simulationResult: { buyTax: 0, sellTax: 0 } })),
  });
  assert.equal(report.verdict, 'ok');
  assert.equal(report.checks.every((c) => c.status === 'ok'), true);
});

test('no answer at all is unknown, not ok', () => {
  const report = composeReport({ symbol: 'TESTUSDT', dex: null, goplus: null, honeypot: null, errors: [{ source: 'GoPlus', error: 'timeout' }] });
  assert.equal(report.verdict, 'unknown');
  assert.match(report.summary, /No source answered/);
  assert.equal(report.checks.every((c) => c.status === 'unknown'), true);
});

test('a partial answer is caution, and says which checks are missing', () => {
  const report = composeReport({
    symbol: 'TESTUSDT',
    dex: parseDexScreener({ pair }),
    goplus: null,
    honeypot: parseHoneypot(honeypotPayload({ simulationResult: { buyTax: 0, sellTax: 0 } })),
  });
  assert.equal(report.verdict, 'caution');
  assert.match(report.summary, /could not be answered/);
  assert.ok(report.checks.some((c) => c.id === 'owner' && c.status === 'unknown'));
});

test('a lookalike token whose price does not match the chart is flagged', () => {
  const dex = { ...parseDexScreener({ pair }), priceMatched: false, priceUsd: 0.05 };
  const report = composeReport({ symbol: 'TESTUSDT', dex, goplus: null, honeypot: null, referencePrice: 0.00001 });
  const identity = report.checks.find((c) => c.id === 'identity');
  assert.equal(identity.status, 'warn');
  assert.match(identity.value, /does not match/);
});

test('a DEX match at a different price is not reported as the charted token', () => {
  const report = composeReport({
    symbol: 'BTCUSDT',
    dex: { ...parseDexScreener({ pair }), priceMatched: false, priceUsd: '0.0001' },
    goplus: parseGoPlus(goplusPayload({ is_honeypot: '1' }), '0xabc'),
    honeypot: parseHoneypot(honeypotPayload({ honeypotResult: { isHoneypot: true } })),
    referencePrice: 46162.27,
  });
  assert.equal(report.identityMismatch, true);
  assert.equal(report.verdict, 'unknown');
  assert.match(report.summary, /different token/);
  assert.equal(report.checks.length, 1);
  assert.equal(report.checks[0].id, 'identity');
});

test('a mostly unanswered report says unknown, not clean', () => {
  const report = composeReport({ symbol: 'TESTUSDT', dex: { ...parseDexScreener({ pair }), priceMatched: true }, goplus: null, honeypot: null });
  assert.match(report.summary, /unknown, not clean/);
  assert.doesNotMatch(report.summary, /looks clean/);
});

test('the local engine is looked up, never downloaded', async () => {
  const { findEngine } = await import('../lib/audit-mcp.js');
  const savedPath = process.env.PATH;
  const savedOverride = process.env.OPENCANDLE_AUDIT_ENGINE;
  try {
    delete process.env.OPENCANDLE_AUDIT_ENGINE;
    process.env.PATH = '/nonexistent-opencandle-test-dir';
    assert.equal(findEngine(), null);
    process.env.OPENCANDLE_AUDIT_ENGINE = 'node /opt/audit/index.js';
    assert.deepEqual(findEngine(), { command: 'node', args: ['/opt/audit/index.js'] });
  } finally {
    process.env.PATH = savedPath;
    if (savedOverride === undefined) delete process.env.OPENCANDLE_AUDIT_ENGINE;
    else process.env.OPENCANDLE_AUDIT_ENGINE = savedOverride;
  }
});
