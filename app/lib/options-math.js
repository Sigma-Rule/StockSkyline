// Option pricing and strategy maths. Black-Scholes with a flat rate; Indian index and stock options
// are European, so the formula applies directly. Prices are per share; time is in years.
import { normCdf } from "./quant.js";

const pdf = (x) => Math.exp(-0.5 * x * x) / Math.sqrt(2 * Math.PI);
const RATE = 0.065; // a round number for Indian short-term rates; a small effect on near expiries

export function price(type, s, k, t, iv, r = RATE) {
  if (t <= 0 || iv <= 0) return Math.max(0, type === "CE" ? s - k : k - s);
  const sd = iv * Math.sqrt(t), d1 = (Math.log(s / k) + (r + (iv * iv) / 2) * t) / sd, d2 = d1 - sd, df = Math.exp(-r * t);
  return type === "CE" ? s * normCdf(d1) - k * df * normCdf(d2) : k * df * normCdf(-d2) - s * normCdf(-d1);
}
// delta per 1 point; gamma per point; theta per calendar day; vega per 1 volatility point.
export function greeks(type, s, k, t, iv, r = RATE) {
  if (t <= 0 || !(iv > 0)) return { delta: type === "CE" ? (s > k ? 1 : 0) : s < k ? -1 : 0, gamma: 0, theta: 0, vega: 0 };
  const q = Math.sqrt(t), sd = iv * q, d1 = (Math.log(s / k) + (r + (iv * iv) / 2) * t) / sd, d2 = d1 - sd, df = Math.exp(-r * t);
  const decay = -(s * pdf(d1) * iv) / (2 * q);
  return {
    delta: type === "CE" ? normCdf(d1) : normCdf(d1) - 1,
    gamma: pdf(d1) / (s * sd),
    theta: (type === "CE" ? decay - r * k * df * normCdf(d2) : decay + r * k * df * normCdf(-d2)) / 365,
    vega: (s * pdf(d1) * q) / 100,
  };
}
// The volatility that explains a traded price, or null when no volatility can.
export function impliedVol(type, target, s, k, t, r = RATE) {
  if (!(target > 0) || t <= 0) return null;
  const floor = price(type, s, k, t, 1e-6, r);
  if (target <= floor + 1e-6) return null;
  let lo = 0.005, hi = 5;
  if (price(type, s, k, t, hi, r) < target) return null;
  for (let i = 0; i < 60; i++) {
    const mid = (lo + hi) / 2;
    if (price(type, s, k, t, mid, r) > target) hi = mid; else lo = mid;
  }
  const v = (lo + hi) / 2;
  return v < 0.0051 ? null : v;
}
// Contracts stop trading at 3:30 PM India time on expiry day.
export const yearsTo = (expiry, now = Date.now()) => Math.max(0, (Date.parse(`${expiry}T15:30:00+05:30`) - now) / (365 * 86400e3));

// The price futures (or put-call parity at the money) imply: better than spot for option volatility.
function forwardOf(rows, spot, t, r = RATE) {
  const near = [...rows].filter((x) => x[1] > 0 && x[6] > 0).sort((a, b) => Math.abs(a[0] - spot) - Math.abs(b[0] - spot)).slice(0, 3);
  if (!near.length) return spot;
  const f = near.reduce((a, x) => a + x[0] + (x[1] - x[6]) * Math.exp(r * t), 0) / near.length;
  return Math.abs(f / spot - 1) < 0.05 ? f : spot;
}
// chain rows: [strike, call price, prev, OI, OI change, volume, put price, prev, OI, OI change, volume]
export function analyse(rows, spot, t, r = RATE) {
  const f = forwardOf(rows, spot, t, r), s = f * Math.exp(-r * t); // spot that is consistent with the option prices
  let callOi = 0, putOi = 0, callVol = 0, putVol = 0;
  const out = rows.map((x) => {
    callOi += x[3]; putOi += x[8]; callVol += x[5]; putVol += x[10];
    const civ = x[5] > 0 || x[3] > 0 ? impliedVol("CE", x[1], s, x[0], t, r) : null, piv = x[10] > 0 || x[8] > 0 ? impliedVol("PE", x[6], s, x[0], t, r) : null;
    return { k: x[0], c: { p: x[1], prev: x[2], oi: x[3], doi: x[4], v: x[5], iv: civ, ...(civ ? greeks("CE", s, x[0], t, civ, r) : {}) }, p: { p: x[6], prev: x[7], oi: x[8], doi: x[9], v: x[10], iv: piv, ...(piv ? greeks("PE", s, x[0], t, piv, r) : {}) } };
  });
  const atm = out.reduce((a, x) => (!a || Math.abs(x.k - spot) < Math.abs(a.k - spot) ? x : a), null);
  const ivs = atm ? [atm.c.iv, atm.p.iv].filter(Boolean) : [];
  const atmIv = ivs.length ? ivs.reduce((a, b) => a + b, 0) / ivs.length : null;
  return { rows: out, forward: f, base: s, atm: atm?.k ?? null, atmIv, pcrOi: callOi ? putOi / callOi : null, pcrVol: callVol ? putVol / callVol : null, callOi, putOi, maxPain: maxPain(rows),
    move: atmIv ? spot * atmIv * Math.sqrt(t) : null, resistance: peak(out, "c"), support: peak(out, "p") };
}
const peak = (rows, side) => rows.reduce((a, x) => (!a || x[side].oi > a[side].oi ? x : a), null)?.k ?? null;
// The strike where option buyers as a group would receive the least at expiry.
export function maxPain(rows) {
  let best = null;
  for (const [k] of rows) {
    let pay = 0;
    for (const x of rows) pay += Math.max(0, k - x[0]) * x[3] + Math.max(0, x[0] - k) * x[8];
    if (!best || pay < best.pay) best = { k, pay };
  }
  return best?.k ?? null;
}

// ---------- strategies ----------
// leg: { side: 1 buy | -1 sell, type: "CE" | "PE" | "FUT", k, price, qty, iv }
const legAtExpiry = (l, s) => l.side * l.qty * ((l.type === "FUT" ? s : Math.max(0, l.type === "CE" ? s - l.k : l.k - s)) - l.price);
export const payoff = (legs, s) => legs.reduce((a, l) => a + legAtExpiry(l, s), 0);
export const valueAt = (legs, s, t) => legs.reduce((a, l) => a + l.side * l.qty * ((l.type === "FUT" ? s : price(l.type, s, l.k, t, l.iv || 0.15)) - l.price), 0);
export function strategy(legs, spot, t, iv) {
  const ks = [...new Set(legs.filter((l) => l.type !== "FUT").map((l) => l.k))].sort((a, b) => a - b);
  const pts = [0, ...ks, spot, Math.max(spot, ks.at(-1) || 0) * 3].sort((a, b) => a - b);
  // Expiry profit is a set of straight lines between strikes, so checking the corners and the far slope is exact.
  const slope = legs.reduce((a, l) => a + (l.type === "PE" ? 0 : l.side * l.qty), 0);
  const vals = pts.map((s) => payoff(legs, s));
  const breakevens = [];
  for (let i = 1; i < pts.length; i++) {
    const [a, b] = [vals[i - 1], vals[i]];
    if (a === 0 && pts[i - 1] > 0) breakevens.push(pts[i - 1]);
    else if (a * b < 0) breakevens.push(pts[i - 1] + ((pts[i] - pts[i - 1]) * -a) / (b - a));
  }
  const g = { delta: 0, gamma: 0, theta: 0, vega: 0 };
  for (const l of legs) {
    const x = l.type === "FUT" ? { delta: 1, gamma: 0, theta: 0, vega: 0 } : greeks(l.type, spot, l.k, t, l.iv || iv || 0.15);
    for (const k of Object.keys(g)) g[k] += l.side * l.qty * x[k];
  }
  const max = slope > 0 ? Infinity : Math.max(...vals), min = slope < 0 ? -Infinity : Math.min(...vals);
  return { max, min, breakevens: [...new Set(breakevens.map((x) => +x.toFixed(2)))], greeks: g, chance: chanceOfProfit(legs, spot, t, iv), cost: legs.reduce((a, l) => a + (l.type === "FUT" ? 0 : l.side * l.qty * l.price), 0) };
}
// Share of outcomes above zero at expiry if the price spreads out the way today's volatility says.
function chanceOfProfit(legs, spot, t, iv, r = RATE) {
  if (!(iv > 0) || t <= 0 || !legs.length) return null;
  const sd = iv * Math.sqrt(t), mu = Math.log(spot) + (r - (iv * iv) / 2) * t;
  let p = 0, all = 0;
  for (let z = -4; z <= 4; z += 0.01) {
    const w = pdf(z);
    all += w;
    if (payoff(legs, Math.exp(mu + sd * z)) > 0) p += w;
  }
  return p / all;
}
const pickStrike = (rows, target) => rows.reduce((a, x) => (!a || Math.abs(x.k - target) < Math.abs(a.k - target) ? x : a), null);
// Ready-made shapes; `steps` counts strikes away from the money.
export const TEMPLATES = [
  { id: "long-call", name: "Buy call", view: "Rising", legs: [[1, "CE", 0]] },
  { id: "long-put", name: "Buy put", view: "Falling", legs: [[1, "PE", 0]] },
  { id: "bull-call", name: "Bull call spread", view: "Rising a little", legs: [[1, "CE", 0], [-1, "CE", 1]] },
  { id: "bear-put", name: "Bear put spread", view: "Falling a little", legs: [[1, "PE", 0], [-1, "PE", -1]] },
  { id: "straddle", name: "Long straddle", view: "A big move either way", legs: [[1, "CE", 0], [1, "PE", 0]] },
  { id: "strangle", name: "Long strangle", view: "A very big move either way", legs: [[1, "CE", 1], [1, "PE", -1]] },
  { id: "condor", name: "Iron condor", view: "Staying in a range", legs: [[-1, "CE", 1], [1, "CE", 2], [-1, "PE", -1], [1, "PE", -2]] },
  { id: "butterfly", name: "Call butterfly", view: "Ending near one price", legs: [[1, "CE", -1], [-2, "CE", 0], [1, "CE", 1]] },
];
// `width` is the distance between legs, about one expected move so the shape suits the expiry.
export function build(template, a, spot, lot) {
  const live = a.rows.filter((x) => x.c.p > 0 && x.p.p > 0);
  const pool = live.length > 4 ? live : a.rows, width = Math.max((a.move || spot * 0.02) * 0.75, 1);
  return template.legs.map(([n, type, step]) => {
    const row = pickStrike(pool, spot + step * width), o = type === "CE" ? row.c : row.p;
    return { side: Math.sign(n), type, k: row.k, price: o.p, qty: Math.abs(n) * lot, iv: o.iv || a.atmIv };
  });
}
