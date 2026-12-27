// What the Indian-market pages ask for: the overview, the scanner, one share, options and news.
import * as india from "./market.js";
import * as live from "./live.js";
import * as upstox from "./upstox.js";
import * as company from "../company.js";
import { cached, getCandles, getQuotes } from "../providers.js";

const bad = (status, message) => Object.assign(new Error(message), { status });
const need = () => {
  if (!india.store.ready) throw bad(503, india.store.error || `Getting the market ready: ${india.store.progress.step.toLowerCase()}`);
};

// NSE's daily file has every NSE index; the Sensex belongs to BSE, so its card comes from its chart.
async function withSensex(o) {
  const i = o.indices.findIndex((x) => x.s === "BSE:SENSEX");
  if (i < 0 || o.indices[i].p) return o;
  try {
    const [{ candles: c }, { "BSE:SENSEX": q = {} }] = await Promise.all([getCandles("BSE:SENSEX", "1D", 90), getQuotes(["BSE:SENSEX"])]), b = c.at(-1);
    const back = (n) => (c.length > n ? +((b.close / c.at(-1 - n).close - 1) * 100).toFixed(2) : null);
    const indices = [...o.indices];
    indices[i] = { ...indices[i], p: +(q.price ?? b.close).toFixed(2), chg: +(q.changePct ?? back(1)).toFixed(2), o: b.open, h: b.high, l: b.low, r5: back(5), r21: back(21), r63: back(63), sp: c.slice(-30).map((x) => x.close) };
    return { ...o, indices };
  } catch { return o; }
}

export const status = () => ({ ...india.status(), live: live.status() });

export async function market() {
  need();
  const o = await withSensex(india.overview()), snap = await live.snapshot();
  if (!snap) return { ...o, live: false };
  // While the market trades, today's prices replace yesterday's close in the cards and movers.
  const main = live.overlay(india.store.rows.filter((r) => r.ex === "NSE" && r.k === "stock" && snap.map.has(r.s)), snap.map).filter((r) => r.to >= 5e7);
  const top = (key, dir) => [...main].sort((a, b) => dir * (a[key] - b[key])).slice(0, 10);
  return { ...o, live: true, at: snap.at, covered: main.length,
    indices: o.indices.map((i) => { const l = snap.map.get(i.s); return l ? { ...i, p: l.price, chg: +(l.changePct ?? 0).toFixed(2), h: l.high ?? i.h, l: l.low ?? i.l } : { ...i, old: true }; }),
    sectors: india.sectorTable(main),
    movers: { ...o.movers, up: top("chg", -1), down: top("chg", 1), busy: top("to", -1) },
    now: { up: main.filter((r) => r.chg > 0).length, down: main.filter((r) => r.chg < 0).length } };
}

export async function scan(ex = "NSE") {
  need();
  let rows = india.store.rows.filter((r) => r.ex === ex && (ex === "NSE" || !r.tw)); // on BSE, only shares NSE doesn't have
  const snap = ex === "NSE" ? await live.snapshot() : null;
  // Without Upstox the busiest few hundred are live. Yesterday's move must not pass for today's on the rest.
  if (snap) rows = live.overlay(rows, snap.map).map((r) => (r.live ? r : { ...r, chg: null, gap: null }));
  return { covered: snap ? rows.filter((r) => r.live).length : 0, total: rows.length, day: ex === "NSE" ? india.store.day : india.store.bseDay, live: !!snap, history: india.store.days[ex.toLowerCase()].length, members: Object.fromEntries(Object.entries(india.store.members).map(([k, v]) => [k, [...v]])), rows };
}

export function stock(symbol) {
  const id = india.lookup(symbol) || symbol, s = india.stock(id);
  if (!s) throw bad(404, `No details for ${String(symbol).slice(0, 40)}`);
  return { ...s, quote: live.lastQuote(id) };
}

export function rotation() {
  need();
  return { day: india.store.day, rows: india.rotationTable() };
}

export function optionNames() {
  need();
  return india.optionNames();
}

export async function options(name = "NIFTY", expiry) {
  need();
  const t = String(name).toUpperCase(), o = india.options(t);
  // The options file arrives a little after the share files. Until then nobody knows what has options.
  if (!o && !india.store.fo) throw bad(503, "Option prices are still loading. Try again in a moment.");
  if (!o) throw bad(404, `${t.slice(0, 30)} has no futures or options on NSE.`);
  const expiries = Object.keys(o.ch), x = expiries.includes(expiry) ? expiry : expiries[0];
  const id = india.lookup(t) || `NSE:${t}`;
  const out = { t, id, name: india.nameOf(id) || t, kind: o.kind, day: o.day, spot: o.spot, lot: o.lot, fut: o.fut, expiries, x, rows: o.ch[x], source: "eod",
    totals: expiries.map((e) => { let c = 0, pu = 0; for (const r of o.ch[e]) { c += r[3]; pu += r[8]; } return { x: e, c, p: pu }; }) };
  const key = upstox.token() && india.upstoxKey(id);
  if (key) try {
    const l = await cached(`chain:${key}:${x}`, 5000, () => upstox.chain(key, x));
    if (l.rows.length) Object.assign(out, { rows: l.rows, spot: l.spot || out.spot, source: "live", at: Date.now() });
  } catch (e) { out.liveError = e.message; }
  return out;
}

export const news = () => cached("news:market-in", 5 * 60e3, company.marketNews);

// Your own Upstox token. It is tried first, so a wrong one is never saved.
export async function saveToken(text) {
  const t = String(text || "").trim().replace(/^Bearer\s+/i, "");
  if (!/^[\w.\-]{20,4000}$/.test(t)) throw bad(400, "That doesn't look like an Upstox token. Copy the whole Analytics Token and paste it again.");
  try {
    await upstox.check(t);
  } catch (e) {
    throw bad(400, e.status === 401 ? "Upstox didn't accept this token. Make a new Analytics Token and paste it again." : `Couldn't check the token with Upstox: ${e.message}`);
  }
  return useToken(t);
}
export const removeToken = () => useToken(null);
function useToken(t) {
  upstox.saveToken(t);
  live.reconnect();
  return live.status();
}
