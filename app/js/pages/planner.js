// Trade planner: size the trade from what you can afford to lose, with every charge counted.
import { api, ticker } from "../api.js";
import { PRODUCTS, charges, net, breakeven, size } from "../../lib/charges.js";
import { $, opts, inr, chg, pct, esc } from "./kit.js";

const FREE = { broker: { pct: 0, cap: 0 }, sttBuy: 0, sttSell: 0, stamp: 0, exchange: 0 };
export function planner(el, app, arg) {
  const S = (app.state.planner ||= { capital: 100000, riskPct: 1, product: "delivery", rates: {} });
  let sym = arg?.s || app.active?.cfg.symbol || "NSE:NIFTY", side = 1, entry = null, stop = null, target = null, lot = 1, info = null, quote = null, dead = false;
  let index = false, lots = null, why = "", asking = 0; // an index? its lot size known (null while asking), and if not, why?
  const indian = () => /^(NSE|BSE):/.test(sym), money = (v, d = 2) => (!Number.isFinite(v) ? "–" : indian() ? inr(v, d) : `${v < 0 ? "−" : ""}$${Math.abs(v).toLocaleString("en-US", { minimumFractionDigits: d, maximumFractionDigits: d })}`);
  const tick = (v) => +(indian() ? Math.round(v / 0.05) * 0.05 : v).toFixed(2), over = () => (indian() ? S.rates[S.product] || {} : FREE), prod = () => (indian() ? S.product : "delivery"), derivative = () => indian() && /futures|options/.test(S.product);

  let turn = 0, loading = false; // while a new share loads, the prices on the page still belong to the old one
  async function pick(s) {
    const mine = ++turn;
    sym = s; info = quote = null; loading = true;
    if ($("#plOut", el)) out();
    const [a, b, c] = await Promise.allSettled([api.quotes([s]), indian() ? api.indiaStock(s) : null, api.isIndex(s)]);
    if (mine !== turn || dead) return;
    quote = a.value?.[s]; info = b.value || null; index = !!c.value;
    if (!info?.row?.atr) try { const b = (await api.candles(sym, "1D", 30)).candles, tr = b.slice(1).map((x, i) => Math.max(x.high, b[i].close) - Math.min(x.low, b[i].close)).slice(-14); info = { ...info, row: { ...info?.row, atr: (tr.reduce((p, v) => p + v, 0) / tr.length / b.at(-1).close) * 100 } }; } catch { /* no suggestion */ }
    if (mine !== turn || dead) return;
    loading = false; entry = tick(quote?.price ?? 0); suggest(); derivative() ? lotSize() : draw();
  }
  const gap = () => entry * ((info?.row?.atr || 2) / 100) * 1.5;
  const suggest = () => { stop = tick(entry - side * gap()); target = tick(entry + side * gap() * 2); };

  function draw() {
    const fut = derivative(), num = (id, label, v, extra = "") => `<label class="f">${label}<input id="${id}" type="number" step="any" min="0" value="${v ?? ""}" ${extra}></label>`;
    el.innerHTML = `<div class="pg"><div class="pg-head"><div><h1>Trade planner</h1><p>Decide the loss first. The planner works out how many to buy.</p></div></div><div class="cols c12" style="align-items:start">
      <section class="box"><header><h2>Your trade</h2></header><div class="fg"><label class="f">Share<input id="plS" value="${esc(ticker(sym))}" autocomplete="off"></label><label class="f">Direction<select id="plSide">${opts([[1, "Buy, expecting a rise"], [-1, "Sell, expecting a fall"]], side)}</select></label>
        ${num("plE", "Entry price", entry)}${num("plX", "Stop loss", stop)}${num("plT", "Target", target)}${num("plC", `Money for trading (${indian() ? "₹" : "$"})`, S.capital)}${num("plR", "Most you'll lose on this trade (%)", S.riskPct)}<label class="f">How you'll trade it<select id="plP" ${indian() ? "" : "disabled"}>${indian() ? opts(Object.entries(PRODUCTS).map(([k, v]) => [k, v.name]), S.product) : "<option>Shares</option>"}</select></label>${fut ? num("plL", "Lot size", lot) : ""}</div>
        <p class="note">${esc(info?.name || quote?.name || ticker(sym))}${quote?.price ? `: ${money(quote.price)} ${chg(quote.changePct)}` : ""}. ${info?.row?.atr ? `It usually moves ${info.row.atr.toFixed(1)}% a day, so a stop closer than ${money(tick(gap() / 1.5))} can be hit by ordinary noise. <button class="linkish" id="plSug">Use suggested stop and target</button>` : ""}</p>
        ${indian() ? `<details style="margin-top:12px"><summary style="cursor:pointer">Change the charges</summary><p class="note" style="margin:6px 0 10px">These are typical rates for December 2026. Check them against your broker's list.</p><div class="fg">${[["pct", "Brokerage %"], ["cap", "Most per order (₹, 0 for no limit)"], ["sttBuy", "STT on buying %"], ["sttSell", "STT on selling %"], ["exchange", "Exchange fee %"], ["stamp", "Stamp duty %"]].map(([k, l]) => { const p = { ...PRODUCTS[S.product], ...over() }, flat = p.broker.flat; if (flat != null && k === "pct") return `<label class="f">Brokerage per order (₹)<input data-rate="flat" type="number" step="any" min="0" value="${flat}"></label>`; if (flat != null && k === "cap") return ""; return `<label class="f">${l}<input data-rate="${k}" type="number" step="any" min="0" value="${k === "pct" || k === "cap" ? p.broker[k] : p[k]}"></label>`; }).join("")}</div><button class="btn small" id="plReset" style="margin-top:10px">Back to standard rates</button></details>` : '<p class="note">Charges are not counted for shares outside India. Check your broker\'s fees and the cost of changing rupees to dollars.</p>'}
      </section><div id="plOut"></div></div></div>`;
    const inp = (id, fn, redraw) => { const x = $(id, el); if (x) x[redraw ? "onchange" : "oninput"] = () => { fn(x.value); app.persist(); redraw ? draw() : out(); }; };
    inp("#plE", (v) => (entry = +v)); inp("#plX", (v) => (stop = +v)); inp("#plT", (v) => (target = +v)); inp("#plC", (v) => (S.capital = +v)); inp("#plR", (v) => (S.riskPct = +v)); inp("#plL", (v) => (lot = Math.max(1, Math.round(+v) || 1)));
    inp("#plSide", (v) => { side = +v; suggest(); }, true); inp("#plP", (v) => { S.product = v; if (/futures|options/.test(v)) lotSize(); }, true);
    $("#plS", el).onchange = async (e) => { try { const r = (await api.search(e.target.value.trim()))[0]; if (!r) return app.toast("Couldn't find that share.", "err"); pick(r.symbol); } catch (err) { app.toast(err.message, "err"); } };
    const sug = $("#plSug", el); if (sug) sug.onclick = () => { suggest(); draw(); };
    el.querySelectorAll("[data-rate]").forEach((x) => { x.oninput = () => { const r = (S.rates[S.product] ||= {}), k = x.dataset.rate, v = Math.max(0, +x.value || 0); if (["flat", "pct", "cap"].includes(k)) r.broker = { ...PRODUCTS[S.product].broker, ...r.broker, [k]: v }; else r[k] = v; app.persist(); out(); }; });
    const rs = $("#plReset", el); if (rs) rs.onclick = () => { delete S.rates[S.product]; app.persist(); draw(); };
    out();
  }
  async function lotSize() {
    const mine = ++asking, s = sym, old = () => dead || mine !== asking || s !== sym;
    lots = null; why = "Getting the lot size…"; draw();
    while (lots === null) {
      try { const o = await api.options(ticker(s)); if (old()) return; lot = o.lot || 1; lots = true; }
      catch (e) {
        if (old()) return;
        why = e.message; lot = 1;
        if (e.status !== 503) { lots = false; break; }
        out(); await new Promise((ok) => setTimeout(ok, 1000)); // still loading, so ask again
        if (old()) return;
      }
    }
    draw();
  }

  function out() {
    const box = $("#plOut", el);
    const say = (title, text) => { box.innerHTML = `<section class="box"><div class="empty"><b>${title}</b>${text}</div></section>`; };
    if (loading) return say("Getting the price…", "");
    if (index && !derivative()) return say(`${esc(info?.name || quote?.name || ticker(sym))} is an index, so it has no shares to buy.`, indian() ? "Type a share on the left, or choose Futures or Options under How you'll trade it." : "Type a share on the left.");
    if (derivative() && !lots) return say(esc(why), lots === null ? "" : `Type another one on the left${index ? "" : ", or choose Delivery or Intraday"}.`);
    const bad = !(entry > 0) ? "Enter a price to buy or sell at." : !(stop > 0) || side * (entry - stop) <= 0 ? `The stop loss has to be ${side > 0 ? "below" : "above"} your entry price.` : target > 0 && side * (target - entry) <= 0 ? `The target has to be ${side > 0 ? "above" : "below"} your entry price.` : !(S.capital > 0) || !(S.riskPct > 0) ? "Enter your money and how much of it you'd risk." : null;
    const hint = !indian() ? "" : side < 0 && S.product === "delivery" ? "In India you can't sell shares you don't own and hold that overnight. Choose Intraday or Futures for this." : S.product === "options" ? "For an option, type the option's own price as the entry, stop and target, not the share's price." : "";
    if (bad) return say(bad, "");
    const fut = derivative(), p = size({ capital: S.capital, riskPct: S.riskPct, entry, stop, lot: fut ? lot : 1, product: prod(), side, over: over() });
    if (!p?.qty) { const one = -net(prod(), side, entry, stop, fut ? lot : 1, over()); box.innerHTML = `<section class="box"><div class="empty"><b>This trade is too big for that risk.</b>${fut ? "One lot" : "A single share"} would lose ${money(one, 0)} at the stop, and you allowed ${money((S.capital * S.riskPct) / 100, 0)}. Risk more, move the stop closer, or skip it.</div></section>`; return; }
    const { qty } = p, [b, s] = side > 0 ? [entry, target || entry] : [target || entry, entry], c = charges(prod(), b, s, qty, over()), win = target > 0 ? net(prod(), side, entry, target, qty, over()) : null, loss = p.loss, be = breakeven(prod(), side, entry, qty, over()), rr = win / loss, need = 100 / (1 + rr);
    const lo = Math.min(stop, target || entry, entry), hi = Math.max(stop, target || entry, entry), at = (v) => 8 + ((v - lo) / (hi - lo || 1)) * 84, seg = (x, y, col) => `<i style="position:absolute;top:26px;height:12px;left:${Math.min(at(x), at(y))}%;width:${Math.abs(at(x) - at(y))}%;background:var(--${col});opacity:.75"></i>`, mark = (v, l) => `<div style="position:absolute;left:${at(v)}%;transform:translateX(-50%);text-align:center;top:0;font-variant-numeric:tabular-nums"><small class="muted">${l}</small><div style="width:2px;height:16px;background:var(--text);margin:5px auto 4px"></div><b>${money(v)}</b></div>`;
    box.innerHTML = `${hint ? `<section class="box" style="margin-bottom:14px"><b>${hint}</b></section>` : ""}<section class="box" style="margin-bottom:14px"><header><h2>${side > 0 ? "Buy" : "Sell"} <span style="font-size:26px;font-weight:650;letter-spacing:-.01em">${qty.toLocaleString("en-IN")}</span> ${fut ? `(${qty / lot} lot${qty / lot === 1 ? "" : "s"})` : qty === 1 ? "share" : "shares"} of ${esc(ticker(sym))}</h2></header><p class="why" style="margin-top:0">${money(p.value, 0)} of ${fut ? "contracts" : "shares"}. ${p.limitedBy === "capital" ? "Your money is the limit here, so you risk less than you allowed." : `If the stop is hit you lose ${money(loss, 0)}, charges included.`}</p>
      <div style="position:relative;height:66px;margin:14px 0 18px">${seg(entry, stop, "down")}${target > 0 ? seg(entry, target, "up") : ""}${mark(stop, "Stop")}${mark(entry, "Entry")}${target > 0 ? mark(target, "Target") : ""}</div>
      <div class="cols c3" style="margin:0"><div class="tile"><div class="k">If the target is hit</div><div class="v up">${win == null ? "–" : `+${money(win, 0)}`}</div><div class="d muted">${win == null ? "Set a target" : pct((win / S.capital) * 100, 1) + " of your money"}</div></div><div class="tile"><div class="k">If the stop is hit</div><div class="v down">${money(-loss, 0)}</div><div class="d muted">${pct((-loss / S.capital) * 100, 1)} of your money</div></div><div class="tile"><div class="k">Reward for each ${indian() ? "₹1" : "$1"} risked</div><div class="v">${win == null ? "–" : money(rr)}</div><div class="d muted">${win > 0 ? `Pays if you're right over ${Math.ceil(need)}% of the time` : ""}</div></div></div>
      <div class="row-flex" style="margin-top:14px"><button class="btn primary" id="plDraw">Draw it on the chart</button></div></section>
      ${indian() ? `<section class="box"><header><h2>What the round trip costs</h2></header><dl class="kv">${[["Brokerage", c.broker], ["Securities transaction tax (STT)", c.stt], ["Exchange fee", c.exchange], ["Regulator fee (SEBI)", c.sebi], ["Stamp duty", c.stamp], ["GST on fees", c.gst]].map(([k, v]) => `<dt>${k}</dt><dd>${money(v)}</dd>`).join("")}<dt class="sum">Total</dt><dd class="sum">${money(c.total)}</dd></dl><p class="note">The price has to reach <b style="color:var(--text)">${money(be)}</b> (${pct((be / entry - 1) * 100)}) just to cover these. Your broker may add small extras, such as a depository charge when you sell delivery shares.</p></section>` : ""}`;
    $("#plDraw", box).onclick = async () => {
      const now = Math.floor(Date.now() / 1000), day = 86400, items = app.getDrawings(sym);
      let last = now; try { last = (await api.candles(sym, "1D", 5)).candles.at(-1).time; } catch { /* today */ }
      items.push({ id: `plan${now}`, type: side > 0 ? "long" : "short", points: [{ time: last - 20 * day, price: entry }, { time: last, price: stop }], rr: target > 0 ? Math.abs(target - entry) / Math.abs(entry - stop) : 2 });
      app.saveDrawings(sym, items); app.setSymbol(sym, app.active, "1D");
    };
  }
  el.innerHTML = '<div class="pg"><div class="empty"><b>Getting the price…</b></div></div>';
  pick(sym);
  return () => { dead = true; };
}
