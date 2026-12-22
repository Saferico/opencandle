import test from 'node:test';
import assert from 'node:assert/strict';
import { PaperAccount, DEFAULT_BALANCE, DEFAULT_FEE_RATE } from '../public/paper.js';

const close = (a, b, eps = 1e-9) => assert.ok(Math.abs(a - b) <= eps, `${a} != ${b}`);
const fresh = (balance = 10000) => new PaperAccount({ balance, feeRate: 0 });
// Orders are placed at time 0 and fed bars that open later, so the whole bar counts.
const bar = (t, o, h, l, c) => ({ t, o, h, l, c });

test('a limit buy fills at its price when the low touches it, and not before', () => {
  const acct = fresh();
  const order = acct.placeOrder({ type: 'limit', side: 'buy', qty: 1, price: 95, time: 0, mark: 100 });
  assert.equal(order.status, 'open');
  assert.equal(order.id, 1);
  assert.deepEqual(acct.processCandle(bar(60, 99, 100, 96, 97)), []);
  assert.equal(acct.orders.length, 1);
  const events = acct.processCandle(bar(120, 99, 100, 94, 96));
  assert.equal(events.length, 1);
  assert.equal(events[0].kind, 'fill');
  assert.equal(events[0].trade.price, 95);
  assert.equal(events[0].trade.time, 120);
  assert.equal(events[0].order.status, 'filled');
  assert.equal(acct.position, 1);
  assert.equal(acct.avgEntry, 95);
  assert.equal(acct.cash, 9905);
  assert.equal(acct.orders.length, 0);
});

test('every order type fills at its price on a touch and at the open on a gap through', () => {
  const cases = [
    // type, side, price, normal bar -> fill, gap bar -> fill
    ['limit', 'buy', 95, bar(60, 99, 100, 94, 96), 95, bar(60, 90, 92, 89, 91), 90],
    ['limit', 'sell', 105, bar(60, 101, 106, 100, 104), 105, bar(60, 110, 111, 108, 109), 110],
    ['stop', 'buy', 105, bar(60, 101, 106, 100, 104), 105, bar(60, 110, 111, 108, 109), 110],
    ['stop', 'sell', 95, bar(60, 99, 100, 94, 96), 95, bar(60, 90, 92, 89, 91), 90],
  ];
  for (const [type, side, price, touch, touchFill, gap, gapFill] of cases) {
    for (const [candle, expected] of [[touch, touchFill], [gap, gapFill]]) {
      const acct = fresh();
      acct.placeOrder({ type, side, qty: 1, price, time: 0, mark: 100 });
      const [event] = acct.processCandle(candle);
      assert.equal(event.kind, 'fill', `${type} ${side}`);
      assert.equal(event.trade.price, expected, `${type} ${side} at o=${candle.o}`);
      assert.equal(acct.position, side === 'buy' ? 1 : -1);
    }
  }
});

test('pending orders fill oldest first, each through marketOrder', () => {
  const acct = new PaperAccount({ balance: 10000, feeRate: 0.001 });
  acct.placeOrder({ type: 'limit', side: 'buy', qty: 1, price: 96, time: 0 });
  acct.placeOrder({ type: 'limit', side: 'buy', qty: 1, price: 95, time: 0 });
  acct.placeOrder({ type: 'limit', side: 'buy', qty: 1, price: 80, time: 0 });
  const events = acct.processCandle(bar(60, 99, 99, 94, 95));
  assert.deepEqual(events.map((e) => e.order.id), [1, 2]);
  close(acct.feesPaid, 0.096 + 0.095);
  close(acct.avgEntry, 95.5);
  assert.deepEqual(acct.orders.map((o) => o.id), [3]);
});

test('placeOrder refuses orders that would fill at once and bad inputs', () => {
  const acct = fresh();
  const bad = [
    { type: 'limit', side: 'buy', qty: 1, price: 101, mark: 100 },
    { type: 'limit', side: 'buy', qty: 1, price: 100, mark: 100 },
    { type: 'limit', side: 'sell', qty: 1, price: 99, mark: 100 },
    { type: 'stop', side: 'buy', qty: 1, price: 99, mark: 100 },
    { type: 'stop', side: 'sell', qty: 1, price: 101, mark: 100 },
    { type: 'market', side: 'buy', qty: 1, price: 100 },
    { type: 'limit', side: 'hold', qty: 1, price: 100 },
    { type: 'limit', side: 'buy', qty: 0, price: 90 },
    { type: 'limit', side: 'buy', qty: 1, price: -5 },
    { type: 'limit', side: 'buy', qty: 1, price: 90, stopLoss: 95 },
    { type: 'limit', side: 'buy', qty: 1, price: 90, takeProfit: 85 },
    { type: 'limit', side: 'sell', qty: 1, price: 110, stopLoss: 105 },
    { type: 'limit', side: 'sell', qty: 1, price: 110, takeProfit: 115 },
    { type: 'limit', side: 'buy', qty: 1, price: 90, stopLoss: 'abc' },
  ];
  for (const args of bad) assert.throws(() => acct.placeOrder({ time: 0, ...args }), undefined, JSON.stringify(args));
  assert.match(
    (() => {
      try {
        acct.placeOrder({ type: 'limit', side: 'buy', qty: 1, price: 101, mark: 100 });
      } catch (err) {
        return err.message;
      }
    })(),
    /below the current price.*market order/,
  );
  assert.equal(acct.orders.length, 0);
  assert.equal(acct.orderSeq, 0);
  const ok = acct.placeOrder({ type: 'limit', side: 'sell', qty: 1, price: 110, stopLoss: 120, takeProfit: 100, time: 0, mark: 100 });
  assert.equal(ok.stopLoss, 120);
});

test('an order placed inside a bar only sees that bar from its close onwards', () => {
  const acct = fresh();
  acct.placeOrder({ type: 'limit', side: 'buy', qty: 1, price: 95, time: 1000, mark: 99 });
  // The bar opened at t=0 and already dipped to 90 before the order existed.
  assert.deepEqual(acct.processCandle(bar(0, 100, 100, 90, 99)), []);
  // A later update of the same forming bar trades through the limit.
  const [event] = acct.processCandle(bar(0, 100, 100, 90, 94));
  assert.equal(event.trade.price, 94);
});

test('an order the cash cannot pay for is rejected and dropped', () => {
  const acct = fresh(1000);
  acct.placeOrder({ type: 'limit', side: 'buy', qty: 20, price: 95, time: 0 });
  acct.placeOrder({ type: 'limit', side: 'buy', qty: 1, price: 95, time: 0 });
  const events = acct.processCandle(bar(60, 96, 96, 94, 95));
  assert.equal(events[0].kind, 'rejected');
  assert.equal(events[0].order.status, 'rejected');
  assert.match(events[0].reason, /not enough cash/);
  assert.equal(events[1].kind, 'fill');
  assert.equal(acct.orders.length, 0);
  assert.equal(acct.position, 1);
  assert.equal(acct.trades.length, 1);
});

test('cancelOrder and cancelAll', () => {
  const acct = fresh();
  const a = acct.placeOrder({ type: 'limit', side: 'buy', qty: 1, price: 90, time: 0 });
  acct.placeOrder({ type: 'stop', side: 'buy', qty: 1, price: 110, time: 0 });
  acct.placeOrder({ type: 'stop', side: 'sell', qty: 1, price: 80, time: 0 });
  assert.equal(acct.cancelOrder(a.id).status, 'cancelled');
  assert.equal(acct.cancelOrder(a.id), null);
  assert.equal(acct.cancelOrder(999), null);
  const all = acct.cancelAll();
  assert.equal(all.length, 2);
  assert.ok(all.every((o) => o.status === 'cancelled'));
  assert.deepEqual(acct.processCandle(bar(60, 100, 200, 1, 100)), []);
  assert.equal(acct.placeOrder({ type: 'limit', side: 'buy', qty: 1, price: 90, time: 0 }).id, 4);
});

test('a filled order with stop loss and take profit protects the position', () => {
  const acct = fresh();
  acct.placeOrder({ type: 'limit', side: 'buy', qty: 1, price: 95, stopLoss: 90, takeProfit: 110, time: 0 });
  acct.processCandle(bar(60, 99, 99, 94, 96));
  assert.deepEqual({ sl: acct.bracket.stopLoss, tp: acct.bracket.takeProfit }, { sl: 90, tp: 110 });
  // The same bar again (a forming-bar update) does not stop it out on its old low.
  assert.deepEqual(acct.processCandle(bar(60, 99, 99, 89, 96)), []);
  const [event] = acct.processCandle(bar(120, 96, 97, 89, 91));
  assert.equal(event.kind, 'stop');
  assert.equal(event.trade.price, 90);
  assert.equal(event.trade.note, 'stop loss');
  close(event.trade.realizedPnl, -5);
  assert.equal(acct.position, 0);
  assert.equal(acct.bracket, null);
});

test('long bracket: stop wins a bar that touches both, gaps fill at the open', () => {
  const run = (candle) => {
    const acct = fresh();
    acct.marketOrder({ side: 'buy', qty: 1, price: 100, time: 0 });
    acct.setBracket({ stopLoss: 95, takeProfit: 105, time: 0 });
    return acct.processCandle(candle)[0];
  };
  let e = run(bar(60, 100, 106, 94, 100));
  assert.equal(e.kind, 'stop');
  assert.equal(e.trade.price, 95);
  e = run(bar(60, 92, 93, 90, 91));
  assert.equal(e.kind, 'stop');
  assert.equal(e.trade.price, 92);
  e = run(bar(60, 101, 107, 100, 106));
  assert.equal(e.kind, 'target');
  assert.equal(e.trade.price, 105);
  assert.equal(e.trade.note, 'take profit');
  // Opened above the target: the target filled first, at the open, even though the bar later fell through the stop.
  e = run(bar(60, 106, 106, 94, 95));
  assert.equal(e.kind, 'target');
  assert.equal(e.trade.price, 106);
  assert.equal(run(bar(60, 100, 104, 96, 101)), undefined);
});

test('short bracket is the mirror image', () => {
  const run = (candle) => {
    const acct = fresh();
    acct.marketOrder({ side: 'sell', qty: 1, price: 100, time: 0 });
    acct.setBracket({ stopLoss: 105, takeProfit: 90, time: 0 });
    const event = acct.processCandle(candle)[0];
    return { acct, event };
  };
  let { acct, event } = run(bar(60, 100, 101, 89, 95));
  assert.equal(event.kind, 'target');
  assert.equal(event.trade.side, 'buy');
  assert.equal(event.trade.price, 90);
  close(event.trade.realizedPnl, 10);
  assert.equal(acct.position, 0);
  ({ event } = run(bar(60, 100, 106, 89, 95)));
  assert.equal(event.kind, 'stop');
  assert.equal(event.trade.price, 105);
  ({ event } = run(bar(60, 107, 108, 106, 107)));
  assert.equal(event.kind, 'stop');
  assert.equal(event.trade.price, 107);
  ({ event } = run(bar(60, 88, 89, 87, 88)));
  assert.equal(event.kind, 'target');
  assert.equal(event.trade.price, 88);
});

test('setBracket validates sides and clears with the position', () => {
  const acct = fresh();
  assert.throws(() => acct.setBracket({ stopLoss: 90 }), /no open position/);
  acct.marketOrder({ side: 'sell', qty: 1, price: 100, time: 0 });
  assert.throws(() => acct.setBracket({ stopLoss: 95 }), /above/);
  assert.throws(() => acct.setBracket({ takeProfit: 110 }), /below/);
  acct.setBracket({ stopLoss: 105, takeProfit: 90 });
  // Trail the stop into profit: checked against the mark, not the entry.
  assert.throws(() => acct.setBracket({ stopLoss: 98 }));
  acct.setBracket({ stopLoss: 98, mark: 92 });
  assert.equal(acct.bracket.stopLoss, 98);
  assert.equal(acct.bracket.takeProfit, 90);
  acct.setBracket({ takeProfit: null });
  assert.equal(acct.bracket.takeProfit, null);
  acct.clearBracket();
  assert.equal(acct.bracket, null);

  acct.setBracket({ stopLoss: 105 });
  acct.marketOrder({ side: 'buy', qty: 1, price: 101, time: 1 });
  assert.equal(acct.position, 0);
  assert.equal(acct.bracket, null, 'cleared when flat');

  acct.marketOrder({ side: 'buy', qty: 1, price: 100, time: 2 });
  acct.setBracket({ stopLoss: 95 });
  acct.marketOrder({ side: 'buy', qty: 1, price: 100, time: 3 });
  assert.equal(acct.bracket.stopLoss, 95, 'kept when the position grows');
  acct.marketOrder({ side: 'sell', qty: 3, price: 100, time: 4 });
  assert.equal(acct.position, -1);
  assert.equal(acct.bracket, null, 'cleared on a flip');
});

test('a fill that only reduces a position does not replace its bracket', () => {
  const acct = fresh();
  acct.marketOrder({ side: 'buy', qty: 2, price: 100, time: 0 });
  acct.setBracket({ stopLoss: 90, time: 0 });
  acct.placeOrder({ type: 'limit', side: 'sell', qty: 1, price: 110, stopLoss: 115, takeProfit: 100, time: 0 });
  acct.processCandle(bar(60, 105, 111, 104, 110));
  assert.equal(acct.position, 1);
  assert.deepEqual({ sl: acct.bracket.stopLoss, tp: acct.bracket.takeProfit }, { sl: 90, tp: null });
});

test('orders and bracket survive toJSON/fromJSON and reset clears them', () => {
  const acct = fresh();
  acct.marketOrder({ side: 'buy', qty: 1, price: 100, time: 0 });
  acct.setBracket({ stopLoss: 95, takeProfit: 120, time: 0 });
  acct.placeOrder({ type: 'stop', side: 'buy', qty: 1, price: 110, stopLoss: 105, time: 0 });
  const copy = PaperAccount.fromJSON(JSON.parse(JSON.stringify(acct)));
  assert.deepEqual(copy.orders, acct.orders);
  assert.equal(copy.orderSeq, 1);
  assert.deepEqual(copy.bracket, acct.bracket);
  assert.equal(copy.placeOrder({ type: 'limit', side: 'buy', qty: 1, price: 50, time: 0 }).id, 2);
  copy.reset();
  assert.deepEqual([copy.orders, copy.orderSeq, copy.bracket], [[], 0, null]);
});

test('an account saved before orders existed loads unchanged', () => {
  const old = {
    startingBalance: 5000,
    feeRate: 0.002,
    cash: 4000,
    position: 10,
    avgEntry: 100,
    realizedPnl: 12,
    feesPaid: 2,
    trades: [{ id: 1, side: 'buy', qty: 10, price: 100 }],
    seq: 1,
  };
  const acct = PaperAccount.fromJSON(old);
  assert.deepEqual(
    [acct.startingBalance, acct.feeRate, acct.cash, acct.position, acct.avgEntry, acct.realizedPnl, acct.feesPaid, acct.seq],
    [5000, 0.002, 4000, 10, 100, 12, 2, 1],
  );
  assert.deepEqual([acct.orders, acct.orderSeq, acct.bracket], [[], 0, null]);
  assert.deepEqual(acct.processCandle(bar(60, 100, 101, 99, 100)), []);
});

test('corrupt saved data falls back to fresh values instead of throwing', () => {
  for (const data of [null, undefined, 'junk', 42, {}]) {
    const acct = PaperAccount.fromJSON(data);
    assert.equal(acct.startingBalance, DEFAULT_BALANCE);
    assert.equal(acct.cash, DEFAULT_BALANCE);
    assert.equal(acct.position, 0);
  }
  const acct = PaperAccount.fromJSON({
    startingBalance: -1,
    feeRate: 7,
    cash: 'lots',
    position: Infinity,
    avgEntry: NaN,
    realizedPnl: null,
    feesPaid: 'x',
    trades: 'nope',
    seq: -3,
    orders: [
      null,
      { id: 3, type: 'limit', side: 'buy', qty: 1, price: 90, status: 'open', time: 5 },
      { id: 4, type: 'teleport', side: 'buy', qty: 1, price: 90 },
      { id: 5, type: 'limit', side: 'buy', qty: -1, price: 90 },
      { id: 6, type: 'limit', side: 'buy', qty: 1, price: 90, stopLoss: 95 },
      { id: 7, type: 'stop', side: 'sell', qty: 1, price: 90, status: 'filled' },
    ],
    orderSeq: 'x',
    bracket: { stopLoss: 1 },
  });
  assert.equal(acct.startingBalance, DEFAULT_BALANCE);
  assert.equal(acct.feeRate, DEFAULT_FEE_RATE);
  assert.equal(acct.cash, DEFAULT_BALANCE);
  assert.equal(acct.position, 0);
  assert.equal(acct.avgEntry, 0);
  assert.equal(acct.realizedPnl, 0);
  assert.equal(acct.feesPaid, 0);
  assert.deepEqual(acct.trades, []);
  assert.equal(acct.seq, 0);
  assert.deepEqual(acct.orders.map((o) => o.id), [3]);
  assert.equal(acct.orderSeq, 3);
  assert.equal(acct.bracket, null, 'no bracket without a position');
  assert.equal(acct.placeOrder({ type: 'limit', side: 'buy', qty: 1, price: 50, time: 0 }).id, 4);
  assert.equal(PaperAccount.fromJSON({ trades: [{ id: 9 }], seq: 2 }).seq, 9);
});

test('processCandle ignores a malformed bar', () => {
  const acct = fresh();
  acct.placeOrder({ type: 'limit', side: 'buy', qty: 1, price: 95, time: 0 });
  assert.deepEqual(acct.processCandle(null), []);
  assert.deepEqual(acct.processCandle({ t: 60, o: 99, h: NaN, l: 90, c: 95 }), []);
  assert.equal(acct.orders.length, 1);
});
