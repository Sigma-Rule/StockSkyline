// The Details tab: everything about the symbol on the chart, in one column.
import { api, esc, fmtPrice, fmtNum, ticker, exchange } from "./api.js";
import { inr, rupees, short } from "../lib/india.js";
import { pct, chg, tone, bindTips } from "./viz.js";
import * as live from "./live.js";

const MEMBER = { nifty50: "Nifty 50", niftybank: "Nifty Bank", niftynext50: "Nifty Next 50", nifty100: "Nifty 100", nifty200: "Nifty 200", nifty500: "Nifty 500", niftymidcap150: "Midcap 150", niftysmallcap250: "Smallcap 250" };
export const SIGNAL = { breakout: "20-day breakout", breakdown: "20-day breakdown", "cross-up": "20-day average crossed above 50-day", "cross-down": "20-day average crossed below 50-day", volume: "Volume shock", delivery: "Quiet buying", squeeze: "Tight range", inside: "Inside day", "bull-engulf": "Bullish engulfing", "bear-engulf": "Bearish engulfing", "gap-up": "Gapped up", "gap-down": "Gapped down", oversold: "Oversold", overbought: "Overbought", high52: "52-week high", low52: "52-week low", "upper-band": "Upper price band", "lower-band": "Lower price band", "new-listing": "New listing" };
export const day = (d) => (d ? new Date(`${d}T00:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "UTC" }) : "");
const dt = (rows) => `<dl class="kv">${rows.filter(([, v]) => v != null && v !== "–" && v !== "").map(([k, v]) => `<dt>${k}</dt><dd>${v}</dd>`).join("")}</dl>`;
const range = (label, lo, hi, now, f) => (lo > 0 && hi > lo && now > 0 ? `<div class="range"><div class="ends"><span>${label}</span></div><div class="ln"><i style="left:${Math.max(0, Math.min(100, ((now - lo) / (hi - lo)) * 100))}%"></i></div><div class="ends"><span>${f(lo)}</span><span>${f(hi)}</span></div></div>` : "");

function depthHtml(d) {
  if (!d?.b?.length) return "";
  const max = Math.max(1, ...d.b.map((x) => x[1]), ...d.a.map((x) => x[1])), row = (x, side) => `<div><i style="${side === "b" ? "right" : "left"}:0;width:${(x[1] / max) * 100}%;background:var(--${side === "b" ? "up" : "down"})"></i>${side === "b" ? `<span>${short(x[1])}</span><span>${fmtPrice(x[0])}</span>` : `<span>${fmtPrice(x[0])}</span><span>${short(x[1])}</span>`}</div>`;
  return `<section><h4>Buyers and sellers waiting</h4><div class="depth">${d.b.map((b, i) => row(b, "b") + row(d.a[i] || [0, 0], "a")).join("")}</div></section>`;
}

let shown = null;
export async function renderDetails(el, app) {
  const sym = app.active?.cfg.symbol;
  shown = sym;
  if (!sym) return;
  const indian = /^(NSE|BSE):/.test(sym), f = (v) => (indian ? inr(v) : fmtPrice(v));
  if (el.dataset.det !== sym) el.innerHTML = '<div class="det muted">Loading…</div>';
  let s = null, q = live.quote(sym) || {};
  const [a, b] = await Promise.allSettled([indian ? api.indiaStock(sym) : null, api.quotes([sym])]);
  if (shown !== sym || !el.isConnected || el.dataset.tab !== "details") return;
  s = a.value;
  const g = b.value?.[sym] || {}, r = s?.row || {};
  const px = q.p ?? g.price ?? r.p, ch = q.c ?? g.changePct ?? r.chg, hi = q.h ?? g.high ?? r.h, lo = q.l ?? g.low ?? r.l;
  const index = s?.kind === "index";
  const max = Math.max(1, ...(s?.delivery || []).map((d) => d.dp || 0));
  el.dataset.det = sym;
  el.innerHTML = `<div class="det">
    <h3>${esc(s?.name || g.name || ticker(sym))}</h3><div class="muted">${esc(ticker(sym))} · ${esc(exchange(sym))}${s?.sector ? ` · ${esc(s.sector)}` : ""}${s?.twin ? ` · <button class="linkish" data-s="${esc(s.twin)}">See on ${s.twin.slice(0, 3)}</button>` : ""}</div>
    <div class="big" id="dPx">${f(px)}</div><div id="dCh">${chg(ch)}${s?.day && !q.p ? ` <span class="muted">at the close on ${day(s.day)}</span>` : ""}</div>
    ${(r.sig || []).length ? `<div class="chips" style="margin-top:10px">${r.sig.map((x) => `<span class="tag">${esc(SIGNAL[x] || x)}</span>`).join("")}</div>` : ""}
    <section>${range("Today's range", lo, hi, px, f)}${range("52-week range", r.lo, r.hi, px, f)}</section>
    ${r.r5 != null ? `<section><h4>Return</h4><div class="perf">${[["1 week", r.r5], ["1 month", r.r21], ["3 months", r.r63], ["6 months", r.r126]].map(([k, v]) => `<div><small>${k}</small>${chg(v, 1)}</div>`).join("")}</div></section>` : ""}
    <div id="dDepth">${depthHtml(q.d)}</div>
    <section><h4>Key numbers</h4>${index ? dt([["Price ÷ earnings", r.pe], ["Price ÷ book", r.pb], ["Dividend yield", r.dy != null ? `${r.dy}%` : null], ["Open", f(r.o)]]) : dt([
      ["Market value", r.cap ? rupees(r.cap) : null], ["Volume", short(q.v ?? g.volume ?? r.v)], ["Volume vs normal", r.vr != null ? `${r.vr.toFixed(1)}×` : null], ["Traded today", r.to ? rupees(r.to) : null],
      ["Shares delivered", r.dp != null ? `${r.dp.toFixed(0)}% <span class="muted">(usual ${r.dpa?.toFixed(0) ?? "–"}%)</span>` : null], ["Average price today", r.vw ? f(r.vw) : null], ["RSI, 14 days", r.rsi?.toFixed(0)], ["Usual daily move", r.atr != null ? `${r.atr.toFixed(1)}%` : null],
      ["Moves with Nifty (beta)", r.beta?.toFixed(2)], ["Strength rank", r.rs != null ? `${r.rs} of 99` : null], ["From 50-day average", r.s50 != null ? pct(r.s50, 1) : null], ["Futures traders", r.bu ? `${esc(r.bu)} <span class="muted">(${pct(r.oic, 1)})</span>` : null], ["BSE code", s?.code], ["ISIN", s?.isin]])}</section>
    ${s?.delivery?.length ? `<section><h4>Share of volume delivered, last ${s.delivery.length} days</h4><svg viewBox="0 0 ${s.delivery.length * 8} 56" style="width:100%;height:56px;stroke:none" preserveAspectRatio="none">${s.delivery.map((d, i) => { const h = ((d.dp || 0) / max) * 54; return `<rect data-tip="${esc(`<b>${day(d.day)}</b><br>${d.dp ?? "–"}% of ${short(d.v)} shares delivered<br>Price ${d.up ? "rose" : "fell"}`)}" x="${i * 8}" y="${56 - h}" width="6" height="${h}" rx="1" fill="var(--s1)"/>`; }).join("")}</svg><p class="note">Delivered shares were bought to keep, not sold again the same day.</p></section>` : ""}
    ${s?.fo ? `<section><button class="btn" data-go="options">Open its option chain</button></section>` : ""}
    ${[...(s?.actions || []).map((x) => [x.ex, x.what, "Ex-date"]), ...(s?.meetings || []).map((x) => [x.day, x.what, "Board meeting"])].length ? `<section><h4>Coming up</h4>${dt([...(s.actions || []).map((x) => [`${day(x.ex)}, ex-date`, esc(x.what)]), ...(s.meetings || []).map((x) => [`${day(x.day)}, board meeting`, esc(x.what)])])}</section>` : ""}
    ${s?.deals?.length ? `<section><h4>Large deals</h4>${s.deals.slice(0, 5).map((d) => `<div style="margin-bottom:6px"><span class="${d.side === "BUY" ? "up" : "down"}">${d.side === "BUY" ? "Bought" : "Sold"}</span> ${rupees(d.value)} at ${f(d.price)}<div class="muted">${esc(d.who)}, ${day(d.day)}</div></div>`).join("")}</section>` : ""}
    ${s?.peers?.length ? `<section><h4>Others in ${esc(s.sector)}</h4><table class="grid-t">${s.peers.map((p) => `<tr data-s="${esc(p.s)}"><td class="l"><b>${esc(p.t)}</b></td><td>${f(p.p)}</td><td>${chg(p.chg)}</td></tr>`).join("")}</table></section>` : ""}
    ${s?.members?.length ? `<section><h4>Member of</h4><div class="chips">${s.members.map((m) => `<span class="tag">${MEMBER[m] || m}</span>`).join("")}</div></section>` : ""}
    ${!indian && !index ? dt([["Volume", fmtNum(g.volume)]]) : ""}</div>`;
  if (!el.dataset.tips) { el.dataset.tips = 1; bindTips(el); }
  el.onclick = (e) => { const t = e.target.closest("[data-s]"), go = e.target.closest("[data-go]"); if (t) app.setSymbol(t.dataset.s); if (go) app.desk.go("options", { t: ticker(sym) }); };
}
live.onTicks((list) => {
  const q = shown && list.find((x) => x.s === shown), px = document.getElementById("dPx");
  if (!q || !px) return;
  px.textContent = /^(NSE|BSE):/.test(shown) ? inr(q.p) : fmtPrice(q.p);
  const all = live.quote(shown) || q;
  document.getElementById("dCh").innerHTML = `<span class="${tone(all.c)}">${pct(all.c)}</span>`;
  if (q.d) document.getElementById("dDepth").innerHTML = depthHtml(q.d);
});
