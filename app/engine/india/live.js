// One place for "what is the price right now". The page says which shares are on screen; prices
// stream back several times a second. Your Upstox connection is used when you have added one,
// otherwise Yahoo's free stream, and if a stream goes quiet the app asks for prices every few seconds.

import * as india from "./market.js";
import * as upstox from "./upstox.js";
import { YahooLive } from "../yahoo-live.js";
import { yahooBatch } from "../providers.js";
import { session, istParts } from "../../lib/india.js";
import { settings } from "../settings.js";

const last = new Map(); // id -> { price, changePct, volume, open, high, low, prev, time, bid, ask, depth, at }
let wanted = { ids: [], until: 0 }; // what is on screen; the page says so again every 40 seconds
const pending = new Set();
let send = () => {};
let holidays = [], niftyDay = null;
export const onTicks = (fn) => { send = fn; };

const yahoo = new YahooLive(), up = new upstox.UpstoxLive();
let yahooIds = new Map(), upstoxIds = new Map(); // feed symbol -> app id

export function yahooOf(id) {
  if (india.isIndia(id)) return india.yahooSymbol(id);
  const [ex, t] = [id.slice(0, id.indexOf(":")), id.slice(id.indexOf(":") + 1)];
  if (ex === "US") return t.replace(/\./g, "-");
  return ex === "YAHOO" ? t : null;
}
function put(id, q, source) {
  const old = last.get(id) || {};
  const next = { ...old, ...Object.fromEntries(Object.entries(q).filter(([, v]) => v != null && !(typeof v === "number" && !Number.isFinite(v)))), source, at: Date.now() };
  delete next.symbol; delete next.key; delete next.hours;
  last.set(id, next);
  pending.add(id);
}
yahoo.on("price", (m) => {
  const id = yahooIds.get(m.symbol);
  if (id && (m.hours == null || m.hours === 1 || india.isIndia(id))) put(id, m, "Yahoo");
});
up.on("price", (m) => { const id = upstoxIds.get(m.key); if (id) put(id, m, "Upstox"); });

function deliver() {
  if (!pending.size) return;
  const list = [...pending].map((s) => { const q = last.get(s); return { s, p: q.price, c: q.changePct, v: q.volume, o: q.open, h: q.high, l: q.low, pc: q.prev, t: q.time, b: q.bid, a: q.ask, d: q.depth }; });
  pending.clear();
  send(list);
}

const ids = () => (wanted.until < Date.now() ? [] : wanted.ids);
function route() {
  const y = new Map(), u = new Map(), connected = !!upstox.token() && !up.error;
  for (const id of ids()) {
    const key = connected && india.isIndia(id) ? india.upstoxKey(id) : null;
    if (key) u.set(key, id);
    else { const s = yahooOf(id); if (s) y.set(s, id); }
  }
  yahooIds = y; upstoxIds = u;
  up.set(u.keys()); yahoo.set(y.keys());
}
export function watch(list) {
  wanted = { ids: [...new Set(list)].slice(0, 400), until: Date.now() + 90e3 };
  if (!settings.offline) route();
  return status();
}
const askHolidays = () => { if (upstox.token()) upstox.holidays().then((h) => { holidays = h; }).catch(() => {}); };
export function reconnect() { up.error = null; up.refused = false; up.close(); route(); askHolidays(); }
up.on("status", () => { if (up.error) route(); });

// ---------- market hours ----------
function usOpen(ms = Date.now()) {
  const p = Object.fromEntries(new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", weekday: "short", hour: "2-digit", minute: "2-digit", hour12: false }).formatToParts(ms).map((x) => [x.type, x.value]));
  const m = (Number(p.hour) % 24) * 60 + Number(p.minute);
  return !["Sat", "Sun"].includes(p.weekday) && m >= 570 && m < 960;
}
function indiaSession(ms = Date.now()) {
  const s = session(ms, holidays), now = istParts(ms);
  // The exchange never traded today although it is a weekday inside market hours: a holiday.
  if (["open", "auction"].includes(s.state) && now.minutes > 565 && niftyDay && niftyDay < now.day) return { state: "closed", label: "Closed for a holiday" };
  return s;
}

// ---------- the safety net: ask for prices when no stream is delivering them ----------
async function ask() {
  if (!ids().length || settings.offline) return;
  const now = Date.now(), inOpen = indiaSession().state !== "closed", us = usOpen();
  const quiet = ids().filter((id) => (india.isIndia(id) ? inOpen : /^US:/.test(id) ? us : /^YAHOO:/.test(id)) && now - (last.get(id)?.at || 0) > 8000).slice(0, 100);
  if (quiet.length) await quotes(quiet, { maxAge: 0 }).catch(() => {});
  // A stream that says it is connected but has gone silent (after the computer slept, say) is reopened.
  if (inOpen || us) for (const s of [yahoo, up]) if (s.connected && quiet.length && now - Math.max(s.lastTick, s.openedAt || 0) > 45e3) { s.close(); route(); }
}
async function checkDay() {
  const s = session(Date.now(), holidays);
  if (settings.offline || s.state === "closed") return;
  const [q] = await yahooBatch(["^NSEI"]).catch(() => []);
  if (q?.time) niftyDay = istParts(q.time * 1000).day;
}
export function start() {
  if (settings.offline) return;
  setInterval(deliver, 250);
  setInterval(ask, 5000);
  // A dropped connection to Upstox is tried again every minute; a refused token waits for a new one.
  setInterval(() => { if (up.error && !up.refused) up.error = null; route(); checkDay(); }, 60e3);
  setInterval(askHolidays, 12 * 3600e3);
  checkDay(); askHolidays();
}

// ---------- quotes on request ----------
const asked = new Map();
export async function quotes(list, { maxAge } = {}) {
  const now = Date.now(), out = {}, need = [];
  for (const id of list) {
    const open = india.isIndia(id) ? indiaSession().state !== "closed" : usOpen();
    const age = maxAge ?? (open ? 4000 : 60e3);
    const q = last.get(id);
    if (q && now - q.at <= age) out[id] = q; else need.push(id);
  }
  if (need.length && upstox.token() && !up.error) {
    const keys = new Map(need.filter(india.isIndia).map((id) => [india.upstoxKey(id), id]).filter(([k]) => k));
    if (keys.size) try {
      for (const [key, q] of await upstox.quotes([...keys.keys()])) { const id = keys.get(key); if (id) { put(id, q, "Upstox"); out[id] = last.get(id); } }
    } catch { /* Yahoo below */ }
  }
  const rest = need.filter((id) => !out[id] && yahooOf(id));
  if (rest.length) {
    const bySym = new Map(rest.map((id) => [yahooOf(id), id]));
    const key = [...bySym.keys()].join(",");
    if (!asked.has(key)) asked.set(key, yahooBatch([...bySym.keys()]).then((qs) => { for (const q of qs) { const id = bySym.get(q.yahoo); if (id) put(id, { ...q, yahoo: undefined, time: q.time * 1000 }, "Yahoo"); } }).catch(() => {}).finally(() => asked.delete(key)));
    // On a slow connection show what is already known; the answer is kept for the next look.
    await Promise.race([asked.get(key), new Promise((r) => setTimeout(r, 2500))]);
    for (const id of rest) if (last.has(id)) out[id] = last.get(id);
  }
  for (const id of need) if (!out[id] && india.isIndia(id)) {
    // Nothing live answered: the exchange's own last close.
    const r = india.store.rowOf.get(id) || india.indexRows().find((x) => x.s === id);
    if (r?.p) out[id] = { price: r.p, changePct: r.chg, volume: r.v || 0, open: r.o, high: r.h, low: r.l, prev: r.pc, source: "Exchange close" };
  }
  return out;
}
export const lastQuote = (id) => last.get(id) || null;

// ---------- the whole market, while it is trading ----------
let snap = { at: 0, map: new Map(), busy: null };
export async function snapshot() {
  const s = indiaSession(), today = istParts().day;
  const useful = !settings.offline && india.store.ready && (s.state !== "closed" || (istParts().minutes > 555 && niftyDay === today)) && india.store.day !== today;
  if (!useful) return null;
  const upstoxOn = !!upstox.token() && !up.error;
  if (Date.now() - snap.at > (upstoxOn ? 20e3 : 60e3) && !snap.busy)
    snap.busy = (async () => {
      const rows = india.store.rows.filter((r) => r.ex === "NSE");
      const idx = india.indexRows().map((r) => r.s);
      const map = new Map();
      if (upstoxOn) {
        const keys = new Map([...idx, ...rows.map((r) => r.s)].map((id) => [india.upstoxKey(id), id]).filter(([k]) => k));
        for (const [k, q] of await upstox.quotes([...keys.keys()])) map.set(keys.get(k), q);
      } else {
        // The free source answers 20 shares at a time, so it covers the 400 busiest.
        const list = [...idx, ...rows.sort((a, b) => b.to - a.to).slice(0, 400).map((r) => r.s)];
        const by = new Map(list.map((id) => [india.yahooSymbol(id), id]).filter(([y]) => y));
        for (const q of await yahooBatch([...by.keys()])) map.set(by.get(q.yahoo), q);
      }
      if (map.size) snap = { at: Date.now(), map, busy: null };
    })().catch(() => {}).finally(() => { snap.busy = null; });
  if (!snap.map.size) await snap.busy;
  return snap.map.size ? snap : null;
}
// The end-of-day table with live prices laid over it.
export function overlay(rows, map) {
  return rows.map((r) => {
    const q = map.get(r.s);
    if (!q?.price) return r;
    const k = q.price / r.p, move = (x) => (x == null ? x : +(((1 + x / 100) * k - 1) * 100).toFixed(2));
    const hi = r.hi ? Math.max(r.hi, q.high || 0) : r.hi, lo = r.lo ? Math.min(r.lo, q.low || Infinity) : r.lo;
    return { ...r, p: q.price, pc: r.p, chg: +(q.changePct ?? 0).toFixed(2), o: q.open ?? r.o, h: q.high ?? r.h, l: q.low ?? r.l, v: q.volume || r.v, to: (q.volume || 0) * q.price || r.to, live: 1,
      s20: move(r.s20), s50: move(r.s50), s100: move(r.s100), r5: move(r.r5), r21: move(r.r21), r63: move(r.r63), r126: move(r.r126), hi, lo, fhi: hi ? +((q.price / hi - 1) * 100).toFixed(2) : null, flo: lo ? +((q.price / lo - 1) * 100).toFixed(2) : null };
  });
}
export function status() {
  const on = !!upstox.token();
  return { india: indiaSession(), us: usOpen() ? "open" : "closed", source: on && !up.error ? "upstox" : "yahoo", upstox: { saved: on, connected: up.connected, error: up.error, lastTick: up.lastTick || null },
    yahoo: { connected: yahoo.connected, lastTick: yahoo.lastTick || null }, watching: ids().length };
}
