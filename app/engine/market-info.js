// Earnings and dividend calendars, news, financial statements and key stats. Yahoo's accounts and
// Google News for Indian and US shares (company.js); Nasdaq's public API for US calendars; CoinGecko's
// public API for coin stats; Cointelegraph's and Decrypt's feeds for crypto headlines.
import { getJson, cached, NQ, resolve, kindOf, getQuotes } from "./providers.js";
import * as company from "./company.js";
import * as india from "./india/market.js";
import { yahooOf } from "./india/live.js";
import { settings } from "./settings.js";

const num = (s) => {
  const v = parseFloat(String(s ?? "").replace(/[$,%\s]/g, ""));
  return Number.isFinite(v) ? v : null;
};
const ymd = (d) => d.toISOString().slice(0, 10);

// The next n weekdays starting today (UTC).
function weekdays(n) {
  const out = [];
  const d = new Date();
  while (out.length < n) {
    if (d.getUTCDay() !== 0 && d.getUTCDay() !== 6) out.push(ymd(d));
    d.setUTCDate(d.getUTCDate() + 1);
  }
  return out;
}

export async function earnings(days = 5) {
  if (settings.offline) return [];
  const dates = weekdays(Math.min(10, Math.max(1, days)));
  const perDay = await Promise.all(
    dates.map((date) =>
      cached(`earnings:${date}`, 30 * 60e3, async () => {
        const j = await getJson(
          `https://api.nasdaq.com/api/calendar/earnings?date=${date}`,
          NQ,
        );
        return (j?.data?.rows || []).map((r) => ({
          date,
          symbol: `US:${r.symbol}`,
          ticker: r.symbol,
          name: r.name,
          when:
            r.time === "time-pre-market"
              ? "Before the open"
              : r.time === "time-after-hours"
                ? "After the close"
                : "Time not given",
          marketCap: num(r.marketCap),
          epsForecast: r.epsForecast || "",
          quarter: r.fiscalQuarterEnding || "",
          lastYearEps: r.lastYearEPS || "",
        }));
      }).catch((e) => e),
    ),
  );
  // One missing day is skipped; when none of them loads, say so instead of showing an empty calendar.
  if (perDay.every((d) => d instanceof Error)) throw perDay[0];
  return perDay.filter(Array.isArray).flat();
}

export async function dividends(days = 5) {
  if (settings.offline) return [];
  const dates = weekdays(Math.min(10, Math.max(1, days)));
  const perDay = await Promise.all(
    dates.map((date) =>
      cached(`dividends:${date}`, 30 * 60e3, async () => {
        const j = await getJson(
          `https://api.nasdaq.com/api/calendar/dividends?date=${date}`,
          NQ,
        );
        return (j?.data?.calendar?.rows || []).map((r) => ({
          date,
          symbol: `US:${r.symbol}`,
          ticker: r.symbol,
          name: r.companyName,
          exDate: r.dividend_Ex_Date,
          payDate: r.payment_Date,
          recordDate: r.record_Date,
          amount: r.dividend_Rate,
          annual: r.indicated_Annual_Dividend,
        }));
      }).catch((e) => e),
    ),
  );
  // One missing day is skipped; when none of them loads, say so instead of showing an empty calendar.
  if (perDay.every((d) => d instanceof Error)) throw perDay[0];
  return perDay.filter(Array.isArray).flat();
}

// ---------- news ----------
const COIN_NAMES = {
  BTC: ["bitcoin", "btc"],
  ETH: ["ethereum", "ether", "eth"],
  SOL: ["solana", "sol"],
  XRP: ["xrp", "ripple"],
  BNB: ["bnb", "binance coin"],
  DOGE: ["dogecoin", "doge"],
  ADA: ["cardano", "ada"],
  AVAX: ["avalanche", "avax"],
  LINK: ["chainlink", "link"],
  DOT: ["polkadot"],
  LTC: ["litecoin", "ltc"],
  TRX: ["tron", "trx"],
  TON: ["toncoin", "ton"],
  SHIB: ["shiba inu", "shib"],
  PEPE: ["pepe"],
  SUI: ["sui"],
  NEAR: ["near protocol", "near"],
  ZEC: ["zcash", "zec"],
};
const cryptoNews = () =>
  cached("news:crypto", 10 * 60e3, async () => {
    const lists = await Promise.allSettled([company.rss("https://cointelegraph.com/rss", "Cointelegraph"), company.rss("https://decrypt.co/feed", "Decrypt")]);
    return lists.flatMap((l) => l.value || []).sort((a, b) => (b.time || 0) - (a.time || 0));
  });

export async function news(symbol) {
  if (settings.offline) return { items: [], note: "" };
  const sym = await resolve(symbol);
  if (["BINANCE", "COINBASE", "KRAKEN", "BYBIT", "BLOFIN"].includes(sym.exchange)) {
    const base =
      sym.ticker
        .replace(/-|\.P$/g, "")
        .replace(/(USDT|USDC|FDUSD|USD|BTC|ETH|EUR)$/, "")
        .replace(/^XBT$/, "BTC") || "BTC";
    const all = await cryptoNews();
    const words = COIN_NAMES[base] || [base.toLowerCase()];
    const re = new RegExp(
      `\\b(${words.map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|")})\\b`,
      "i",
    );
    const hits = all.filter((n) => re.test(`${n.title} ${n.summary}`));
    return hits.length >= 3
      ? { items: hits.slice(0, 30), note: `Headlines mentioning ${base}` }
      : {
          items: all.slice(0, 30),
          note: `Few headlines mention ${base} right now, so these are the latest crypto headlines`,
        };
  }
  if (sym.exchange === "NSE" || sym.exchange === "BSE") {
    const about = india.stock(sym.id);
    const filings = (about?.news || []).map((n) => ({ title: (n.text ? `${n.head}: ${n.text}` : n.head).slice(0, 180), url: "", source: "Exchange filing", time: null, summary: "" }));
    const items = await cached(`news:${sym.id}`, 10 * 60e3, () => (india.isIndex(sym.id) ? company.marketNews() : company.companyNews(india.nameOf(sym.id) || sym.ticker))).catch(() => []);
    return { items: [...filings, ...items], note: india.isIndex(sym.id) ? "Market headlines from The Economic Times and Mint" : `Headlines and exchange filings for ${india.nameOf(sym.id) || sym.ticker}` };
  }
  if (sym.exchange === "US") {
    const items = await cached(`news:${sym.ticker}`, 10 * 60e3, async () => {
      for (const cls of ["stocks", "etf", "index"]) {
        const j = await getJson(
          `https://api.nasdaq.com/api/news/topic/articlebysymbol?q=${encodeURIComponent(`${sym.ticker.toLowerCase()}|${cls}`)}&offset=0&limit=30&fallback=true`,
          NQ,
        ).catch(() => null);
        const rows = j?.data?.rows || [];
        if (rows.length)
          return rows.map((r) => ({
            title: r.title,
            url: r.url?.startsWith("http")
              ? r.url
              : `https://www.nasdaq.com${r.url}`,
            source: r.publisher,
            time: Date.parse(r.created) || null,
            ago: r.ago,
            summary: r.description || "",
          }));
      }
      const q = (await getQuotes([sym.id]).catch(() => ({})))[sym.id];
      return company.companyNews(q?.name || sym.ticker, false).catch(() => []);
    });
    return {
      items,
      note: items.length
        ? `Headlines for ${sym.ticker}`
        : `No headlines found for ${sym.ticker}`,
    };
  }
  return {
    items: [],
    note: "Headlines are available for Indian and US shares, and crypto.",
  };
}

// ---------- fundamentals ----------
function table(t) {
  if (!t?.headers || !t?.rows) return null;
  const keys = Object.keys(t.headers).filter((k) => k !== "value1");
  return {
    periods: keys.map((k) => t.headers[k]),
    rows: t.rows.map((r) => ({
      label: r.value1,
      values: keys.map((k) => r[k] ?? ""),
    })),
  };
}

// The coin behind a crypto pair: SOLUSDT, SOL-USD, SOLUSD, SOLUSDT.P -> SOL.
export const coinOf = (ticker) =>
  String(ticker)
    .toUpperCase()
    .replace(/\.P$/, "")
    .replace(/[-/]/g, "")
    .replace(/^(.+?)(USDT|USDC|FDUSD|BUSD|TUSD|USD|EUR|GBP|BTC|ETH)$/, "$1") || null;

const big = (v) =>
  v == null
    ? null
    : v >= 1e12
      ? `$${(v / 1e12).toFixed(2)}T`
      : v >= 1e9
        ? `$${(v / 1e9).toFixed(2)}B`
        : v >= 1e6
          ? `$${(v / 1e6).toFixed(2)}M`
          : `$${Math.round(v).toLocaleString("en-US")}`;
const count = (v) =>
  v == null ? null : Math.round(v).toLocaleString("en-US");
const usd = (v) =>
  v == null
    ? null
    : `$${v.toLocaleString("en-US", { maximumSignificantDigits: 6 })}`;

// Coin stats in place of company statements: market cap, supply, volume, all-time high.
async function coinFinancials(sym, frequency) {
  const coin = coinOf(sym.ticker);
  return cached(`fin:coin:${coin}`, 10 * 60e3, async () => {
    const rows = await getJson(
      `https://api.coingecko.com/api/v3/coins/markets?vs_currency=usd&symbols=${encodeURIComponent(coin.toLowerCase())}`,
    );
    const c = (Array.isArray(rows) ? rows : []).sort(
      (a, b) => (b.market_cap || 0) - (a.market_cap || 0),
    )[0];
    if (!c)
      throw Object.assign(new Error(`CoinGecko has no stats for ${coin}.`), {
        status: 404,
      });
    const pct = (v) => (v == null ? null : `${v.toFixed(1)}%`);
    const day = (d) => (d ? String(d).slice(0, 10) : "");
    const stats = [
      ["Name", c.name],
      ["Market cap rank", c.market_cap_rank && `#${c.market_cap_rank}`],
      ["Market cap", big(c.market_cap)],
      ["Fully diluted value", big(c.fully_diluted_valuation)],
      ["24h volume", big(c.total_volume)],
      ["Price", usd(c.current_price)],
      ["24h change", pct(c.price_change_percentage_24h)],
      ["Circulating supply", count(c.circulating_supply)],
      ["Total supply", count(c.total_supply)],
      ["Max supply", c.max_supply ? count(c.max_supply) : "No cap"],
      ["All-time high", c.ath && `${usd(c.ath)} (${day(c.ath_date)})`],
      ["From all-time high", pct(c.ath_change_percentage)],
      ["All-time low", c.atl && `${usd(c.atl)} (${day(c.atl_date)})`],
    ]
      .filter(([, v]) => v)
      .map(([label, value]) => ({ label, value }));
    return {
      symbol: sym.id,
      frequency,
      kind: "crypto",
      coin,
      stats,
      nextEarnings: "",
      income: null,
      balance: null,
      cashflow: null,
      ratios: null,
      note: "Coins don't file income statements or balance sheets, so these are the coin's market stats in US dollars.",
      source: "CoinGecko",
    };
  });
}

export async function financials(symbol, frequency = "annual") {
  if (settings.offline) return null;
  const sym = await resolve(symbol);
  if (kindOf(sym.id) === "crypto" && coinOf(sym.ticker))
    return coinFinancials(sym, frequency);
  const listed = ["US", "NSE", "BSE"].includes(sym.exchange);
  if (listed) {
    const accounts = async () => cached(`accounts:${sym.id}:${frequency}`, 6 * 3600e3, async () => {
      if (india.isIndex(sym.id)) throw Object.assign(new Error("An index has no accounts of its own. Open one of its companies."), { status: 404 });
      const price = (await getQuotes([sym.id]).catch(() => ({})))[sym.id]?.price;
      return { symbol: sym.id, frequency, ...(await company.accounts(yahooOf(sym.id), frequency === "quarterly", price, sym.exchange !== "US")) };
    });
    if (sym.exchange !== "US") return accounts();
    try {
      return await accounts();
    } catch { /* Nasdaq's figures below */ }
  }
  if (sym.exchange !== "US")
    throw Object.assign(
      new Error("Company accounts are for Indian and US shares."),
      { status: 422 },
    );
  const f = frequency === "quarterly" ? 2 : 1;
  return cached(`fin:${sym.ticker}:${f}`, 6 * 3600e3, async () => {
    const [fin, sum, ed] = await Promise.all([
      getJson(
        `https://api.nasdaq.com/api/company/${sym.ticker}/financials?frequency=${f}`,
        NQ,
      ).catch(() => null),
      getJson(
        `https://api.nasdaq.com/api/quote/${sym.ticker}/summary?assetclass=stocks`,
        NQ,
      ).catch(() => null),
      getJson(
        `https://api.nasdaq.com/api/analyst/${sym.ticker}/earnings-date`,
        NQ,
      ).catch(() => null),
    ]);
    const d = fin?.data || {};
    const stats = Object.values(sum?.data?.summaryData || {})
      .map((x) => ({ label: x.label, value: x.value }))
      .filter((x) => x.value && x.value !== "N/A");
    const out = {
      symbol: sym.id,
      frequency,
      stats,
      nextEarnings: (ed?.data?.reportText || "").replace(/\s+/g, " ").trim(),
      income: table(d.incomeStatementTable),
      balance: table(d.balanceSheetTable),
      cashflow: table(d.cashFlowTable),
      ratios: table(d.financialRatiosTable),
      note: "Statement figures are in thousands of US dollars, as Nasdaq reports them.",
      source: "Nasdaq",
    };
    if (!out.income && !stats.length)
      throw Object.assign(
        new Error(
          `Nasdaq has no financials for ${sym.ticker} (ETFs and funds don't file them).`,
        ),
        { status: 404 },
      );
    return out;
  });
}
