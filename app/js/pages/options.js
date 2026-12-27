// Options: the chain, where the open bets sit, what volatility says, and a strategy builder.
import { api } from "../api.js";
import { analyse, yearsTo, strategy, payoff, valueAt, build, TEMPLATES } from "../../lib/options-math.js";
import { lines, columns, legend } from "../viz.js";
import { day } from "../details.js";
import * as live from "../live.js";
import { $, longDay, seg, opts, every, waiting, inr, short, rupees, pct, tone, esc } from "./kit.js";

const QUICK = [["NIFTY", "Nifty"], ["BANKNIFTY", "Bank Nifty"], ["FINNIFTY", "Fin Nifty"], ["MIDCPNIFTY", "Midcap Select"], ["SENSEX", "Sensex"]];
const f2 = (v) => (Number.isFinite(v) ? v.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 }) : "–"), f0 = (v) => (Number.isFinite(v) ? Math.round(v).toLocaleString("en-IN") : "–");
const strike = (k) => (k == null ? "–" : k.toLocaleString("en-IN", { maximumFractionDigits: 2 })), iv = (v) => (v ? `${(v * 100).toFixed(1)}%` : "–");
const legName = (l) => (l.type === "FUT" ? "Future" : `${strike(l.k)} ${l.type === "CE" ? "call" : "put"}`);

export function options(el, app, arg) {
  const saved = (app.state.options ||= {});
  let t = arg?.t || saved.t || "NIFTY", x = null, tab = "chain", names = [], o = null, a = null, years = 0, all = false, view = "oi", legs = [], shape = null, dead = false, turn = 0, picking = 0;
  el.innerHTML = waiting("Getting option prices ready…");

  // False when something newer was asked for while this was on its way.
  const load = async () => {
    const mine = ++turn, r = await api.options(t, x);
    if (mine !== turn || dead) return false;
    o = r; x = r.x;
    // Closing prices are judged at the moment of the close, not at whatever time it is now.
    const when = o.source === "live" ? Date.now() : Math.min(Date.now(), Date.parse(`${o.day}T15:30:00+05:30`));
    years = Math.max(yearsTo(x, when), 1 / (365 * 24));
    a = analyse(o.rows, o.spot, years);
    return true;
  };
  const pick = async (next, exp = null) => {
    const was = [t, x]; t = next; x = exp; picking++;
    try { if (await load()) { legs = []; shape = null; all = false; saved.t = t; app.persist(); draw(); } } catch (e) { if (t === next && x === exp) [t, x] = was; app.toast(e.message, "err"); } finally { picking--; }
  };

  function draw() {
    el.innerHTML = `<div class="pg"><div class="pg-head"><div><h1>${esc(o.name)} options</h1><p>${o.source === "live" ? "Live from your Upstox account" : `Prices at the close, ${longDay(o.day)}. <button class="linkish" id="opLive">Get live option prices</button>`}</p></div><div class="spacer"></div>
      <div class="chips">${QUICK.filter(([k]) => names.some((n) => n.t === k)).map(([k, n]) => `<button class="chip ${k === t ? "on" : ""}" data-t="${k}">${n}</button>`).join("")}</div><input class="in" id="opT" list="opNames" placeholder="Any share with options" aria-label="Choose a share" style="width:190px"><datalist id="opNames">${names.map((n) => `<option value="${esc(n.t)}">${esc(n.n)}</option>`).join("")}</datalist></div>
      <div class="chips" style="margin-bottom:14px">${o.expiries.slice(0, 12).map((e) => `<button class="chip ${e === x ? "on" : ""}" data-x="${e}">${day(e)}${e.slice(0, 4) !== o.day.slice(0, 4) ? ` ${e.slice(0, 4)}` : ""}</button>`).join("")}</div>
      <div class="cols c4" id="opTiles"></div><div class="row-flex" style="margin-bottom:12px">${seg("tab", [["chain", "Option chain"], ["charts", "Charts"], ["build", `Strategy builder${legs.length ? ` (${legs.length})` : ""}`]], tab)}</div><div id="opBody"></div></div>`;
    tiles();
    ({ chain, charts, build: builder })[tab]();
    const inp = $("#opT", el);
    inp.onchange = () => { const v = inp.value.trim().toUpperCase(), n = names.find((q) => q.t === v) || names.find((q) => q.n.toUpperCase().includes(v)); if (n) pick(n.t); else app.toast(`${v} has no options.`); };
    const lv = $("#opLive", el); if (lv) lv.onclick = () => app.desk.connect();
  }
  const tiles = () => {
    const tile = (k, v, d, tip) => `<div class="tile" data-tip="${esc(tip)}" tabindex="0"><div class="k">${k}</div><div class="v">${v}</div><div class="d muted">${d}</div></div>`;
    const lean = a.pcrOi == null ? "" : a.pcrOi > 1.2 ? "more puts than calls" : a.pcrOi < 0.8 ? "more calls than puts" : "calls and puts roughly level";
    $("#opTiles", el).innerHTML = [
      tile("Price", f2(o.spot), `Lot size ${o.lot ? f0(o.lot) : "–"}${o.fut?.[0] ? `, future ${f2(o.fut[0][1])}` : ""}`, "The index or share the options are on. One contract covers one lot."),
      tile("Expected move", a.move ? `±${f0(a.move)}` : "–", a.move ? `${f0(o.spot - a.move)} to ${f0(o.spot + a.move)} by ${day(x)}` : "", "How far option prices say it could move by expiry. About two times in three it stays inside."),
      tile("Put/call ratio", a.pcrOi?.toFixed(2) ?? "–", `${lean ? `${lean[0].toUpperCase()}${lean.slice(1)}. ` : ""}Most: calls at ${strike(a.resistance)}, puts at ${strike(a.support)}`, "Open put contracts divided by open call contracts. The strikes with the most open contracts often act as a ceiling and a floor."),
      tile("Volatility", iv(a.atmIv), `a year, near the price. Max pain ${strike(a.maxPain)}`, "Yearly volatility built into the options nearest the price. Max pain is the expiry price at which option buyers as a group receive the least."),
    ].join("");
  };

  el.onclick = (e) => {
    const s = e.target.closest("[data-seg] button"), T = e.target.closest("[data-t]"), X = e.target.closest("[data-x]"), add = e.target.closest("[data-leg]");
    if (s) { const k = s.parentElement.dataset.seg; if (k === "tab") tab = s.dataset.v; else view = s.dataset.v; return draw(); }
    if (T) return pick(T.dataset.t);
    if (X) return pick(t, X.dataset.x);
    if (add) {
      const [type, k] = add.dataset.leg.split(":"), r = a.rows.find((q) => q.k === +k), side = type === "CE" ? r.c : r.p;
      legs.push({ side: 1, type, k: +k, price: side.p, qty: o.lot || 1, iv: side.iv || a.atmIv }); shape = null;
      app.toast(`Added: buy one lot of the ${legName(legs.at(-1))}. Open Strategy builder to see it.`);
      $('[data-seg="tab"] [data-v="build"]', el).textContent = `Strategy builder (${legs.length})`;
    }
  };

  // ---------- chain ----------
  function chain() {
    const at = a.rows.findIndex((r) => r.k === a.atm), n = 15, rows = all ? a.rows : a.rows.slice(Math.max(0, at - n), at + n + 1), max = Math.max(1, ...rows.flatMap((r) => [r.c.oi, r.p.oi]));
    const oi = (s, side) => `<td class="oi"><i style="left:0;width:${(s.oi / max) * 100}%;background:var(--${side === "c" ? "s1" : "s2"})"></i><span>${s.oi ? short(s.oi, 1) : "–"}</span></td>`;
    const doi = (s) => `<td class="${tone(s.doi)}">${s.doi ? `${s.doi > 0 ? "+" : "−"}${short(Math.abs(s.doi), 1)}` : "–"}</td>`, price = (s, type, k) => `<td class="px" data-leg="${type}:${k}" title="Add to the strategy builder">${s.p ? f2(s.p) : "–"} <span class="${tone(s.p - s.prev)}" style="font-size:11px">${s.prev && s.p ? pct((s.p / s.prev - 1) * 100, 0) : ""}</span></td>`;
    const itm = (html, on) => (on ? html.replace(/<td class="/g, '<td class="itm ') : html);
    const plain = (v) => `<td class="">${v}</td>`;
    $("#opBody", el).innerHTML = `<section class="box"><header><h2>Calls on the left, puts on the right</h2><div class="spacer"></div>${legend([["Open calls", "var(--s1)"], ["Open puts", "var(--s2)"]])}</header><div class="scroll-x"><table class="grid-t chain"><thead><tr><th>Open interest</th><th>Change</th><th>Volume</th><th>Volatility</th><th>Delta</th><th>Call price</th><th class="k">Strike</th><th>Put price</th><th>Delta</th><th>Volatility</th><th>Volume</th><th>Change</th><th>Open interest</th></tr></thead><tbody>${rows.map((r) => `<tr class="${r.k === a.atm ? "atm" : ""}">${itm(oi(r.c, "c") + doi(r.c) + plain(short(r.c.v, 1)) + plain(iv(r.c.iv)) + plain(r.c.delta?.toFixed(2) ?? "–") + price(r.c, "CE", r.k), r.k < o.spot)}<td class="k">${strike(r.k)}</td>${itm(price(r.p, "PE", r.k) + plain(r.p.delta?.toFixed(2) ?? "–") + plain(iv(r.p.iv)) + plain(short(r.p.v, 1)) + doi(r.p) + oi(r.p, "p"), r.k > o.spot)}</tr>`).join("")}</tbody></table></div><div class="row-flex" style="margin-top:10px"><button class="btn" id="opAll">${all ? "Show strikes near the price" : `Show all ${a.rows.length} strikes`}</button><span class="muted">The blue line marks the strike nearest the price. Tinted cells are already worth something at this price. Click a price to add it to a strategy.</span></div></section>`;
    $("#opAll", el).onclick = () => { all = !all; chain(); };
  }

  // ---------- charts ----------
  function charts() {
    const at = a.rows.findIndex((r) => r.k === a.atm), rows = a.rows.slice(Math.max(0, at - 14), at + 15), key = view === "oi" ? "oi" : "doi";
    $("#opBody", el).innerHTML = `<section class="box" style="margin-bottom:14px"><header><h2>${view === "oi" ? "Where the open bets sit" : "Bets opened and closed today"}</h2><div class="spacer"></div>${seg("view", [["oi", "Open"], ["doi", "Change today"]], view)}</header><p class="why">Big call columns above the price often act as a ceiling, and big put columns below it as a floor, because sellers defend them.</p><div id="opOi"></div>${legend([["Calls", "var(--s1)"], ["Puts", "var(--s2)"]])}</section>
      <div class="cols c2"><section class="box"><header><h2>Volatility at each strike</h2></header><p class="why">Higher on the left means traders pay extra for protection against a fall.</p><div id="opIv"></div></section><section class="box"><header><h2>Open bets by expiry</h2></header><p class="why">Where most of the money is waiting.</p><div id="opEx"></div>${legend([["Calls", "var(--s1)"], ["Puts", "var(--s2)"]])}</section></div>`;
    const mark = rows.findIndex((r) => r.k > o.spot);
    columns($("#opOi", el), { h: 280, labels: rows.map((r) => strike(r.k)), series: [{ name: "Calls", color: "var(--s1)", values: rows.map((r) => r.c[key]) }, { name: "Puts", color: "var(--s2)", values: rows.map((r) => r.p[key]) }], fmt: (v) => short(v, 1), mark: { i: mark, label: `Price ${f0(o.spot)}` } });
    const smile = a.rows.filter((r) => Math.abs(r.k / o.spot - 1) < Math.max(0.06, (a.move / o.spot) * 3 || 0)).map((r) => ({ k: r.k, v: r.k < a.forward ? r.p.iv : r.c.iv })).filter((r) => r.v);
    if (smile.length > 2) lines($("#opIv", el), { h: 220, x: smile.map((r) => r.k), xNum: true, xfmt: (v) => strike(v), series: [{ name: "Volatility", color: "var(--s1)", values: smile.map((r) => r.v * 100) }], fmt: (v) => `${v.toFixed(1)}%`, refs: [{ x: o.spot, label: "Price now" }] });
    else $("#opIv", el).innerHTML = '<div class="empty">Too few strikes traded to draw this.</div>';
    const ex = o.totals.slice(0, 8);
    columns($("#opEx", el), { h: 220, labels: ex.map((q) => day(q.x)), series: [{ name: "Calls", color: "var(--s1)", values: ex.map((q) => q.c) }, { name: "Puts", color: "var(--s2)", values: ex.map((q) => q.p) }], fmt: (v) => short(v, 1) });
  }

  // ---------- strategy builder ----------
  function builder() {
    if (!legs.length) { shape = "condor"; legs = build(TEMPLATES.find((q) => q.id === shape), a, o.spot, o.lot || 1); }
    $("#opBody", el).innerHTML = `<div class="chips" style="margin-bottom:12px">${TEMPLATES.map((q) => `<button class="chip ${q.id === shape ? "on" : ""}" data-shape="${q.id}" title="For a view of: ${esc(q.view.toLowerCase())}">${esc(q.name)} <span class="muted">${esc(q.view.toLowerCase())}</span></button>`).join("")}</div>
      <div class="cols c12"><section class="box"><header><h2>Your legs</h2><div class="spacer"></div><button class="btn small" id="opAdd">Add leg</button><button class="btn small" id="opFut">Add future</button></header><div id="opLegs"></div><dl class="kv" id="opStats" style="margin-top:14px"></dl><p class="note">Your broker also blocks a margin for sold options and futures. That amount isn't calculated here, and charges are left out.</p></section>
      <section class="box"><header><h2>Profit and loss by price</h2></header><div id="opPay"></div>${legend([[`At expiry, ${day(x)}`, "var(--s1)", 1], [o.source === "live" ? "Today" : `On ${day(o.day)}`, "var(--s4)", 1]])}<div class="scroll-x"><table class="grid-t" id="opTab" style="margin-top:12px"></table></div></section></div>`;
    $("#opBody", el).querySelectorAll("[data-shape]").forEach((b) => { b.onclick = () => { shape = b.dataset.shape; legs = build(TEMPLATES.find((q) => q.id === shape), a, o.spot, o.lot || 1); draw(); }; });
    $("#opAdd", el).onclick = () => { const r = a.rows.find((q) => q.k === a.atm); legs.push({ side: 1, type: "CE", k: r.k, price: r.c.p, qty: o.lot || 1, iv: r.c.iv || a.atmIv }); shape = null; rows(); };
    $("#opFut", el).onclick = () => { legs.push({ side: 1, type: "FUT", k: 0, price: o.fut?.[0]?.[1] || o.spot, qty: o.lot || 1, iv: null }); shape = null; rows(); };
    rows();
  }
  function rows() {
    const lot = o.lot || 1, box = $("#opLegs", el);
    box.innerHTML = `<div class="leg muted" style="font-size:11.5px"><span>Side</span><span>Type</span><span>Strike</span><span>Lots</span><span>Price</span><span></span></div>${legs.map((l, i) => `<div class="leg" data-i="${i}"><select class="in" data-f="side" aria-label="Side">${opts([[1, "Buy"], [-1, "Sell"]], l.side)}</select>${l.type === "FUT" ? '<span>Future</span><span class="muted">–</span>' : `<select class="in" data-f="type" aria-label="Type">${opts([["CE", "Call"], ["PE", "Put"]], l.type)}</select><select class="in" data-f="k" aria-label="Strike">${opts(a.rows.map((r) => [r.k, strike(r.k)]), l.k)}</select>`}<input class="in" data-f="lots" type="number" min="1" step="1" value="${l.qty / lot}" aria-label="Lots"><input class="in" data-f="price" type="number" step="0.05" min="0" value="${l.price}" aria-label="Price"><button class="tb icon" data-rm title="Remove" aria-label="Remove leg">×</button></div>`).join("")}`;
    box.onchange = (e) => {
      const l = legs[+e.target.closest("[data-i]").dataset.i], k = e.target.dataset.f, v = e.target.value;
      if (k === "side") l.side = +v;
      if (k === "lots") l.qty = Math.max(1, Math.round(+v || 1)) * lot;
      if (k === "price") l.price = Math.max(0, +v || 0);
      if (k === "type" || k === "k") { l[k] = k === "k" ? +v : v; const r = a.rows.find((q) => q.k === l.k), s = l.type === "CE" ? r.c : r.p; l.price = s.p; l.iv = s.iv || a.atmIv; }
      shape = null; rows();
    };
    box.onclick = (e) => { if (!e.target.closest("[data-rm]")) return; legs.splice(+e.target.closest("[data-i]").dataset.i, 1); shape = null; rows(); };
    result();
  }
  function result() {
    const old = $("#opPay", el), fresh = document.createElement("div"); fresh.id = "opPay"; old.replaceWith(fresh);
    if (!legs.length) { fresh.innerHTML = '<div class="empty"><b>No legs yet.</b>Pick a shape above, or add a leg.</div>'; $("#opStats", el).innerHTML = $("#opTab", el).innerHTML = ""; return; }
    const s = strategy(legs, a.base, years, a.atmIv), move = a.move || o.spot * 0.03, ks = legs.filter((l) => l.k).map((l) => l.k), lo = Math.min(o.spot - move * 2.2, ...ks.map((k) => k - move * 0.6)), hi = Math.max(o.spot + move * 2.2, ...ks.map((k) => k + move * 0.6));
    const xs = [...new Set([...Array.from({ length: 121 }, (_, i) => lo + ((hi - lo) * i) / 120), ...ks, ...s.breakevens].filter((v) => v >= lo && v <= hi && v > 0))].sort((p, q) => p - q);
    const money = (v) => (Math.abs(v) === Infinity ? "No limit" : Math.abs(v) < 0.5 ? "₹0" : `${v > 0 ? "+" : ""}${inr(v, 0)}`);
    lines(fresh, { h: 300, x: xs, xNum: true, xfmt: (v) => f0(v), tipHead: (v) => `${esc(o.name)} at ${f0(v)} (${pct((v / o.spot - 1) * 100, 1)})`, zeroFill: true, fromZero: true, fmt: (v) => (v ? rupees(v, 1) : "₹0"), series: [{ name: "At expiry", color: "var(--s1)", values: xs.map((v) => payoff(legs, v)) }, { name: "Today", color: "var(--s4)", dash: true, values: xs.map((v) => valueAt(legs, v * (a.base / o.spot), years)) }], refs: [{ x: o.spot, label: `Price ${f0(o.spot)}` }] });
    $("#opStats", el).innerHTML = [["Most you can make", `<span class="${s.max > 0 ? "up" : ""}">${money(s.max)}</span>`], ["Most you can lose", `<span class="down">${money(s.min)}</span>`], ["Breaks even at", s.breakevens.map((b) => f0(b)).join(" and ") || "–"], ["Chance of a profit at expiry", s.chance == null ? "–" : `about ${Math.round(s.chance * 100)}%`], [s.cost >= 0 ? "You pay" : "You receive", inr(Math.abs(s.cost), 0)], ["Each point up", money(s.greeks.delta)], ["Each day that passes", money(s.greeks.theta)], ["If volatility rises 1 point", money(s.greeks.vega)]].map(([k, v]) => `<dt>${k}</dt><dd>${v}</dd>`).join("");
    const pts = [-2, -1, -0.5, 0, 0.5, 1, 2].map((m) => o.spot + m * move);
    $("#opTab", el).innerHTML = `<thead><tr><th class="l">If the price is</th>${pts.map((p) => `<th>${f0(p)}</th>`).join("")}</tr></thead><tbody><tr><td class="l">At expiry</td>${pts.map((p) => { const v = payoff(legs, p); return `<td class="${tone(v)}">${money(v)}</td>`; }).join("")}</tr><tr><td class="l">Now</td>${pts.map((p) => { const v = valueAt(legs, p * (a.base / o.spot), years); return `<td class="${tone(v)}">${money(v)}</td>`; }).join("")}</tr></tbody>`;
  }

  const start = async () => { try { names = await api.optionNames(); if (!names.some((n) => n.t === t)) t = "NIFTY"; if (await load()) draw(); } catch (e) { if (!dead) { el.innerHTML = waiting(e.message); setTimeout(() => !dead && start(), 3000); } } };
  start();
  const stop = every(6000, async () => { if (picking || o?.source !== "live" || !/open/.test(live.liveStatus()?.india.state || "") || tab === "build") return; const y = el.parentElement.scrollTop; if (await load()) { tiles(); tab === "chain" ? chain() : charts(); el.parentElement.scrollTop = y; } });
  return () => { dead = true; stop(); };
}
