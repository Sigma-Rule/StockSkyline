// Opens the real app (a test build) with an empty folder and checks it from the inside, on whichever
// system this runs on. Build and run it with: npm run test:window
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawn } from "node:child_process";
import { fileURLToPath, pathToFileURL } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const calc = String(async (base, sets) => {
  const m = {}, out = {}, put = (k, f) => { try { out[k] = f(); } catch (e) { out[k] = `ERR ${e.message}`; } };
  for (const n of ["indicators", "backtest", "quant", "series", "seasonals", "options-math", "charges", "stock-metrics", "india"]) m[n] = await import(`${base}${n}.js`);
  for (const [name, bars] of Object.entries(sets)) {
    for (const d of m.indicators.INDICATORS) if (!d.id.startsWith("custom:")) put(`${name} ${d.id}`, () => m.indicators.compute(d.id, bars, m.indicators.defaults(d.id)));
    for (const [n, s] of Object.entries(m.backtest.EXAMPLE_STRATEGIES)) put(`${name} test ${n}`, () => m.backtest.backtest(bars, s));
    put(`${name} quant`, () => m.quant.quantChecks(bars, Object.values(m.backtest.EXAMPLE_STRATEGIES)[0], { mcRuns: 500 }));
    put(`${name} seasons`, () => m.seasonals.seasonals(bars));
    for (const f of ["heikinAshi", "renko", "lineBreak", "rangeBars", "kagi", "pointFigure"]) put(`${name} ${f}`, () => m.series[f](bars));
    put(`${name} metrics`, () => m["stock-metrics"].metrics({ o: bars.map((b) => b.open), h: bars.map((b) => b.high), l: bars.map((b) => b.low), c: bars.map((b) => b.close), v: bars.map((b) => b.volume) }));
  }
  const O = m["options-math"], C = m.charges, N = m.india;
  for (const k of [22000, 24000, 25000, 25300, 26000, 28000]) for (const t of [0.005, 0.05, 0.3]) for (const side of ["CE", "PE"])
    put(`option ${side}${k} ${t}`, () => { const p = O.price(side, 25280.4, k, t, 0.14); return [p, O.greeks(side, 25280.4, k, t, 0.14), O.impliedVol(side, p, 25280.4, k, t)]; });
  for (const p of Object.keys(C.PRODUCTS)) put(`charge ${p}`, () => [C.charges(p, 1228.8, 1290, 40), C.breakeven(p, 1, 1228.8, 40)]);
  put("money", () => [123456789.5, -0.01, 1e7, 99999.999, 0].flatMap((v) => [N.inr(v), N.short(v), N.rupees(v)]));
  put("clock", () => [1798351767000, 1798429500000, 1798452000000].map((t) => [N.istParts(t), N.session(t, [])]));
  return out;
});
// Made-up prices, the same every time.
function bars(count, step, seed) {
  let price = 1000;
  const next = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648;
  return Array.from({ length: count }, (_, i) => {
    const open = price, close = +(open * (1 + (next() - 0.495) * 0.03)).toFixed(2);
    price = close;
    return { time: 1500000000 + i * step, open, high: +(Math.max(open, close) * (1 + next() * 0.01)).toFixed(2), low: +(Math.min(open, close) * (1 - next() * 0.01)).toFixed(2), close, volume: Math.floor(next() * 1e6) };
  });
}
function gaps(a, b, at = "", out = { numbers: 0, worst: 0, bad: [] }) {
  if (typeof a === "number" && typeof b === "number") {
    out.numbers++;
    const g = a === b ? 0 : Math.abs(a - b) / Math.max(1e-9, Math.abs(a), Math.abs(b));
    out.worst = Math.max(out.worst, g);
    if (g > 1e-9) out.bad.push(`${at}: ${a} and ${b}`);
  } else if (a && b && typeof a === "object" && typeof b === "object") for (const k of new Set([...Object.keys(a), ...Object.keys(b)])) gaps(a[k], b[k], `${at}.${k}`, out);
  else if (a !== b && !(a == null && b == null)) out.bad.push(`${at}: ${JSON.stringify(a)?.slice(0, 60)} and ${JSON.stringify(b)?.slice(0, 60)}`);
  return out;
}

test("the real window", { timeout: 200000 }, async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "stockskyline-test-")), home = path.join(dir, "home"), out = path.join(dir, "out");
  fs.mkdirSync(home); fs.mkdirSync(out);
  const read = (f) => JSON.parse(fs.readFileSync(path.join(out, f), "utf8"));
  const sets = { daily: bars(1500, 86400, 7), minutes: bars(700, 300, 42) };
  fs.writeFileSync(path.join(dir, "script.js"), fs.readFileSync(path.join(here, "in-window.js"), "utf8").replace("__CALC__", () => calc).replace("__SETS__", () => JSON.stringify(sets)));
  const exe = process.env.SKYLINE_TEST_APP || path.join(here, "../src-tauri/target/debug", process.platform === "win32" ? "stockskyline.exe" : "stockskyline");
  const child = spawn(exe, { env: { ...process.env, SKYLINE_TEST_HOME: home, SKYLINE_TEST_OUT: out, SKYLINE_TEST_SCRIPT: path.join(dir, "script.js") }, stdio: ["ignore", "inherit", "inherit"] });
  const closed = new Promise((r) => child.once("exit", (code) => r(code)));
  try {
    const code = await Promise.race([closed, new Promise((r) => setTimeout(() => r("still open"), 150000).unref())]);
    const log = read("log.json");
    console.log(JSON.stringify(log, null, 1));
    assert.equal(log.done, true, "every step ran");
    assert.equal(code, 0, "it closed by itself");
    assert.deepEqual(log.welcome, ["StockSkyline", "Welcome to StockSkyline", true, true, "StockSkyline", true, true, false]);
    assert.deepEqual(log.menu, ["markets", "chart", true, true, true, true, "light", "dark"]);
    assert.deepEqual(log.list, [1, 2, 2, 1], "Cancel must never add or delete a list");
    assert.deepEqual(log.drawings, [1, 0]);
    assert.equal(log.tabs.some((t) => /paper|trading/i.test(t)), false, "the app has no paper trading");
    assert.deepEqual(log["own indicator"], [["alert-signals.js", "ema-ribbon-squeeze.js", "trend-signals.js", "zz-test.js"], "custom:zz-test", true, 3, false]);
    assert.equal(log.pages.length, 6);
    assert.match(log.planner, /is an index, so it has no shares to buy/);
    assert.deepEqual([...new Set(log.refused)], ["refused"]);
    if (!process.env.CI) assert.deepEqual(log["full screen"], [true, false]); // rented test computers may have no real screen
    assert.ok(log.minimised.counted >= log.minimised.seconds - 2, `counted ${log.minimised.counted} of ${log.minimised.seconds} seconds while minimised`);
    assert.deepEqual(log.errors, []);
    const state = JSON.parse(fs.readFileSync(path.join(home, "data/state.json"), "utf8"));
    assert.deepEqual(state.watchlists["Saved on the way out"], ["NSE:TCS"], "the last change before closing is on the disk");
    const here2 = await eval(`(${calc})`)(`${pathToFileURL(path.join(here, "../app/lib")).href}/`, sets);
    const g = gaps(JSON.parse(JSON.stringify(here2)), read("maths.json"));
    console.log(`${g.numbers} numbers compared, biggest gap ${g.worst}`);
    assert.deepEqual(g.bad.slice(0, 10), []);
    assert.ok(g.numbers > 100000);
  } finally {
    child.kill();
    if (!process.env.SKYLINE_KEEP) fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 });
  }
});
