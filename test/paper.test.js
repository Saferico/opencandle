import test from 'node:test';
import assert from 'node:assert/strict';
import { PaperAccount, DEFAULT_BALANCE } from '../public/paper.js';

const close = (a, b, eps = 1e-6) => assert.ok(Math.abs(a - b) <= eps, `${a} != ${b}`);

test('a fresh account holds the starting cash and no position', () => {
  const acct = new PaperAccount({ balance: 5000, feeRate: 0.001 });
  assert.equal(acct.cash, 5000);
  assert.equal(acct.position, 0);
  assert.equal(acct.equity(123), 5000);
  assert.equal(acct.trades.length, 0);
  assert.equal(new PaperAccount().startingBalance, DEFAULT_BALANCE);
});

test('buy, mark to market, then sell for a net profit after fees', () => {
  const acct = new PaperAccount({ balance: 10000, feeRate: 0.001 });
  const buy = acct.marketOrder({ side: 'buy', qty: 1, price: 100, time: 1 });
  close(buy.fee, 0.1);
  close(acct.cash, 9899.9);
  assert.equal(acct.position, 1);
  assert.equal(acct.avgEntry, 100);

  close(acct.equity(110), 10009.9);
  close(acct.unrealizedPnl(110), 10);
  close(acct.totalPnl(110), 9.9);

  const sell = acct.marketOrder({ side: 'sell', qty: 1, price: 110, time: 2 });
  close(sell.realizedPnl, 10);
  close(acct.cash, 10009.79);
  assert.equal(acct.position, 0);
  assert.equal(acct.avgEntry, 0);
  close(acct.totalPnl(110), 9.79);
  close(acct.feesPaid, 0.21);
  assert.equal(acct.trades.length, 2);
  assert.equal(acct.trades[1].positionAfter, 0);
});

test('average entry follows adds and partial closes keep it', () => {
  const acct = new PaperAccount({ balance: 10000, feeRate: 0 });
  acct.marketOrder({ side: 'buy', qty: 2, price: 100 });
  acct.marketOrder({ side: 'buy', qty: 2, price: 120 });
  assert.equal(acct.position, 4);
  close(acct.avgEntry, 110);

  const partial = acct.marketOrder({ side: 'sell', qty: 1, price: 130 });
  assert.equal(acct.position, 3);
  close(acct.avgEntry, 110);
  close(partial.realizedPnl, 20);
});

test('a sell larger than the long flips into a short at the fill price', () => {
  const acct = new PaperAccount({ balance: 10000, feeRate: 0 });
  acct.marketOrder({ side: 'buy', qty: 1, price: 100 });
  const flip = acct.marketOrder({ side: 'sell', qty: 3, price: 90 });
  assert.equal(acct.position, -2);
  assert.equal(acct.avgEntry, 90);
  close(flip.realizedPnl, -10); // closed the long 1 unit 10 lower
  close(acct.unrealizedPnl(80), 20); // short 2 units, 10 in profit each
});

test('shorts profit when price falls and lose when it rises', () => {
  const acct = new PaperAccount({ balance: 1000, feeRate: 0.001 });
  acct.marketOrder({ side: 'sell', qty: 2, price: 100 });
  assert.equal(acct.position, -2);
  close(acct.cash, 1000 + 200 - 0.2);
  close(acct.equity(100), 999.8);
  close(acct.unrealizedPnl(90), 20);
  const cover = acct.marketOrder({ side: 'buy', qty: 2, price: 90 });
  close(cover.realizedPnl, 20);
  assert.equal(acct.position, 0);
  close(acct.equity(90), 1019.62);
});

test('orders are rejected instead of letting the account go negative', () => {
  const acct = new PaperAccount({ balance: 1000, feeRate: 0.001 });
  const before = acct.toJSON();
  assert.throws(() => acct.marketOrder({ side: 'buy', qty: 11, price: 100 }), /not enough cash/);
  assert.throws(() => acct.marketOrder({ side: 'sell', qty: 11, price: 100 }), /not enough collateral/);
  // a 1x short of the whole balance is allowed; leverage is not
  const shortAcct = new PaperAccount({ balance: 1000, feeRate: 0 });
  shortAcct.marketOrder({ side: 'sell', qty: 10, price: 100 });
  assert.equal(shortAcct.position, -10);
  assert.throws(() => acct.marketOrder({ side: 'hold', qty: 1, price: 100 }), /side must be/);
  assert.throws(() => acct.marketOrder({ side: 'buy', qty: 0, price: 100 }), /quantity/);
  assert.throws(() => acct.marketOrder({ side: 'buy', qty: 1, price: -5 }), /price/);
  assert.deepEqual(acct.toJSON(), before); // nothing changed on a rejected order
});

test('maxBuyable spends the whole balance including fees', () => {
  const acct = new PaperAccount({ balance: 1000, feeRate: 0.001 });
  const qty = acct.maxBuyable(50);
  close(qty, 1000 / (50 * 1.001));
  acct.marketOrder({ side: 'buy', qty, price: 50 });
  close(acct.cash, 0, 1e-6);
});

test('reset clears position, fees and the trade log', () => {
  const acct = new PaperAccount({ balance: 2000, feeRate: 0.001 });
  acct.marketOrder({ side: 'buy', qty: 1, price: 100 });
  acct.reset();
  assert.equal(acct.cash, 2000);
  assert.equal(acct.position, 0);
  assert.equal(acct.realizedPnl, 0);
  assert.equal(acct.feesPaid, 0);
  assert.equal(acct.trades.length, 0);
  close(acct.totalPnl(1), 0);
});

test('an account survives a save and restore with its history', () => {
  const acct = new PaperAccount({ balance: 3000, feeRate: 0.0005 });
  acct.marketOrder({ side: 'buy', qty: 2, price: 100, time: 10 });
  acct.marketOrder({ side: 'sell', qty: 0.5, price: 120, time: 20 });
  const restored = PaperAccount.fromJSON(JSON.parse(JSON.stringify(acct.toJSON())));
  assert.deepEqual(restored.toJSON(), acct.toJSON());
  close(restored.equity(130), acct.equity(130));
  assert.equal(restored.trades.length, 2);
});
