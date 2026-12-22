// A paper-trading ledger. Virtual money only: it never talks to an exchange and
// holds no keys. One signed position (long, short or flat), average entry price,
// cash, fees and a full trade log. Kept dependency-free so the same file runs in
// the browser and under `node --test`.

export const DEFAULT_BALANCE = 10000;
export const DEFAULT_FEE_RATE = 0.001;

const EPS = 1e-9;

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

    this.cash = cash;
    this.position = Math.abs(position) < EPS ? 0 : position;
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
    };
  }

  static fromJSON(data) {
    const account = new PaperAccount({ balance: data.startingBalance, feeRate: data.feeRate });
    account.cash = data.cash;
    account.position = data.position;
    account.avgEntry = data.avgEntry;
    account.realizedPnl = data.realizedPnl;
    account.feesPaid = data.feesPaid;
    account.trades = Array.isArray(data.trades) ? data.trades : [];
    account.seq = data.seq || account.trades.length;
    return account;
  }
}
