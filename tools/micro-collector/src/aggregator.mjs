// One row per second per symbol from raw Binance futures stream events. Pure logic, no I/O.
export class Aggregator {
  constructor(sym) { this.sym = sym; this.bids = []; this.asks = []; this.depthAt = 0; this.buyVol = 0; this.sellVol = 0; this.trades = 0; this.last = 0; this.liqBuy = 0; this.liqSell = 0; this.oi = null; this.sec = -1; }
  onDepth(bids, asks, nowMs) { this.bids = bids; this.asks = asks; this.depthAt = nowMs; }
  /** buyerIsMaker=true means the aggressor SOLD. */
  onTrade(price, qty, buyerIsMaker) { this.last = price; this.trades++; if (buyerIsMaker) this.sellVol += qty * price; else this.buyVol += qty * price; }
  /** side is the liquidation ORDER side: SELL = a long was liquidated. */
  onLiquidation(side, price, qty) { if (side === 'SELL') this.liqSell += price * qty; else this.liqBuy += price * qty; }
  onOpenInterest(oi) { this.oi = oi; }
  /** Returns the finished row when a new second starts, else null. A second with no fresh order book (older than staleMs) gives no row, so it counts as a gap. */
  tick(nowMs, staleMs = 5000) {
    const s = Math.floor(nowMs / 1000);
    if (this.sec < 0) { this.sec = s; return null; }
    if (s === this.sec) return null;
    const row = (nowMs - this.depthAt <= staleMs) ? this.snapshot(this.sec * 1000) : null;
    this.sec = s; this.buyVol = this.sellVol = this.liqBuy = this.liqSell = 0; this.trades = 0;
    return row;
  }
  snapshot(ts) {
    if (!this.bids.length || !this.asks.length) return null;
    const bb = this.bids[0].p, ba = this.asks[0].p, mid = (bb + ba) / 2;
    const sum = (l, n) => l.slice(0, n).reduce((x, y) => x + y.p * y.q, 0);
    const imb = (n) => { const b = sum(this.bids, n), a = sum(this.asks, n); return b + a > 0 ? (b - a) / (b + a) : 0; };
    const r = (x, d) => Math.round(x * 10 ** d) / 10 ** d;
    return { ts, sym: this.sym, mid, spreadBp: r(((ba - bb) / mid) * 1e4, 4), imb5: r(imb(5), 4), imb10: r(imb(10), 4), bidDepth10: r(sum(this.bids, 10), 0), askDepth10: r(sum(this.asks, 10), 0),
      buyVol: r(this.buyVol, 0), sellVol: r(this.sellVol, 0), trades: this.trades, last: this.last || mid, liqBuyUsd: r(this.liqBuy, 0), liqSellUsd: r(this.liqSell, 0), oi: this.oi };
  }
}
