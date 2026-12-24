// A paper-trading ledger. Virtual money only: it never talks to an exchange and
// holds no keys. One signed position (long, short or flat), average entry price,
// cash, fees and a full trade log. Kept dependency-free so the same file runs in
// the browser and under `node --test`.

export const DEFAULT_BALANCE = 10000;
export const DEFAULT_FEE_RATE = 0.001;

const EPS = 1e-9;

const ORDER_TYPES = new Set(['limit', 'stop']);
const finite = (v) => typeof v === 'number' && Number.isFinite(v);
const positive = (v) => finite(v) && v > 0;
const finiteOr = (v, fallback) => (finite(v) ? v : fallback);

/** null/undefined stays null; anything else must be a positive finite number. */
function optionalPrice(value, label) {
  if (value == null || value === '') return null;
  const n = Number(value);
  if (!Number.isFinite(n) || n <= 0) throw new Error(`${label} must be a positive number`);
  return n;
}

/** For a long the stop sits below `ref` and the target above it; a short is mirrored. */
function checkBracketSides(side, ref, stopLoss, takeProfit, refLabel) {
  if (side === 'buy') {
    if (stopLoss != null && !(stopLoss < ref)) throw new Error(`stop loss must be below the ${refLabel} for a long`);
    if (takeProfit != null && !(takeProfit > ref)) throw new Error(`take profit must be above the ${refLabel} for a long`);
  } else {
    if (stopLoss != null && !(stopLoss > ref)) throw new Error(`stop loss must be above the ${refLabel} for a short`);
    if (takeProfit != null && !(takeProfit < ref)) throw new Error(`take profit must be below the ${refLabel} for a short`);
  }
}

/**
 * The part of a bar an order or bracket is allowed to see. Something placed
 * during or after the bar opened (`item.time >= candle.t`) never saw the earlier
 * part of that bar, so it is only tested against the latest price (the close).
 * On a live, still-forming bar that makes each update behave like a tick.
 */
function visibleRange(item, candle) {
  if (finite(item.time) && item.time >= candle.t) return { o: candle.c, h: candle.c, l: candle.c };
  return { o: candle.o, h: candle.h, l: candle.l };
}

function cleanOrder(o) {
  if (!o || typeof o !== 'object') return null;
  const type = String(o.type || '').toLowerCase();
  const side = String(o.side || '').toLowerCase();
  if (!ORDER_TYPES.has(type) || (side !== 'buy' && side !== 'sell')) return null;
  if (!positive(o.qty) || !positive(o.price) || !positive(o.id)) return null;
  if ((o.status ?? 'open') !== 'open') return null;
  const sl = positive(o.stopLoss) ? o.stopLoss : null;
  const tp = positive(o.takeProfit) ? o.takeProfit : null;
  try {
    checkBracketSides(side, o.price, sl, tp, 'order price');
  } catch {
    return null;
  }
  return {
    id: o.id,
    type,
    side,
    qty: o.qty,
    price: o.price,
    stopLoss: sl,
    takeProfit: tp,
    time: finiteOr(o.time, 0),
    note: typeof o.note === 'string' ? o.note : '',
    status: 'open',
  };
}

export class PaperAccount {
  constructor({ balance = DEFAULT_BALANCE, feeRate = DEFAULT_FEE_RATE } = {}) {
    if (!(balance > 0)) throw new Error('starting balance must be positive');
    if (!(feeRate >= 0 && feeRate < 1)) throw new Error('fee rate must be between 0 and 1');
    this.startingBalance = balance;
    this.feeRate = feeRate;
    this.cash = balance;
    this.position = 0;
    this.avgEntry = 0;
    this.realizedPnl = 0;
    this.feesPaid = 0;
    this.trades = [];
    this.seq = 0;
    this.orders = []; // pending limit/stop orders, oldest first
    this.orderSeq = 0;
    this.bracket = null; // { stopLoss, takeProfit, time } on the open position
  }

  /** How much of the base asset the free cash could buy at this price, fees included. */
  maxBuyable(price) {
    if (!(price > 0)) return 0;
    return this.cash / (price * (1 + this.feeRate));
  }

  /**
   * Market order at `price`. `side` is 'buy' or 'sell', `qty` is base-asset units.
   * Buys are limited by free cash and sells by position size plus collateral, so
   * the account can never go below zero equity. Returns the trade record.
   */
  marketOrder({ side, qty, price, time = Date.now(), note = '' }) {
    const s = String(side || '').toLowerCase();
    if (s !== 'buy' && s !== 'sell') throw new Error("side must be 'buy' or 'sell'");
    const quantity = Number(qty);
    const px = Number(price);
    if (!Number.isFinite(quantity) || quantity <= 0) throw new Error('quantity must be a positive number');
    if (!Number.isFinite(px) || px <= 0) throw new Error('price must be a positive number');

    const signed = s === 'buy' ? quantity : -quantity;
    const fee = quantity * px * this.feeRate;

    let cash = this.cash - signed * px - fee;
    let position = this.position + signed;
    let avgEntry = this.avgEntry;
    let realized = 0;

    const sameDirection = this.position === 0 || Math.sign(this.position) === Math.sign(signed);
    const closingQty = sameDirection ? 0 : Math.min(Math.abs(signed), Math.abs(this.position));
    const openingQty = quantity - closingQty;

    if (closingQty > 0) {
      realized = (px - this.avgEntry) * closingQty * Math.sign(this.position);
    }

    if (position === 0) {
      avgEntry = 0;
    } else if (openingQty > 0) {
      // Either a fresh position or a flip: the new leg starts at the fill price.
      const carried = Math.abs(position) - openingQty;
      avgEntry = carried > EPS ? (this.avgEntry * carried + px * openingQty) / Math.abs(position) : px;
    } else {
      avgEntry = this.avgEntry; // pure reduction keeps the entry price
    }

    const equityBefore = this.cash + this.position * px;
    if (cash < -EPS) {
      throw new Error(`not enough cash: need ${(quantity * px + fee).toFixed(2)}, have ${this.cash.toFixed(2)}`);
    }
    const shortGrows = position < 0 && -position > Math.max(0, -this.position) + EPS;
    if (shortGrows && Math.abs(position) * px > equityBefore + EPS) {
      throw new Error(
        `not enough collateral for that short: ${(Math.abs(position) * px).toFixed(2)} notional against ${equityBefore.toFixed(2)} equity`,
      );
    }

    const before = this.position;
    this.cash = cash;
    this.position = Math.abs(position) < EPS ? 0 : position;
    if (this.position === 0 || (before !== 0 && Math.sign(before) !== Math.sign(this.position))) this.bracket = null;
    this.avgEntry = avgEntry;
    this.realizedPnl += realized;
    this.feesPaid += fee;
    this.seq += 1;

    const trade = {
      id: this.seq,
      time,
      side: s,
      qty: quantity,
      price: px,
      fee,
      cashAfter: this.cash,
      positionAfter: this.position,
      avgEntryAfter: this.avgEntry,
      realizedPnl: realized,
      note,
    };
    this.trades.push(trade);
    return trade;
  }

  // --- pending orders and brackets -----------------------------------------

  /**
   * Queue a limit or stop order. Nothing is reserved: cash and collateral are
   * checked when it fills, through marketOrder, and an order that cannot be paid
   * for then is rejected.
   *   limit buy  fills when price trades at or below `price`
   *   limit sell fills when price trades at or above `price`
   *   stop buy   fills when price trades at or above `price`
   *   stop sell  fills when price trades at or below `price`
   * Pass `mark` (the current price) to refuse an order that would fill at once,
   * and a market order should be used instead. `stopLoss`/`takeProfit` become
   * the position's bracket when the order fills.
   */
  placeOrder({ type, side, qty, price, stopLoss = null, takeProfit = null, time = Date.now(), note = '', mark } = {}) {
    const t = String(type || '').toLowerCase();
    if (!ORDER_TYPES.has(t)) throw new Error("order type must be 'limit' or 'stop'");
    const s = String(side || '').toLowerCase();
    if (s !== 'buy' && s !== 'sell') throw new Error("side must be 'buy' or 'sell'");
    const quantity = Number(qty);
    const px = Number(price);
    if (!Number.isFinite(quantity) || quantity <= 0) throw new Error('quantity must be a positive number');
    if (!Number.isFinite(px) || px <= 0) throw new Error('price must be a positive number');
    const sl = optionalPrice(stopLoss, 'stop loss');
    const tp = optionalPrice(takeProfit, 'take profit');
    checkBracketSides(s, px, sl, tp, 'order price');

    if (mark != null) {
      const m = Number(mark);
      if (!Number.isFinite(m) || m <= 0) throw new Error('mark must be a positive number');
      const immediate =
        (t === 'limit' && s === 'buy' && px >= m) ||
        (t === 'limit' && s === 'sell' && px <= m) ||
        (t === 'stop' && s === 'buy' && px <= m) ||
        (t === 'stop' && s === 'sell' && px >= m);
      if (immediate) {
        const where = (t === 'limit') === (s === 'buy') ? 'below' : 'above';
        throw new Error(`a ${t} ${s} must be ${where} the current price (${m}); it would fill at once, use a market order`);
      }
    }

    this.orderSeq += 1;
    const order = {
      id: this.orderSeq,
      type: t,
      side: s,
      qty: quantity,
      price: px,
      stopLoss: sl,
      takeProfit: tp,
      time: Number.isFinite(Number(time)) ? Number(time) : Date.now(),
      note: String(note ?? ''),
      status: 'open',
    };
    this.orders.push(order);
    return order;
  }

  /** Remove one pending order. Returns it marked 'cancelled', or null if there is no such open order. */
  cancelOrder(id) {
    const index = this.orders.findIndex((o) => o.id === id);
    if (index < 0) return null;
    const [order] = this.orders.splice(index, 1);
    order.status = 'cancelled';
    return order;
  }

  /** Remove every pending order. Returns the cancelled orders. */
  cancelAll() {
    const cancelled = this.orders;
    this.orders = [];
    for (const o of cancelled) o.status = 'cancelled';
    return cancelled;
  }

  /**
   * Attach a stop loss and/or take profit to the open position. A leg left
   * undefined keeps its current value; null removes it. New levels are checked
   * against `mark` when given (so a stop can trail into profit) and against
   * the average entry otherwise. The bracket is dropped when the position goes
   * flat or flips.
   */
  setBracket({ stopLoss, takeProfit, mark, time = Date.now() } = {}) {
    if (this.position === 0) throw new Error('no open position to protect');
    const side = this.position > 0 ? 'buy' : 'sell';
    const current = this.bracket || { stopLoss: null, takeProfit: null };
    const sl = stopLoss === undefined ? current.stopLoss : optionalPrice(stopLoss, 'stop loss');
    const tp = takeProfit === undefined ? current.takeProfit : optionalPrice(takeProfit, 'take profit');
    const m = Number(mark);
    const useMark = mark != null && Number.isFinite(m) && m > 0;
    // Only the legs being changed are checked; a kept leg was checked when it was set.
    checkBracketSides(
      side,
      useMark ? m : this.avgEntry,
      stopLoss === undefined ? null : sl,
      takeProfit === undefined ? null : tp,
      useMark ? 'current price' : 'entry price',
    );
    const keepTrail = stopLoss === undefined && current.trailPct != null && sl != null;
    this.bracket = sl == null && tp == null ? null : { stopLoss: sl, takeProfit: tp, time: Number.isFinite(Number(time)) ? Number(time) : Date.now() };
    if (this.bracket && keepTrail) Object.assign(this.bracket, { trailPct: current.trailPct, peak: current.peak, barT: current.barT ?? null, barPeak: current.barPeak ?? null });
    return this.bracket;
  }

  /**
   * A trailing stop `percent` away from the best price since it was set: it
   * starts from `mark` (or the average entry), only ever moves in the
   * position's favour, and is raised after each bar from that bar's high (or
   * lowered from its low for a short), so it acts from the next bar on and
   * never on a price the bar may have reached after it fell. A take profit
   * already set is kept. Setting a fixed stop with setBracket turns it off.
   */
  setTrailingStop({ percent, mark, time = Date.now() } = {}) {
    if (this.position === 0) throw new Error('no open position to protect');
    const p = Number(percent);
    if (!Number.isFinite(p) || !(p > 0 && p < 100)) throw new Error('trailing stop must be between 0 and 100%');
    const m = Number(mark);
    const ref = mark != null && Number.isFinite(m) && m > 0 ? m : this.avgEntry;
    const long = this.position > 0;
    const stop = long ? ref * (1 - p / 100) : ref * (1 + p / 100);
    const tp = this.bracket ? this.bracket.takeProfit : null;
    this.bracket = {
      stopLoss: stop,
      takeProfit: tp,
      time: Number.isFinite(Number(time)) ? Number(time) : Date.now(),
      trailPct: p,
      peak: ref,
    };
    return this.bracket;
  }

  clearBracket() {
    this.bracket = null;
  }

  /**
   * Feed one bar ({t,o,h,l,c}) to the pending orders and the bracket. Call it
   * for every new bar and every update of the forming bar, never for bars that
   * closed before an order was placed: anything placed at or after `candle.t`
   * is only tested against the bar's close (see visibleRange), anything older
   * against the full open/high/low. `time` stamps the resulting trades and
   * defaults to `candle.t`.
   *
   * 1. Bracket first. A stop fills at its level, or at the open when the bar
   *    gapped through it; a target fills at its level, or at the open when the
   *    bar opened beyond it. When one bar touches both, the stop wins, unless
   *    the bar opened beyond the target (then the target filled first).
   * 2. Then pending orders, oldest first, filled through marketOrder at the
   *    order price or the better open on a gap. An order marketOrder refuses
   *    (cash, collateral) is rejected and dropped. A filled order that carries
   *    stopLoss/takeProfit sets the bracket on the position it opened.
   *
   * Returns [{ kind: 'fill'|'stop'|'target'|'rejected', order?, trade?, reason? }].
   */
  processCandle(candle, { time } = {}) {
    const events = [];
    if (!candle || ![candle.t, candle.o, candle.h, candle.l, candle.c].every(finite)) return events;
    const stamp = finite(time) ? time : candle.t;

    if (this.bracket && this.position !== 0) {
      const tb = this.bracket;
      if (tb.trailPct != null && tb.barT != null && candle.t > tb.barT) {
        const up = this.position > 0;
        tb.peak = tb.barPeak;
        const level = up ? tb.peak * (1 - tb.trailPct / 100) : tb.peak * (1 + tb.trailPct / 100);
        tb.stopLoss = up ? Math.max(tb.stopLoss, level) : Math.min(tb.stopLoss, level);
        tb.barT = null;
        tb.barPeak = null;
      }
      const { stopLoss: sl, takeProfit: tp } = this.bracket;
      const { o, h, l } = visibleRange(this.bracket, candle);
      const long = this.position > 0;
      const stopHit = sl != null && (long ? l <= sl : h >= sl);
      const targetHit = tp != null && (long ? h >= tp : l <= tp);
      const openedPastTarget = tp != null && (long ? o >= tp : o <= tp);
      let exit = null;
      if (stopHit && !(targetHit && openedPastTarget)) {
        exit = { kind: 'stop', note: 'stop loss', price: long ? Math.min(o, sl) : Math.max(o, sl) };
      } else if (targetHit) {
        exit = { kind: 'target', note: 'take profit', price: long ? Math.max(o, tp) : Math.min(o, tp) };
      }
      if (exit && this.bracket.trailPct != null && exit.kind === 'stop') exit.note = 'trailing stop';
      if (!exit && this.bracket.trailPct != null) {
        // Remember this bar's best price; it moves the stop once the bar is
        // over (see the top of this block), never within the bar itself.
        const b = this.bracket;
        b.barT = candle.t;
        b.barPeak = long ? Math.max(b.peak, h) : Math.min(b.peak, l);
      }
      if (exit) {
        try {
          const trade = this.marketOrder({ side: long ? 'sell' : 'buy', qty: Math.abs(this.position), price: exit.price, time: stamp, note: exit.note });
          this.bracket = null;
          events.push({ kind: exit.kind, trade });
        } catch (err) {
          events.push({ kind: 'rejected', reason: `${exit.note} could not close the position: ${err.message}` });
        }
      }
    }

    for (const order of [...this.orders]) {
      const { o, h, l } = visibleRange(order, candle);
      const buy = order.side === 'buy';
      let fill = null;
      if (order.type === 'limit') {
        if (buy && l <= order.price) fill = Math.min(o, order.price);
        else if (!buy && h >= order.price) fill = Math.max(o, order.price);
      } else if (buy && h >= order.price) {
        fill = Math.max(o, order.price);
      } else if (!buy && l <= order.price) {
        fill = Math.min(o, order.price);
      }
      if (fill == null) continue;
      this.orders.splice(this.orders.indexOf(order), 1);
      try {
        const trade = this.marketOrder({
          side: order.side,
          qty: order.qty,
          price: fill,
          time: stamp,
          note: order.note || `${order.type} ${order.side}`,
        });
        order.status = 'filled';
        order.fillPrice = fill;
        order.filledAt = stamp;
        order.tradeId = trade.id;
        const opened = buy ? this.position > 0 : this.position < 0;
        if (opened && (order.stopLoss != null || order.takeProfit != null)) {
          this.bracket = { stopLoss: order.stopLoss, takeProfit: order.takeProfit, time: candle.t };
        }
        events.push({ kind: 'fill', order, trade });
      } catch (err) {
        order.status = 'rejected';
        order.reason = err.message;
        events.push({ kind: 'rejected', order, reason: err.message });
      }
    }
    return events;
  }

  unrealizedPnl(mark) {
    if (this.position === 0 || !Number.isFinite(mark)) return 0;
    return (mark - this.avgEntry) * this.position;
  }

  /** Cash plus the market value of the open position: what the account is worth now. */
  equity(mark) {
    const price = Number.isFinite(mark) ? mark : this.avgEntry;
    return this.cash + this.position * price;
  }

  /** Net profit and loss since the start, fees included. */
  totalPnl(mark) {
    return this.equity(mark) - this.startingBalance;
  }

  reset() {
    this.cash = this.startingBalance;
    this.position = 0;
    this.avgEntry = 0;
    this.realizedPnl = 0;
    this.feesPaid = 0;
    this.trades = [];
    this.seq = 0;
    this.orders = [];
    this.orderSeq = 0;
    this.bracket = null;
  }

  toJSON() {
    return {
      startingBalance: this.startingBalance,
      feeRate: this.feeRate,
      cash: this.cash,
      position: this.position,
      avgEntry: this.avgEntry,
      realizedPnl: this.realizedPnl,
      feesPaid: this.feesPaid,
      trades: this.trades,
      seq: this.seq,
      orders: this.orders.map((o) => ({ ...o })),
      orderSeq: this.orderSeq,
      bracket: this.bracket ? { ...this.bracket } : null,
    };
  }

  /**
   * Rebuild an account from toJSON output. Accounts saved before pending orders
   * existed (no orders/orderSeq/bracket) load unchanged. Corrupt fields fall back
   * to a fresh account's values instead of throwing.
   */
  static fromJSON(data) {
    const d = data && typeof data === 'object' ? data : {};
    const balance = positive(d.startingBalance) ? d.startingBalance : DEFAULT_BALANCE;
    const feeRate = finite(d.feeRate) && d.feeRate >= 0 && d.feeRate < 1 ? d.feeRate : DEFAULT_FEE_RATE;
    const account = new PaperAccount({ balance, feeRate });
    account.cash = finiteOr(d.cash, balance);
    account.position = finiteOr(d.position, 0);
    account.avgEntry = account.position !== 0 && positive(d.avgEntry) ? d.avgEntry : 0;
    if (account.position !== 0 && account.avgEntry === 0) account.position = 0; // a position with no entry price is unusable
    account.realizedPnl = finiteOr(d.realizedPnl, 0);
    account.feesPaid = finiteOr(d.feesPaid, 0);
    account.trades = Array.isArray(d.trades) ? d.trades.filter((t) => t && typeof t === 'object') : [];
    const maxTradeId = account.trades.reduce((m, t) => (finite(t.id) && t.id > m ? t.id : m), 0);
    account.seq = Math.max(Number.isInteger(d.seq) && d.seq >= 0 ? d.seq : account.trades.length, maxTradeId);
    account.orders = Array.isArray(d.orders) ? d.orders.map(cleanOrder).filter(Boolean) : [];
    const maxOrderId = account.orders.reduce((m, o) => Math.max(m, o.id), 0);
    account.orderSeq = Math.max(Number.isInteger(d.orderSeq) && d.orderSeq >= 0 ? d.orderSeq : 0, maxOrderId);
    const b = d.bracket;
    if (b && typeof b === 'object' && account.position !== 0) {
      const sl = positive(b.stopLoss) ? b.stopLoss : null;
      const tp = positive(b.takeProfit) ? b.takeProfit : null;
      if (sl != null || tp != null) account.bracket = { stopLoss: sl, takeProfit: tp, time: finiteOr(b.time, 0) };
      if (account.bracket && sl != null && Number(b.trailPct) > 0 && Number(b.trailPct) < 100 && positive(b.peak)) {
        account.bracket.trailPct = Number(b.trailPct);
        account.bracket.peak = b.peak;
      }
    }
    return account;
  }
}
