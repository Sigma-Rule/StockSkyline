// Scanner: every listed share in one table, filtered by a ready-made idea or a plain sentence.
import { api } from "../api.js";
import { PRESETS, HELP, parseQuery } from "../../lib/scan-query.js";
import { SIGNAL } from "../details.js";
import * as live from "../live.js";
import { $, longDay, opts, every, waiting, rupees, chg, pct, spark, esc, px } from "./kit.js";

const UNIVERSE = [["nse", "All NSE shares"], ["fo", "Shares with futures"], ["nifty50", "Nifty 50"], ["nifty100", "Nifty 100"], ["nifty200", "Nifty 200"], ["nifty500", "Nifty 500"], ["niftymidcap150", "Midcap 150"], ["niftysmallcap250", "Smallcap 250"], ["niftybank", "Nifty Bank"], ["etf", "ETFs"], ["sme", "Small-company market (SME)"], ["bse", "BSE only"]];
const num = (d, tail = "") => (v) => (v == null || !Number.isFinite(v) ? "–" : `${v.toFixed(d)}${tail}`);
// key, heading, what it means, how it is shown
const COLS = [
  ["t", "Share", "Name", (r) => `<b>${esc(r.t)}</b><span class="nm">${esc(r.n)}</span>`, "l"], ["p", "Price", "Last price", (r) => px(r)], ["chg", "Change", "Change today", (r) => chg(r.chg)], ["sp", "30 days", "Last 30 closes", (r) => spark(r.sp, 60, 22)],
  ["vr", "Volume", "Volume against its 20-day average", (r) => num(1, "×")(r.vr)], ["to", "Traded", "Money traded today", (r) => rupees(r.to)], ["dp", "Delivered", "Share of volume bought to keep", (r) => num(0, "%")(r.dp)], ["rsi", "RSI", "14-day relative strength index", (r) => num(0)(r.rsi)],
  ["r21", "1 month", "Return over 21 trading days", (r) => chg(r.r21, 1)], ["r63", "3 months", "Return over 63 trading days", (r) => chg(r.r63, 1)], ["rs", "Strength", "Rank against every other share, 1 to 99", (r) => num(0)(r.rs)], ["fhi", "From high", "Distance from the 52-week high", (r) => pct(r.fhi, 0)],
  ["cap", "Market value", "Price times all shares", (r) => rupees(r.cap)], ["sec", "Sector", "Industry group", (r) => `<span class="nm" style="font-size:inherit;max-width:150px">${esc(r.sec || "–")}</span>`, "l"], ["sig", "Signals", "What stood out today", (r) => (r.sig || []).slice(0, 2).map((s) => `<span class="tag">${esc(SIGNAL[s] || s)}</span>`).join(" ") + (r.sig?.length > 2 ? ` <span class="muted">+${r.sig.length - 2}</span>` : ""), "l"],
];
const ROW = 40;

export function scanner(el, app, arg) {
  const saved = (app.state.scanner ||= {}), mine = (app.state.scans ||= []);
  const first = PRESETS.find((p) => p.id === arg?.preset);
  let q = first?.q ?? saved.q ?? "", uni = (first ? "nse" : saved.uni) || "nse", sort = first?.sort || saved.sort || "to", dir = first ? first.dir || -1 : saved.dir || -1, sector = first ? "" : saved.sector || "", data = null, shown = [], dead = false, from = -1;
  el.innerHTML = waiting("Getting every share ready…");

  const ex = () => (uni === "bse" ? "BSE" : "NSE");
  const load = async () => { const want = ex(), got = await api.indiaScan(want); if (want === ex()) data = { ex: want, ...got }; };
  const inUni = (r) => (uni === "nse" ? r.k === "stock" : uni === "etf" || uni === "sme" ? r.k === uni : uni === "fo" ? r.fo : uni === "bse" ? true : data.members[uni]?.includes(r.t));
  const save = () => { Object.assign(saved, { q, uni, sort, dir, sector }); app.persist(); };

  const frame = () => {
    el.innerHTML = `<div class="scan"><div class="pg-head" style="margin-bottom:12px"><div><h1>Scanner</h1><p id="scCount"></p></div><div class="spacer"></div><select class="in" id="scUni" aria-label="Which shares">${opts(UNIVERSE, uni)}</select><select class="in" id="scSec" aria-label="Sector"></select><button class="btn" id="scList">Make a watchlist</button><button class="btn" id="scCsv">Download CSV</button></div>
      <div class="chips" id="scChips"></div>
      <div class="ask"><input type="text" id="scQ" value="${esc(q)}" placeholder="Describe what you want: rsi < 30 and volume > 2x and sector is bank" aria-label="Scan rule" spellcheck="false" autocomplete="off"><button class="btn" id="scSave">Save scan</button><button class="btn" id="scHelp">What can I write?</button></div>
      <p class="note" id="scMsg" style="margin:-4px 0 10px" role="status"></p><div class="scan-table" id="scBox" tabindex="0" aria-label="Results"><table class="grid-t"><thead><tr>${COLS.map(([k, n, tip, , l]) => `<th data-k="${k}" class="${l || ""}" title="${esc(tip)}">${n}</th>`).join("")}</tr></thead><tbody id="scRows"></tbody></table></div></div>`;
    $("#scUni", el).onchange = async (e) => { const was = uni; uni = e.target.value; sector = ""; if (data.ex !== ex()) { $("#scMsg", el).textContent = "Loading…"; try { await load(); } catch (err) { app.toast(err.message, "err"); uni = was; e.target.value = was; } } if (dead) return; sectors(); run(); };
    $("#scSec", el).onchange = (e) => { sector = e.target.value; run(); };
    let t; $("#scQ", el).oninput = (e) => { q = e.target.value; clearTimeout(t); t = setTimeout(run, 220); };
    $("#scChips", el).onclick = (e) => {
      const x = e.target.closest("[data-del]"), c = e.target.closest("[data-p]");
      if (x) { mine.splice(+x.dataset.del, 1); app.persist(); return chips(); }
      if (!c) return;
      const p = [...PRESETS, ...mine][+c.dataset.p], same = q === p.q;
      q = same ? "" : p.q; sort = same ? "to" : p.sort || "to"; dir = same ? -1 : p.dir || -1;
      $("#scQ", el).value = q; run();
    };
    $("thead", el).onclick = (e) => { const k = e.target.closest("[data-k]")?.dataset.k; if (!k || k === "sp" || k === "sig") return; dir = sort === k ? -dir : ["t", "sec"].includes(k) ? 1 : -1; sort = k; run(); };
    $("#scRows", el).onclick = (e) => { const r = e.target.closest("[data-s]"); if (r) app.setSymbol(r.dataset.s); };
    $("#scBox", el).onscroll = () => paint();
    new ResizeObserver(() => { from = -1; paint(); }).observe($("#scBox", el));
    $("#scSave", el).onclick = () => {
      if (!q.trim()) return app.toast("Write or pick a rule first, then save it.");
      const card = app.modal("Save this scan", `<label class="f">Name<input id="scName" maxlength="40" placeholder="My banks scan"></label><p class="note">${esc(q)}</p>`, { foot: '<button class="btn primary" data-ok>Save scan</button>' });
      const ok = () => { const name = $("#scName", card).value.trim(); if (!name) return; mine.push({ id: `m${Date.now()}`, name, about: q, q, sort, dir }); app.persist(); app.closeModal(); chips(); };
      $("[data-ok]", card).onclick = ok; $("#scName", card).onkeydown = (e) => { if (e.key === "Enter") ok(); }; $("#scName", card).focus();
    };
    $("#scHelp", el).onclick = () => app.modal("What you can write", `<p class="note" style="margin-top:0">Join rules with <b>and</b>, <b>or</b>, <b>not</b> and brackets.</p><dl class="kv" style="grid-template-columns:auto 1fr">${HELP.map(([a, b]) => `<dt><code>${esc(a)}</code></dt><dd style="text-align:left">${esc(b)}</dd>`).join("")}</dl>`);
    $("#scCsv", el).onclick = () => { const keys = COLS.map((c) => c[0]).filter((k) => k !== "sp"), cell = (v) => { const s = Array.isArray(v) ? v.join(" ") : String(v ?? ""); return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; }; app.download(`scan-${data.day}.csv`, [["Symbol", "Name", ...COLS.filter((c) => c[0] !== "sp" && c[0] !== "t").map((c) => c[1])].join(","), ...shown.map((r) => [r.s, r.n, ...keys.filter((k) => k !== "t").map((k) => r[k])].map(cell).join(","))].join("\n")); };
    $("#scList", el).onclick = () => { if (!shown.length) return app.toast("There is nothing in the results to add."); const name = [...PRESETS, ...mine].find((p) => p.q === q)?.name || UNIVERSE.find((u) => u[0] === uni)[1], n = Math.min(100, shown.length); app.desk.go("chart"); app.panels.addList(name, shown.slice(0, n).map((r) => r.s)); };
    sectors(); chips(); run();
  };
  const sectors = () => { $("#scSec", el).innerHTML = opts([["", "Every sector"], ...[...new Set(data.rows.filter(inUni).map((r) => r.sec).filter(Boolean))].sort().map((s) => [s, s])], sector); };
  const chips = () => { $("#scChips", el).innerHTML = [...PRESETS, ...mine].map((p, i) => `<button class="chip ${p.q === q ? "on" : ""}" data-p="${i}" title="${esc(p.about)}">${esc(p.name)}</button>${i >= PRESETS.length ? `<button class="tb icon" data-del="${i - PRESETS.length}" title="Delete this scan" aria-label="Delete ${esc(p.name)}" style="width:20px;margin-left:-4px">×</button>` : ""}`).join(""); };
  function run({ keep = false } = {}) {
    let test;
    const box = $("#scQ", el), msg = $("#scMsg", el);
    try { test = parseQuery(q); box.classList.remove("bad"); } catch (e) { box.classList.add("bad"); msg.textContent = e.message; return; }
    msg.textContent = [PRESETS.find((p) => p.q === q)?.about, uni === "bse" ? "Shares listed only on BSE have about five weeks of history here, so rules on 3-month returns, strength, delivery or 52-week levels match nothing" : ""].filter(Boolean).join(". ");
    const v = (r) => r[sort];
    shown = data.rows.filter((r) => inUni(r) && (!sector || r.sec === sector) && test(r)).sort((a, b) => { const x = v(a), y = v(b); if (x == null || y == null) return (x == null) - (y == null); return typeof x === "string" ? dir * x.localeCompare(y) : dir * (x - y); });
    $("#scCount", el).textContent = `${shown.length.toLocaleString("en-IN")} ${shown.length === 1 ? "share" : "shares"}, ${data.live ? (data.covered < data.total * 0.9 ? `live for the ${data.covered} busiest, the rest at the last close` : "live prices") : `${longDay(data.day)}, at the close`}`;
    el.querySelectorAll("thead th").forEach((th) => { th.classList.toggle("on", th.dataset.k === sort); th.setAttribute("aria-sort", th.dataset.k === sort ? (dir > 0 ? "ascending" : "descending") : "none"); });
    if (!keep) $("#scBox", el).scrollTop = 0;
    from = -1; paint(); if (!keep) { chips(); save(); }
  }
  // Only the rows on screen exist, so 3,000 shares scroll as smoothly as 30.
  function paint() {
    const box = $("#scBox", el);
    if (!box) return;
    const a = Math.max(0, Math.floor(box.scrollTop / ROW) - 8), b = Math.min(shown.length, a + Math.ceil((box.clientHeight || 700) / ROW) + 18);
    if (a === from) return;
    from = a;
    const pad = (h) => (h > 0 ? `<tr style="height:${h}px" aria-hidden="true"><td colspan="${COLS.length}" style="height:${h}px;padding:0;border:0"></td></tr>` : "");
    $("#scRows", el).innerHTML = shown.length ? pad(a * ROW) + shown.slice(a, b).map((r) => `<tr data-s="${esc(r.s)}">${COLS.map(([, , , f, l]) => `<td class="${l || ""}">${f(r)}</td>`).join("")}</tr>`).join("") + pad((shown.length - b) * ROW) : `<tr><td class="l" colspan="${COLS.length}"><div class="empty"><b>No shares match.</b>Loosen a number, or pick a wider group.</div></td></tr>`;
  }

  const start = async () => { try { await load(); if (!dead) frame(); } catch (e) { if (!dead) { el.innerHTML = waiting(e.message); setTimeout(() => !dead && start(), 3000); } } };
  start();
  const stop = every(12000, async () => { if (!data || uni === "bse" || !/open|auction/.test(live.liveStatus()?.india.state || "")) return; await load(); if (!dead) run({ keep: true }); });
  return () => { dead = true; stop(); };
}
