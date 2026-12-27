// Portfolio: what you own, what it is worth, and how much a bad day could cost.
import { api, ticker, exchange } from "../api.js";
import { align, basket, matrix, parseHoldings } from "../../lib/risk.js";
import { lines, hbars, legend } from "../viz.js";
import { day } from "../details.js";
import * as live from "../live.js";
import { $, every, inr, rupees, chg, pct, tone, esc } from "./kit.js";

const NIFTY = "NSE:NIFTY", EXAMPLE = [["NSE:RELIANCE", 40, 1280], ["NSE:HDFCBANK", 60, 880], ["NSE:TCS", 15, 3100], ["NSE:SUNPHARMA", 25, 1650], ["US:AAPL", 5, 210]];
const inIndia = (s) => /^(NSE|BSE):/.test(s), dollars = (s) => /^(US|BINANCE|COINBASE|KRAKEN|BYBIT):/.test(s);
const iso = (t) => new Date(t * 1000).toISOString().slice(0, 10);

export function risk(el, app) {
  const P = (app.state.portfolio ||= { holdings: [] });
  let demo = false, q = {}, fx = null, hist = {}, info = {}, res = null, dead = false, turn = 0;
  const list = () => (demo ? EXAMPLE.map(([s, qty, price]) => ({ s, qty, price })) : P.holdings);
  const take = (got) => { for (const [s, v] of Object.entries(got)) if (v.price) q[s] = v; }; // a price that didn't load never replaces one that did
  const rate = (s) => (inIndia(s) ? 1 : fx || 0), val = (h) => h.qty * (q[h.s]?.price ?? 0) * rate(h.s);
  const save = () => { app.persist(); };

  async function refresh() {
    const mine = ++turn, H = list(), ids = [...new Set(H.map((h) => h.s))];
    if (!ids.length) return draw();
    live.show("page", ids);
    if (el.querySelector("h1")?.textContent !== (demo ? "Example portfolio" : "Portfolio") || !res) draw();
    try { take(await api.quotes([...ids, "YAHOO:INR=X"])); } catch (e) { app.toast(e.message, "err"); }
    fx = q["YAHOO:INR=X"]?.price || fx || P.fx || null;
    if (fx && fx !== P.fx) { P.fx = fx; save(); } // the last known rate stands in when the feed is down
    if (mine !== turn || dead) return;
    q.loaded = true;
    draw();
    let i = 0;
    const want = [NIFTY, ...ids].filter((s) => !hist[s]?.length);
    await Promise.all([1, 2, 3, 4].map(async () => { while (i < want.length) { const s = want[i++]; try { hist[s] = (await api.candles(s, "1D", 400)).candles.map((b) => ({ time: Math.floor((b.time + (inIndia(s) ? 19800 : 0)) / 86400) * 86400, close: b.close })); } catch { hist[s] = []; } if (inIndia(s) && s !== NIFTY && !info[s]) try { info[s] = await api.indiaStock(s); } catch { /* no sector */ } } }));
    if (mine !== turn || dead) return;
    calc(); draw();
  }
  function calc() {
    const H = list(), values = {};
    for (const h of H) if ((hist[h.s]?.length || 0) > 30 && val(h) > 0) values[h.s] = (values[h.s] || 0) + val(h);
    const ids = Object.keys(values);
    if (!ids.length || !hist[NIFTY]?.length) { res = null; return; }
    const { days, moves } = align(Object.fromEntries([NIFTY, ...ids].map((s) => [s, hist[s]])));
    const bench = moves[NIFTY], b = basket(values, moves, bench);
    let lv = 1;
    res = b && { ...b, days, ids, bench: bench.map((m) => (lv *= 1 + m)), corr: matrix(ids, moves), left: H.map((h) => h.s).filter((s) => !values[s]) };
  }

  const form = () => `<form id="pfAdd" class="row-flex" style="align-items:flex-end"><label class="f" style="width:170px">Share<input id="pfS" placeholder="Reliance, AAPL…" autocomplete="off" required></label><label class="f" style="width:100px">How many<input id="pfQ" type="number" min="0" step="any" required></label><label class="f" style="width:130px">Price you paid<input id="pfP" type="number" min="0" step="any" placeholder="Optional"></label><button class="btn primary" style="height:34px">Add holding</button><label class="btn" style="height:34px;display:inline-flex;align-items:center">Import broker file<input type="file" id="pfFile" accept=".csv,.tsv,.txt,text/csv" hidden></label></form>`;
  // Prices arrive while you type the next holding, so what is in the form stays there.
  function draw() {
    const typed = [...el.querySelectorAll("#pfAdd input:not([type=file])")].map((x) => [x.id, x.value, x === document.activeElement]);
    show();
    for (const [id, value, here] of typed) { const x = $(`#${id}`, el); if (x) { x.value = value; if (here) x.focus(); } }
  }
  function show() {
    const H = list();
    if (!H.length) {
      el.innerHTML = `<div class="pg"><div class="pg-head"><div><h1>Portfolio</h1><p>Add what you own to see its value, its swings, and what a bad day could cost.</p></div></div><section class="box"><header><h2>Add your first holding</h2></header>${form()}<p class="note">Import works with the holdings file from Zerodha, Upstox, Groww, Angel One and most others, saved as CSV. Everything stays on this computer.</p></section><p class="note"><button class="linkish" id="pfDemo">Show me an example portfolio first</button></p></div>`;
      return wire();
    }
    const blank = q.loaded ? H.filter((h) => !val(h)).map((h) => ticker(h.s)) : [];
    const total = H.reduce((a, h) => a + val(h), 0), today = H.reduce((a, h) => { const c = q[h.s]?.changePct; return a + (c == null ? 0 : val(h) - val(h) / (1 + c / 100)); }, 0), paid = H.filter((h) => h.price > 0 && val(h) > 0), cost = paid.reduce((a, h) => a + h.qty * h.price * rate(h.s), 0), gain = paid.reduce((a, h) => a + val(h), 0) - cost, r = res;
    const tile = (k, v, d, tip) => `<div class="tile" data-tip="${esc(tip)}" tabindex="0"><div class="k">${k}</div><div class="v">${v}</div><div class="d muted">${d}</div></div>`, signed = (v) => `<span class="${tone(v)}">${v > 0 ? "+" : ""}${inr(v, 0)}</span>`;
    el.innerHTML = `<div class="pg"><div class="pg-head"><div><h1>${demo ? "Example portfolio" : "Portfolio"}</h1><p>${demo ? "Made-up holdings, so you can see how this page works." : `${H.length} holding${H.length === 1 ? "" : "s"}, in rupees${H.some((h) => dollars(h.s)) ? `${fx ? ` at ₹${fx.toFixed(2)} to the dollar` : ", waiting for the dollar rate"}` : ""}`}</p></div><div class="spacer"></div>${demo ? '<button class="btn primary" id="pfOwn">Use my own holdings</button>' : ""}</div>
      <div class="cols c4">${tile("Worth now", inr(total, 0), `Today ${signed(today)} ${chg(total - today ? (today / (total - today)) * 100 : 0)}`, "Every holding at its latest price.")}${tile("Profit so far", cost ? signed(gain) : "–", cost ? `${chg((gain / cost) * 100)} on ${rupees(cost)} paid` : "Add the price you paid", "Value now against what you paid, before charges and tax.")}${tile("A bad day", r ? inr(-r.var95, 0) : "…", r ? `or worse, about once in 20 days (${pct((-r.var95 / r.total) * 100, 1)})` : "Working it out", "If the past year's days happened again to what you hold today, one day in 20 would lose at least this much.")}${tile("Moves with Nifty", r ? `${r.beta.toFixed(2)}×` : "…", r ? `Yearly swing ${(r.vol * 100).toFixed(0)}%, worst fall ${Math.abs(r.drawdown * 100).toFixed(0)}%` : "", "When the Nifty 50 moves 1%, this portfolio has tended to move about this many percent.")}</div>
      <section class="box" style="margin-bottom:14px"><header><h2>Holdings</h2></header><div class="scroll-x"><table class="grid-t"><thead><tr><th class="l">Share</th><th>Quantity</th><th>Paid</th><th>Price</th><th>Today</th><th>Value</th><th>Profit</th><th>Weight</th><th>Share of risk</th><th></th></tr></thead><tbody>${H.map((h, i) => { const v = val(h), z = q[h.s] || {}, own = (n) => (n == null ? "–" : inIndia(h.s) ? inr(n) : `$${n.toLocaleString("en-US", { maximumFractionDigits: 2 })}`), pp = r?.parts[h.s]; return `<tr data-s="${esc(h.s)}"><td class="l"><b>${esc(ticker(h.s))}</b> <span class="ex muted">${esc(exchange(h.s))}</span><span class="nm">${esc(z.name || info[h.s]?.name || "")}</span></td><td>${h.qty.toLocaleString("en-IN")}</td><td>${h.price ? own(h.price) : "–"}</td><td>${own(z.price)}</td><td>${chg(z.changePct)}</td><td>${v ? inr(v, 0) : "–"}</td><td>${h.price && v ? `${signed(v - h.qty * h.price * rate(h.s))}` : "–"}</td><td>${total ? ((v / total) * 100).toFixed(1) : "–"}%</td><td>${pp ? `${(pp.risk * 100).toFixed(1)}%` : "–"}</td><td>${demo ? "" : `<button class="tb icon" data-rm="${i}" title="Remove" aria-label="Remove ${esc(ticker(h.s))}">×</button>`}</td></tr>`; }).join("")}</tbody></table></div>${demo ? "" : `<div style="margin-top:14px">${form()}</div>`}</section>
      ${blank.length ? `<p class="note">No price for ${blank.map(esc).join(", ")} right now, so ${blank.length === 1 ? "it isn't" : "they aren't"} counted in the totals.</p>` : ""}
      ${r ? "" : `<div class="empty">${Object.keys(hist).length > H.length ? "There isn't enough price history to measure risk yet." : "Reading a year of prices to work out the risk…"}</div>`}<div id="pfRisk"></div></div>`;
    wire();
    if (r) riskHtml(r, total);
  }
  function riskHtml(r, total) {
    const name = (s) => ticker(s), sectors = {};
    for (const h of list()) { const k = info[h.s]?.sector || (dollars(h.s) ? (h.s.startsWith("US:") ? "US shares" : "Crypto") : "Other"); sectors[k] = (sectors[k] || 0) + val(h); }
    const parts = r.ids.map((s) => ({ s, ...r.parts[s] })).sort((a, b) => b.risk - a.risk), top = parts[0], worst = r.pnl.map((v, i) => [v, i]).sort((a, b) => a[0] - b[0]).slice(0, 5), usd = list().filter((h) => dollars(h.s)).reduce((a, h) => a + val(h), 0), shock = (m) => r.total * r.beta * m;
    const stress = [["Nifty falls 5%", shock(-0.05)], ["Nifty falls 10%", shock(-0.1)], ["Nifty falls 20%", shock(-0.2)], [`${name(top.s)} alone falls 20%`, -0.2 * top.weight * r.total], ...(usd ? [["Rupee strengthens 5%", -0.05 * usd]] : [])];
    const cell = (v) => `background:color-mix(in srgb, var(--${v >= 0 ? "s1" : "s2"}) ${Math.round(Math.min(1, Math.abs(v)) * 80)}%, var(--panel-2))`, n = r.ids.length;
    $("#pfRisk", el).innerHTML = `<div class="cols c2"><section class="box"><header><h2>Your mix against the Nifty 50</h2></header><p class="why">How today's holdings would have done over the last ${r.n} trading days, starting from 100.</p><div id="pfCurve"></div>${legend([["Your holdings", "var(--s1)", 1], ["Nifty 50", "var(--s2)", 1]])}</section>
      <section class="box"><header><h2>What could go wrong</h2></header><p class="why">Rough estimates from how each holding has moved with the market.</p>${hbars(stress.map(([label, value]) => ({ label, value, tip: `<b>${esc(label)}</b><br>${inr(value, 0)} (${pct((value / total) * 100, 1)})` })), { fmt: (v) => inr(v, 0) })}<h2 style="margin:18px 0 6px">${r.n > 230 ? "Worst days in the last year" : `Worst of the last ${r.n} trading days`}</h2><table class="grid-t">${worst.map(([v, i]) => `<tr><td class="l">${day(iso(r.days[i]))} ${iso(r.days[i]).slice(0, 4)}</td><td class="down">${inr(v, 0)}</td><td>${pct(r.returns[i] * 100, 1)}</td></tr>`).join("")}</table><p class="note">On the worst 1 day in 20, the average loss was ${inr(r.es95, 0)}. On the worst 1 in 100, at least ${inr(r.var99, 0)}.</p></section></div>
      <div class="cols c2"><section class="box"><header><h2>Where the risk comes from</h2></header><p class="why">${top.risk > top.weight * 1.25 && n > 1 ? `${esc(name(top.s))} is ${Math.round(top.weight * 100)}% of the money but ${Math.round(top.risk * 100)}% of the risk.` : "Each holding's share of the money and of the swings."}</p><table class="grid-t"><thead><tr><th class="l">Share</th><th>Money</th><th>Risk</th><th>Yearly swing</th><th>Moves with Nifty</th></tr></thead><tbody>${parts.map((p) => `<tr data-s="${esc(p.s)}"><td class="l"><b>${esc(name(p.s))}</b></td><td>${(p.weight * 100).toFixed(1)}%</td><td>${(p.risk * 100).toFixed(1)}%</td><td>${(p.vol * 100).toFixed(0)}%</td><td>${p.beta.toFixed(2)}×</td></tr>`).join("")}</tbody></table></section>
      <section class="box"><header><h2>Split by sector</h2></header>${hbars(Object.entries(sectors).sort((a, b) => b[1] - a[1]).map(([label, v]) => ({ label, value: (v / total) * 100, tip: `<b>${esc(label)}</b><br>${inr(v, 0)}` })), { fmt: (v) => `${v.toFixed(0)}%`, color: "var(--s1)" })}</section></div>
      ${n > 1 ? `<section class="box"><header><h2>Which holdings move together</h2></header><p class="why">1.00 means they always move together, 0 means unrelated, below 0 means opposite. Low numbers spread your risk.${r.spread ? ` Holding this mix cuts the swings to ${Math.round((1 / r.spread) * 100)}% of what the same shares would give without the mixing.` : ""}</p><div class="scroll-x"><table style="border-spacing:2px;border-collapse:separate;font-variant-numeric:tabular-nums"><thead><tr><th></th>${r.ids.map((s) => `<th style="font-weight:500;padding:4px 6px" class="muted">${esc(name(s))}</th>`).join("")}</tr></thead><tbody>${r.corr.map((row, i) => `<tr><th class="muted" style="text-align:right;font-weight:500;padding-right:8px">${esc(name(r.ids[i]))}</th>${row.map((v, j) => `<td style="${i === j ? "background:var(--panel-2);color:var(--muted)" : cell(v)};text-align:center;min-width:62px;height:32px;border-radius:4px" data-tip="${esc(`<b>${esc(name(r.ids[i]))} and ${esc(name(r.ids[j]))}</b><br>${v.toFixed(2)}`)}">${i === j ? "–" : v.toFixed(2)}</td>`).join("")}</tr>`).join("")}</tbody></table></div></section>` : ""}
      ${r.left.length ? `<p class="note">Left out of the risk figures for lack of price history: ${r.left.map((s) => esc(name(s))).join(", ")}.</p>` : ""}<p class="note">These figures describe the past. They are not a forecast or advice.</p>`;
    lines($("#pfCurve", el), { h: 230, x: r.days, xfmt: (t) => day(iso(t)), tipHead: (t) => `${day(iso(t))} ${iso(t).slice(0, 4)}`, fmt: (v) => v.toFixed(0), series: [{ name: "Your holdings", color: "var(--s1)", values: r.curve.map((v) => v * 100) }, { name: "Nifty 50", color: "var(--s2)", values: r.bench.map((v) => v * 100) }] });
  }
  const put = (s, qty, price) => { const old = P.holdings.find((h) => h.s === s); if (!old) return P.holdings.push({ s, qty, price }); old.price = old.price && price ? (old.qty * old.price + qty * price) / (old.qty + qty) : old.price || price; old.qty += qty; };
  function wire() {
    el.onclick = (e) => {
      const rm = e.target.closest("[data-rm]"), s = e.target.closest("[data-s]");
      if (rm) { P.holdings.splice(+rm.dataset.rm, 1); res = null; save(); return refresh(); }
      if (e.target.closest("#pfDemo")) { demo = true; return refresh(); }
      if (e.target.closest("#pfOwn")) { demo = false; res = null; return refresh(); }
      if (s && !e.target.closest("form")) app.setSymbol(s.dataset.s);
    };
    const f = $("#pfAdd", el), file = $("#pfFile", el);
    if (f) f.onsubmit = async (e) => {
      e.preventDefault();
      const text = $("#pfS", el).value.trim(), qty = +$("#pfQ", el).value, price = +$("#pfP", el).value || null;
      if (!(qty > 0)) return app.toast("How many do you own?", "err");
      try { const s = await find(text); if (!s) return app.toast(`Couldn't find “${text}”. Try its exchange symbol.`, "err"); put(s, qty, price); f.reset(); $("#pfS", el).focus(); res = null; save(); refresh(); } catch (err) { app.toast(err.message, "err"); }
    };
    if (file) file.onchange = async () => {
      try {
        const rows = parseHoldings(await file.files[0].text()), missed = [], found = [];
        app.toast(`Reading ${rows.length} holding${rows.length === 1 ? "" : "s"}…`);
        let n = 0, next = 0;
        await Promise.all([1, 2, 3, 4, 5].map(async () => { while (next < rows.length) { const i = next++; found[i] = await find(rows[i].isin || rows[i].symbol, rows[i].symbol).catch(() => null); } }));
        const replace = !P.holdings.length || await howToImport(P.holdings.length);
        if (replace == null) return;
        if (replace) P.holdings = [];
        rows.forEach((h, i) => { if (found[i]) { put(found[i], h.qty, h.price); n++; } else missed.push(h.symbol || h.isin); });
        demo = false;
        res = null; save(); refresh();
        app.toast(`Imported ${n} holding${n === 1 ? "" : "s"}.${missed.length ? ` Couldn't match: ${missed.slice(0, 5).join(", ")}.` : ""}`, missed.length ? "err" : "", 9000);
      } catch (err) { app.toast(err.message, "err", 9000); }
    };
  }
  // The same file twice must not double what you own, so an import into a filled page asks first.
  const howToImport = (n) => new Promise((done) => {
    const card = app.modal("Import holdings", `<p class="note" style="margin-top:0">You already have ${n} holding${n === 1 ? "" : "s"} here.</p>`, { foot: '<button class="btn" data-add>Add to them</button><button class="btn primary" data-swap>Replace them</button>' });
    const end = (v) => { clearInterval(shut); app.closeModal(); done(v); };
    const shut = setInterval(() => { if (!card.isConnected || card.closest(".hidden")) { clearInterval(shut); done(null); } }, 300); // closed without choosing
    card.querySelector("[data-add]").onclick = () => end(false);
    card.querySelector("[data-swap]").onclick = () => end(true);
  });
  // Exact symbol first, then the best search hit we can value in rupees.
  async function find(a, b) {
    for (const text of [a, b].filter(Boolean)) {
      const hits = (await api.search(text)).filter((r) => inIndia(r.symbol) || dollars(r.symbol)), u = text.toUpperCase();
      const hit = hits.find((r) => r.symbol === u || ticker(r.symbol) === u) || hits[0];
      if (hit) return hit.symbol;
    }
    return null;
  }
  draw(); refresh();
  // Prices on this page follow the live feed, but never while something is being typed.
  const stop = every(10000, async () => { const H = list(); if (!H.length || el.contains(document.activeElement) && /INPUT/.test(document.activeElement.tagName)) return; const s = live.liveStatus(); if (!/open|auction/.test(s?.india.state || "") && s?.us !== "open") return; take(await api.quotes([...new Set(H.map((h) => h.s))])); if (dead) return; const y = el.parentElement.scrollTop; calc(); draw(); el.parentElement.scrollTop = y; });
  return () => { dead = true; stop(); };
}
