// Everything the screens can ask the app for, in one place. js/api.js passes the answers on.
import * as files from "../bridge/files.js";
import * as alerts from "./alerts.js";
import * as custom from "./custom.js";
import * as imports from "./imports.js";
import * as market from "./india/market.js";
import * as live from "./india/live.js";
import * as india from "./india/pages.js";
import * as info from "./market-info.js";
import * as data from "./providers.js";
import { conditionFn } from "../lib/backtest.js";

const bad = (message) => Object.assign(new Error(message), { status: 400 });
async function mapLimit(items, n, fn) {
  const out = new Array(items.length);
  let i = 0;
  await Promise.all(Array.from({ length: Math.min(n, items.length) }, async () => { while (i < items.length) { const k = i++; out[k] = await fn(items[k]); } }));
  return out;
}

// ---------- starting ----------
/** Loads your indicators, then starts prices, alerts and the market files. */
export async function start({ onTicks, onAlert }) {
  live.onTicks(onTicks);
  alerts.onFire(onAlert);
  await custom.loadAll();
  market.start();
  live.start();
  alerts.start();
}

// ---------- what you save ----------
export const state = () => files.readJson("data/state.json", {});
export const saveState = (patch) => files.writeJson("data/state.json", { ...state(), ...patch });

export const alertList = () => alerts.list();
export const alertLog = () => alerts.history();
export const addAlert = (a) => alerts.add(a);
export const updateAlert = (id, patch) => alerts.update(id, patch);
export const removeAlert = (id) => alerts.remove(id);

export const customList = () => custom.list();
export const customSource = (file) => custom.source(file);
export const saveCustom = (name, code) => custom.save(name, code);
export const removeCustom = (file) => custom.remove(file);

// Your own data files (imports.js): bars chart as CSV:<NAME>; a signal becomes an indicator.
export const importBars = (name, text) => imports.importBars(name, text);
export async function importSignal(fileName, text) {
  const name = imports.cleanName(fileName), sig = imports.parseSignals(text);
  const { file, id } = await custom.save(`signal-${name}`, imports.signalIndicatorSource(name, sig, fileName));
  return { name, id, file, rows: sig.rows, changes: sig.changes.length, from: sig.from, to: sig.to, strategy: imports.signalStrategy(id) };
}

// ---------- prices ----------
export const candles = (symbol, tf, limit = 3000) => data.getCandles(symbol, tf, limit);
export const quotes = (symbols) => data.getQuotes(symbols);
export const sparks = (symbols) => data.sparkLines(symbols);
export const spread = (symbol) => data.getSpread(symbol);
export const search = (text) => data.search(text);
export const resolve = (text) => data.resolve(text);
/** Which price sources have answered, and which haven't. */
export const sources = () => data.health;

export const watch = (symbols) => live.watch(symbols);
export const liveStatus = () => live.status();
export const saveToken = (token) => india.saveToken(token);
export const removeToken = () => india.removeToken();

// ---------- lists ----------
export const screener = (universe) => (universe === "crypto" ? data.cryptoScreener() : universe === "india" ? data.indiaScreener() : data.nasdaqScreener(universe === "etf" ? "etf" : "stocks"));
/** Which of these shares pass every rule on their last bar. */
export const scan = ({ symbols, rules = [], indicators = {}, tf = "1D" }) => mapLimit(symbols.slice(0, 150), 4, async (symbol) => {
  try {
    const { candles: bars } = await data.getCandles(symbol, tf, 400);
    const make = conditionFn(bars, indicators), i = bars.length - 1, passes = rules.map((r) => make(r)(i));
    return { symbol, pass: passes.every(Boolean), passes, close: bars[i].close };
  } catch (e) {
    return { symbol, error: e.message };
  }
});

export const calendar = () => data.economicCalendar();
export const earnings = (days) => info.earnings(days);
export const dividends = (days) => info.dividends(days);
export const isIndex = (symbol) => data.isIndex(symbol);
export const news = (symbol) => info.news(symbol);
export const financials = (symbol, frequency) => info.financials(symbol, frequency);

// ---------- India ----------
export const indiaStatus = () => india.status();
export const indiaMarket = () => india.market();
export const indiaScan = (exchange) => india.scan(exchange);
export const indiaStock = (symbol) => india.stock(symbol);
export const indiaRotation = () => india.rotation();
export const indiaNews = () => india.news();
export const optionNames = () => india.optionNames();
export const options = (name, expiry) => india.options(name, expiry);

// ---------- alerts to another app ----------
export async function testWebhook(url) {
  if (!/^https?:\/\/\S+$/i.test(String(url || ""))) throw bad("Webhook must be an http(s) URL");
  const text = "StockSkyline test alert";
  const r = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ text, content: text }), signal: AbortSignal.timeout(10000) });
  return { ok: r.ok, status: r.status };
}
