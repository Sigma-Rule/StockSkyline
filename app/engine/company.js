// Company accounts and headlines from free public pages: Yahoo for the accounts, Google News, The
// Economic Times and Mint for headlines. Links open on the publisher's own site.

import { settings } from "./settings.js";

const UA = { "User-Agent": "Mozilla/5.0" };
const LINES = {
  income: [["OperatingRevenue", "Revenue"], ["CostOfRevenue", "Cost of revenue"], ["GrossProfit", "Gross profit"], ["OperatingIncome", "Operating profit"], ["NormalizedEBITDA", "EBITDA"], ["InterestExpense", "Interest"], ["PretaxIncome", "Profit before tax"], ["TaxProvision", "Tax"], ["NetIncome", "Net profit"]],
  balance: [["TotalAssets", "Total assets"], ["CurrentAssets", "Current assets"], ["CashAndCashEquivalents", "Cash"], ["TotalLiabilitiesNetMinorityInterest", "Total liabilities"], ["CurrentLiabilities", "Current liabilities"], ["TotalDebt", "Total debt"], ["StockholdersEquity", "Shareholders' equity"]],
  cashflow: [["OperatingCashFlow", "Cash from operations"], ["CapitalExpenditure", "Capital spending"], ["FreeCashFlow", "Free cash flow"], ["CashDividendsPaid", "Dividends paid"]],
};
function parseAccounts(j, prefix) {
  const out = {};
  for (const r of j?.timeseries?.result || []) {
    const k = r.meta?.type?.[0];
    const rows = (r[k] || []).filter((x) => x?.reportedValue);
    if (rows.length) out[k.slice(prefix.length)] = Object.fromEntries(rows.map((x) => [x.asOfDate, x.reportedValue.raw]));
  }
  return out;
}
export async function accounts(symbol, quarterly, price, indian) {
  const prefix = quarterly ? "quarterly" : "annual";
  const types = [...Object.values(LINES).flat().map(([k]) => k), "OrdinarySharesNumber"];
  const get = async (p) => {
    const res = await fetch(`https://query1.finance.yahoo.com/ws/fundamentals-timeseries/v1/finance/timeseries/${encodeURIComponent(symbol)}?type=${types.map((t) => p + t).join(",")}&period1=1400000000&period2=${Math.floor(Date.now() / 1000)}&merge=false`, { headers: UA, signal: AbortSignal.timeout(settings.timeout) });
    if (!res.ok) throw new Error(`Yahoo returned HTTP ${res.status}`);
    return parseAccounts(await res.json(), p);
  };
  const [d, year] = await Promise.all([get(prefix), quarterly ? get("annual") : null]);
  return describe(d, year || d, { price, indian, quarterly });
}
const newest = (row) => (row ? row[Object.keys(row).sort().at(-1)] : null);
export function describe(d, y, { price, indian, quarterly }) {
  const unit = indian ? 1e7 : 1e6, sign = indian ? "₹" : "$", loc = indian ? "en-IN" : "en-US";
  const table = (lines) => {
    const periods = [...new Set(lines.flatMap(([k]) => Object.keys(d[k] || {})))].sort().reverse().slice(0, 5);
    const rows = lines.filter(([k]) => d[k]).map(([k, label]) => ({ label, raw: periods.map((p) => d[k][p] ?? null), values: periods.map((p) => (d[k][p] == null ? "–" : `${d[k][p] < 0 ? "-" : ""}${sign}${Math.round(Math.abs(d[k][p]) / unit).toLocaleString(loc)}`)) }));
    return rows.length ? { periods: periods.map((p) => new Date(`${p}T00:00:00Z`).toLocaleDateString("en-GB", { month: "short", year: "numeric", timeZone: "UTC" })), rows } : null;
  };
  const income = table(LINES.income), balance = table(LINES.balance), cashflow = table(LINES.cashflow);
  if (!income && !balance) throw Object.assign(new Error("No accounts are published for this one (indices, ETFs and some very small companies don't have them)."), { status: 404 });
  const profit = newest(y.NetIncome), equity = newest(y.StockholdersEquity), debt = newest(y.TotalDebt), shares = newest(y.OrdinarySharesNumber) ?? newest(d.OrdinarySharesNumber), sales = newest(y.OperatingRevenue);
  const prior = (row) => { const k = Object.keys(row || {}).sort(); return k.length > 1 ? row[k.at(-2)] : null; };
  const grow = (row) => { const a = newest(row), b = prior(row); return a != null && b > 0 ? `${((a / b - 1) * 100).toFixed(1)}%` : null; };
  const eps = profit != null && shares ? profit / shares : null, pc = (x) => (Number.isFinite(x) ? `${(x * 100).toFixed(1)}%` : null);
  const cap = price && shares ? price * shares : null;
  const stats = [
    ["Market value", cap && (indian ? `₹${Math.round(cap / 1e7).toLocaleString("en-IN")} Cr` : `$${(cap / 1e9).toFixed(1)}B`)],
    ["Price ÷ yearly profit (P/E)", eps > 0 && price ? (price / eps).toFixed(1) : null], ["Profit per share, last year", eps != null ? `${sign}${eps.toFixed(2)}` : null],
    ["Price ÷ book value (P/B)", equity > 0 && cap ? (cap / equity).toFixed(2) : null], ["Return on equity", equity > 0 && profit != null ? pc(profit / equity) : null],
    ["Net profit margin", sales > 0 && profit != null ? pc(profit / sales) : null], ["Debt ÷ equity", equity > 0 && debt != null ? (debt / equity).toFixed(2) : null],
    ["Sales growth, yearly", grow(y.OperatingRevenue)], ["Profit growth, yearly", grow(y.NetIncome)],
  ].filter(([, v]) => v).map(([label, value]) => ({ label, value }));
  return { kind: "accounts", stats, income, balance, cashflow, ratios: null, nextEarnings: "", source: "Yahoo Finance",
    note: `Figures are in ${indian ? "₹ crore" : "millions of US dollars"}${quarterly ? ", by quarter" : ", by financial year"}. The ratios use the last full year and today's price.` };
}

// ---------- headlines ----------
const plain = (s) => String(s || "").replace(/<!\[CDATA\[|\]\]>/g, "").replace(/<[^>]+>/g, " ").replace(/&nbsp;/g, " ").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#0?39;|&apos;/g, "'").replace(/&amp;/g, "&").replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
export function parseRss(xml, source) {
  return [...String(xml).matchAll(/<item\b[^>]*>([\s\S]*?)<\/item>/g)].map(([, it]) => {
    const tag = (t) => plain(new RegExp(`<${t}\\b[^>]*>([\\s\\S]*?)</${t}>`).exec(it)?.[1]);
    const from = tag("source") || source, url = tag("link");
    let title = tag("title");
    if (from && title.endsWith(` - ${from}`)) title = title.slice(0, -from.length - 3);
    const sum = tag("description");
    return { title, url, source: from, time: Date.parse(tag("pubDate")) || null, summary: sum.startsWith(title.slice(0, 40)) ? "" : sum.slice(0, 240) };
  }).filter((n) => n.title && /^https?:\/\//.test(n.url));
}
export const rss = async (url, source) => {
  const res = await fetch(url, { headers: UA, signal: AbortSignal.timeout(settings.timeout) });
  if (!res.ok) throw new Error(`${source} returned HTTP ${res.status}`);
  return parseRss(await res.text(), source);
};
export async function companyNews(name, indian = true) {
  const q = `"${name.replace(/\b(limited|ltd\.?|inc\.?|corporation|corp\.?|company)\b/gi, "").replace(/["&]/g, " ").replace(/\s+/g, " ").trim()}" ${indian ? "share" : "stock"} when:30d`;
  const items = await rss(`https://news.google.com/rss/search?q=${encodeURIComponent(q)}&${indian ? "hl=en-IN&gl=IN&ceid=IN:en" : "hl=en-US&gl=US&ceid=US:en"}`, "Google News");
  return items.sort((a, b) => (b.time || 0) - (a.time || 0)).slice(0, 25);
}
export async function marketNews() {
  const parts = await Promise.allSettled([rss("https://economictimes.indiatimes.com/markets/rssfeeds/1977021501.cms", "The Economic Times"), rss("https://www.livemint.com/rss/markets", "Mint")]);
  const seen = new Set();
  return parts.flatMap((p) => p.value || []).filter((n) => !seen.has(n.title) && seen.add(n.title)).sort((a, b) => (b.time || 0) - (a.time || 0)).slice(0, 40);
}
