import test from 'node:test';
import assert from 'node:assert/strict';
import { PaperAccount } from '../public/paper.js';
import { runBacktest } from '../public/backtest.js';
import { barCountdown, pitchforkPivot, pitchforkLevelsAt, PITCHFORK_VARIANTS } from '../public/chart.js';

const close = (a, b, eps = 1e-9) => assert.ok(Math.abs(a - b) <= eps, `${a} != ${b}`);
const bar = (t, o, h, l, c) => ({ t, o, h, l, c });
const longAt100 = () => {
  const acct = new PaperAccount({ balance: 10000, feeRate: 0 });
  acct.marketOrder({ side: 'buy', qty: 1, price: 100, time: 0 });
  return acct;
};

test('a trailing stop starts the percent below the mark and only moves up', () => {
  const acct = longAt100();
  const b = acct.setTrailingStop({ percent: 10, mark: 100, time: 0 });
  close(b.stopLoss, 90);
  // Bar 1 makes a high of 120: the stop moves to 108, but only from bar 2.
  assert.deepEqual(acct.processCandle(bar(60, 100, 120, 95, 115)), []);
  close(acct.bracket.stopLoss, 90);
  // Bar 2 falls: the stop is now 108 and never drops back.
  assert.deepEqual(acct.processCandle(bar(120, 115, 116, 110, 112)), []);
  close(acct.bracket.stopLoss, 108);
  const events = acct.processCandle(bar(180, 112, 113, 100, 101));
  assert.equal(events.length, 1);
  assert.equal(events[0].kind, 'stop');
  assert.equal(events[0].trade.note, 'trailing stop');
  close(events[0].trade.price, 108);
  assert.equal(acct.position, 0);
  assert.equal(acct.bracket, null);
});

test('a trailing stop never fires on the low of the bar that raised it', () => {
  const acct = longAt100();
  acct.setTrailingStop({ percent: 5, mark: 100, time: 0 });
  // Same forming bar updated three times: high 110, low 97 (stop 95 still holds).
  acct.processCandle(bar(60, 100, 105, 97, 104));
  acct.processCandle(bar(60, 100, 110, 97, 109));
  assert.equal(acct.processCandle(bar(60, 100, 110, 97, 108)).length, 0);
  assert.equal(acct.position, 1);
  close(acct.bracket.stopLoss, 95);
  // The next bar sees the raised stop: 110 * 0.95.
  acct.processCandle(bar(120, 108, 109, 106, 107));
  close(acct.bracket.stopLoss, 104.5);
});

test('a short trailing stop follows the lows down', () => {
  const acct = new PaperAccount({ balance: 10000, feeRate: 0 });
  acct.marketOrder({ side: 'sell', qty: 1, price: 100, time: 0 });
  acct.setTrailingStop({ percent: 10, mark: 100, time: 0 });
  close(acct.bracket.stopLoss, 110);
  acct.processCandle(bar(60, 100, 101, 80, 82));
  acct.processCandle(bar(120, 82, 85, 81, 84));
  close(acct.bracket.stopLoss, 88);
});

test('trailing stop keeps the take profit, is refused without a position or with a bad percent, and survives a reload', () => {
  const flat = new PaperAccount({ balance: 1000, feeRate: 0 });
  assert.throws(() => flat.setTrailingStop({ percent: 5 }), /no open position/);
  const acct = longAt100();
  assert.throws(() => acct.setTrailingStop({ percent: 0 }), /between 0 and 100/);
  assert.throws(() => acct.setTrailingStop({ percent: 100 }), /between 0 and 100/);
  acct.setBracket({ takeProfit: 150, mark: 100, time: 0 });
  acct.setTrailingStop({ percent: 5, mark: 100, time: 0 });
  assert.equal(acct.bracket.takeProfit, 150);
  const again = PaperAccount.fromJSON(JSON.parse(JSON.stringify(acct.toJSON())));
  assert.equal(again.bracket.trailPct, 5);
  assert.equal(again.bracket.peak, 100);
  // A fixed stop turns trailing off; changing only the target keeps it.
  acct.setBracket({ takeProfit: 160, mark: 100 });
  assert.equal(acct.bracket.trailPct, 5);
  acct.setBracket({ stopLoss: 92, mark: 100 });
  assert.equal(acct.bracket.trailPct, undefined);
});

test('backtest trailing stop exits on the giveback, from the next bar on', () => {
  // Buy and hold signal from bar 0: price climbs to 130 then falls back.
  const closes = [...Array(20).fill(100), 100, 110, 120, 130, 125, 118, 112, 105, 100, ...Array(11).fill(100)];
  const candles = closes.map((c, i) => ({ t: i * 60_000, o: i ? closes[i - 1] : c, h: Math.max(c, i ? closes[i - 1] : c) + 0.5, l: Math.min(c, i ? closes[i - 1] : c) - 0.5, c, v: 1 }));
  const signals = candles.map((_, i) => (i === 0 ? 1 : null));
  const res = runBacktest(candles, { signals, feeRate: 0, slippage: 0, trailingStopPct: 5 });
  assert.equal(res.ok, true);
  const t = res.trades[0];
  assert.equal(t.reason, 'stop');
  assert.equal(t.open, false);
  // Peak high 130.5 → stop 123.975, hit on the bar that dips to 117.5.
  close(t.exitPrice, 130.5 * 0.95);
  assert.ok(t.pnl > 0);
  const bad = runBacktest(candles, { signals, trailingStopPct: 150 });
  assert.equal(bad.ok, false);
});

test('barCountdown counts down to the close and is null once the bar is over', () => {
  const start = Date.UTC(2026, 0, 1, 10, 0, 0);
  assert.equal(barCountdown(start, '1h', start + 59 * 60_000 + 30_000), '00:30');
  assert.equal(barCountdown(start, '4h', start + 1000), '3:59:59');
  assert.equal(barCountdown(start, '1w', start), '7d 00:00');
  assert.equal(barCountdown(start, '1w', start + 60_000), '6d 23:59');
  assert.equal(barCountdown(start, '1h', start + 3_600_000), null);
  assert.equal(barCountdown(start, '7m', start + 1), null);
  assert.equal(barCountdown(NaN, '1h', start), null);
});

test('Schiff and modified Schiff move only the pivot', () => {
  const base = { type: 'pitchfork', p1: { t: 0, price: 100 }, p2: { t: 10, price: 120 }, p3: { t: 20, price: 100 } };
  assert.deepEqual(PITCHFORK_VARIANTS, ['andrews', 'schiff', 'modified']);
  assert.deepEqual(pitchforkPivot(base), base.p1);
  assert.deepEqual(pitchforkPivot({ ...base, variant: 'schiff' }), { t: 0, price: 110 });
  assert.deepEqual(pitchforkPivot({ ...base, variant: 'modified' }), { t: 5, price: 110 });
  // Schiff: pivot (0,110) to midpoint (15,110): a flat median at 110.
  const [up, mid, low] = pitchforkLevelsAt({ ...base, variant: 'schiff' }, 40);
  close(mid, 110);
  close(up, 120);
  close(low, 100);
});
