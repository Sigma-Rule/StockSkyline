// Portfolio risk from daily prices. Everything is a plain historical calculation: "if the last year's
// days happened again to what you hold today". It describes the past; it is not a forecast.
const mean = (a) => (a.length ? a.reduce((x, y) => x + y, 0) / a.length : 0);
const cov = (a, b) => { const ma = mean(a), mb = mean(b); return a.reduce((s, x, i) => s + (x - ma) * (b[i] - mb), 0) / Math.max(1, a.length - 1); };
export const sd = (a) => Math.sqrt(cov(a, a));
export const correlation = (a, b) => { const d = sd(a) * sd(b); return d ? cov(a, b) / d : 0; };

// Daily moves on the dates every series shares. series: { id: [{ time, close }] } -> { days, moves: { id: [] } }
export function align(series, days = 250) {
  const ids = Object.keys(series), maps = ids.map((id) => new Map(series[id].map((b) => [b.time, b.close])));
  if (!ids.length) return { days: [], moves: {} };
  // Indian and US holidays differ: use every date most of the holdings traded, and carry the last price over a gap.
  const count = new Map();
  for (const m of maps) for (const t of m.keys()) count.set(t, (count.get(t) || 0) + 1);
  const start = Math.max(...ids.map((id) => series[id][0]?.time ?? Infinity));
  const dates = [...count.entries()].filter(([t, n]) => t >= start && n >= ids.length / 2).map(([t]) => t).sort((a, b) => a - b).slice(-(days + 1));
  const moves = {};
  ids.forEach((id, i) => {
    let last = maps[i].get(dates[0]) ?? series[id].find((b) => b.time >= dates[0])?.close;
    moves[id] = dates.slice(1).map((t) => { const c = maps[i].get(t) ?? last, m = last ? c / last - 1 : 0; last = c; return m; });
  });
  return { days: dates.slice(1), moves };
}

// values: { id: money now }. Returns money figures for the whole basket.
export function basket(values, moves, bench) {
  const ids = Object.keys(values).filter((id) => moves[id]?.length), total = ids.reduce((a, id) => a + values[id], 0), n = ids.length ? moves[ids[0]].length : 0;
  if (!total || n < 20) return null;
  const pnl = Array.from({ length: n }, (_, i) => ids.reduce((a, id) => a + values[id] * moves[id][i], 0)), r = pnl.map((x) => x / total);
  const s = sd(r), parts = {};
  for (const id of ids) parts[id] = { weight: values[id] / total, vol: sd(moves[id]) * Math.sqrt(252), risk: s ? ((values[id] / total) * cov(moves[id], r)) / (s * s) : 0, beta: bench ? cov(moves[id], bench) / (cov(bench, bench) || 1) : null };
  const alone = ids.reduce((a, id) => a + (values[id] / total) * sd(moves[id]), 0);
  let level = 1, peak = 1, worst = 0;
  const curve = r.map((x) => { level *= 1 + x; peak = Math.max(peak, level); worst = Math.min(worst, level / peak - 1); return level; });
  return { total, n, pnl, returns: r, curve, vol: s * Math.sqrt(252), beta: bench ? cov(r, bench) / (cov(bench, bench) || 1) : null, var95: tail(pnl, 0.05).at, es95: tail(pnl, 0.05).mean, var99: tail(pnl, 0.01).at, drawdown: worst, spread: s ? alone / s : null, parts };
}
// The loss only `p` of past days were worse than, and the average of those worse days. Positive numbers are losses.
export function tail(pnl, p) {
  const a = [...pnl].sort((x, y) => x - y), k = Math.max(1, Math.floor(a.length * p));
  return { at: Math.max(0, -a[k - 1]), mean: Math.max(0, -mean(a.slice(0, k))) };
}
export const matrix = (ids, moves) => ids.map((a) => ids.map((b) => (a === b ? 1 : correlation(moves[a], moves[b]))));

// Broker holdings files: find the symbol, quantity and price columns by their usual names.
const COL = { symbol: /^(symbol|instrument|trading ?symbol|tradingsymbol|scrip|scrip ?name|stock ?symbol|ticker|stock ?name|company ?name|name)$/i, qty: /^(qty\.?|quantity|net ?qty\.?|total ?quantity|holding ?qty\.?|quantity ?available|free ?qty\.?|shares|units)$/i,
  price: /^(avg\.? ?(cost|price|rate)|average ?(cost|price|buy ?price|rate)|buy ?(avg\.?|average|price)( ?price)?|cost( ?price)?|avg ?trading ?price)$/i, isin: /^isin( ?code)?$/i };
export function parseHoldings(text) {
  const rows = String(text).split(/\r?\n/).map((l) => (l.match(/("([^"]|"")*"|[^,\t;]*)([,\t;]|$)/g) || []).map((c) => c.replace(/[,\t;]$/, "").replace(/^"|"$/g, "").replace(/""/g, '"').trim()));
  const at = rows.findIndex((r) => r.some((c) => COL.qty.test(c)) && r.some((c) => COL.symbol.test(c) || COL.isin.test(c)));
  if (at < 0) throw new Error("Couldn't find the columns. The file needs a symbol column and a quantity column.");
  const find = (re) => rows[at].findIndex((c) => re.test(c));
  const s = find(COL.symbol), q = find(COL.qty), p = find(COL.price), is = find(COL.isin), num = (v) => Number(String(v || "").replace(/[₹$,\s]/g, ""));
  const out = [];
  for (const r of rows.slice(at + 1)) {
    const symbol = (r[s] || "").replace(/-(EQ|BE)$/i, "").toUpperCase(), qty = num(r[q]);
    if ((!symbol && !r[is]) || !(qty > 0) || /^total/i.test(symbol)) continue;
    out.push({ symbol, isin: is >= 0 ? r[is] : null, qty, price: p >= 0 && num(r[p]) > 0 ? num(r[p]) : null });
  }
  if (!out.length) throw new Error("No holdings were found in that file.");
  return out;
}
