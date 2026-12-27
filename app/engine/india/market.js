// Every NSE and BSE share, from the exchanges' own files: names, sectors, prices, delivery, options.
// `start()` fills it in the background: the latest day first (a few seconds), then six months of history.

import * as A from "./archive.js";
import { csvObjects, num } from "./csv.js";
import { INDICES, INDEX_BY_ID, INDEX_ALIASES } from "./indices.js";
import { adjustSplits, metrics, beta, buildup, rotation, quadrant } from "../../lib/stock-metrics.js";
import { tidyName } from "../../lib/india.js";
import { settings } from "../settings.js";

const NSE_DAYS = 130, BSE_DAYS = 25;

const S = {
  names: new Map(), // "NSE:RELIANCE" -> { id, ex, t, name, isin, sector, kind, code, series, twin }
  byCode: new Map(), // BSE scrip code -> id
  byIsin: new Map(), // ISIN -> { NSE: id, BSE: id }
  members: {}, // nifty50 -> Set of NSE symbols
  days: { nse: [], bse: [] },
  hist: new Map(), // id -> { i: day indexes, o, h, l, c, v, d }
  idxHist: new Map(), // NSE index name -> closes by day index (null when missing)
  idxLast: new Map(), // NSE index name -> last row
  rows: [], // the scanner table
  rowOf: new Map(),
  breadth: [],
  day: null,
  bseDay: null,
  fo: null,
  report: null,
  participants: [],
  deals: [],
  progress: { step: "Waiting to start", done: 0, total: NSE_DAYS },
  ready: false,
  full: false,
  error: null,
};
export const store = S;
const breathe = () => new Promise((r) => setTimeout(r, 0));

// ---------- names ----------
async function loadNames(day) {
  const [eq, sme, total, cash] = await Promise.all([
    A.reference("equities", 3, () => A.csvFrom(A.PATHS.equities)),
    A.reference("sme", 3, () => A.csvFrom(A.PATHS.sme)).catch(() => []),
    A.reference("sectors", 7, () => A.csvFrom(A.PATHS.total)).catch(() => []),
    A.reference("cash", 3, async () => {
      const z = await A.nseZip(A.PATHS.cash(day));
      const text = z && [...z.values()][0].toString("utf8");
      return text && csvObjects(text).filter((r) => ["EQ", "BE", "BZ", "SM", "ST"].includes(r.SctySrs)).map((r) => [r.TckrSymb, r.SctySrs, r.ISIN, r.FinInstrmNm]);
    }).catch(() => []),
  ]);
  for (const name of ["nifty50", "niftybank", "niftynext50", "nifty100", "nifty200", "nifty500", "niftymidcap150", "niftysmallcap250"])
    A.reference(`members-${name}`, 7, () => A.csvFrom(A.PATHS.members(name)))
      .then((r) => { if (r?.length) S.members[name] = new Set(r.map((x) => x.Symbol)); })
      .catch(() => {});
  const sector = new Map(total.map((r) => [r["ISIN Code"], r.Industry]));
  const proper = new Map([...eq, ...sme].map((r) => [r.SYMBOL, r["NAME OF COMPANY"] || r.NAME_OF_COMPANY]));
  const listed = new Set(eq.map((r) => r.SYMBOL));
  for (const [t, series, isin, raw] of cash || []) {
    const kind = series === "SM" || series === "ST" ? "sme" : listed.has(t) ? "stock" : "etf";
    addName({ id: `NSE:${t}`, ex: "NSE", t, name: proper.get(t) || tidyName(raw), isin, sector: sector.get(isin) || (kind === "etf" ? "ETF" : ""), kind, series });
  }
  for (const r of eq) if (!S.names.has(`NSE:${r.SYMBOL}`))
    addName({ id: `NSE:${r.SYMBOL}`, ex: "NSE", t: r.SYMBOL, name: r["NAME OF COMPANY"], isin: r["ISIN NUMBER"], sector: sector.get(r["ISIN NUMBER"]) || "", kind: "stock", series: r.SERIES });
}
function addName(n) {
  S.names.set(n.id, n);
  if (n.code) S.byCode.set(String(n.code), n.id);
  if (n.isin) {
    const pair = S.byIsin.get(n.isin) || {};
    pair[n.ex] = n.id;
    S.byIsin.set(n.isin, pair);
  }
}
export const twinOf = (id) => {
  const n = S.names.get(id);
  const pair = n?.isin && S.byIsin.get(n.isin);
  return pair ? (n.ex === "NSE" ? pair.BSE : pair.NSE) || null : null;
};

// ---------- symbols ----------
export const isIndia = (id) => /^(NSE|BSE):/.test(id);
export const isIndex = (id) => INDEX_BY_ID.has(id);
export function nameOf(id) {
  return INDEX_BY_ID.get(id)?.name || S.names.get(id)?.name || null;
}
// "RELIANCE", "NSE:RELIANCE", "BSE:500325", "RELIANCE.NS", "NIFTY" -> the app's id, or null.
export function lookup(input) {
  const s = String(input || "").trim().toUpperCase();
  if (INDEX_ALIASES[s]) return INDEX_ALIASES[s];
  const m = /^(?:(NSE|BSE|YAHOO):)?([A-Z0-9^][A-Z0-9&.\-_]*)$/.exec(s);
  if (!m) return null;
  let [, ex, t] = m;
  if (ex === "YAHOO") {
    if (INDEX_ALIASES[t]) return INDEX_ALIASES[t];
    const idx = INDICES.find((i) => i.yahoo === t);
    if (idx) return idx.id;
    if (!/\.(NS|BO)$/.test(t)) return null;
    ex = null;
  }
  const suffix = /^(.+?)(-SM)?\.(NS|BO)$/.exec(t);
  if (suffix) { ex = suffix[3] === "NS" ? "NSE" : "BSE"; t = suffix[1]; }
  if (ex) {
    const id = `${ex}:${t}`;
    if (INDEX_BY_ID.has(id) || S.names.has(id)) return id;
    if (INDEX_ALIASES[t]) return INDEX_ALIASES[t];
    if (ex === "BSE" && S.byCode.has(t)) return S.byCode.get(t);
    return null;
  }
  if (S.names.has(`NSE:${t}`)) return `NSE:${t}`;
  if (S.names.has(`BSE:${t}`)) return `BSE:${t}`;
  return S.byCode.get(t) || null;
}
export function yahooSymbol(id) {
  const idx = INDEX_BY_ID.get(id);
  if (idx) return idx.yahoo;
  const [ex, t] = id.split(":");
  if (ex === "BSE") return `${t}.BO`;
  return S.names.get(id)?.kind === "sme" ? `${t}-SM.NS` : `${t}.NS`;
}
export function upstoxKey(id) {
  const idx = INDEX_BY_ID.get(id);
  if (idx) return idx.upstox;
  const n = S.names.get(id);
  return n?.isin ? `${n.ex}_EQ|${n.isin}` : null;
}
// Names people still say that differ from the exchange's symbol.
const NICKNAMES = { ZOMATO: "ETERNAL", SBI: "SBIN", "L&T": "LT", RIL: "RELIANCE", HUL: "HINDUNILVR", AIRTEL: "BHARTIARTL", TATAMOTORS: "TMPV", "TATA MOTORS": "TMPV", KOTAK: "KOTAKBANK", INFOSYS: "INFY", MAHINDRA: "M&M", ADANI: "ADANIENT", DMART: "DMART", NYKAA: "NYKAA", PAYTM: "PAYTM" };
const digits = /^\d+$/;
export function find(q, limit = 12) {
  let s = String(q || "").trim().toUpperCase();
  const only = /^(NSE|BSE):?\s*/.exec(s)?.[1];
  if (only && s.length > 3) s = s.replace(/^(NSE|BSE):?\s*/, "");
  s = s.replace(/\.(NS|BO)$/, "");
  if (!s) return [];
  const words = s.split(/\s+/), nick = NICKNAMES[s];
  const hits = [];
  for (const i of INDICES) {
    const t = i.id.split(":")[1], name = i.name.toUpperCase();
    if (only && !i.id.startsWith(only)) continue;
    const alias = INDEX_ALIASES[s] === i.id;
    if (alias || t.startsWith(s) || name.startsWith(s) || (words.length > 1 && words.every((w) => name.includes(w))))
      hits.push({ symbol: i.id, name: i.name, type: "index", exchange: i.id.slice(0, 3), score: alias || t === s ? 1e9 : 5e6 + (i.group === "headline" ? 1e5 : 0) });
  }
  for (const n of S.names.values()) {
    if (only && n.ex !== only) continue;
    const name = n.name.toUpperCase();
    let score = 0;
    if (nick && n.t === nick) score = 5e7;
    else if (n.t === s || (n.code && digits.test(s) && String(n.code) === s)) score = 1e8;
    else if (n.t.startsWith(s)) score = 1e6 + 1e4 / n.t.length;
    else if (name.startsWith(s)) score = 9e5;
    else if (words.every((w) => name.includes(` ${w}`) || name.startsWith(w))) score = 5e5;
    else if (s.length > 2 && (n.t.includes(s) || name.includes(s))) score = 1e5;
    if (!score) continue;
    const r = S.rowOf.get(n.id);
    score += Math.min(4e5, Math.log10(1 + (r?.to || 0)) * 3e4); // busier shares first
    if (n.ex === "BSE") score -= twinOf(n.id) ? 3e5 : 0; // the NSE listing leads when a company has both
    hits.push({ symbol: n.id, name: n.name, type: n.kind === "etf" ? "ETF" : n.kind === "sme" ? "SME stock" : "stock", exchange: n.ex, score });
  }
  return hits.sort((a, b) => b.score - a.score).slice(0, limit).map(({ score, ...h }) => h);
}

// ---------- history ----------
// Day files -> one set of columns per share. Works in small steps so the app keeps answering.
async function buildHistory() {
  const days = { nse: A.daysOnDisk("nse").slice(-NSE_DAYS), bse: A.daysOnDisk("bse").slice(-BSE_DAYS) };
  const hist = new Map(), idx = new Map(), idxLast = new Map();
  let lastNse = null, lastBse = null;
  for (const ex of ["nse", "bse"]) {
    const EX = ex.toUpperCase();
    for (let i = 0; i < days[ex].length; i++) {
      const d = await A.loadDay(ex, days[ex][i]);
      if (!d) continue;
      if (ex === "nse") lastNse = d; else lastBse = d;
      for (const r of d.rows) {
        const id = `${EX}:${r[0]}`;
        let h = hist.get(id);
        if (!h) hist.set(id, (h = { i: [], o: [], h: [], l: [], c: [], v: [], d: [], last: null }));
        h.i.push(i); h.o.push(r[3] || r[6]); h.h.push(r[4] || r[6]); h.l.push(r[5] || r[6]); h.c.push(r[6]); h.v.push(r[8]); h.d.push(r[11]);
        h.last = r;
        if (ex === "bse" && !S.names.has(id)) {
          const twin = S.byIsin.get(r[13])?.NSE;
          const n = twin && S.names.get(twin);
          addName({ id, ex: "BSE", t: r[0], name: n?.name || tidyName(r[14]), isin: r[13], sector: n?.sector || (r[1] === "E" ? "ETF" : ""), code: r[12], series: r[1],
            kind: r[1] === "E" ? "etf" : /^M/.test(r[1]) ? "sme" : "stock" });
        }
      }
      for (const r of d.idx || []) {
        if (!idx.has(r[0])) idx.set(r[0], new Array(days.nse.length).fill(null));
        idx.get(r[0])[i] = r[4];
        if (i === days.nse.length - 1) idxLast.set(r[0], r);
      }
      if (i % 4 === 3) await breathe();
    }
  }
  S.days = days; S.hist = hist; S.idxHist = idx; S.idxLast = idxLast;
  S.day = lastNse?.day || null; S.bseDay = lastBse?.day || null;
}

// Moves by day index, so stocks with missing days still line up with the index.
function movesByDay(h, total) {
  const out = new Array(total).fill(NaN);
  for (let k = 1; k < h.c.length; k++) if (h.i[k] === h.i[k - 1] + 1) out[h.i[k]] = h.c[k] / h.c[k - 1] - 1;
  return out;
}

async function buildRows() {
  const caps = S.report?.caps || {}, w52 = S.report?.week52 || {}, bands = S.report?.bands || {};
  const total = S.days.nse.length, sameDay = S.fo?.day === S.day; // yesterday's bets don't explain today's price
  const nifty = S.idxHist.get("Nifty 50") || [];
  const niftyMoves = nifty.map((x, i) => (i && x && nifty[i - 1] ? x / nifty[i - 1] - 1 : NaN));
  const breadth = S.days.nse.map((day) => ({ day, up: 0, down: 0, flat: 0, a20: 0, n20: 0, a50: 0, n50: 0, hi: 0, lo: 0 }));
  const rows = [];
  let k = 0;
  for (const [id, h] of S.hist) {
    if (++k % 400 === 0) await breathe();
    const n = S.names.get(id);
    const ex = id.slice(0, 3), end = S.days[ex.toLowerCase()].length - 1;
    if (!h.adjusted) { h.splits = adjustSplits(h); h.adjusted = true; }
    if (ex === "NSE" && n?.kind === "stock") countBreadth(breadth, h);
    if (h.i.at(-1) !== end || !n) continue; // did not trade on the latest day
    const m = metrics(h);
    const [t, series, pc, , , , close, vwap, volume, turnover, trades] = h.last;
    const f = ex === "NSE" ? S.fo?.sum?.[t] : null;
    const twin = twinOf(id);
    const w = ex === "NSE" ? w52[t] : null;
    const hi = Math.max(w?.[0] || 0, ...(h.c.length > 60 || w ? h.h.slice(-250) : [0])) || null;
    const lo = w?.[1] ? Math.min(w[1], ...h.l.slice(-250)) : h.c.length > 60 ? Math.min(...h.l) : null;
    const row = {
      s: id, t, n: n.name, ex, k: n.kind, sr: series, sec: n.sector || "", cap: caps[ex === "NSE" ? t : twin?.slice(4)] || null,
      p: close, pc: m.chg == null ? pc : close / (1 + m.chg / 100), o: h.o.at(-1), h: h.h.at(-1), l: h.l.at(-1), vw: vwap, v: volume, to: turnover, tr: trades,
      ...m,
      chg: m.chg ?? (pc > 0 && close < pc * 3 ? (close / pc - 1) * 100 : null), // a first-day price against its face value is not a move
      hi, lo, fhi: hi ? (close / hi - 1) * 100 : null, flo: lo ? (close / lo - 1) * 100 : null,
      beta: ex === "NSE" && total > 40 ? beta(movesByDay(h, total), niftyMoves) : null,
      fo: !!f, oi: f?.oi ?? null, oic: sameDay ? f?.oic ?? null : null, pcr: f?.pcr ?? null, bu: f && sameDay ? buildup(m.chg, f.oic) : null,
      tw: twin, sp: h.c.slice(-30).map((x) => +x.toPrecision(6)),
    };
    if (ex === "NSE" && total > 60 && h.c.length <= 10) row.sig.push("new-listing");
    if (hi && h.c.length > 20 && row.h >= hi * 0.9999) row.sig.push("high52");
    if (lo && h.c.length > 20 && row.l <= lo * 1.0001) row.sig.push("low52");
    if (ex === "NSE" && bands[t] === "H") row.sig.push("upper-band");
    if (ex === "NSE" && bands[t] === "L") row.sig.push("lower-band");
    for (const key of ["chg", "r5", "r21", "r63", "r126", "vr", "rsi", "gap", "s20", "s50", "s100", "atr", "vol", "dp", "dpa", "fhi", "flo", "beta", "oic", "pcr", "vw", "pc"])
      if (typeof row[key] === "number") row[key] = Number.isFinite(row[key]) ? +row[key].toFixed(2) : null;
    rows.push(row);
  }
  // Strength rank 1-99: where the stock's blended 1, 3 and 6-month return sits among NSE shares.
  const blend = (r) => (r.r63 == null ? null : 0.4 * r.r63 + 0.3 * (r.r126 ?? r.r63) + 0.3 * (r.r21 ?? 0));
  const pool = rows.filter((r) => r.ex === "NSE" && r.k === "stock" && blend(r) != null).sort((a, b) => blend(a) - blend(b));
  pool.forEach((r, i) => { r.rs = Math.max(1, Math.min(99, Math.ceil(((i + 1) / pool.length) * 99))); });
  S.rows = rows;
  S.rowOf = new Map(rows.map((r) => [r.s, r]));
  S.breadth = breadth.filter((b) => b.up + b.down > 100);
}
function countBreadth(breadth, h) {
  let s20 = 0, s50 = 0;
  for (let k = 0; k < h.c.length; k++) {
    s20 += h.c[k] - (k >= 20 ? h.c[k - 20] : 0);
    s50 += h.c[k] - (k >= 50 ? h.c[k - 50] : 0);
    const b = breadth[h.i[k]];
    if (!b) continue;
    if (k > 0) { if (h.c[k] > h.c[k - 1]) b.up++; else if (h.c[k] < h.c[k - 1]) b.down++; else b.flat++; }
    if (k >= 19) { b.n20++; if (h.c[k] > s20 / 20) b.a20++; }
    if (k >= 49) { b.n50++; if (h.c[k] > s50 / 50) b.a50++; }
  }
}

// ---------- the day's other reports ----------
export function parseReport(files) {
  const text = (re) => { for (const [n, b] of files) if (re.test(n)) return b.toString("utf8"); return ""; };
  const caps = {};
  for (const r of csvObjects(text(/^mcap/i))) {
    const cap = num(r[Object.keys(r).find((x) => /^Market Cap/.test(x))]);
    if (cap && ["EQ", "BE", "BZ", "SM", "ST"].includes(r.Series)) caps[r.Symbol] = cap;
  }
  const seen = new Set();
  const actions = csvObjects(text(/^bc/i))
    .filter((r) => ["EQ", "BE", "BZ", "SM", "ST"].includes(r.SERIES) && r.EX_DT)
    .map((r) => ({ t: r.SYMBOL, name: tidyName(r.SECURITY), ex: r.EX_DT, what: tidyAction(r.PURPOSE) }))
    .filter((r) => { const k = `${r.t}|${r.ex}|${r.what}`; return !seen.has(k) && seen.add(k); });
  const bands = {};
  for (const r of csvObjects(text(/^bh/i))) if (["EQ", "BE", "BZ", "SM", "ST"].includes(r.SERIES)) bands[r.SYMBOL] = r["HIGH/LOW"];
  const line = (l) => {
    const m = /^(.*?)\s+(\S+)\s*:\s*(.*)$/.exec(l.trim());
    return m && { name: m[1], t: m[2], rest: m[3] };
  };
  const news = [];
  for (const l of text(/^an/i).split(/\r?\n/).slice(1)) {
    const r = line(l);
    if (!r) continue;
    const parts = r.rest.split(` ${r.t} : `);
    if (/Trading Window|Copy of Newspaper|Loss of Share|Certificate under|Regulation 74/i.test(r.rest)) continue; // routine paperwork
    const head = parts[0].replace(/-XBRL.*$/, "").replace(/\s*\(.*$/, "").slice(0, 90);
    const text = (parts[1] || "").replace(/^.*? has (?:informed|submitted to) the Exchange (?:regarding |about |that |, )?/i, "").replace(/^['"]|['"]?\s*\.?$/g, "").slice(0, 300);
    if (!news.some((n) => n.t === r.t && n.head === head)) news.push({ t: r.t, name: r.name, head, text });
  }
  const etfs = {};
  for (const r of csvObjects(text(/^etf/i))) if (r.SYMBOL && r.UNDERLYING) etfs[r.SYMBOL] = `${r.SECURITY.split(/ ?- ?/)[0].replace(/AMC$/, "")} ETF: ${tidyName(r.UNDERLYING)}`;
  const meetings = [];
  for (const l of text(/^bm/i).split(/\r?\n/).slice(1)) {
    const r = line(l);
    const m = r && /^(\d{2}-[A-Z]{3}-\d{4})\s*:\s*(.*)$/.exec(r.rest);
    if (m) meetings.push({ t: r.t, name: r.name, day: A.parseDay(m[1]), what: m[2].split(/\s+(?:To (?:consider|inform)|Pursuant to|has informed)/i)[0].replace(new RegExp(`\\s+${r.name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}.*$`, "i"), "").replace(/\s*\/\s*/g, ", ").slice(0, 90) });
  }
  return { caps, actions, bands, news, meetings, etfs };
}
const WORDS = [[/^int(?:erim)?\.? ?div(?:idend)?\b[ -]*/, "interim dividend "], [/^(?:fin(?:al)?|fnl)\.? ?div(?:idend)?\b[ -]*/, "final dividend "], [/^spl?(?:ecial)?\.? ?div(?:idend)?\b[ -]*/, "special dividend "], [/^div(?:idend)?\b[ -]*/, "dividend "], [/^f\.?v\.? ?spl(?:i)?t (?:frm|from) /, "share split, face value "], [/\bfrm\b/, "from"], [/^bon(?:us)?\b[ -]*/, "bonus shares "], [/^r(?:igh)?ts?\b[ -]*(?=\d)/, "rights issue "]];
function tidyAction(p) {
  const s = WORDS.reduce((x, [re, to]) => x.replace(re, to), String(p || "").toLowerCase().replace(/\s+/g, " ").trim());
  return s.replace(/\b(rs?e?)\.?\s*(?=\d)/g, "₹").replace(/ per (sh|share)\b.*$/, " per share")
    .replace(/^./, (c) => c.toUpperCase()).trim();
}
async function loadReport(day) {
  const r = await reportOf(day);
  // Not published yet: the day before's company values, events and yearly highs are better than none.
  const none = (o) => !Object.keys(o).length;
  for (let k = 1, d = day; (none(r.caps) || none(r.week52)) && k <= 6; k++) {
    d = A.addDays(d, -1);
    if (A.isWeekend(d)) continue;
    const { caps, actions, news, meetings, etfs, week52 } = await reportOf(d);
    if (none(r.caps)) Object.assign(r, { caps, actions, news, meetings, etfs });
    if (none(r.week52)) r.week52 = week52;
  }
  S.report = r;
}
async function reportOf(day) {
  const [pr, w52] = await Promise.all([
    A.reference(`report-${day}`, 9999, async () => { const z = await A.nseZip(A.PATHS.report(day)); return z && parseReport(z); }).catch(() => null),
    A.reference(`week52-${day}`, 9999, async () => {
      const rows = csvObjects(await A.nseText(A.PATHS.week52(day)), (r) => r[0] === "SYMBOL");
      const out = {};
      for (const r of rows) if (num(r.Adjusted_52_Week_High)) out[r.SYMBOL] = [num(r.Adjusted_52_Week_High), num(r.Adjusted_52_Week_Low)];
      return Object.keys(out).length ? out : null;
    }).catch(() => null),
  ]);
  return { caps: {}, actions: [], bands: {}, news: [], meetings: [], etfs: {}, ...(pr || {}), week52: w52 || {}, day: pr && w52 ? day : null };
}

// ---------- futures and options ----------
// chain rows: [strike, callClose, callPrev, callOI, callOIchange, callVolume, putClose, putPrev, putOI, putOIchange, putVolume]
export function parseDerivatives(text) {
  const u = {};
  let day = null;
  for (const r of csvObjects(text)) {
    day ||= r.TradDt;
    const t = r.TckrSymb, fut = /F$/.test(r.FinInstrmTp);
    const e = (u[t] ||= { kind: r.FinInstrmTp.startsWith("ID") ? "index" : "stock", spot: null, lot: null, fut: [], ch: {} });
    const spot = num(r.UndrlygPric);
    if (spot > 0) e.spot = spot;
    const lot = num(r.NewBrdLotQty);
    if (lot && (!e.lot || fut)) e.lot = e.lot && !fut ? e.lot : lot;
    const vals = [num(r.ClsPric) ?? num(r.LastPric) ?? 0, num(r.PrvsClsgPric) || 0, num(r.OpnIntrst) || 0, num(r.ChngInOpnIntrst) || 0, num(r.TtlTradgVol) || 0];
    if (fut) { e.fut.push([r.XpryDt, ...vals]); continue; }
    if (!vals[2] && !vals[4]) continue; // nobody holds it and nobody traded it
    const strikes = (e.ch[r.XpryDt] ||= {});
    const row = (strikes[num(r.StrkPric)] ||= [num(r.StrkPric), 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]);
    const at = r.OptnTp === "CE" ? 1 : 6;
    vals.forEach((v, i) => { row[at + i] = v; });
  }
  for (const e of Object.values(u)) {
    e.fut.sort((a, b) => a[0].localeCompare(b[0]));
    e.ch = Object.fromEntries(Object.keys(e.ch).sort().map((x) => [x, Object.values(e.ch[x]).sort((a, b) => a[0] - b[0])]));
  }
  return { day, u };
}
// Per-stock totals the scanner shows: futures open interest, its change, and the put-call ratio.
export function summarise(u) {
  const sum = {};
  for (const [t, e] of Object.entries(u)) {
    const oi = e.fut.reduce((a, f) => a + f[3], 0), d = e.fut.reduce((a, f) => a + f[4], 0);
    let ce = 0, pe = 0;
    for (const rows of Object.values(e.ch)) for (const r of rows) { ce += r[3]; pe += r[8]; }
    sum[t] = { oi, oic: oi - d > 0 ? (d / (oi - d)) * 100 : null, pcr: ce ? pe / ce : null, lot: e.lot };
  }
  return sum;
}
async function loadDerivatives(day) {
  const make = async () => {
    const z = await A.nseZip(A.PATHS.derivatives(day));
    if (!z) return null;
    const nse = parseDerivatives([...z.values()][0].toString("utf8"));
    const bse = await A.bseText(A.PATHS.bseDerivatives(day)).then((t) => (t ? parseDerivatives(t) : null)).catch(() => null);
    for (const t of ["SENSEX", "BANKEX"]) if (bse?.u[t]) nse.u[t] = bse.u[t];
    return { day: nse.day, u: nse.u };
  };
  const fo = await A.reference(`options-${day}`, 9999, make).catch(() => null);
  if (fo) S.fo = { ...fo, sum: summarise(fo.u) };
  return !!fo;
}
// The day's option file, or the one before it while today's is still on its way.
async function latestDerivatives(day) {
  for (let k = 0, d = day; k <= 6; k++, d = A.addDays(d, -1)) if (S.fo?.day === d || (!A.isWeekend(d) && await loadDerivatives(d))) return;
}

// Who holds index futures: FIIs, DIIs, brokers' own books (Pro) and everyone else (Client).
export function parseParticipants(text) {
  const rows = csvObjects(text, (r) => r[0] === "Client Type");
  const out = {};
  for (const r of rows) {
    const g = (k) => num(r[Object.keys(r).find((x) => x.replace(/\s+/g, " ").trim() === k)]) || 0;
    if (!["Client", "DII", "FII", "Pro"].includes(r["Client Type"])) continue;
    out[r["Client Type"]] = { fl: g("Future Index Long"), fs: g("Future Index Short"), sl: g("Future Stock Long"), ss: g("Future Stock Short"),
      cl: g("Option Index Call Long"), cs: g("Option Index Call Short"), pl: g("Option Index Put Long"), ps: g("Option Index Put Short") };
  }
  return Object.keys(out).length ? out : null;
}
async function loadParticipants(days) {
  const rows = await Promise.all(days.slice(-22).map((day) =>
    A.reference(`participants-${day}`, 9999, async () => parseParticipants(await A.nseText(A.PATHS.participants(day))))
      .then((p) => (p ? { day, ...p } : null)).catch(() => null)));
  S.participants = rows.filter(Boolean);
}
async function loadDeals() {
  const one = async (kind) => (await A.reference(`deals-${kind}`, 0.25, () => A.csvFrom(A.PATHS[kind])).catch(() => []) || [])
    .map((r) => ({ kind, day: A.parseDay(r.Date), t: r.Symbol, name: r["Security Name"], who: r["Client Name"], side: r["Buy/Sell"],
      qty: num(r["Quantity Traded"]) || 0, price: num(r["Trade Price / Wght. Avg. Price"]) || 0 }))
    .filter((r) => r.day && r.qty);
  S.deals = (await Promise.all([one("block"), one("bulk")])).flat().map((d) => ({ ...d, value: d.qty * d.price })).sort((a, b) => b.value - a.value);
}

// ---------- start and keep fresh ----------
const recentDays = (n) => {
  const out = [];
  for (let d = A.istDay(); out.length < n; d = A.addDays(d, -1)) out.push(d);
  return out;
};
let working = null;
export function refresh() {
  return (working ||= run().catch((e) => { S.error = e.message; }).finally(() => { working = null; }));
}
async function run() {
  S.error = null;
  S.progress = { step: "Finding the latest trading day", done: 0, total: NSE_DAYS };
  let latest = null;
  for (const day of recentDays(9)) if (await A.loadDay("nse", day).catch(() => null)) { latest = day; break; }
  if (!latest) latest = A.daysOnDisk("nse").at(-1);
  if (!latest) throw new Error("Couldn't reach the exchanges' daily files. Check your internet connection.");
  if (S.full && latest === S.day) return catchUp(latest);
  await Promise.all([loadNames(latest), loadReport(latest), latestDerivatives(latest), loadDeals(), A.loadDay("bse", latest).catch(() => null)]);
  if (!S.names.size) throw new Error("Couldn't read the exchanges' list of companies.");
  for (const [t, name] of Object.entries(S.report.etfs)) { const n = S.names.get(`NSE:${t}`); if (n?.kind === "etf") n.name = name; }
  await buildHistory(); await buildRows();
  S.ready = true;
  // History: about six months of NSE and five weeks of BSE, newest first.
  const from = recentDays(Math.ceil(NSE_DAYS * 1.55));
  let failed = 0;
  S.progress = { step: "Downloading price history", done: A.daysOnDisk("nse").length, total: NSE_DAYS };
  await Promise.all([
    ...from.map((day) => (A.daysOnDisk("nse").length >= NSE_DAYS && day < A.daysOnDisk("nse").at(-NSE_DAYS) ? null
      : A.loadDay("nse", day).then(() => { S.progress.done = Math.min(NSE_DAYS, A.daysOnDisk("nse").length); }).catch(() => { failed++; }))),
    ...from.slice(0, 38).map((day) => A.loadDay("bse", day).catch(() => { failed++; })),
    loadParticipants(A.daysOnDisk("nse")),
  ]);
  await loadParticipants(A.daysOnDisk("nse"));
  await buildHistory(); await buildRows();
  A.prune("nse", NSE_DAYS + 15); A.prune("bse", BSE_DAYS + 5); A.pruneReference(A.addDays(latest, -60));
  S.full = !failed;
  S.progress = { step: failed ? "Some days are still missing; trying again soon" : "Ready", done: S.days.nse.length, total: S.days.nse.length };
}
// The exchanges publish the day's files over a few hours. Whatever was missing last time is asked for again.
async function catchUp(day) {
  const was = [S.report?.day, S.fo?.day, S.bseDay, S.participants.at(-1)?.day].join();
  await Promise.all([loadDeals(), S.report?.day === day ? null : loadReport(day), S.fo?.day === day ? null : latestDerivatives(day),
    S.bseDay === day ? null : A.loadDay("bse", day).catch(() => null), S.participants.at(-1)?.day === day ? null : loadParticipants(A.daysOnDisk("nse"))]);
  const bse = A.daysOnDisk("bse").at(-1) || null;
  if ([S.report?.day, S.fo?.day, bse, S.participants.at(-1)?.day].join() !== was) { await buildHistory(); await buildRows(); }
  S.progress = { step: "Ready", done: S.days.nse.length, total: S.days.nse.length };
}
export function start() {
  if (settings.offline) return;
  refresh();
  // The exchanges publish the day's files in the evening; look for new ones every 15 minutes.
  setInterval(refresh, 15 * 60e3);
}

// ---------- what the pages ask for ----------
const top = (rows, key, n, dir = -1) => rows.filter((r) => Number.isFinite(r[key])).sort((a, b) => dir * (a[key] - b[key])).slice(0, n);
const lite = (r) => r && { s: r.s, t: r.t, n: r.n, p: r.p, chg: r.chg, v: r.v, to: r.to, vr: r.vr, dp: r.dp, cap: r.cap, sp: r.sp };

export function indexRows() {
  return INDICES.map((i) => {
    const r = S.idxLast.get(i.nse), line = (S.idxHist.get(i.nse) || []).filter(Boolean);
    const back = (n) => (line.length > n ? +((line.at(-1) / line.at(-1 - n) - 1) * 100).toFixed(2) : null);
    return { s: i.id, n: i.name, g: i.group, p: r?.[4] ?? null, chg: r?.[5] ?? null, o: r?.[1] ?? null, h: r?.[2] ?? null, l: r?.[3] ?? null, pe: r?.[6] ?? null, pb: r?.[7] ?? null, dy: r?.[8] ?? null,
      r5: back(5), r21: back(21), r63: back(63), sp: line.slice(-30) };
  });
}
export function sectorTable(rows = S.rows) {
  const by = {};
  for (const r of rows) if (r.ex === "NSE" && r.k === "stock" && r.sec && r.cap) (by[r.sec] ||= []).push(r);
  const weighted = (rs, key) => {
    let w = 0, x = 0;
    for (const r of rs) if (Number.isFinite(r[key])) { w += r.cap; x += r.cap * r[key]; }
    return w ? +(x / w).toFixed(2) : null;
  };
  return Object.entries(by).filter(([, rs]) => rs.length >= 3).map(([name, rs]) => ({ name, count: rs.length, cap: rs.reduce((a, r) => a + r.cap, 0), up: rs.filter((r) => r.chg > 0).length, down: rs.filter((r) => r.chg < 0).length,
    chg: weighted(rs, "chg"), r5: weighted(rs, "r5"), r21: weighted(rs, "r21"), r63: weighted(rs, "r63"), best: lite(top(rs, "chg", 1)[0]), worst: lite(top(rs, "chg", 1, 1)[0]) })).sort((a, b) => b.chg - a.chg);
}
export function overview() {
  const main = S.rows.filter((r) => r.ex === "NSE" && r.k === "stock");
  const traded = main.filter((r) => r.to >= 5e7 && !r.sig.includes("new-listing")); // movers people can actually trade: over ₹5 crore today
  const today = A.istDay();
  return {
    day: S.day, bseDay: S.bseDay, indices: indexRows(), sectors: sectorTable(), breadth: S.breadth,
    movers: { up: top(traded, "chg", 10).map(lite), down: top(traded, "chg", 10, 1).map(lite), busy: top(main, "to", 10).map(lite), volume: top(traded, "vr", 10).map(lite),
      delivery: top(traded.filter((r) => r.sig.includes("delivery")), "dp", 10).map(lite) },
    highs: main.filter((r) => r.sig.includes("high52")).length, lows: main.filter((r) => r.sig.includes("low52")).length,
    buildup: ["Long build-up", "Short build-up", "Short covering", "Long unwinding"].map((k) => ({ k, rows: top(main.filter((r) => r.bu === k).map((r) => ({ ...lite(r), oic: r.oic, a: Math.abs(r.oic) })), "a", 6) })),
    participants: S.participants, deals: S.deals.slice(0, 40),
    actions: (S.report?.actions || []).filter((a) => a.ex >= today).sort((a, b) => a.ex.localeCompare(b.ex)).slice(0, 60),
    meetings: (S.report?.meetings || []).filter((m) => m.day >= today).sort((a, b) => a.day.localeCompare(b.day)).slice(0, 60),
    news: (S.report?.news || []).slice(0, 80),
  };
}
export function rotationTable(benchmark = "Nifty 50") {
  const bench = S.idxHist.get(benchmark) || [];
  return INDICES.filter((i) => i.group === "sector").map((i) => {
    const pts = rotation(S.idxHist.get(i.nse) || [], bench);
    return pts.length > 1 ? { s: i.id, n: i.name.replace(/^Nifty /, ""), pts: pts.map((p) => ({ x: +p.x.toFixed(2), y: +p.y.toFixed(2) })), q: quadrant(pts.at(-1)) } : null;
  }).filter(Boolean);
}
export function stock(id) {
  const n = S.names.get(id), r = S.rowOf.get(id) || S.rowOf.get(twinOf(id)), idx = INDEX_BY_ID.get(id);
  if (idx) {
    const row = indexRows().find((x) => x.s === id);
    return { id, name: idx.name, kind: "index", row, day: S.day };
  }
  if (!n) return null;
  const nseId = n.ex === "NSE" ? id : twinOf(id);
  const t = nseId?.slice(4);
  const h = nseId && S.hist.get(nseId);
  const mine = (a) => (a || []).filter((x) => x.t === t);
  return {
    id, name: n.name, kind: n.kind, sector: n.sector, isin: n.isin, code: n.code || S.names.get(twinOf(id))?.code || null, twin: twinOf(id), row: r || null, day: n.ex === "NSE" ? S.day : S.bseDay,
    members: Object.entries(S.members).filter(([, set]) => t && set.has(t)).map(([k]) => k),
    delivery: h ? h.i.slice(-30).map((i, k, a) => { const j = h.i.length - a.length + k; return { day: S.days.nse[i], v: h.v[j], dp: h.v[j] ? +((h.d[j] / h.v[j]) * 100).toFixed(1) : null, up: j > 0 ? h.c[j] >= h.c[j - 1] : true }; }) : [],
    peers: n.sector && n.sector !== "ETF" ? top(S.rows.filter((x) => x.ex === "NSE" && x.sec === n.sector && x.s !== nseId && x.cap), "cap", 6).map(lite) : [],
    actions: mine(S.report?.actions), news: mine(S.report?.news).slice(0, 8), meetings: mine(S.report?.meetings), deals: mine(S.deals), fo: !!(t && S.fo?.sum[t]),
  };
}
// The archive as a daily chart, for listings no free chart covers (and when every live source is down).
export function archiveBars(id) {
  const idx = INDEX_BY_ID.get(id);
  if (idx) {
    const line = S.idxHist.get(idx.nse) || [];
    return line.map((c, i) => c && { time: A.dayTime(S.days.nse[i]), open: line[i - 1] || c, high: Math.max(c, line[i - 1] || c), low: Math.min(c, line[i - 1] || c), close: c, volume: 0 }).filter(Boolean);
  }
  const h = S.hist.get(id);
  if (!h) return [];
  const days = S.days[id.slice(0, 3).toLowerCase()];
  return h.i.map((d, k) => ({ time: A.dayTime(days[d]), open: h.o[k], high: h.h[k], low: h.l[k], close: h.c[k], volume: h.v[k] }));
}
export function options(t) {
  const e = S.fo?.u?.[t];
  if (!e) return null;
  // The file is written after the close, so contracts that expired that day are gone.
  return { t, day: S.fo.day, ...e, fut: e.fut.filter((f) => f[0] > S.fo.day), ch: Object.fromEntries(Object.entries(e.ch).filter(([x]) => x > S.fo.day)) };
}
export const optionNames = () => Object.entries(S.fo?.u || {}).map(([t, e]) => ({ t, kind: e.kind, n: e.kind === "index" ? t : nameOf(`NSE:${t}`) || t, to: S.rowOf.get(`NSE:${t}`)?.to || 0 }))
  .sort((a, b) => (a.kind === b.kind ? b.to - a.to || a.t.localeCompare(b.t) : a.kind === "index" ? -1 : 1)).map(({ to, ...x }) => x);

export const status = () => ({ ready: S.ready, full: S.full, day: S.day, bseDay: S.bseDay, progress: S.progress, error: S.error, offline: settings.offline,
  counts: { nse: [...S.names.values()].filter((n) => n.ex === "NSE").length, bse: [...S.names.values()].filter((n) => n.ex === "BSE").length, indices: INDICES.length, options: Object.keys(S.fo?.u || {}).length } });
