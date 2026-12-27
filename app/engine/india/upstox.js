// Your own free Upstox connection: live NSE and BSE prices, five-level depth, minute charts back to
// 2022 and live option chains. It needs an "Analytics Token" from your Upstox account. That token can
// only read data; it can't place an order. It stays in data/feeds.json on this computer and is only
// ever sent to Upstox.

import * as files from "../../bridge/files.js";
import { Buffer } from "../buffer.js";
import { EventEmitter } from "../events.js";
import { feedConfig, FEEDS_FILE } from "../feeds.js";
import { fields, one, int } from "../protobuf.js";
import { nativeBase, resample, isIntraday, parseTf } from "../../lib/series.js";
import { istDay, addDays, dayTime } from "./archive.js";

const API = "https://api.upstox.com";
export const token = () => {
  const t = feedConfig().upstox?.token;
  return typeof t === "string" && t.length > 20 ? t : null;
};
export function saveToken(value) {
  const next = { ...feedConfig() };
  if (value) next.upstox = { token: value };
  else delete next.upstox;
  files.writeJson(FEEDS_FILE, next);
}
async function call(path, t = token()) {
  if (!t) throw new Error("Upstox isn't connected");
  const res = await fetch(API + path, { headers: { Authorization: `Bearer ${t}`, Accept: "application/json" }, signal: AbortSignal.timeout(12000) });
  const j = await res.json().catch(() => null);
  if (res.status === 401) throw Object.assign(new Error("Upstox says this token is wrong or has expired"), { status: 401 });
  if (!res.ok || j?.status !== "success") throw new Error(j?.errors?.[0]?.message || `Upstox returned HTTP ${res.status}`);
  return j.data;
}
export const check = (t) => call("/v2/market-quote/ltp?instrument_key=" + encodeURIComponent("NSE_INDEX|Nifty 50"), t);

// ---------- charts ----------
const UNITS = { "1m": ["minutes", 1, 28], "3m": ["minutes", 3, 28], "5m": ["minutes", 5, 28], "15m": ["minutes", 15, 28], "30m": ["minutes", 30, 85], "1h": ["hours", 1, 85],
  "1D": ["days", 1, 3600], "1W": ["weeks", 1, 3600], "1M": ["months", 1, 3600] };
export function toBars(rows, tf) {
  const daily = !isIntraday(tf);
  return (rows || []).map(([t, open, high, low, close, volume]) => ({ time: daily ? dayTime(String(t).slice(0, 10)) : Date.parse(t) / 1000, open, high, low, close, volume: volume || 0 }))
    .filter((b) => Number.isFinite(b.time)).sort((a, b) => a.time - b.time);
}
export async function candles(key, tf, limit) {
  const base = nativeBase(tf, Object.keys(UNITS));
  if (!base) throw new Error(`Upstox can't build a ${tf} chart`);
  const [unit, n, span] = UNITS[base];
  const need = Math.ceil((limit * parseTf(tf).seconds) / parseTf(base).seconds);
  const first = isIntraday(base) ? "2022-01-03" : "2000-01-01";
  const k = encodeURIComponent(key);
  const byTime = new Map();
  for (let to = istDay(), i = 0; to > first && byTime.size < need && i < 24; i++) {
    const from = addDays(to, -span) < first ? first : addDays(to, -span);
    const d = await call(`/v3/historical-candle/${k}/${unit}/${n}/${to}/${from}`);
    const bars = toBars(d?.candles, base);
    for (const b of bars) byTime.set(b.time, b);
    if (!bars.length && i > 1) break;
    to = addDays(from, -1);
  }
  if (isIntraday(base) || base === "1D") {
    const d = await call(`/v3/historical-candle/intraday/${k}/${unit}/${n}`).catch(() => null); // today so far
    for (const b of toBars(d?.candles, base)) byTime.set(b.time, b);
  }
  const bars = [...byTime.values()].sort((a, b) => a.time - b.time);
  return (base === tf ? bars : resample(bars, tf)).slice(-limit);
}

// ---------- prices for many shares at once ----------
export async function quotes(keys) {
  const out = new Map();
  for (let i = 0; i < keys.length; i += 500) {
    const d = await call(`/v2/market-quote/quotes?instrument_key=${keys.slice(i, i + 500).map(encodeURIComponent).join(",")}`);
    for (const q of Object.values(d || {})) {
      const prev = q.last_price - (q.net_change || 0);
      out.set(q.instrument_token, { price: q.last_price, prev, changePct: prev > 0 ? (q.last_price / prev - 1) * 100 : 0, volume: q.volume || 0, open: q.ohlc?.open, high: q.ohlc?.high, low: q.ohlc?.low,
        time: Number(q.last_trade_time) || Date.now(), depth: q.depth ? { b: q.depth.buy?.map((x) => [x.price, x.quantity]), a: q.depth.sell?.map((x) => [x.price, x.quantity]) } : null });
    }
  }
  return out;
}
// Same row shape as the end-of-day chain in market.js.
export async function chain(key, expiry) {
  const d = await call(`/v2/option/chain?instrument_key=${encodeURIComponent(key)}&expiry_date=${expiry}`);
  const side = (o) => { const m = o?.market_data || {}; return [m.ltp || 0, m.close_price || 0, m.oi || 0, (m.oi || 0) - (m.prev_oi || 0), m.volume || 0]; };
  return { spot: d?.[0]?.underlying_spot_price ?? null, rows: (d || []).map((r) => [r.strike_price, ...side(r.call_options), ...side(r.put_options)]).sort((a, b) => a[0] - b[0]) };
}
export const holidays = async () => ((await call("/v2/market/holidays")) || []).filter((h) => h.holiday_type === "TRADING_HOLIDAY" && !(h.open_exchanges || []).some((x) => x.exchange === "NSE")).map((h) => h.date);

// ---------- the live stream ----------
const ltpc = (b) => { const l = fields(b); return { price: one(l, 1), time: int(one(l, 2) ?? 0), prev: one(l, 4) }; };
const day = (b) => {
  for (const { v } of fields(b).filter((x) => x.f === 1)) {
    const o = fields(v);
    if (one(o, 1)?.toString("utf8") === "1d") return { open: one(o, 2), high: one(o, 3), low: one(o, 4) };
  }
  return {};
};
export function decodeFeed(buf) {
  const out = [];
  for (const { v } of fields(buf).filter((x) => x.f === 2)) {
    const entry = fields(v), key = one(entry, 1)?.toString("utf8"), feed = one(entry, 2);
    if (!key || !feed) continue;
    const q = { key };
    for (const part of fields(feed)) {
      if (part.f === 1) Object.assign(q, ltpc(part.v));
      if (part.f !== 2) continue;
      for (const full of fields(part.v)) {
        const l = fields(full.v), at = (f) => one(l, f);
        if (at(1)) Object.assign(q, ltpc(at(1)));
        if (full.f === 1) {
          if (at(2)) {
            const levels = fields(at(2)).filter((x) => x.f === 1).map((x) => fields(x.v));
            q.depth = { b: levels.map((r) => [one(r, 2) || 0, int(one(r, 1) ?? 0)]), a: levels.map((r) => [one(r, 4) || 0, int(one(r, 3) ?? 0)]) };
          }
          if (at(4)) Object.assign(q, day(at(4)));
          if (at(6) != null) q.volume = int(at(6));
          if (at(7) != null) q.oi = at(7);
        } else if (full.f === 2 && at(2)) Object.assign(q, day(at(2)));
      }
    }
    if (!(q.price > 0)) continue;
    if (q.prev > 0) q.changePct = (q.price / q.prev - 1) * 100;
    out.push(q);
  }
  return out;
}
export class UpstoxLive extends EventEmitter {
  constructor({ Socket = globalThis.WebSocket } = {}) {
    super();
    Object.assign(this, { Socket, want: new Set(), ws: null, connected: false, error: null, wait: 2000, lastTick: 0, timer: null, opening: false });
  }
  say(method, keys) {
    if (this.connected && keys.length) this.ws.send(Buffer.from(JSON.stringify({ guid: `qt${Date.now()}`, method, data: { mode: "full", instrumentKeys: keys } })));
  }
  set(keys) {
    const next = new Set(keys);
    const add = [...next].filter((k) => !this.want.has(k)), drop = [...this.want].filter((k) => !next.has(k));
    this.want = next;
    if (!next.size || !token()) return this.close();
    if (!this.ws) return this.open();
    this.say("unsub", drop);
    this.say("sub", add);
  }
  async open() {
    if (!this.Socket || this.ws || this.opening) return;
    clearTimeout(this.timer);
    this.opening = true;
    try {
      const url = (await call("/v3/feed/market-data-feed/authorize")).authorized_redirect_uri;
      if (!/^wss?:\/\//.test(url || "")) throw new Error("Upstox didn't give a live address");
      const ws = (this.ws = new this.Socket(url));
      ws.binaryType = "arraybuffer";
      ws.onopen = () => { this.openedAt = Date.now(); this.connected = true; this.error = null; this.wait = 2000; this.say("sub", [...this.want]); this.emit("status"); };
      ws.onmessage = (e) => {
        try {
          const list = decodeFeed(Buffer.from(e.data));
          if (list.length) this.lastTick = Date.now();
          for (const q of list) this.emit("price", q);
        } catch { /* skip a message we can't read */ }
      };
      ws.onerror = () => {};
      ws.onclose = () => { if (this.ws !== ws) return; this.ws = null; this.connected = false; this.emit("status"); this.again(); };
    } catch (e) {
      this.error = e.message;
      this.refused = e.status === 401;
      this.ws = null;
      this.emit("status");
      if (e.status !== 401) this.again();
    } finally {
      this.opening = false;
    }
  }
  again() {
    if (!this.want.size) return;
    this.timer = setTimeout(() => this.open(), this.wait);
    this.wait = Math.min(60000, this.wait * 2);
  }
  close() {
    clearTimeout(this.timer);
    const ws = this.ws;
    this.ws = null;
    this.connected = false;
    ws?.close();
  }
}
