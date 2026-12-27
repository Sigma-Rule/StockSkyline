// Markets: what happened, how broad it was, who is positioned where, and what is coming up.
import { api } from "../api.js";
import * as live from "../live.js";
import { day } from "../details.js";
import { lines, hbars, treemap, rotationPlot, legend } from "../viz.js";
import { $, longDay, seg, opts, table, every, waiting, failed, inr, short, rupees, chg, pct, spark, tone, esc, px } from "./kit.js";

const TABS = [["overview", "Overview"], ["heatmap", "Heatmap"], ["rotation", "Rotation"], ["events", "Events and deals"]];
const PERIOD = [["chg", "Day"], ["r5", "Week"], ["r21", "Month"], ["r63", "3 months"]];
const SPAN = { chg: "today", r5: "this week", r21: "over a month", r63: "over 3 months" };
const MOVERS = [["up", "Gainers"], ["down", "Losers"], ["busy", "Most traded"], ["volume", "Volume shocks"], ["delivery", "Quiet buying"]];
const BUILD = { "Long build-up": "Price up, more open bets: new buyers", "Short build-up": "Price down, more open bets: new sellers", "Short covering": "Price up, fewer bets: sellers leaving", "Long unwinding": "Price down, fewer bets: buyers leaving" };
const WHO = [["FII", "Foreign funds"], ["DII", "Indian funds"], ["Pro", "Brokers' own desks"], ["Client", "Everyone else"]];
const n0 = (v) => Math.round(v).toLocaleString("en-IN");

export function brief(m) {
  const at = (s) => m.indices.find((i) => i.s === s), nifty = at("NSE:NIFTY"), bank = at("NSE:BANKNIFTY"), vix = at("NSE:INDIAVIX"), b = m.breadth.at(-1);
  const move = (i) => `${i.chg > 0 ? "up" : i.chg < 0 ? "down" : "flat at"} <b class="${tone(i.chg)}">${Math.abs(i.chg).toFixed(2)}%</b>`, out = [];
  if (nifty?.p) out.push(`The Nifty 50 ${m.live ? "is at" : "closed at"} <b>${inr(nifty.p, 0).replace("₹", "")}</b>, ${move(nifty)}${bank?.p ? `, and Bank Nifty ${m.live ? "is" : "was"} ${move(bank)}` : ""}.`);
  const up = m.live ? m.now.up : b?.up, down = m.live ? m.now.down : b?.down;
  if (up + down && m.live) out.push(`Of the ${n0(up + down)} busiest shares, ${n0(up)} are up and ${n0(down)} are down.`);
  else if (up + down) out.push(`${up > down ? `More shares rose than fell: ${n0(up)} against ${n0(down)}` : `More shares fell than rose: ${n0(down)} against ${n0(up)}`}${b?.n50 ? `, and ${Math.round((b.a50 / b.n50) * 100)}% trade above their 50-day average` : ""}.`);
  const big = m.sectors.filter((s) => s.count >= 8);
  if (big.length > 2) { const best = big[0], worst = big.at(-1); out.push(`${esc(best.name)} did best (${pct(best.chg)}) and ${esc(worst.name)} worst (${pct(worst.chg)})${m.live ? " so far today" : ""}.`); }
  if (vix?.p) out.push(`India VIX, the market's nervousness gauge, is at <b>${vix.p.toFixed(1)}</b> (${pct(vix.chg, 1)}).`);
  const p = m.participants.at(-1)?.FII;
  if (p) out.push(`Foreign funds have <b>${Math.round((p.fl / (p.fl + p.fs)) * 100)}%</b> of their index-futures bets on a rise.`);
  if (!m.live && m.highs + m.lows) out.push(`${n0(m.highs)} shares touched a 52-week high and ${n0(m.lows)} a 52-week low.`);
  return out.join(" ");
}

export function markets(el, app, arg) {
  let tab = arg?.tab || "overview", m = null, dead = false, span = "chg", mover = "up", uni = "nifty500", size = "cap", scan = null, news = null, body = null;
  el.innerHTML = waiting("Getting the market ready…");
  const load = async () => { m = await api.indiaMarket(); };

  const draw = () => {
    if (dead || !m) return;
    el.innerHTML = `<div class="pg"><div class="pg-head"><div><h1>Indian markets</h1><p id="mkWhen"></p></div><div class="spacer"></div>${seg("tab", TABS, tab)}</div><div id="mkBody"></div></div>`;
    body = $("#mkBody", el);
    when();
    ({ overview, heatmap, rotation, events })[tab]();
  };
  const when = () => { $("#mkWhen", el).textContent = m.live ? `Live, updated ${new Date(m.at).toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit" })}` : `${longDay(m.day)}, at the close`; };
  el.onclick = (e) => {
    const sb = e.target.closest("[data-seg] button"), s = e.target.closest("[data-s]"), go = e.target.closest("[data-scan]");
    if (sb) {
      const k = sb.parentElement.dataset.seg, v = sb.dataset.v;
      if (k === "tab") { tab = v; draw(); }
      if (k === "span") { span = v; tab === "overview" ? sectors() : scan && tree(); mark(sb); }
      if (k === "mover") { mover = v; movers(); mark(sb); }
      return;
    }
    if (go) return app.desk.go("scanner", { preset: go.dataset.scan });
    if (s) app.setSymbol(s.dataset.s);
  };
  const mark = (b) => [...b.parentElement.children].forEach((x) => { x.classList.toggle("on", x === b); x.setAttribute("aria-selected", x === b); });

  // ---------- overview ----------
  const tiles = () => { $("#mkTiles", el).innerHTML = m.indices.filter((i) => i.p).filter((i) => i.g !== "sector").slice(0, 8).map((i) => `<button class="tile" data-s="${i.s}"><div class="k">${esc(i.n)}</div><div class="v">${i.p.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</div><div class="d">${chg(i.chg)}${m.live && i.old ? ' <span class="muted">at the last close</span>' : ""}</div><span class="sp">${spark(i.sp, 200, 34)}</span></button>`).join(""); };
  const sectors = () => {
    const rows = [...m.sectors].filter((s) => Number.isFinite(s[span])).sort((a, b) => b[span] - a[span]);
    $("#mkSec", el).innerHTML = hbars(rows.map((s) => ({ label: s.name, value: s[span], tip: `<b>${esc(s.name)}</b><br>${pct(s[span])} ${SPAN[span]}<br>${s.up} rose and ${s.down} fell today<br>Best today: ${esc(s.best.t)} ${pct(s.best.chg)}<br>Worst today: ${esc(s.worst.t)} ${pct(s.worst.chg)}` })));
  };
  const movers = () => { const rows = m.movers[mover]; $("#mkMov", el).innerHTML = (m.live && /volume|delivery/.test(mover) ? '<p class="note" style="margin:0 0 6px">From the last close. The exchange publishes these after the market shuts.</p>' : "") + (rows.length ? table(rows, { up: ["p", "chg", "vr", "sp"], down: ["p", "chg", "vr", "sp"], busy: ["p", "chg", "to", "sp"], volume: ["p", "chg", "vr", "sp"], delivery: ["p", "chg", "dp", "sp"] }[mover]) : '<div class="empty">Nothing stood out here.</div>'); };
  const breadthBar = () => {
    const b = m.breadth.at(-1) || {}, up = m.live ? m.now.up : b.up, down = m.live ? m.now.down : b.down, flat = m.live ? 0 : b.flat || 0, all = up + down + flat || 1;
    $("#mkAd", el).innerHTML = `<div class="stack">${[[up, "up"], [flat, "neutral"], [down, "down"]].filter(([v]) => v).map(([v, c]) => `<i style="flex:${v / all};background:var(--${c})"></i>`).join("")}</div>${legend([[`${n0(up)} rose`, "var(--up)"], ...(flat ? [[`${n0(flat)} unchanged`, "var(--neutral)"]] : []), [`${n0(down)} fell`, "var(--down)"]])}`;
  };
  function overview() {
    const p = m.participants, last = p.at(-1);
    body.innerHTML = `<div class="box" style="margin-bottom:14px"><p class="brief" id="mkBrief">${brief(m)}</p></div>
      <div class="cols c4" id="mkTiles"></div>
      <div class="cols c2"><section class="box"><header><h2>How many shares took part</h2></header><div id="mkAd"></div><h2 style="margin:16px 0 8px">Shares above their 50-day average</h2><div id="mkBr"></div></section>
      <section class="box"><header><h2>Who is betting on a rise</h2></header><p class="why">Share of each group's Nifty and Bank Nifty futures that gain if the market rises, at the last close.</p><div id="mkPart"></div><h2 style="margin:16px 0 8px">Foreign funds, last ${p.length} days</h2><div id="mkFii"></div></section></div>
      <div class="cols c2"><section class="box"><header><h2>Sectors</h2><div class="spacer"></div>${seg("span", PERIOD, span)}</header><p class="why">Average move, with bigger companies counting for more.</p><div id="mkSec"></div></section>
      <section class="box"><header><h2>Movers</h2></header><div style="overflow-x:auto;margin-bottom:8px">${seg("mover", MOVERS, mover)}</div><div id="mkMov"></div><p class="note">Shares with over ₹5 crore traded, leaving out companies that have just listed. ${`<button class="linkish" data-scan="leaders">Open the scanner</button>`} for the full list.</p></section></div>
      <section class="box"><header><h2>What futures traders did</h2></header><p class="why">Open interest counts futures contracts still open. Read with the price, it shows whether traders were opening bets or closing them${m.live ? ". From the last close" : ""}.</p><div class="cols c4" style="margin:0">${m.buildup.map((b) => `<div><h2>${esc(b.k)}</h2><p class="why" style="margin-top:2px">${BUILD[b.k]}</p>${b.rows.length ? `<table class="grid-t">${b.rows.map((r) => `<tr data-s="${esc(r.s)}" data-tip="${esc(`<b>${esc(r.n)}</b><br>Price ${pct(r.chg)}<br>Open interest ${pct(r.oic, 1)}`)}"><td class="l"><b>${esc(r.t)}</b></td><td>${chg(r.chg, 1)}</td><td>${pct(r.oic, 0)} OI</td></tr>`).join("")}</table>` : '<div class="empty">None today.</div>'}</div>`).join("")}</div></section>`;
    tiles(); sectors(); movers(); breadthBar();
    const br = m.breadth.filter((b) => b.n50 > 200);
    lines($("#mkBr", el), { h: 170, x: br.map((b) => b.day), xfmt: day, series: [{ name: "Above 50-day average", color: "var(--s1)", values: br.map((b) => (b.a50 / b.n50) * 100) }], fmt: (v) => `${v.toFixed(0)}%`, area: true });
    if (last) {
      $("#mkPart", el).innerHTML = hbars(WHO.map(([k, n]) => { const q = last[k], v = (q.fl / (q.fl + q.fs || 1)) * 100; return { label: n, value: v, color: "var(--s1)", tip: `<b>${n}</b><br>${n0(q.fl)} contracts on a rise<br>${n0(q.fs)} on a fall` }; }), { fmt: (v) => `${v.toFixed(0)}%`, max: 100 });
      lines($("#mkFii", el), { h: 130, x: p.map((d) => d.day), xfmt: day, series: [{ name: "On a rise", color: "var(--s1)", values: p.map((d) => (d.FII.fl / (d.FII.fl + d.FII.fs || 1)) * 100) }], fmt: (v) => `${v.toFixed(0)}%`, area: true });
    }
  }

  // ---------- heatmap ----------
  const UNI = [["nifty50", "Nifty 50"], ["nifty100", "Nifty 100"], ["nifty500", "Nifty 500"], ["fo", "Shares with futures"]];
  const tree = () => {
    const set = uni === "fo" ? null : new Set(scan.members[uni]), by = {};
    for (const r of scan.rows) if (r.k === "stock" && (set ? set.has(r.t) : r.fo) && r[size] > 0 && Number.isFinite(r[span])) (by[r.sec || "Other"] ||= []).push({ s: r.s, t: r.t, value: r[size], chg: r[span], tip: `<b>${esc(r.n)}</b><br>${px(r)} ${chg(r.chg)}<br>${PERIOD.slice(1).map(([k, l]) => `${l} ${pct(r[k], 1)}`).join(" · ")}<br>Market value ${rupees(r.cap)}<br>Traded ${rupees(r.to)}` });
    const box = $("#mkTree", el);
    box.replaceWith(Object.assign(document.createElement("div"), { id: "mkTree" }));
    treemap($("#mkTree", el), Object.entries(by).map(([name, rows]) => ({ name, rows })), { h: Math.max(480, innerHeight - 250), cap: { chg: 4, r5: 8, r21: 15, r63: 30 }[span] });
  };
  async function heatmap() {
    body.innerHTML = `<div class="row-flex" style="margin-bottom:12px">${seg("span", PERIOD, span)}<select class="in" id="mkUni" aria-label="Which shares">${opts(UNI, uni)}</select><select class="in" id="mkSize" aria-label="Tile size">${opts([["cap", "Size: market value"], ["to", "Size: money traded today"]], size)}</select><span class="muted">Colour shows the move, ${document.documentElement.dataset.colours === "safe" ? "from orange through grey to blue" : "from red through grey to green"}. Click a tile for its chart.</span></div><div id="mkTree"><div class="empty">Loading…</div></div>`;
    $("#mkUni", el).onchange = (e) => { uni = e.target.value; if (scan) tree(); };
    $("#mkSize", el).onchange = (e) => { size = e.target.value; if (scan) tree(); };
    try { scan = await api.indiaScan(); } catch (e) { const box = $("#mkTree", el); if (box && !scan) box.innerHTML = failed(e); return; }
    if (!dead && tab === "heatmap") tree();
  }

  // ---------- rotation ----------
  async function rotation() {
    body.innerHTML = '<div class="empty">Loading…</div>';
    let r;
    try { r = await api.indiaRotation(); } catch (e) { if (!dead && tab === "rotation") body.innerHTML = failed(e); return; }
    if (dead || tab !== "rotation") return;
    const on = new Set();
    body.innerHTML = `<div class="cols c21"><section class="box"><header><h2>Which sectors money is moving into</h2></header><p class="why">Right means stronger than the Nifty 50. Up means getting stronger. Sectors tend to travel clockwise; the tail shows recent weeks.</p><div id="mkRot"></div></section>
      <section class="box"><header><h2>All sectors</h2></header><table class="grid-t"><thead><tr><th class="l">Sector</th><th class="l">Phase</th><th>Strength</th><th>Momentum</th></tr></thead><tbody>${[...r.rows].sort((a, b) => b.pts.at(-1).x - a.pts.at(-1).x).map((x) => `<tr data-hl="${esc(x.s)}" data-s="${esc(x.s)}"><td class="l"><b>${esc(x.n)}</b></td><td class="l">${esc(x.q)}</td><td>${x.pts.at(-1).x.toFixed(1)}</td><td>${x.pts.at(-1).y.toFixed(1)}</td></tr>`).join("")}</tbody></table><p class="note">100 is level with the Nifty 50. Point at a row to find it on the chart; click to open the sector index.</p></section></div>`;
    const plot = () => { const old = $("#mkRot", el), fresh = document.createElement("div"); fresh.id = "mkRot"; old.replaceWith(fresh); rotationPlot(fresh, r.rows, { h: 600, on }); };
    plot();
    body.querySelectorAll("[data-hl]").forEach((tr) => { tr.onmouseenter = () => { on.clear(); on.add(tr.dataset.hl); plot(); }; });
    body.querySelector("tbody").onmouseleave = () => { on.clear(); plot(); };
  }

  // ---------- events ----------
  async function events() {
    const link = (t) => `data-s="NSE:${esc(t)}"`, none = (t) => `<div class="empty">${t}</div>`;
    body.innerHTML = `<div class="cols c2"><section class="box"><header><h2>Results and board meetings</h2></header>${m.meetings.length ? `<table class="grid-t">${m.meetings.slice(0, 25).map((x) => `<tr ${link(x.t)}><td class="l">${day(x.day)}</td><td class="l wrap"><b>${esc(x.t)}</b><span class="nm">${esc(x.name)}</span></td><td class="l wrap">${esc(x.what)}</td></tr>`).join("")}</table>` : none("No meetings announced.")}</section>
      <section class="box"><header><h2>Dividends, splits and bonuses</h2></header><p class="why">Own the share before the ex-date to receive it.</p>${m.actions.length ? `<table class="grid-t">${m.actions.slice(0, 25).map((x) => `<tr ${link(x.t)}><td class="l">${day(x.ex)}</td><td class="l wrap"><b>${esc(x.t)}</b><span class="nm">${esc(x.name)}</span></td><td class="l wrap">${esc(x.what)}</td></tr>`).join("")}</table>` : none("Nothing announced.")}</section></div>
      <section class="box" style="margin-bottom:14px"><header><h2>Large deals</h2></header><p class="why">Bulk deals are over 0.5% of a company. Block deals are big trades agreed in a separate window.</p>${m.deals.length ? `<div class="scroll-x"><table class="grid-t"><thead><tr><th class="l">Date</th><th class="l">Share</th><th class="l">Who</th><th class="l">Side</th><th>Shares</th><th>Price</th><th>Value</th></tr></thead><tbody>${m.deals.map((d) => `<tr ${link(d.t)}><td class="l">${day(d.day)}</td><td class="l"><b>${esc(d.t)}</b></td><td class="l wrap">${esc(d.who)}</td><td class="l ${d.side === "BUY" ? "up" : "down"}">${d.side === "BUY" ? "Bought" : "Sold"}</td><td>${short(d.qty)}</td><td>${inr(d.price)}</td><td>${rupees(d.value)}</td></tr>`).join("")}</tbody></table></div>` : none("No large deals reported.")}</section>
      <div class="cols c2"><section class="box"><header><h2>Company announcements</h2></header>${m.news.length ? `<table class="grid-t">${m.news.slice(0, 40).map((x) => `<tr ${link(x.t)} data-tip="${esc(esc(x.text))}"><td class="l"><b>${esc(x.t)}</b></td><td class="l wrap">${esc(x.head)}</td></tr>`).join("")}</table>` : none("No announcements.")}</section><section class="box"><header><h2>Headlines</h2></header><div id="mkNews">${none("Loading…")}</div></section></div>`;
    try { news ||= await api.indiaNews(); } catch { news = []; }
    const box = $("#mkNews", el);
    if (!dead && box) box.innerHTML = news.length ? news.slice(0, 30).map((x) => `<a class="card news" style="display:block" href="${esc(x.url)}" target="_blank" rel="noopener noreferrer"><div class="news-title">${esc(x.title)}</div><div class="sub">${esc(x.source)}${x.time ? ` · ${new Date(x.time).toLocaleString("en-IN", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" })}` : ""}</div></a>`).join("") : none("Headlines aren't loading right now.");
  }

  const start = async () => { try { await load(); draw(); } catch (e) { if (!dead) { el.innerHTML = waiting(e.message); setTimeout(() => !dead && !m && start(), 3000); } } };
  start();
  // Prices move only while the market trades, so refresh in place then and leave the page alone otherwise.
  const stop = every(15000, async () => {
    if (!m || !/open|auction/.test(live.liveStatus()?.india.state || "")) return;
    await load();
    if (dead) return;
    when();
    if (tab === "overview") { $("#mkBrief", el).innerHTML = brief(m); tiles(); sectors(); movers(); breadthBar(); }
    if (tab === "heatmap") { scan = await api.indiaScan(); if (!dead && tab === "heatmap") tree(); }
  });
  return () => { dead = true; stop(); };
}
