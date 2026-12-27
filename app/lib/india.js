// Indian-market helpers shared by the screens, the engine and the tests.

// ---------- money, the way India writes it ----------
const grouped = (n, dp) => n.toLocaleString("en-IN", { minimumFractionDigits: dp, maximumFractionDigits: dp });
export function inr(n, dp = 2) {
  if (!Number.isFinite(n)) return "–";
  return `${n < 0 ? "−" : ""}₹${grouped(Math.abs(n), dp)}`;
}
// 1.25 Cr, 45.2 L, 12.3K. Values over a lakh crore read "19.4 L Cr".
export function short(n, dp = 2) {
  if (!Number.isFinite(n)) return "–";
  const a = Math.abs(n), sign = n < 0 ? "−" : "";
  const f = (v) => (v >= 100 ? v.toFixed(0) : v.toFixed(v >= 10 ? Math.min(dp, 1) : dp));
  if (a >= 1e12) return `${sign}${f(a / 1e12)} L Cr`;
  if (a >= 1e7) return `${sign}${a / 1e7 >= 1000 ? grouped(Math.round(a / 1e7), 0) : f(a / 1e7)} Cr`;
  if (a >= 1e5) return `${sign}${f(a / 1e5)} L`;
  if (a >= 1e3) return `${sign}${f(a / 1e3)}K`;
  return `${sign}${Number.isInteger(a) ? a : a.toFixed(dp)}`;
}
export const rupees = (n, dp) => (Number.isFinite(n) ? (n < 0 ? "−₹" : "₹") + short(Math.abs(n), dp) : "–");

// "ABB INDIA LIMITED" -> "ABB India Ltd"
const KEEP = new Set(["ABB", "BSE", "NSE", "IDFC", "HDFC", "ICICI", "SBI", "IDBI", "BEML", "NHPC", "SJVN", "NTPC", "ONGC", "GAIL", "ITC", "TCS", "ITI", "LIC", "UTI", "ETF", "PSU", "BHEL", "HPCL", "BPCL", "NMDC", "IRCTC", "RITES", "CESC", "KEC", "JSW", "GMR", "DLF", "MRF", "SKF", "TVS", "PTC", "IIFL", "RBL", "DCB", "PNB", "UCO", "MTNL", "II", "III", "IV"]);
const SMALL = { LIMITED: "Ltd", LTD: "Ltd", "LTD.": "Ltd", AND: "and", OF: "of", THE: "The", CO: "Co", "CO.": "Co", "(INDIA)": "(India)", PVT: "Pvt" };
export function tidyName(raw) {
  const s = String(raw || "").replace(/\s+/g, " ").trim();
  if (/[a-z]/.test(s)) return s;
  return s.split(" ").map((w) => SMALL[w] || (KEEP.has(w) || !/[AEIOUY]/.test(w) || /[&\d]/.test(w) ? w : w.replace(/[A-Z]+/g, (x) => x[0] + x.slice(1).toLowerCase()))).join(" ");
}

// ---------- old symbols ----------
// The app used to know Indian shares by Yahoo's names. Everything you saved moves to the exchange's own.
const OLD_INDEX = { "^NSEI": "NSE:NIFTY", "^NSEBANK": "NSE:BANKNIFTY", "^BSESN": "BSE:SENSEX", "^INDIAVIX": "NSE:INDIAVIX", "^CNXIT": "NSE:CNXIT", "^CNXAUTO": "NSE:CNXAUTO", "^CNXPHARMA": "NSE:CNXPHARMA",
  "^CNXFMCG": "NSE:CNXFMCG", "^CNXMETAL": "NSE:CNXMETAL", "^CNXREALTY": "NSE:CNXREALTY", "^CNXENERGY": "NSE:CNXENERGY", "^CNXPSUBANK": "NSE:CNXPSUBANK", "^CNXMEDIA": "NSE:CNXMEDIA", "^CNXINFRA": "NSE:CNXINFRA",
  "^CRSLDX": "NSE:NIFTY500", "^CNXSC": "NSE:SMALLCAP100", "NIFTY_FIN_SERVICE.NS": "NSE:FINNIFTY", "NIFTY_MIDCAP_100.NS": "NSE:MIDCAP100" };
export function modernSymbol(id) {
  const s = String(id || "");
  if (!s.startsWith("YAHOO:")) return s;
  const t = s.slice(6);
  if (OLD_INDEX[t]) return OLD_INDEX[t];
  const m = /^([A-Z0-9&\-]+?)(-SM)?\.(NS|BO)$/.exec(t);
  return m ? `${m[3] === "NS" ? "NSE" : "BSE"}:${m[1]}` : s;
}
// Returns the parts of the saved state that change (an empty object when there is nothing to move).
export function modernState(state) {
  const patch = {}, move = modernSymbol;
  const changed = (a, b) => JSON.stringify(a) !== JSON.stringify(b);
  const lists = Object.fromEntries(Object.entries(state.watchlists || {}).map(([k, v]) => [k, Array.isArray(v) ? [...new Set(v.map(move))] : v]));
  if (state.watchlists && changed(lists, state.watchlists)) patch.watchlists = lists;
  if (Array.isArray(state.panes)) {
    const panes = state.panes.map((p) => (p ? { ...p, symbol: move(p.symbol), compare: (p.compare || []).map(move) } : p));
    if (changed(panes, state.panes.map((p) => (p ? { ...p, compare: p.compare || [] } : p)))) patch.panes = panes;
  }
  if (state.drawings && typeof state.drawings === "object") {
    const d = {};
    for (const [k, v] of Object.entries(state.drawings)) d[move(k)] = Array.isArray(d[move(k)]) && Array.isArray(v) ? [...d[move(k)], ...v] : v;
    if (changed(d, state.drawings)) patch.drawings = d;
  }
  return patch;
}

// ---------- market hours (India has no summer time) ----------
export function istParts(ms = Date.now()) {
  const d = new Date(ms + 19800e3);
  return { day: d.toISOString().slice(0, 10), weekday: d.getUTCDay(), minutes: d.getUTCHours() * 60 + d.getUTCMinutes() };
}
// Shares trade 9:15 to 3:30, with a closing auction to 3:40 since 7 December 2026.
export function session(ms = Date.now(), holidays = []) {
  const { day, weekday, minutes: m } = istParts(ms);
  if (weekday === 0 || weekday === 6) return { state: "closed", label: "Closed for the weekend" };
  if (holidays.includes(day)) return { state: "closed", label: "Closed for a holiday" };
  if (m < 540) return { state: "closed", label: "Opens 9:15 AM" };
  if (m < 555) return { state: "pre", label: "Pre-open" };
  if (m < 930) return { state: "open", label: "Market open" };
  if (m < 940) return { state: "auction", label: "Closing auction" };
  return { state: "closed", label: "Closed for today" };
}
