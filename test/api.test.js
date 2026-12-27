// What the screens ask the app for, through the same door they use (js/api.js), without the internet.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { offline } from "./setup.js";
import * as files from "../app/bridge/files.js";
import * as alerts from "../app/engine/alerts.js";
import { api } from "../app/js/api.js";

offline();
const read = (path) => fs.readFileSync(new URL(`../app/${path}`, import.meta.url), "utf8");
const price = (more) => ({ symbol: "BINANCE:BTCUSDT", tf: "1D", left: "close", op: ">", right: 1, ...more });
const fired = async (a) => (await api.alertLog()).filter((e) => e.alertId === a.id);

test("only the app's own script files can run in the window, and text stays text", () => {
  const page = read("index.html");
  assert.doesNotMatch(page, /<script>/, "a script written into the page would be blocked");
  assert.doesNotMatch(page, /\son[a-z]+=/, "so would code in a button");
  assert.match(read("js/app.js"), /toast\(text[^]*?el\.textContent = text;/, "a file name like <img onerror=...>.csv stays text");
  assert.match(read("js/panels.js"), /value="\$\{esc\(tState\.settings\[k\]\)\}"/, "strategy settings are escaped in the editor");
});

test("every call the screens make exists", () => {
  const folder = new URL("../app/js/", import.meta.url);
  const calls = fs.readdirSync(folder, { recursive: true }).filter((f) => f.endsWith(".js"))
    .flatMap((f) => [...fs.readFileSync(new URL(f.replaceAll("\\", "/"), folder), "utf8").matchAll(/\bapi\.(?!telegram|js)(\w+)/g)].map((m) => m[1]));
  assert.deepEqual([...new Set(calls)].filter((n) => typeof api[n] !== "function"), []);
  assert.ok(calls.length > 40);
});

test("candles come back sorted, with open, high, low, close and volume", async () => {
  const { candles } = await api.candles("BTCUSDT", "1W", 50);
  assert.equal(candles.length, 50);
  for (let i = 1; i < candles.length; i++) assert.ok(candles[i].time > candles[i - 1].time);
  assert.ok(["open", "high", "low", "close", "volume"].every((k) => k in candles[0]));
});

test("what you save is kept, and a screen can't change it by accident", async () => {
  await api.saveState({ watchlists: { Main: ["BINANCE:BTCUSDT"] } });
  await api.saveState({ theme: "dark" });
  const s = await api.state();
  assert.deepEqual(s, { watchlists: { Main: ["BINANCE:BTCUSDT"] }, theme: "dark" });
  s.watchlists.Main.push("US:X");
  assert.equal((await api.state()).watchlists.Main.length, 1);
  const list = await api.alertList(); list.push("x");
  assert.equal((await api.alertList()).length, 0);
});

test("a save that fails says so", async () => {
  files.connect({ write: async () => { throw "No space left"; }, remove: async () => {} });
  await assert.rejects(api.saveState({}), /Couldn't save to this computer: No space left/);
  files.connect({ write: async () => {}, remove: async () => {} });
});

test("alerts can be created, listed and deleted", async () => {
  const a = await api.addAlert(price()), seen = [];
  alerts.onFire((e) => seen.push(e.text));
  await alerts.evaluate();
  assert.equal((await fired(a)).length, 1);
  assert.equal(seen.length, 1, "the window is told");
  await api.removeAlert(a.id);
  assert.equal((await api.alertList()).length, 0);
});

test("a \"once\" alert fires once even when checks overlap", async () => {
  const a = await api.addAlert(price());
  await Promise.all(Array.from({ length: 5 }, () => alerts.evaluate()));
  assert.equal((await fired(a)).length, 1);
  await api.removeAlert(a.id);
});

test("alerts with a bad operator, operand or body are refused up front", async () => {
  for (const b of ["x", { symbol: "BTCUSDT", right: 1, op: "bogus" }, { symbol: "BTCUSDT", right: 1, op: ">", left: "nope" }, { tf: "1D", left: "close", op: ">", right: 0 }]) await assert.rejects(api.addAlert(b));
  const a = await api.addAlert({ symbol: "BTCUSDT", op: ">", left: "rsi", right: 70, indicators: { rsi: { id: "rsi", params: { length: 14 } } } });
  await assert.rejects(api.updateAlert("doesnotexist", {}), /No such alert/);
  await api.removeAlert(a.id);
});

test("a watchlist alert checks every symbol on the list, once each", async () => {
  await api.saveState({ watchlists: { Crypto: ["BINANCE:BTCUSDT", "BINANCE:ETHUSDT"] } });
  const a = await api.addAlert(price({ symbol: undefined, watchlist: "Crypto", right: 0 }));
  await alerts.evaluate(); await alerts.evaluate();
  const log = await fired(a);
  assert.deepEqual(log.map((e) => e.symbol).sort(), ["BINANCE:BTCUSDT", "BINANCE:ETHUSDT"]);
  assert.ok(log.every((e) => e.text.includes(e.symbol)), "each message names its symbol");
  await api.removeAlert(a.id);
});

test("multi-condition alerts: all must hold, or any, and five at most", async () => {
  const above = { left: "close", op: ">", right: 1 }, below = { left: "close", op: "<", right: 1 };
  const all = await api.addAlert(price({ conditions: [above, below], match: "all" }));
  const any = await api.addAlert(price({ conditions: [above, below], match: "any" }));
  const line = await api.addAlert(price({ conditions: [{ ...above, right: { line: { t1: 0, p1: 1, t2: 1, p2: 1, extend: "right" } } }] }));
  await alerts.evaluate();
  assert.equal((await fired(all)).length, 0, "all: one false condition blocks it");
  assert.equal((await fired(any)).length, 1, "any: one true condition fires it");
  assert.equal((await fired(line)).length, 1, "a drawn line works as a condition");
  await assert.rejects(api.addAlert(price({ conditions: Array(6).fill(above) })), /up to 5/);
  for (const a of [all, any, line]) await api.removeAlert(a.id);
});

test("checking alerts writes to the disk only when something changed", async () => {
  const a = await api.addAlert(price({ op: "<" })), writes = [];
  await alerts.evaluate(); await files.flush();
  files.connect({ write: async (p) => writes.push(p), remove: async () => {} });
  await alerts.evaluate(); await files.flush();
  assert.deepEqual(writes, []);
  await api.removeAlert(a.id);
});

test("your own indicator: a broken one is refused and never replaces a working one", async () => {
  const good = "export default { name: 'Fine', calc: (bars, p, ta) => ({ value: ta.source(bars) }) };";
  const broken = "export default { name: 'Broken', calc: (bars) => ({ value: bars.slice(5).map((b) => b.close) }) };";
  await assert.rejects(api.saveCustom("Test format check", broken), /calc\(\) returned 295 values, but there are 300 bars/);
  assert.deepEqual(await api.customList(), []);
  assert.deepEqual(await api.saveCustom("Test format check", good), { file: "test-format-check.js", id: "custom:test-format-check" });
  await assert.rejects(api.saveCustom("Test format check", broken));
  assert.equal(await api.customSource("test-format-check.js"), good, "the working version stays");
  assert.deepEqual(await api.customList(), [{ file: "test-format-check.js", id: "custom:test-format-check", error: null }]);
  const { BY_ID, INDICATORS } = await import("../app/lib/indicators.js"), known = INDICATORS.length;
  assert.equal(BY_ID["custom:test-format-check"].name, "Fine");
  await api.removeCustom("test-format-check.js");
  assert.deepEqual([BY_ID["custom:test-format-check"], INDICATORS.length, await api.customList()], [undefined, known - 1, []]);
});

test("Pine Script is named as such, and the older module.exports is accepted", async () => {
  await assert.rejects(api.saveCustom("Paste", '//@version=5\nindicator("My RSI")\nplot(ta.rsi(close, 14))'), /This is Pine Script/);
  const { file } = await api.saveCustom("Paste", "module.exports = { name: 'CJS', calc: (bars, p, ta) => ({ value: ta.source(bars) }) };");
  await api.removeCustom(file);
});

test("screener and scan work", async () => {
  assert.ok((await api.screener("crypto")).length > 0);
  const [r] = await api.scan({ symbols: ["BTCUSDT"], tf: "1D", indicators: { rsi: { id: "rsi", params: { length: 14 } } }, rules: [{ left: "rsi", op: ">", right: 0 }] });
  assert.equal(r.pass, true);
});

test("an index is known as one, so the planner never offers shares of it", async () => {
  for (const id of ["NSE:NIFTY", "BSE:SENSEX", "NSE:CNXIT", "NSE:INDIAVIX", "YAHOO:^FTSE", "US:^DJI", "MOEX:IMOEX"]) assert.equal(await api.isIndex(id), true, id);
  for (const id of ["NSE:RELIANCE", "NSE:NIFTYBEES", "US:SPY", "US:AAPL", "BINANCE:BTCUSDT", "MOEX:SBER"]) assert.equal(await api.isIndex(id), false, id);
});

test("symbols that could reshape a web address are refused", async () => {
  for (const s of ["", "BINANCE:BTC&interval=1m", "US:../../admin", ":::", "A B?C", "x".repeat(80)]) await assert.rejects(api.candles(s, "1D"), undefined, s);
  await assert.rejects(api.candles("BTCUSDT", "banana"));
  await assert.rejects(api.testWebhook("notaurl"), /http/);
  for (const s of ["BTCUSDT", "EUR/USD", "^FTSE", "YAHOO:GC=F", "VOD.L", "BRK-B"]) assert.ok((await api.resolve(s)).id, s);
});

test("slash notation: pairs stay pairs, two symbols make a ratio", async () => {
  const id = async (s) => (await api.resolve(s)).id;
  assert.equal(await id("BTC/USDT"), "BINANCE:BTCUSDT");
  assert.equal(await id("EUR/USD"), "FX:EURUSD");
  assert.equal(await id("BTCUSDT/ETHUSDT"), "SPREAD:BINANCE:BTCUSDT / BINANCE:ETHUSDT");
  const { candles } = await api.candles("BTCUSDT/ETHUSDT", "1D", 20);
  assert.equal(candles.length, 20);
  assert.ok(Math.abs(candles.at(-1).close - 1) < 1e-9, "the example prices are the same for both sides");
});
