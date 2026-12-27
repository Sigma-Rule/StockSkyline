// The exchanges' own end-of-day files, saved on this computer. NSE and BSE publish every share's
// open, high, low, close, volume and (NSE) delivery quantity after the close. One small file per
// trading day is fetched once and kept in data/india, so the whole market can be scanned offline.
//
//   data/india/nse/2026-12-24.json.gz   every NSE share and index that day
//   data/india/bse/2026-12-24.json.gz   every BSE share that day
//   data/india/ref/*                    names, sectors, index members, market caps, options

import * as files from "../../bridge/files.js";
import { Buffer } from "../buffer.js";
import { csvObjects, num } from "./csv.js";
import { unzip } from "./zip.js";

const DIR = "data/india";
const NSE = "https://nsearchives.nseindia.com";
const BSE = "https://www.bseindia.com";
const HEADERS = {
  "User-Agent":
    "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Safari/537.36",
  Accept: "*/*",
};

// ---------- dates (India is UTC+5:30 all year) ----------
const IST = 19800;
export const istDay = (ms = Date.now()) => new Date(ms + IST * 1000).toISOString().slice(0, 10);
export const addDays = (day, n) => new Date(Date.parse(`${day}T00:00:00Z`) + n * 86400e3).toISOString().slice(0, 10);
export const isWeekend = (day) => [0, 6].includes(new Date(`${day}T00:00:00Z`).getUTCDay());
export const dayTime = (day) => Date.parse(`${day}T00:00:00Z`) / 1000;
const MONTHS = ["JAN", "FEB", "MAR", "APR", "MAY", "JUN", "JUL", "AUG", "SEP", "OCT", "NOV", "DEC"];
const ddmmyyyy = (day) => day.slice(8, 10) + day.slice(5, 7) + day.slice(0, 4);
const ddmmyy = (day) => day.slice(8, 10) + day.slice(5, 7) + day.slice(2, 4);
const yyyymmdd = (day) => day.replace(/-/g, "");
// "24-Dec-2026" -> "2026-12-24"
export function parseDay(s) {
  const m = /^(\d{1,2})[-/ ]([A-Za-z]{3}|\d{2})[-/ ](\d{4})$/.exec(String(s || "").trim());
  if (!m) return null;
  const mon = /\d/.test(m[2]) ? Number(m[2]) : MONTHS.indexOf(m[2].toUpperCase()) + 1;
  return mon ? `${m[3]}-${String(mon).padStart(2, "0")}-${m[1].padStart(2, "0")}` : null;
}

// ---------- polite downloads: three at a time, whatever the app asks for ----------
let running = 0;
const queue = [];
const gate = async (fn) => {
  if (running >= 3) await new Promise((r) => queue.push(r));
  running++;
  try {
    return await fn();
  } finally {
    running--;
    queue.shift()?.();
  }
};
// The file's bytes, or null when the exchange has no file by that name (a holiday, or not out yet).
export const download = (url) => gate(() => fetchFile(url)).catch((e) => {
  if (/returned HTTP/.test(e.message)) throw e;
  return gate(() => fetchFile(url)); // a dropped connection gets a second try
});
async function fetchFile(url) {
  const res = await fetch(url, { headers: HEADERS, signal: AbortSignal.timeout(40000) });
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(`${new URL(url).host} returned HTTP ${res.status}`);
  return Buffer.from(await res.arrayBuffer());
}

// ---------- parsers (pure, so they can be tested without the network) ----------
const NSE_SERIES = new Set(["EQ", "BE", "BZ", "SM", "ST"]);
const BSE_GROUPS = new Set(["A", "B", "T", "X", "XT", "Z", "ZP", "M", "MT", "MS", "TS", "E"]);

// NSE rows: [symbol, series, prevClose, open, high, low, close, vwap, volume, turnoverRs, trades, delivered]
export function parseNseDay(text) {
  const rows = csvObjects(text);
  const day = parseDay(rows[0]?.DATE1);
  const out = [];
  for (const r of rows) {
    if (!NSE_SERIES.has(r.SERIES)) continue;
    const close = num(r.CLOSE_PRICE);
    if (!(close > 0)) continue;
    out.push([r.SYMBOL, r.SERIES, num(r.PREV_CLOSE), num(r.OPEN_PRICE), num(r.HIGH_PRICE), num(r.LOW_PRICE), close,
      num(r.AVG_PRICE), num(r.TTL_TRD_QNTY) || 0, Math.round((num(r.TURNOVER_LACS) || 0) * 1e5), num(r.NO_OF_TRADES) || 0, num(r.DELIV_QTY)]);
  }
  return { day, rows: out };
}
// Index rows: [name, open, high, low, close, changePct, pe, pb, dividendYield]
function parseNseIndices(text) {
  const rows = csvObjects(text);
  return {
    day: parseDay(rows[0]?.["Index Date"]),
    rows: rows.filter((r) => num(r["Closing Index Value"]) > 0).map((r) => [r["Index Name"], num(r["Open Index Value"]), num(r["High Index Value"]),
      num(r["Low Index Value"]), num(r["Closing Index Value"]), num(r["Change(%)"]), num(r["P/E"]), num(r["P/B"]), num(r["Div Yield"])]),
  };
}
// BSE rows: [symbol, group, prevClose, open, high, low, close, vwap, volume, turnoverRs, trades, null, code, isin, name]
function parseBseDay(text) {
  const rows = csvObjects(text);
  const out = [];
  for (const r of rows) {
    if (!BSE_GROUPS.has(r.SctySrs) || !/^IN[EF]/.test(r.ISIN)) continue;
    const close = num(r.ClsPric), vol = num(r.TtlTradgVol) || 0, turnover = num(r.TtlTrfVal) || 0;
    if (!(close > 0)) continue;
    out.push([r.TckrSymb, r.SctySrs, num(r.PrvsClsgPric), num(r.OpnPric), num(r.HghPric), num(r.LwPric), close,
      vol ? turnover / vol : null, vol, Math.round(turnover), num(r.TtlNbOfTxsExctd) || 0, null, r.FinInstrmId, r.ISIN, r.FinInstrmNm]);
  }
  return { day: rows[0]?.TradDt || null, rows: out };
}

// ---------- one trading day ----------
const CLOSED_FILE = `${DIR}/closed.json`;
let closedDays = null;
const closed = () => (closedDays ||= new Set(files.readJson(CLOSED_FILE, [])));
const fileOf = (ex, day) => `${DIR}/${ex}/${day}.json.gz`;

// The market on `day`, or null when it was shut (or the file isn't out yet). NSE answers a holiday's
// file name with the previous day's file, so the date inside the file is what counts.
export async function loadDay(ex, day) {
  let d = files.readJson(fileOf(ex, day));
  if (!d) {
    if (closed().has(day)) return null;
    if (ex === "nse") {
      const buf = await download(`${NSE}/products/content/sec_bhavdata_full_${ddmmyyyy(day)}.csv`);
      const eq = buf && parseNseDay(buf.toString("utf8"));
      if (eq?.day === day && eq.rows.length) {
        const ibuf = await download(`${NSE}/content/indices/ind_close_all_${ddmmyyyy(day)}.csv`);
        const idx = ibuf && parseNseIndices(ibuf.toString("utf8"));
        // The index file comes out a little after the share file. Until then the day isn't complete.
        if (idx?.day !== day && day >= addDays(istDay(), -2)) return null;
        d = { day, rows: eq.rows, idx: idx?.day === day ? idx.rows : [] };
      }
    } else {
      const buf = await download(`${BSE}/download/BhavCopy/Equity/BhavCopy_BSE_CM_0_0_0_${yyyymmdd(day)}_F_0000.CSV`);
      const eq = buf && parseBseDay(buf.toString("utf8"));
      if (eq?.day === day && eq.rows.length) d = { day, rows: eq.rows };
    }
    if (!d) {
      // Only a day that is well past can be called a holiday; today's file may still be on its way.
      if (ex === "nse" && day < addDays(istDay(), -2)) {
        closed().add(day);
        files.write(CLOSED_FILE, JSON.stringify([...closed()].sort()));
      }
      return null;
    }
    files.write(fileOf(ex, day), JSON.stringify(d));
  }
  return d;
}
export const daysOnDisk = (ex) => files.list(`${DIR}/${ex}`).filter((f) => /^\d{4}-\d\d-\d\d\.json\.gz$/.test(f)).map((f) => f.slice(0, 10));
// Files older than the history the app uses are cleared, so the folder stays about the same size.
export function prune(ex, keep) {
  for (const day of daysOnDisk(ex).slice(0, -keep)) files.remove(fileOf(ex, day));
}
/** Clears the one-day files (company news, options, big traders) from before `day`. */
export function pruneReference(day) {
  for (const f of files.list(`${DIR}/ref`)) if (/-(\d{4}-\d\d-\d\d)\.json\.gz$/.exec(f)?.[1] < day) files.remove(`${DIR}/ref/${f}`);
}

// ---------- reference files: kept for `days`, and the old copy is used if a refresh fails ----------
export async function reference(name, maxAgeDays, make) {
  const file = `${DIR}/ref/${name}.json.gz`, old = files.readJson(file);
  if (old && Date.now() - files.changedAt(file) < maxAgeDays * 86400e3) return old;
  try {
    const v = await make();
    if (v) files.write(file, JSON.stringify(v));
    return v || old;
  } catch (e) {
    if (old) return old;
    throw e;
  }
}
export const csvFrom = async (p) => {
  const buf = await download(NSE + p);
  return buf ? csvObjects(buf.toString("utf8")) : [];
};
export const bseText = async (p) => (await download(BSE + p))?.toString("utf8") || "";
export const nseText = async (p) => (await download(NSE + p))?.toString("utf8") || "";
export async function nseZip(p) {
  const buf = await download(NSE + p);
  return buf ? unzip(buf) : null;
}
export const PATHS = {
  equities: "/content/equities/EQUITY_L.csv",
  sme: "/emerge/corporates/content/SME_EQUITY_L.csv",
  members: (name) => `/content/indices/ind_${name}list.csv`,
  total: "/content/indices/ind_niftytotalmarket_list.csv",
  week52: (day) => `/content/CM_52_wk_High_low_${ddmmyyyy(day)}.csv`,
  report: (day) => `/archives/equities/bhavcopy/pr/PR${ddmmyy(day)}.zip`,
  cash: (day) => `/content/cm/BhavCopy_NSE_CM_0_0_0_${yyyymmdd(day)}_F_0000.csv.zip`,
  bseDerivatives: (day) => `/download/Bhavcopy/Derivative/BhavCopy_BSE_FO_0_0_0_${yyyymmdd(day)}_F_0000.CSV`,
  derivatives: (day) => `/content/fo/BhavCopy_NSE_FO_0_0_0_${yyyymmdd(day)}_F_0000.csv.zip`,
  participants: (day) => `/content/nsccl/fao_participant_oi_${ddmmyyyy(day)}.csv`,
  bulk: "/content/equities/bulk.csv",
  block: "/content/equities/block.csv",
};
