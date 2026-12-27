// What the scanner knows about a stock, worked out from its own daily history. Pure functions,
// shared by the engine and the tests. Arrays are oldest first and hold only days the stock traded.

const mean = (a) => a.reduce((x, y) => x + y, 0) / a.length;

// A split or bonus shows as an overnight jump no ordinary session allows. Earlier prices are scaled
// so the history is one continuous line; the usual ratios (1:2, 1:5, 1:10, 2:3 ...) are snapped to.
const RATIOS = [1 / 100, 1 / 50, 1 / 25, 1 / 20, 1 / 15, 1 / 10, 1 / 8, 1 / 6, 1 / 5, 1 / 4, 1 / 3, 2 / 5, 1 / 2, 3 / 5, 2 / 3];
export function adjustSplits(h) {
  const n = h.c.length;
  const events = [];
  for (let i = n - 1; i > 0; i--) {
    const jump = h.o[i] / h.c[i - 1];
    if (!(jump > 0) || (jump > 0.7 && jump < 1.5)) continue;
    const snap = [...RATIOS, ...RATIOS.map((r) => 1 / r)].find((r) => Math.abs(jump / r - 1) < 0.08) ?? jump;
    for (let k = 0; k < i; k++) {
      h.o[k] *= snap; h.h[k] *= snap; h.l[k] *= snap; h.c[k] *= snap;
      h.v[k] /= snap;
      if (h.d) h.d[k] /= snap;
    }
    events.push({ i, factor: snap });
  }
  return events;
}

export function rsi(c, n = 14) {
  if (c.length < n + 1) return null;
  let up = 0, dn = 0;
  for (let i = 1; i <= n; i++) {
    const d = c[i] - c[i - 1];
    if (d > 0) up += d; else dn -= d;
  }
  up /= n; dn /= n;
  for (let i = n + 1; i < c.length; i++) {
    const d = c[i] - c[i - 1];
    up = (up * (n - 1) + Math.max(d, 0)) / n;
    dn = (dn * (n - 1) + Math.max(-d, 0)) / n;
  }
  return dn === 0 ? 100 : 100 - 100 / (1 + up / dn);
}
const smaAt = (c, n, end = c.length) => (end < n ? null : mean(c.slice(end - n, end)));
const pct = (a, b) => (a > 0 && b > 0 ? (a / b - 1) * 100 : null);

// h: { o, h, l, c, v, d } where d is shares delivered (NSE only).
export function metrics(h) {
  const { o, h: hi, l: lo, c, v, d } = h;
  const n = c.length, i = n - 1;
  if (n < 1) return null;
  const back = (k) => (n > k ? pct(c[i], c[i - k]) : null);
  const past = (a, k) => a.slice(Math.max(0, i - k), i); // the k days before today
  const vAvg = i >= 5 ? mean(past(v, 20)) : null;
  const m = {
    chg: n > 1 ? pct(c[i], c[i - 1]) : null,
    r5: back(5), r21: back(21), r63: back(63), r126: back(126),
    vr: vAvg > 0 ? v[i] / vAvg : null,
    rsi: rsi(c),
    gap: n > 1 ? pct(o[i], c[i - 1]) : null,
  };
  for (const k of [20, 50, 100]) {
    const s = smaAt(c, k);
    m[`s${k}`] = s ? pct(c[i], s) : null;
  }
  if (n > 15) {
    const trs = [];
    for (let k = n - 14; k < n; k++) trs.push(Math.max(hi[k] - lo[k], Math.abs(hi[k] - c[k - 1]), Math.abs(lo[k] - c[k - 1])));
    m.atr = (mean(trs) / c[i]) * 100;
  } else m.atr = null;
  if (n > 21) {
    const r = [];
    for (let k = Math.max(1, n - 60); k < n; k++) r.push(Math.log(c[k] / c[k - 1]));
    const mu = mean(r);
    m.vol = Math.sqrt(r.reduce((a, x) => a + (x - mu) ** 2, 0) / (r.length - 1)) * Math.sqrt(252) * 100;
  } else m.vol = null;
  m.dp = d && d[i] != null && v[i] > 0 ? (d[i] / v[i]) * 100 : null;
  if (d && i >= 5) {
    const ds = [];
    for (let k = Math.max(0, i - 20); k < i; k++) if (d[k] != null && v[k] > 0) ds.push((d[k] / v[k]) * 100);
    m.dpa = ds.length ? mean(ds) : null;
  } else m.dpa = null;
  m.sig = signals(h, m);
  return m;
}

// Tags the scanner presets look for. Each one is a plain rule on daily prices, nothing hidden.
export function signals({ o, h: hi, l: lo, c, v }, m) {
  const n = c.length, i = n - 1, out = [];
  if (n < 3) return out;
  const before = (a, k) => a.slice(Math.max(0, i - k), i);
  if (n > 20) {
    if (c[i] > Math.max(...before(hi, 20))) out.push("breakout");
    if (c[i] < Math.min(...before(lo, 20))) out.push("breakdown");
  }
  if (n > 50) {
    const now = smaAt(c, 20) - smaAt(c, 50), then = smaAt(c, 20, n - 1) - smaAt(c, 50, n - 1);
    if (now > 0 && then <= 0) out.push("cross-up");
    if (now < 0 && then >= 0) out.push("cross-down");
  }
  if (m.vr >= 3) out.push("volume");
  if (m.dp != null && m.dpa > 0 && m.dp >= m.dpa * 1.4 && m.vr >= 1.5) out.push("delivery");
  if (n > 7) {
    const range = (k) => hi[k] - lo[k];
    if (range(i) > 0 && [1, 2, 3, 4, 5, 6].every((k) => range(i) < range(i - k))) out.push("squeeze");
  }
  if (hi[i] < hi[i - 1] && lo[i] > lo[i - 1]) out.push("inside");
  const red = (k) => c[k] < o[k], green = (k) => c[k] > o[k];
  if (red(i - 1) && green(i) && c[i] >= o[i - 1] && o[i] <= c[i - 1]) out.push("bull-engulf");
  if (green(i - 1) && red(i) && o[i] >= c[i - 1] && c[i] <= o[i - 1]) out.push("bear-engulf");
  if (m.gap >= 2) out.push("gap-up");
  if (m.gap <= -2) out.push("gap-down");
  if (m.rsi != null && m.rsi <= 30) out.push("oversold");
  if (m.rsi != null && m.rsi >= 70) out.push("overbought");
  return out;
}

// Slope of a stock's daily moves against the index's, over the days both have.
export function beta(stock, index) {
  const x = [], y = [];
  for (let i = 0; i < stock.length; i++)
    if (Number.isFinite(stock[i]) && Number.isFinite(index[i])) { x.push(index[i]); y.push(stock[i]); }
  if (x.length < 30) return null;
  const mx = mean(x), my = mean(y);
  let cov = 0, varx = 0;
  for (let i = 0; i < x.length; i++) { cov += (x[i] - mx) * (y[i] - my); varx += (x[i] - mx) ** 2; }
  return varx ? cov / varx : null;
}

// Price and open interest together say what futures traders did today.
export function buildup(pricePct, oiPct) {
  if (!Number.isFinite(pricePct) || !Number.isFinite(oiPct) || Math.abs(oiPct) < 1) return null;
  if (oiPct > 0) return pricePct >= 0 ? "Long build-up" : "Short build-up";
  return pricePct >= 0 ? "Short covering" : "Long unwinding";
}

// Relative rotation: how strong a line is against a benchmark (x) and whether that is improving (y).
// 100 is level with the benchmark. x = relative price vs its own 50-day average, smoothed over 10 days so
// one odd day doesn't throw it across the chart; y = x vs its 20-day average. One tail point per week.
const smooth = (a, n) => a.slice(n - 1).map((_, i) => mean(a.slice(i, i + n)));
export function rotation(line, bench, { tail = 5, step = 5 } = {}) {
  const rs = [];
  for (let i = 0; i < line.length; i++) if (line[i] > 0 && bench[i] > 0) rs.push(line[i] / bench[i]);
  if (rs.length < 90) return [];
  const base = smooth(rs, 50), x = smooth(base.map((m, i) => (100 * rs[i + 49]) / m), 10), slow = smooth(x, 20);
  const pts = slow.map((m, i) => ({ x: x[i + 19], y: (100 * x[i + 19]) / m }));
  const out = [];
  for (let i = pts.length - 1; i >= 0 && out.length < tail; i -= step) out.unshift(pts[i]);
  return out;
}
export const quadrant = ({ x, y }) => (x >= 100 ? (y >= 100 ? "Leading" : "Weakening") : y >= 100 ? "Improving" : "Lagging");
