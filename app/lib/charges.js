// What a round trip costs in India besides the price: broker, taxes, exchange. Rates change, so every
// one is a number you can edit in the planner. These are the published rates as of December 2026.
// Percentages of traded value; for options, of the premium.
export const PRODUCTS = {
  delivery: { name: "Delivery (hold overnight)", broker: { pct: 0, cap: 0 }, sttBuy: 0.1, sttSell: 0.1, stamp: 0.015, exchange: 0.00307 },
  intraday: { name: "Intraday (same day)", broker: { pct: 0.03, cap: 20 }, sttBuy: 0, sttSell: 0.025, stamp: 0.003, exchange: 0.00307 },
  futures: { name: "Futures", broker: { pct: 0.03, cap: 20 }, sttBuy: 0, sttSell: 0.05, stamp: 0.002, exchange: 0.00183 },
  options: { name: "Options", broker: { flat: 20 }, sttBuy: 0, sttSell: 0.15, stamp: 0.003, exchange: 0.03553 },
};
export const SEBI = 0.0001, GST = 18;
const brokerage = (b, value) => (b.flat ? b.flat : b.pct ? Math.min(b.cap || Infinity, (value * b.pct) / 100) : 0);

export function charges(product, buy, sell, qty, over = {}) {
  const p = { ...PRODUCTS[product], ...over }, b = buy * qty, s = sell * qty, pc = (x, v) => (x * v) / 100;
  const broker = brokerage(p.broker, b) + brokerage(p.broker, s);
  const exchange = pc(p.exchange, b + s), sebi = pc(SEBI, b + s);
  const out = { broker, stt: pc(p.sttBuy, b) + pc(p.sttSell, s), exchange, sebi, stamp: pc(p.stamp, b), gst: pc(GST, broker + exchange + sebi) };
  out.total = Object.values(out).reduce((a, x) => a + x, 0);
  return out;
}
export const net = (product, side, entry, exit, qty, over) => {
  const [buy, sell] = side > 0 ? [entry, exit] : [exit, entry];
  return (sell - buy) * qty - charges(product, buy, sell, qty, over).total;
};
// The exit price where the trade has paid its own costs.
export function breakeven(product, side, entry, qty, over) {
  let lo = entry * 0.5, hi = entry * 1.5;
  for (let i = 0; i < 60; i++) {
    const mid = (lo + hi) / 2, win = net(product, side, entry, mid, qty, over) > 0;
    if (win === side > 0) hi = mid; else lo = mid;
  }
  return (lo + hi) / 2;
}
// How many shares keep the loss at the stop, costs included, within what you are ready to lose.
export function size({ capital, riskPct, entry, stop, lot = 1, product = "delivery", side = 1, over }) {
  const budget = (capital * riskPct) / 100, gap = Math.abs(entry - stop);
  if (!(budget > 0) || !(gap > 0) || !(entry > 0)) return null;
  const loss = (n) => -net(product, side, entry, stop, n, over);
  let n = Math.floor(budget / gap / lot) * lot;
  while (n > 0 && loss(n) > budget) n -= Math.max(lot, Math.floor((n * (1 - budget / loss(n))) / lot) * lot);
  n = Math.max(0, n);
  const afford = product === "delivery" || (product === "options" && side > 0) ? Math.floor(capital / entry / lot) * lot : Infinity;
  const qty = Math.min(n, afford);
  return { qty, budget, limitedBy: afford < n ? "capital" : "risk", loss: qty ? loss(qty) : 0, value: qty * entry };
}
