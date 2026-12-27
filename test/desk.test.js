// The Indian-market desk: file readers, stock metrics, options, risk, charges and the scanner's sentence box.
import { test } from "node:test";
import assert from "node:assert/strict";
import zlib from "node:zlib";
import { offline } from "./setup.js";
import { price, greeks, impliedVol, maxPain, analyse, strategy, payoff, build, TEMPLATES } from "../app/lib/options-math.js";
import { align, basket, tail, matrix, parseHoldings } from "../app/lib/risk.js";
import { charges, breakeven, net, size } from "../app/lib/charges.js";
import { parseQuery, PRESETS } from "../app/lib/scan-query.js";
import { adjustSplits, metrics, rsi, buildup, rotation, quadrant, beta } from "../app/lib/stock-metrics.js";
import { short, inr, tidyName, modernSymbol, modernState, session } from "../app/lib/india.js";
offline();
const near = (a, b, e = 1e-3) => assert.ok(Math.abs(a - b) <= e, `${a} is not within ${e} of ${b}`);

test("option prices match the textbook example and put-call parity", () => {
  near(price("CE", 42, 40, 0.5, 0.2, 0.1), 4.76, 0.01); // Hull, Options, Futures and Other Derivatives
  near(price("PE", 42, 40, 0.5, 0.2, 0.1), 0.81, 0.01);
  const [s, k, t, v, r] = [25280, 25300, 5 / 365, 0.12, 0.065];
  near(price("CE", s, k, t, v, r) - price("PE", s, k, t, v, r), s - k * Math.exp(-r * t), 1e-6);
});
test("implied volatility finds the volatility a price came from, and says so when none fits", () => {
  for (const v of [0.08, 0.15, 0.6]) near(impliedVol("PE", price("PE", 100, 95, 0.1, v), 100, 95, 0.1), v, 1e-4);
  assert.equal(impliedVol("CE", 1, 100, 90, 0.1), null, "below what the option is worth right now");
  const g = greeks("CE", 100, 100, 0.25, 0.2), h = 0.01;
  near(g.delta, (price("CE", 100 + h, 100, 0.25, 0.2) - price("CE", 100 - h, 100, 0.25, 0.2)) / (2 * h), 1e-4);
  near(g.vega, price("CE", 100, 100, 0.25, 0.21) - price("CE", 100, 100, 0.25, 0.2), 1e-2);
  near(g.theta, price("CE", 100, 100, 0.25 - 1 / 365, 0.2) - price("CE", 100, 100, 0.25, 0.2), 1e-3);
});
const chain = [90, 95, 100, 105, 110].map((k) => [k, price("CE", 100, k, 0.1, 0.2), 0, k === 105 ? 500 : 100, 0, 10, price("PE", 100, k, 0.1, 0.2), 0, k === 95 ? 400 : 50, 0, 10]);
test("chain summary: volatility, ratio, walls and max pain", () => {
  const a = analyse(chain, 100, 0.1);
  near(a.atmIv, 0.2, 0.002); assert.equal(a.atm, 100); assert.equal(a.resistance, 105); assert.equal(a.support, 95);
  near(a.pcrOi, 600 / 900, 1e-9);
  assert.equal(maxPain([[100, 0, 0, 10, 0, 0, 0, 0, 0, 0, 0], [110, 0, 0, 0, 0, 0, 0, 0, 10, 0, 0]]), 100, "everything between expires worthless; the first such strike");
});
test("strategies: a spread has fixed ends, a bought call has no ceiling, a sold call no floor", () => {
  const leg = (side, type, k, p) => ({ side, type, k, price: p, qty: 50, iv: 0.2 });
  const s = strategy([leg(1, "CE", 100, 5), leg(-1, "CE", 110, 2)], 100, 0.1, 0.2);
  assert.equal(s.max, 350); assert.equal(s.min, -150); assert.deepEqual(s.breakevens, [103]);
  assert.equal(strategy([leg(1, "CE", 100, 5)], 100, 0.1, 0.2).max, Infinity);
  assert.equal(strategy([leg(-1, "CE", 100, 5)], 100, 0.1, 0.2).min, -Infinity);
  assert.equal(payoff([{ side: 1, type: "FUT", price: 100, qty: 10 }], 90), -100);
  const st = strategy([leg(1, "CE", 100, 3), leg(1, "PE", 100, 3)], 100, 0.1, 0.2);
  assert.deepEqual(st.breakevens, [94, 106]); assert.ok(st.chance > 0.2 && st.chance < 0.5); near(st.greeks.delta, 50 * (2 * greeks("CE", 100, 100, 0.1, 0.2).delta - 1), 1e-6);
  const a = analyse(chain, 100, 0.1);
  for (const t of TEMPLATES) assert.equal(build(t, a, 100, 50).length, t.legs.length, t.name);
});

test("portfolio risk: weights, value at risk, and risk shares that add to one", () => {
  const day = 86400, mk = (f) => Array.from({ length: 120 }, (_, i) => ({ time: i * day, close: f(i) }));
  const { days, moves } = align({ a: mk((i) => 100 + Math.sin(i) * 5), b: mk((i) => 50 + Math.cos(i * 1.7) * 2), n: mk((i) => 1000 + Math.sin(i) * 40) });
  assert.equal(days.length, 119);
  const r = basket({ a: 60000, b: 40000 }, moves, moves.n);
  assert.equal(r.total, 100000); near(Object.values(r.parts).reduce((x, p) => x + p.risk, 0), 1, 1e-9);
  assert.ok(r.es95 >= r.var95 && r.var99 >= r.var95 && r.drawdown < 0 && r.spread >= 1);
  assert.deepEqual(tail([-10, -5, 1, 2, 3, 4, 5, 6, 7, 8], 0.2), { at: 5, mean: 7.5 });
  const m = matrix(["a", "n"], moves); assert.equal(m[0][0], 1); assert.ok(m[0][1] > 0.9);
});
test("a missing day carries the last price instead of inventing a move", () => {
  const { moves } = align({ a: [{ time: 1, close: 10 }, { time: 2, close: 11 }, { time: 3, close: 12 }], b: [{ time: 1, close: 5 }, { time: 3, close: 6 }] });
  assert.equal(moves.b[0], 0); near(moves.b[1], 0.2, 1e-9);
});
test("holdings files from different brokers", () => {
  assert.deepEqual(parseHoldings('Instrument,Qty.,Avg. cost,LTP\nRELIANCE,10,"1,200.50",1228\nINFY-EQ,5,1500,1600')[0], { symbol: "RELIANCE", isin: null, qty: 10, price: 1200.5 });
  const z = parseHoldings("Client,AB12\n\nSymbol\tISIN\tQuantity Available\tAverage Price\nTCS\tINE467B01029\t3\t3000\nTotal\t\t3\t");
  assert.deepEqual(z, [{ symbol: "TCS", isin: "INE467B01029", qty: 3, price: 3000 }]);
  assert.throws(() => parseHoldings("hello,world"), /columns/);
});

test("charges: delivery tax on both sides, options on the premium sold", () => {
  const d = charges("delivery", 100, 110, 100);
  near(d.stt, 21); assert.equal(d.broker, 0); near(d.stamp, 1.5); near(d.exchange, 21000 * 0.0000307, 1e-6); near(d.gst, (d.exchange + d.sebi) * 0.18, 1e-9);
  const o = charges("options", 100, 120, 65); assert.equal(o.broker, 40); near(o.stt, 7800 * 0.0015, 1e-9);
  assert.equal(charges("intraday", 5000, 5000, 1000).broker, 40, "capped at ₹20 an order");
  for (const [p, side] of [["delivery", 1], ["intraday", -1], ["futures", 1]]) near(net(p, side, 500, breakeven(p, side, 500, 200), 200), 0, 0.01);
});
test("position size never risks more than you said, costs included", () => {
  const s = size({ capital: 500000, riskPct: 1, entry: 1228, stop: 1190, product: "intraday" });
  assert.ok(s.qty > 100 && s.loss <= 5000 && -net("intraday", 1, 1228, 1190, s.qty + 2) > 5000);
  assert.equal(size({ capital: 100000, riskPct: 5, entry: 1000, stop: 999, product: "delivery" }).limitedBy, "capital");
  assert.equal(size({ capital: 200000, riskPct: 1, entry: 25300, stop: 25200, lot: 65, product: "futures" }).qty, 0, "one lot would risk more");
});

test("the scanner's sentence box", () => {
  const r = { rsi: 25, vr: 2.5, cap: 6e10, sec: "Financial Services", n: "Some Bank", sig: ["breakout", "volume"], chg: -1 };
  for (const q of ["rsi < 30 and volume > 2x", "cap > 5000cr", "sector is financial", "signal is breakout", "rsi > 80 or change < 0", "not rsi > 30", "(rsi < 10 or volume >= 2.5) change = -1", "name is bank and rsi < 30"]) assert.equal(parseQuery(q)(r), true, q);
  for (const q of ["rsi > 30", "beta > 1", "signal is squeeze", "cap > 1 lakh and cap > 7000 cr"]) assert.equal(parseQuery(q)(r), false, q);
  for (const q of ["rsi <", "hello > 3", "rsi < 30 )", "constructor > 1", "rsi; alert(1)", "sector > 3"]) assert.throws(() => parseQuery(q), undefined, q);
  for (const p of PRESETS) assert.equal(typeof parseQuery(p.q), "function", p.id);
});

test("splits are found and history joined up", () => {
  const h = { o: [100, 102, 21, 22], h: [103, 104, 22, 23], l: [99, 101, 20, 21], c: [102, 103, 21.5, 22.5], v: [10, 10, 50, 50], d: [5, 5, 20, 20] };
  const e = adjustSplits(h);
  assert.equal(e.length, 1); near(e[0].factor, 0.2, 1e-9); near(h.c[1], 20.6, 1e-9); near(h.v[0], 50, 1e-9);
});
test("stock metrics and tags", () => {
  const n = 60, up = Array.from({ length: n }, (_, i) => 100 + i), h = { o: up.map((x) => x - 0.5), h: up.map((x) => x + 1), l: up.map((x) => x - 1), c: [...up.slice(0, -1), 170], v: [...Array(n - 1).fill(100), 400], d: [...Array(n - 1).fill(30), 240] };
  h.h[n - 1] = 171;
  const m = metrics(h);
  assert.equal(m.vr, 4); assert.equal(m.dp, 60); assert.ok(m.sig.includes("breakout") && m.sig.includes("volume") && m.sig.includes("delivery") && m.sig.includes("overbought"));
  assert.equal(rsi(up), 100); near(m.r5, (170 / 154 - 1) * 100, 1e-9);
  assert.equal(buildup(1, 5), "Long build-up"); assert.equal(buildup(-1, 5), "Short build-up"); assert.equal(buildup(1, -5), "Short covering"); assert.equal(buildup(-1, 0.2), null);
  const x = Array.from({ length: 50 }, (_, i) => Math.sin(i) / 50); near(beta(x.map((v) => v * 1.5), x), 1.5, 1e-9);
  const pts = rotation(Array.from({ length: 120 }, (_, i) => 100 * 1.00005 ** (i * i)), Array(120).fill(100)); assert.equal(pts.length, 5); assert.equal(quadrant(pts.at(-1)), "Leading");
});

test("Indian money, names and hours", () => {
  assert.equal(short(1.66e13), "16.6 L Cr"); assert.equal(short(8.2e10), "8,200 Cr"); assert.equal(short(4520000), "45.2 L"); assert.equal(inr(-123456.5), "−₹1,23,456.50");
  assert.equal(tidyName("ABB INDIA LIMITED"), "ABB India Ltd"); assert.equal(tidyName("Already Fine Ltd"), "Already Fine Ltd");
  const at = (s) => Date.parse(`${s}+05:30`);
  assert.equal(session(at("2026-12-28T10:00:00")).state, "open"); assert.equal(session(at("2026-12-28T15:35:00")).state, "auction"); assert.equal(session(at("2026-12-28T09:05:00")).state, "pre");
  assert.equal(session(at("2026-12-26T10:00:00")).state, "closed"); assert.equal(session(at("2026-12-28T10:00:00"), ["2026-12-28"]).label, "Closed for a holiday");
});
test("saved symbols move to the exchange's own names and nothing is lost", () => {
  assert.equal(modernSymbol("YAHOO:M&M.NS"), "NSE:M&M"); assert.equal(modernSymbol("YAHOO:ABH-SM.NS"), "NSE:ABH"); assert.equal(modernSymbol("YAHOO:TCS.BO"), "BSE:TCS"); assert.equal(modernSymbol("YAHOO:^NSEI"), "NSE:NIFTY"); assert.equal(modernSymbol("YAHOO:^FTSE"), "YAHOO:^FTSE"); assert.equal(modernSymbol("US:AAPL"), "US:AAPL");
  const old = { watchlists: { Main: ["US:SPY", "YAHOO:TCS.NS", "NSE:TCS"] }, panes: [{ symbol: "YAHOO:TCS.NS", tf: "1D", compare: ["YAHOO:^NSEI"] }], drawings: { "YAHOO:TCS.NS": [{ id: 1 }], "NSE:TCS": [{ id: 2 }], "US:SPY": [{ id: 3 }] } };
  const p = modernState(old);
  assert.deepEqual(p.watchlists.Main, ["US:SPY", "NSE:TCS"]); assert.equal(p.panes[0].symbol, "NSE:TCS"); assert.deepEqual(p.panes[0].compare, ["NSE:NIFTY"]);
  assert.deepEqual(p.drawings["NSE:TCS"].map((d) => d.id).sort(), [1, 2]); assert.equal(p.drawings["US:SPY"].length, 1);
  assert.deepEqual(modernState({ ...old, ...p }), {}, "a second run changes nothing");
});

test("exchange files: daily prices, indices, options, positions and zip", async () => {
  const A = await import("../app/engine/india/archive.js"), M = await import("../app/engine/india/market.js"), { unzip } = await import("../app/engine/india/zip.js");
  const nse = A.parseNseDay("SYMBOL, SERIES, DATE1, PREV_CLOSE, OPEN_PRICE, HIGH_PRICE, LOW_PRICE, LAST_PRICE, CLOSE_PRICE, AVG_PRICE, TTL_TRD_QNTY, TURNOVER_LACS, NO_OF_TRADES, DELIV_QTY, DELIV_PER\nTCS, EQ, 24-Dec-2026, 2500, 2506, 2509.6, 2456.9, 2475, 2474.9, 2477.5, 2006973, 49722.78, 75087, 896515, 44.67\nGSEC, GS, 24-Dec-2026, 1,1,1,1,1,1,1,1,1,1,-,-");
  assert.equal(nse.day, "2026-12-24"); assert.equal(nse.rows.length, 1); assert.equal(nse.rows[0][6], 2474.9); assert.equal(nse.rows[0][11], 896515); assert.equal(nse.rows[0][9], 4972278000);
  const head = "TradDt,BizDt,Sgmt,Src,FinInstrmTp,FinInstrmId,ISIN,TckrSymb,SctySrs,XpryDt,FininstrmActlXpryDt,StrkPric,OptnTp,FinInstrmNm,OpnPric,HghPric,LwPric,ClsPric,LastPric,PrvsClsgPric,UndrlygPric,SttlmPric,OpnIntrst,ChngInOpnIntrst,TtlTradgVol,TtlTrfVal,TtlNbOfTxsExctd,SsnId,NewBrdLotQty";
  const row = (type, x, k, o, c, oi, d) => `2026-12-24,2026-12-24,FO,NSE,${type},1,,ABC,,${x},${x},${k},${o},N,1,1,1,${c},${c},9,400,${c},${oi},${d},5,1,1,F1,1550`;
  const { u } = M.parseDerivatives([head, row("STF", "2027-01-26", "", "", 403, 1100, 100), row("STO", "2026-12-29", 400, "CE", 8, 300, 10), row("STO", "2026-12-29", 400, "PE", 6, 600, -5)].join("\n"));
  assert.equal(u.ABC.spot, 400); assert.equal(u.ABC.lot, 1550); assert.deepEqual(u.ABC.ch["2026-12-29"], [[400, 8, 9, 300, 10, 5, 6, 9, 600, -5, 5]]);
  const s = M.summarise(u).ABC; near(s.oic, 10, 1e-9); assert.equal(s.pcr, 2);
  const p = M.parseParticipants('""Participant wise"",,\nClient Type,Future Index Long,Future Index Short,Future Stock Long,Future Stock Short       \nFII,49073,160330,1,2\nTOTAL,1,1,1,1');
  assert.equal(p.FII.fl, 49073); assert.equal(p.FII.ss, 2); assert.equal(p.TOTAL, undefined);
  const name = Buffer.from("a.csv"), body = Buffer.from("x,y\n1,2\n"), z = zlib.deflateRawSync(body), local = Buffer.alloc(30), cen = Buffer.alloc(46), end = Buffer.alloc(22);
  local.writeUInt32LE(0x04034b50, 0); local.writeUInt16LE(5, 26); cen.writeUInt32LE(0x02014b50, 0); cen.writeUInt16LE(8, 10); cen.writeUInt32LE(z.length, 20); cen.writeUInt16LE(5, 28); end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(1, 10); end.writeUInt32LE(30 + 5 + z.length, 16);
  assert.equal(unzip(Buffer.concat([local, name, z, cen, name, end])).get("a.csv").toString("utf8"), body.toString());
  assert.throws(() => unzip(Buffer.from("not a zip file at all, really")), /zip/);
});
test("company actions and filings are read from NSE's daily report", async () => {
  const M = await import("../app/engine/india/market.js");
  const r = M.parseReport(new Map([["bc24122026.csv", Buffer.from("SERIES,SYMBOL,SECURITY,RECORD_DT,BC_STRT_DT,BC_END_DT,EX_DT,ND_STRT_DT,ND_END_DT,PURPOSE\nEQ,IOC,INDIAN OIL CORP LTD,2026-12-30,,,2026-12-30,,,INT DIV - RS 3 PER SH\nEQ,IOC,INDIAN OIL CORP LTD,2026-12-30,,,2026-12-30,,,INT DIV - RS 3 PER SH\nN0,BOND,X,,,,2026-12-30,,,INTEREST")],
    ["an24122026.txt", Buffer.from("COMPANY NAME    SYMBOL    : ANNOUNCEMENTS\nInfosys Limited INFY : Updates INFY : Infosys Limited has informed the Exchange regarding a new order.\nX Limited XX : Trading Window XX : closure")], ["bm24122026.txt", Buffer.from("H\nTata Consultancy Services Limited TCS : 12-JAN-2027 : Financial Results/Dividend To consider and approve")]]));
  assert.deepEqual(r.actions, [{ t: "IOC", name: "Indian Oil Corp Ltd", ex: "2026-12-30", what: "Interim dividend ₹3 per share" }]);
  assert.deepEqual(r.news, [{ t: "INFY", name: "Infosys Limited", head: "Updates", text: "a new order" }]);
  assert.deepEqual(r.meetings, [{ t: "TCS", name: "Tata Consultancy Services Limited", day: "2027-01-12", what: "Financial Results, Dividend" }]);
});

test("live messages: Yahoo's stream and the Upstox feed", async () => {
  const Y = await import("../app/engine/yahoo-live.js"), U = await import("../app/engine/india/upstox.js");
  const v = (n) => { const o = []; n = BigInt(n); while (n > 127n) { o.push(Number(n & 127n) | 128); n >>= 7n; } o.push(Number(n)); return Buffer.from(o); };
  const len = (f, b) => Buffer.concat([v(f * 8 + 2), v(b.length), b]), str = (f, s) => len(f, Buffer.from(s)), int = (f, n) => Buffer.concat([v(f * 8), v(n)]);
  const f32 = (f, x) => { const b = Buffer.alloc(4); b.writeFloatLE(x); return Buffer.concat([v(f * 8 + 5), b]); }, f64 = (f, x) => { const b = Buffer.alloc(8); b.writeDoubleLE(x); return Buffer.concat([v(f * 8 + 1), b]); };
  const m = Y.decodePrice(Buffer.concat([str(1, "RELIANCE.NS"), f32(2, 1228.8), int(3, 2n * 1798200000000n), int(7, 1), f32(8, -0.5), int(9, 2n * 8846107n)]).toString("base64"));
  assert.deepEqual(m, { symbol: "RELIANCE.NS", price: 1228.8, time: 1798200000000, hours: 1, changePct: -0.5, volume: 8846107 });
  const level = Buffer.concat([int(1, 100), f64(2, 99.5), int(3, 80), f64(4, 100.5)]), ltpc = Buffer.concat([f64(1, 100), int(2, 1798200000000), f64(4, 80)]);
  const day = Buffer.concat([str(1, "1d"), f64(2, 90), f64(3, 101), f64(4, 89)]);
  const full = Buffer.concat([len(1, ltpc), len(2, len(1, level)), len(4, len(1, day)), int(6, 555)]);
  const [q] = U.decodeFeed(Buffer.concat([int(1, 1), len(2, Buffer.concat([str(1, "NSE_EQ|X"), len(2, len(2, len(1, full)))]))]));
  assert.deepEqual(q, { key: "NSE_EQ|X", price: 100, time: 1798200000000, prev: 80, depth: { b: [[99.5, 100]], a: [[100.5, 80]] }, open: 90, high: 101, low: 89, volume: 555, changePct: 25 });
  assert.throws(() => Y.decodePrice(Buffer.from([10, 200, 1]).toString("base64")));
  assert.deepEqual(U.toBars([["2026-12-24T00:00:00+05:30", 1, 2, 0.5, 1.5, 9, 0], ["2026-12-23T00:00:00+05:30", 1, 2, 0.5, 1.4, 8, 0]], "1D").map((b) => b.time), [Date.UTC(2026, 11, 23) / 1000, Date.UTC(2026, 11, 24) / 1000]);
});
test("company accounts and headlines", async () => {
  const C = await import("../app/engine/company.js");
  const y = { NetIncome: { "2025-03-31": 400e7, "2026-03-31": 500e7 }, OperatingRevenue: { "2026-03-31": 2500e7 }, StockholdersEquity: { "2026-03-31": 1000e7 }, TotalDebt: { "2026-03-31": 100e7 }, OrdinarySharesNumber: { "2026-03-31": 10e7 } };
  const a = C.describe(y, y, { price: 1000, indian: true }), s = Object.fromEntries(a.stats.map((x) => [x.label, x.value]));
  assert.equal(s["Price ÷ yearly profit (P/E)"], "20.0"); assert.equal(s["Return on equity"], "50.0%"); assert.equal(s["Profit growth, yearly"], "25.0%"); assert.equal(s["Market value"], "₹10,000 Cr");
  assert.throws(() => C.describe({}, {}, {}), /accounts/);
  const [n] = C.parseRss('<rss><item><title><![CDATA[Infosys &amp; co win <b>deal</b> - Mint]]></title><link>https://x.in/a</link><pubDate>Sat, 26 Dec 2026 09:00:00 GMT</pubDate><source url="u">Mint</source></item><item><title>bad</title><link>javascript:alert(1)</link></item></rss>', "News");
  assert.equal(n.title, "Infosys & co win deal"); assert.equal(n.source, "Mint");
});

test("buying options never plans more lots than the money can pay for", () => {
  const p = size({ capital: 10000, riskPct: 50, entry: 100, stop: 99, lot: 50, product: "options", side: 1 });
  assert.equal(p.qty, 100);
  assert.equal(p.limitedBy, "capital");
});
