// Side panel (watchlist, alerts, calendar) and bottom panel (tester, screener, heatmap, editor).
import {
  api,
  esc,
  fmtPrice,
  fmtPct,
  fmtNum,
  ticker,
  exchange,
} from "./api.js";
import { INDICATORS, BY_ID } from "../lib/indicators.js";
import { askText, askYes } from "../bridge/ask.js";
import { renderNews, renderSeasonals, renderFinancials } from "./research.js";
import { mountQuantChecks } from "./quantui.js";
import { makeResizable, LIMITS } from "./resize.js";
import { moveSymbol, shownLists, sortSymbols, SORTS } from "./watchlist.js";
import { renderDetails } from "./details.js";
import { spark } from "./viz.js";
import * as live from "./live.js";
import {
  backtest,
  tradesCsv,
  EXAMPLE_STRATEGIES,
  OPS,
  magnifierTf,
} from "../lib/backtest.js";
import { parseTf } from "../lib/series.js";
import { chartLocale } from "../lib/look.js";

const $ = (s, el = document) => el.querySelector(s);
const LW = window.LightweightCharts;
const css = (n) =>
  getComputedStyle(document.documentElement).getPropertyValue(n).trim();


// ---------- operand picker (shared by tester, alerts, screener scans) ----------
const PRICE = [
  "close",
  "open",
  "high",
  "low",
  "volume",
  "hl2",
  "hlc3",
  "ohlc4",
];
const OP_LABEL = {
  ">": "is above",
  "<": "is below",
  ">=": "is at or above",
  "<=": "is at or below",
  crossesAbove: "crosses above",
  crossesBelow: "crosses below",
  crosses: "crosses",
};
const outputsOf = (def) => [
  ...def.outputs.map((o) => o.key),
  ...(def.id === "supertrend" ? ["direction"] : []),
];
const mainInput = (def) =>
  (def.inputs || []).find((i) => i.type === "int" || i.type === "float");

function operandHtml(o) {
  const val =
    o.kind === "line"
      ? "l"
      : o.kind === "value"
        ? "v"
        : o.kind === "price"
          ? `p:${o.field}`
          : `i:${o.id}`;
  const opts = [
    o.kind === "line" ? `<option value="l" selected>${esc(o.label || "Drawn line")}</option>` : "",
    `<optgroup label="Price">${PRICE.map((f) => `<option value="p:${f}" ${val === `p:${f}` ? "selected" : ""}>${f === "close" ? "Price (close)" : f}</option>`).join("")}</optgroup>`,
    `<option value="v" ${val === "v" ? "selected" : ""}>Value</option>`,
    `<optgroup label="Indicators">${INDICATORS.filter((d) => d.outputs.length)
      .map(
        (d) =>
          `<option value="i:${esc(d.id)}" ${val === `i:${d.id}` ? "selected" : ""}>${esc(d.name)}</option>`,
      )
      .join("")}</optgroup>`,
  ].join("");
  let extra = "";
  if (o.kind === "value")
    extra = `<input class="num" data-v type="number" step="any" value="${o.v ?? 0}">`;
  if (o.kind === "ind") {
    const def = BY_ID[o.id];
    const mi = def && mainInput(def);
    if (mi)
      extra += `<input class="num" data-p="${mi.key}" type="number" step="any" title="${esc(mi.label)}" value="${o.params?.[mi.key] ?? mi.default}">`;
    const outs = def ? outputsOf(def) : [];
    if (outs.length > 1)
      extra += `<select data-out>${outs.map((k) => `<option ${k === o.output ? "selected" : ""}>${k}</option>`).join("")}</select>`;
  }
  const lineData = o.kind === "line" ? ` data-line="${esc(JSON.stringify(o.line))}" data-label="${esc(o.label || "Drawn line")}"` : "";
  return `<span class="operand"${lineData}><select data-kind>${opts}</select>${extra}</span>`;
}

function readOperand(span) {
  const k = span.querySelector("[data-kind]").value;
  if (k === "l") return { kind: "line", line: JSON.parse(span.dataset.line), label: span.dataset.label };
  if (k === "v")
    return {
      kind: "value",
      v: Number(span.querySelector("[data-v]")?.value || 0),
    };
  if (k.startsWith("p:")) return { kind: "price", field: k.slice(2) };
  const id = k.slice(2),
    def = BY_ID[id];
  const params = {};
  const p = span.querySelector("[data-p]");
  if (p) params[p.dataset.p] = Number(p.value);
  return {
    kind: "ind",
    id,
    params,
    output: span.querySelector("[data-out]")?.value || outputsOf(def)[0],
  };
}

function ruleHtml(r) {
  return `<div class="rule">${operandHtml(r.left)}<select data-op>${OPS.map((o) => `<option value="${o}" ${o === r.op ? "selected" : ""}>${OP_LABEL[o]}</option>`).join("")}</select>${operandHtml(r.right)}<button class="x" title="Remove">&times;</button></div>`;
}

function bindRules(container, onChange = () => {}) {
  container.addEventListener("change", (e) => {
    const span = e.target.closest(".operand");
    if (span && e.target.matches("[data-kind]")) {
      const k = e.target.value;
      const o =
        k === "v"
          ? { kind: "value", v: 0 }
          : k.startsWith("p:")
            ? { kind: "price", field: k.slice(2) }
            : {
                kind: "ind",
                id: k.slice(2),
                params: {},
                output: outputsOf(BY_ID[k.slice(2)])[0],
              };
      span.outerHTML = operandHtml(o);
    }
    onChange();
  });
  container.addEventListener("click", (e) => {
    if (e.target.matches(".rule .x")) {
      e.target.closest(".rule").remove();
      onChange();
    }
  });
}

const readRules = (container) =>
  [...container.querySelectorAll(".rule")].map((r) => {
    const ops = r.querySelectorAll(".operand");
    return {
      left: readOperand(ops[0]),
      op: r.querySelector("[data-op]").value,
      right: readOperand(ops[1]),
    };
  });

function compileRules(groups) {
  const indicators = {};
  const ref = (o) => {
    if (o.kind === "line") return { line: o.line };
    if (o.kind === "value") return Number(o.v);
    if (o.kind === "price") return o.field;
    const key = `${o.id}_${Object.values(o.params || {}).join("_")}`.replace(
      /[^a-z0-9_]/gi,
      "_",
    );
    indicators[key] = { id: o.id, params: o.params || {} };
    return `${key}.${o.output}`;
  };
  const out = { indicators };
  for (const [name, rules] of Object.entries(groups))
    out[name] = rules.map((r) => ({
      left: ref(r.left),
      op: r.op,
      right: ref(r.right),
    }));
  return out;
}

function toOperand(x, indicators) {
  if (x && typeof x === "object" && x.line) return { kind: "line", line: x.line, label: "Drawn line" };
  if (typeof x === "number") return { kind: "value", v: x };
  if (PRICE.includes(x)) return { kind: "price", field: x };
  const [k, out] = String(x).split(".");
  const s = indicators[k];
  const def = BY_ID[s?.id];
  if (!def) return { kind: "value", v: 0 };
  return {
    kind: "ind",
    id: s.id,
    params: { ...(s.params || {}) },
    output: out || s.output || outputsOf(def)[0],
  };
}

const defaultRule = () => ({
  left: { kind: "price", field: "close" },
  op: "crossesAbove",
  right: { kind: "ind", id: "ema", params: { length: 50 }, output: "value" },
});

// ==========================================================================================
export function initPanels(app) {
  const side = $("#sideBody"),
    bottom = $("#bottomBody"),
    bottomEl = $("#bottom");
  let sideTab = "watchlist",
    bottomTab = "tester";
  const P = {};
  const redraw = () => { if (bottomTab === "heatmap" && !bottomEl.classList.contains("collapsed")) drawHeatmap(); };
  makeResizable(bottomEl, bottomEl.parentElement, { axis: "y", key: "bottom-height", limits: LIMITS.bottom, onResize: redraw });
  makeResizable($(".side"), $(".main"), { axis: "x", key: "side-width", limits: LIMITS.side });

  // ---------- tabs ----------
  $("#sideTabs").onclick = (e) => {
    const t = e.target.dataset.tab;
    if (t) showSide(t);
  };
  $("#bottomTabs").onclick = (e) => {
    const t = e.target.closest("[data-tab]")?.dataset.tab;
    if (t) showBottom(t, true);
  };
  $("#bottomToggle").onclick = () => {
    bottomEl.classList.toggle("collapsed");
    if (!bottomEl.classList.contains("collapsed")) renderBottom();
  };

  function showSide(t) {
    sideTab = t;
    document
      .querySelectorAll("#sideTabs button")
      .forEach((b) => b.classList.toggle("active", b.dataset.tab === t));
    renderSide();
  }
  function showBottom(t, toggle = false) {
    if (
      toggle &&
      t === bottomTab &&
      !bottomEl.classList.contains("collapsed")
    ) {
      bottomEl.classList.add("collapsed");
      return;
    }
    bottomTab = t;
    bottomEl.classList.remove("collapsed");
    document
      .querySelectorAll("#bottomTabs [data-tab]")
      .forEach((b) => b.classList.toggle("active", b.dataset.tab === t));
    renderBottom();
  }
  const renderSide = () => {
    side.dataset.tab = sideTab;
    delete side.dataset.det;
    side.onclick = null;
    ({
      details: () => renderDetails(side, app),
      watchlist: renderWatchlist,
      alerts: renderAlerts,
      calendar: renderCalendar,
      news: () => renderNews(side, app),
    })[sideTab]();
  };
  const renderBottom = () => {
    if (!bottomEl.classList.contains("collapsed"))
      ({
        tester: renderTester,
        screener: renderScreener,
        heatmap: renderHeatmap,
        seasonals: () => renderSeasonals(bottom, app),
        financials: () => renderFinancials(bottom, app),
        editor: renderEditor,
      })[bottomTab]();
  };

  // ======================= WATCHLIST =======================
  let quotes = {};
  // Little lines in the list: the last 30 daily closes, fetched once per symbol.
  const lines = {}, asked = new Set();
  async function loadLines(syms) {
    const want = syms.filter((s) => !asked.has(s)).slice(0, 200);
    if (!want.length) return;
    want.forEach((s) => asked.add(s));
    try { Object.assign(lines, await api.sparks(want)); } catch { /* no lines */ }
    // Coins come from their own exchange; anything that didn't answer is asked for again in a minute.
    for (const s of want.filter((x) => !lines[x])) {
      if (/^(NSE|BSE|US|YAHOO):/.test(s)) setTimeout(() => asked.delete(s), 60000);
      else try { lines[s] = (await api.candles(s, "1D", 30)).candles.map((b) => b.close); } catch { /* no line */ }
    }
    if (sideTab === "watchlist") drawRows();
  }
  // Live prices land on the row itself, so nothing else on screen is redrawn.
  live.onTicks((list) => {
    for (const q of list) {
      const old = quotes[q.s];
      if (!old) continue;
      const was = old.price;
      quotes[q.s] = { ...old, price: q.p, changePct: q.c ?? old.changePct };
      if (sideTab !== "watchlist") continue;
      for (const row of side.querySelectorAll(`.wl-row[data-sym="${CSS.escape(q.s)}"]`)) {
        const px = row.querySelector(".px"), ch = row.querySelector(".chg"), next = fmtPrice(q.p);
        if (px.textContent !== next) {
          px.textContent = next;
          row.classList.remove("flash-up", "flash-down");
          void row.offsetWidth;
          row.classList.add(q.p >= was ? "flash-up" : "flash-down");
        }
        ch.textContent = fmtPct(quotes[q.s].changePct);
        ch.className = `chg ${quotes[q.s].changePct >= 0 ? "up" : "down"}`;
      }
    }
  });
  function wlSymbols() {
    return app.state.watchlists[app.state.activeWatchlist] || [];
  }
  const showAll = () => !!app.state.watchlistShowAll;
  function renderWatchlist() {
    const names = Object.keys(app.state.watchlists);
    side.innerHTML = `<div class="wl-head"><select class="in" id="wlSel"><option value="" ${showAll() ? "selected" : ""}>All lists</option>${names.map((n) => `<option ${!showAll() && n === app.state.activeWatchlist ? "selected" : ""}>${esc(n)}</option>`).join("")}</select><button class="btn small" id="wlReady" title="Add a ready-made list, such as the Nifty 50">Ready-made</button><button class="btn small" id="wlNew" title="New list">+ List</button><button class="btn small" id="wlDel" title="Delete this list">Delete</button></div>
      <div class="wl-add"><input class="in" id="wlAdd" type="search" placeholder="Add a share…" title="Add a share to ${esc(app.state.activeWatchlist)}" aria-label="Add a share to ${esc(app.state.activeWatchlist)}" role="combobox" aria-expanded="false" aria-controls="wlHits" autocomplete="off" autocorrect="off" spellcheck="false" style="flex:1;min-width:0"><select class="in" id="wlSort" style="width:auto" title="Sort the list">${Object.entries(SORTS).map(([k, l]) => `<option value="${k}" ${k === (app.state.watchlistSort || "own") ? "selected" : ""}>${l}</option>`).join("")}</select><div class="list wl-hits hidden" id="wlHits" role="listbox"></div></div><div id="wlRows"></div>`;
    $("#wlSel").onchange = (e) => {
      app.state.watchlistShowAll = !e.target.value;
      if (e.target.value) app.state.activeWatchlist = e.target.value;
      app.persist();
      renderWatchlist();
      refreshQuotes();
    };
    $("#wlSort").onchange = (e) => {
      app.state.watchlistSort = e.target.value;
      app.persist();
      drawRows();
    };
    $("#wlNew").onclick = async () => {
      const n = (await askText("Name for the new list:"))?.trim();
      if (!n || app.state.watchlists[n]) return;
      app.state.watchlists[n] = [];
      app.state.activeWatchlist = n;
      app.persist();
      renderWatchlist();
    };
    $("#wlReady").onclick = () => P.readyLists();
    $("#wlDel").onclick = async () => {
      if (names.length < 2) return app.toast("Keep at least one list.");
      if (!(await askYes(`Delete the list "${app.state.activeWatchlist}"?`))) return;
      delete app.state.watchlists[app.state.activeWatchlist];
      app.state.activeWatchlist = Object.keys(app.state.watchlists)[0];
      app.persist();
      renderWatchlist();
    };
    // Typing shows matching shares; a click or Enter adds one, and the box stays ready for the next.
    const box = $("#wlAdd"), hits = $("#wlHits");
    let found = [], sel = 0, typed;
    const drawHits = () => {
      const has = new Set(wlSymbols()), open = !!box.value.trim() && document.activeElement === box && found.length > 0;
      hits.innerHTML = found.map((x, i) => `<div class="item ${i === sel ? "sel" : ""}" role="option" aria-selected="${i === sel}" data-i="${i}"><span class="nm"><b>${esc(ticker(x.symbol))}</b> <span class="muted">${esc(x.name || "")}</span></span><span class="meta">${has.has(x.symbol) ? "Added" : esc(x.exchange || "")}</span></div>`).join("");
      hits.classList.toggle("hidden", !open);
      box.setAttribute("aria-expanded", open);
      hits.querySelector(".sel")?.scrollIntoView({ block: "nearest" });
    };
    const add = (id) => {
      const list = wlSymbols();
      if (list.includes(id)) app.toast(`${ticker(id)} is already in ${app.state.activeWatchlist}.`);
      else list.push(id);
      box.value = "";
      found = [];
      clearTimeout(typed);
      drawHits();
      app.persist();
      drawRows();
      refreshQuotes();
    };
    box.oninput = () => {
      clearTimeout(typed);
      found = [];
      const v = box.value.trim();
      if (!v) return drawHits();
      typed = setTimeout(async () => {
        const got = await api.search(v).catch(() => []);
        if (box.value.trim() !== v) return;
        found = got;
        sel = 0;
        drawHits();
      }, 150);
    };
    box.onfocus = drawHits;
    box.onblur = drawHits;
    hits.onmousedown = (e) => e.preventDefault(); // keep typing after a click
    hits.onclick = (e) => { const it = e.target.closest("[data-i]"); if (it) add(found[+it.dataset.i].symbol); };
    box.onkeydown = async (e) => {
      if (e.key === "ArrowDown" || e.key === "ArrowUp") {
        e.preventDefault();
        sel = Math.max(0, Math.min(found.length - 1, sel + (e.key === "ArrowDown" ? 1 : -1)));
        return drawHits();
      }
      if (e.key === "Escape") { box.value = ""; found = []; return drawHits(); }
      const v = box.value.trim();
      if (e.key !== "Enter" || !v) return;
      if (found[sel]) return add(found[sel].symbol);
      // Enter came before the suggestions did: take the best match for what was typed.
      const best = v.includes(":") ? null : (await api.search(v).catch(() => []))[0];
      if (box.value.trim() !== v) return;
      if (best) return add(best.symbol);
      try { add((await api.resolve(v)).id); } catch (err) { app.toast(err.message, "err"); }
    };
    const rows = $("#wlRows");
    rows.onclick = (e) => {
      const head = e.target.closest(".wl-list-head");
      if (head) {
        app.state.activeWatchlist = head.dataset.list;
        app.persist();
        return renderWatchlist();
      }
      const row = e.target.closest(".wl-row");
      if (!row) return;
      if (e.target.closest(".x")) {
        const l = row.dataset.list;
        app.state.watchlists[l] = app.state.watchlists[l].filter((s) => s !== row.dataset.sym);
        app.persist();
        return drawRows();
      }
      app.setSymbol(row.dataset.sym);
    };
    // Drag a row to reorder it, or onto another list (in "All lists") to move it there.
    let dragged = null;
    const clearMarks = () => rows.querySelectorAll(".drop-before,.drop-after,.drop-into").forEach((el) => el.classList.remove("drop-before", "drop-after", "drop-into"));
    const target = (e) => {
      const row = e.target.closest(".wl-row");
      if (row) {
        const r = row.getBoundingClientRect();
        const after = e.clientY > r.top + r.height / 2;
        const next = after ? row.nextElementSibling : row;
        return { el: row, cls: after ? "drop-after" : "drop-before", list: row.dataset.list, before: next?.classList.contains("wl-row") ? next.dataset.sym : undefined };
      }
      const sec = e.target.closest(".wl-list");
      return sec && { el: sec, cls: "drop-into", list: sec.dataset.list };
    };
    rows.ondragstart = (e) => {
      const row = e.target.closest(".wl-row");
      if (!row) return;
      dragged = { sym: row.dataset.sym, list: row.dataset.list };
      e.dataTransfer.effectAllowed = "move";
      e.dataTransfer.setData("text/plain", row.dataset.sym);
      row.classList.add("dragging");
    };
    rows.ondragover = (e) => {
      const t = dragged && target(e);
      if (!t) return;
      e.preventDefault();
      clearMarks();
      t.el.classList.add(t.cls);
    };
    rows.ondragleave = (e) => { if (!rows.contains(e.relatedTarget)) clearMarks(); };
    rows.ondrop = (e) => {
      const t = dragged && target(e);
      clearMarks();
      if (!t) return;
      e.preventDefault();
      if (moveSymbol(app.state.watchlists, dragged.list, dragged.sym, t.list, t.before)) {
        app.persist();
        drawRows();
      }
    };
    rows.ondragend = () => { dragged = null; clearMarks(); rows.querySelector(".dragging")?.classList.remove("dragging"); };
    drawRows();
  }
  P.addList = (name, syms) => {
    let n = name;
    for (let i = 2; app.state.watchlists[n]; i++) n = `${name} ${i}`;
    app.state.watchlists[n] = [...syms];
    app.state.activeWatchlist = n;
    app.state.watchlistShowAll = false;
    app.persist();
    showSide("watchlist");
    refreshQuotes();
    app.toast(`Added the list “${n}” with ${syms.length} symbols.`);
  };
  // Index members as a watchlist, from the exchange's own list.
  P.readyLists = async () => {
    let m;
    try { m = (await api.indiaScan()).members; } catch (e) { return app.toast(e.message, "err"); }
    const sets = [["Nifty 50", m.nifty50], ["Nifty Bank", m.niftybank], ["Nifty Next 50", m.niftynext50]].filter(([, l]) => l?.length).map(([n, l]) => [n, l.map((t) => `NSE:${t}`)]);
    sets.push(["World markets", ["NSE:NIFTY", "BSE:SENSEX", "YAHOO:^GSPC", "YAHOO:^IXIC", "YAHOO:^DJI", "YAHOO:^FTSE", "YAHOO:^N225", "YAHOO:^HSI", "YAHOO:CL=F", "FX:XAUUSD", "YAHOO:INR=X", "BINANCE:BTCUSDT"]]);
    const card = app.modal("Ready-made lists", `<div class="list">${sets.map(([n, l], i) => `<div class="item" data-i="${i}"><b>${esc(n)}</b><span class="meta">${l.length} symbols</span></div>`).join("")}</div>`);
    card.querySelector(".list").onclick = (e) => { const it = e.target.closest("[data-i]"); if (it) { app.closeModal(); P.addList(...sets[+it.dataset.i]); } };
  };
  function drawRows() {
    const box = $("#wlRows");
    if (!box) return;
    const cur = app.active?.cfg.symbol;
    const by = app.state.watchlistSort || "own";
    const own = by === "own";
    const row = (s, l) => {
      const q = quotes[s] || {};
      const price = app.prices[s] ?? q.price;
      return `<div class="wl-row ${s === cur ? "current" : ""}" draggable="${own}" data-sym="${esc(s)}" data-list="${esc(l)}" title="${own ? "Drag to reorder" : "Pick My order to drag rows"}"><span class="who"><span class="sym">${esc(ticker(s))} <span class="ex">${esc(exchange(s))}</span></span><span class="nm">${esc(q.name || "")}</span></span>${spark(lines[s], 54, 22)}<span class="num"><span class="px">${fmtPrice(price)}</span><span class="chg ${q.changePct >= 0 ? "up" : "down"}">${fmtPct(q.changePct)}</span></span><button class="x" title="Remove"><svg viewBox="0 0 24 24"><path d="M6 6l12 12M18 6L6 18"/></svg></button></div>`;
    };
    const lists = app.state.watchlists;
    box.innerHTML = shownLists(lists, app.state.activeWatchlist, showAll())
      .map((l) => {
        const head = showAll() ? `<div class="wl-list-head ${l === app.state.activeWatchlist ? "active" : ""}" data-list="${esc(l)}" title="Add new symbols to this list">${esc(l)} <span class="muted">${lists[l].length}</span></div>` : "";
        const body = sortSymbols(lists[l], by, { ...quotes, ...Object.fromEntries(lists[l].filter((s) => app.prices[s] != null).map((s) => [s, { ...quotes[s], price: app.prices[s] }])) }, ticker).map((s) => row(s, l)).join("") || `<div class="pad hint-text">${showAll() ? "Empty. Drag a symbol here." : "Empty list. Add a symbol above."}</div>`;
        return `<div class="wl-list" data-list="${esc(l)}">${head}${body}</div>`;
      })
      .join("");
  }
  async function refreshQuotes() {
    const shown = shownLists(app.state.watchlists, app.state.activeWatchlist, showAll()).flatMap((l) => app.state.watchlists[l]);
    const syms = [...new Set(shown)];
    live.show("watchlist", syms);
    if (!syms.length) return;
    loadLines(shown);
    try {
      const q = await api.quotes(syms);
      for (const [s, v] of Object.entries(q))
        if (v.price) { quotes[s] = v; app.onPrice(s, v.price); }
      if (sideTab === "watchlist") drawRows();
    } catch {
      /* offline */
    }
  }
  setInterval(refreshQuotes, 5000);
  refreshQuotes();

  // ======================= ALERTS =======================
  async function renderAlerts() {
    side.innerHTML =
      '<div class="pad row-flex"><button class="btn primary" id="alNew">New alert</button><button class="btn" id="alPerm">Desktop notifications</button></div><div id="alList"></div><h4 class="pad" style="margin:0;padding-bottom:0">Recent</h4><div id="alLog"></div>';
    $("#alNew").onclick = () => openAlertDialog();
    const perm = $("#alPerm");
    if (!("Notification" in window) || Notification.permission === "granted")
      perm.remove();
    else
      perm.onclick = () =>
        Notification.requestPermission().then(() => renderAlerts());
    const [list, log] = await Promise.all([api.alertList(), api.alertLog()]);
    if (!$("#alList")) return; // another tab was opened meanwhile
    $("#alList").innerHTML =
      list
        .map(
          (a) =>
            `<div class="card" data-id="${a.id}"><div class="top"><div><b>${a.watchlist ? `Watchlist: ${esc(a.watchlist)}` : esc(ticker(a.symbol))}</b> <span class="muted">${esc(a.tf)}</span><div>${esc(describeAlert(a))}</div><div class="sub">${a.active ? "Active" : "Stopped"} · ${{ once: "only once", oncePerBar: "once per bar", oncePerBarClose: "once per bar close" }[a.trigger] || a.trigger}${a.webhook ? " · webhook" : ""}${a.fired ? ` · fired ${a.fired}x` : ""}</div></div><div class="row-flex" style="flex-wrap:nowrap"><button class="btn small" data-act="toggle">${a.active ? "Stop" : "Restart"}</button><button class="btn small danger" data-act="del">Delete</button></div></div></div>`,
        )
        .join("") ||
      '<div class="pad hint-text">No alerts yet. They are checked while the app is open, even when its window is minimised.</div>';
    $("#alLog").innerHTML =
      log
        .slice(0, 30)
        .map(
          (e) =>
            `<div class="card"><div>${esc(e.text)}</div><div class="sub">${new Date(e.at).toLocaleString()}${e.webhook ? ` · webhook ${esc(e.webhook)}` : ""}</div></div>`,
        )
        .join("") || '<div class="pad hint-text">Nothing has fired yet.</div>';
    $("#alList").onclick = async (e) => {
      const btn = e.target.closest("[data-act]");
      if (!btn) return;
      const id = btn.closest("[data-id]").dataset.id;
      const a = list.find((x) => x.id === id);
      if (btn.dataset.act === "del") await api.removeAlert(id);
      if (btn.dataset.act === "toggle")
        await api.updateAlert(id, {
          active: !a.active,
          lastBar: null,
          lastBars: {},
        });
      renderAlerts();
    };
  }
  function describeAlert(a) {
    if (a.message) return a.message;
    const name = (x) => {
      if (typeof x === "number") return fmtPrice(x);
      if (PRICE.includes(x)) return x === "close" ? "Price" : x;
      const [k, out] = String(x).split(".");
      const s = a.indicators?.[k];
      const def = BY_ID[s?.id];
      return def
        ? `${def.name.replace(/ \(.*\)$/, "")} ${Object.values(s.params || {}).join(" ")}${out && outputsOf(def).length > 1 ? ` ${out}` : ""}`
        : x;
    };
    const conds = a.conditions?.length ? a.conditions : [{ left: a.left, op: a.op, right: a.right }];
    const nm = (x) => (x && typeof x === "object" && x.line ? "your drawn line" : name(x));
    return conds.map((c) => `${nm(c.left)} ${OP_LABEL[c.op] || c.op} ${nm(c.right)}`).join(a.match === "any" ? " or " : " and ");
  }
  function openAlertDialog(preset = {}) {
    const p = app.active;
    const price = p?.shown.at(-1)?.close ?? 0;
    const rules = preset.rules || [preset.rule || {
      left: { kind: "price", field: "close" },
      op: "crossesAbove",
      right: { kind: "value", v: Number(price.toPrecision(6)) },
    }];
    const card = app.modal(
      "Create alert",
      `<div class="form-grid"><label class="field">Symbol<input id="aSym" value="${esc(preset.symbol || p?.cfg.symbol || "")}"></label><label class="field">Check<select id="aScope"><option value="">Just this symbol</option>${Object.keys(app.state.watchlists || {}).map((n) => `<option value="${esc(n)}">Every symbol on ${esc(n)}</option>`).join("")}</select></label><label class="field">Timeframe<input id="aTf" value="${esc(p?.cfg.tf || "1h")}"></label></div>
      <h4>Conditions</h4><div class="rules" id="aRule">${rules.map(ruleHtml).join("")}</div>
      <div class="row-flex"><button class="btn small" id="aAdd">+ Condition</button><label class="field" style="flex-direction:row;align-items:center;gap:6px">Fire when<select id="aMatch"><option value="all">all are true</option><option value="any">any is true</option></select></label><span class="hint-text">Up to 5.</span></div>
      <div class="form-grid"><label class="field">Trigger<select id="aTrig"><option value="once">Only once</option><option value="oncePerBar">Once per bar</option><option value="oncePerBarClose">Once per bar close</option></select></label><label class="field">Message (optional)<input id="aMsg" placeholder="BTC broke out"></label></div>
      <h4>Also send to (optional)</h4><div class="row-flex"><input class="in" id="aHook" placeholder="Discord, Slack or Telegram webhook URL" style="flex:1"><button class="btn" id="aTest">Test</button></div>
      <p class="hint-text">Telegram: https://api.telegram.org/bot&lt;token&gt;/sendMessage?chat_id=&lt;your id&gt;. Alerts are checked every 15 seconds while the app runs.</p>`,
      {
        foot: '<button class="btn primary" id="aOk">Create alert</button>',
        wide: true,
      },
    );
    bindRules(card.querySelector("#aRule"));
    card.querySelector("#aAdd").onclick = () => {
      const box = card.querySelector("#aRule");
      if (box.querySelectorAll(".rule").length >= 5) return app.toast("An alert can have up to 5 conditions.");
      box.insertAdjacentHTML("beforeend", ruleHtml({ left: { kind: "price", field: "close" }, op: ">", right: { kind: "value", v: Number(price.toPrecision(6)) } }));
    };
    card.querySelector("#aTest").onclick = async () => {
      try {
        const r = await api.testWebhook(card.querySelector("#aHook").value.trim());
        app.toast(
          r.ok ? "Test message sent." : `Webhook replied HTTP ${r.status}`,
          r.ok ? "" : "err",
        );
      } catch (e) {
        app.toast(e.message, "err");
      }
    };
    card.querySelector("#aOk").onclick = async () => {
      const rs = readRules(card.querySelector("#aRule"));
      if (!rs.length) return app.toast("Add a condition.", "err");
      const c = compileRules({ rules: rs });
      try {
        const watchlist = card.querySelector("#aScope").value;
        await api.addAlert({
          symbol: card.querySelector("#aSym").value.trim(),
          watchlist: watchlist || undefined,
          tf: card.querySelector("#aTf").value.trim(),
          left: c.rules[0].left,
          op: c.rules[0].op,
          right: c.rules[0].right,
          conditions: c.rules,
          match: card.querySelector("#aMatch").value,
          indicators: c.indicators,
          trigger: card.querySelector("#aTrig").value,
          message: card.querySelector("#aMsg").value.trim(),
          webhook: card.querySelector("#aHook").value.trim(),
        });
        app.closeModal();
        app.toast("Alert created.");
        if ("Notification" in window && Notification.permission === "default")
          Notification.requestPermission();
        showSide("alerts");
      } catch (e) {
        app.toast(e.message, "err");
      }
    };
  }

  // ======================= CALENDAR =======================
  let calFilter = "High", calView = "economic", calMine = false;
  async function renderCalendar() {
    side.innerHTML = `<div class="pad row-flex"><select class="in" id="calV"><option value="economic">Economic</option><option value="earnings">Earnings</option><option value="dividends">Dividends</option></select><span class="spacer"></span>${
      calView === "economic"
        ? '<select class="in" id="calF"><option value="all">All</option><option value="Medium">Medium + high</option><option value="High">High impact</option></select>'
        : `<label class="hint-text"><input type="checkbox" id="calMine" ${calMine ? "checked" : ""}> My watchlists</label>`
    }</div><div id="calList" class="pad hint-text">Loading…</div>`;
    $("#calV").value = calView;
    $("#calV").onchange = (e) => { calView = e.target.value; renderCalendar(); };
    if ($("#calF")) { $("#calF").value = calFilter; $("#calF").onchange = (e) => { calFilter = e.target.value; renderCalendar(); }; }
    if ($("#calMine")) $("#calMine").onchange = (e) => { calMine = e.target.checked; renderCalendar(); };
    const list = $("#calList");
    const dayHead = (label) => `<h4 class="pad" style="margin:0;padding-bottom:0">${esc(label)}</h4>`;
    const fmtDay = (iso) => new Date(`${iso}T12:00:00Z`).toLocaleDateString(undefined, { weekday: "long", day: "numeric", month: "short" });
    const mine = new Set(Object.values(app.state.watchlists || {}).flat());
    try {
      if (calView === "economic") {
        const rows = await api.calendar();
        const keep = (r) => calFilter === "all" || r.impact === "High" || (calFilter === "Medium" && r.impact === "Medium");
        let day = "";
        list.className = "";
        list.innerHTML = rows.filter(keep).map((r) => {
          const d = new Date(r.date);
          const label = d.toLocaleDateString(undefined, { weekday: "long", day: "numeric", month: "short" });
          const head = label !== day ? dayHead((day = label)) : "";
          return `${head}<div class="card"><div class="top"><span><b>${esc(r.country)}</b> ${esc(r.title)}</span><span class="impact-${esc(r.impact)}">${esc(r.impact)}</span></div><div class="sub">${d.toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit" })}${r.forecast ? ` · forecast ${esc(r.forecast)}` : ""}${r.previous ? ` · previous ${esc(r.previous)}` : ""}</div></div>`;
        }).join("") || '<div class="pad hint-text">Nothing at this impact level this week.</div>';
        return;
      }
      const rows = (await (calView === "earnings" ? api.earnings(5) : api.dividends(5))).filter((r) => !calMine || mine.has(r.symbol));
      rows.sort((x, y) => x.date.localeCompare(y.date) || (mine.has(y.symbol) - mine.has(x.symbol)) || (y.marketCap || 0) - (x.marketCap || 0));
      let day = "";
      list.className = "";
      list.innerHTML = rows.slice(0, 250).map((r) => {
        const head = r.date !== day ? dayHead(fmtDay((day = r.date))) : "";
        const star = mine.has(r.symbol) ? ' <span class="up" title="On your watchlist">●</span>' : "";
        const sub = calView === "earnings"
          ? `${esc(r.when)}${r.epsForecast ? ` · EPS forecast ${esc(r.epsForecast)}` : ""}${r.lastYearEps ? ` · last year ${esc(r.lastYearEps)}` : ""}${r.marketCap ? ` · cap ${fmtNum(r.marketCap)}` : ""}`
          : `${r.amount != null ? `${fmtPrice(r.amount)} a share` : ""}${r.payDate ? ` · paid ${esc(r.payDate)}` : ""}${r.annual ? ` · ${fmtPrice(r.annual)} a year` : ""}`;
        return `${head}<div class="card cal-row" data-sym="${esc(r.symbol)}" style="cursor:pointer"><div class="top"><span><b>${esc(r.ticker)}</b>${star} <span class="muted">${esc((r.name || "").slice(0, 34))}</span></span></div><div class="sub">${sub}</div></div>`;
      }).join("") || `<div class="pad hint-text">${calMine ? "None of your watchlist symbols in the next five trading days." : "Nothing listed for the next five trading days."}</div>`;
      list.onclick = (e) => { const row = e.target.closest(".cal-row"); if (row) app.setSymbol(row.dataset.sym); };
    } catch (e) {
      list.textContent = `Calendar unavailable: ${e.message}`;
    }
  }

  // ======================= STRATEGY TESTER =======================
  let lastResult = null,
    equityChart = null;
  const tState = {
    groups: null,
    settings: {
      direction: "long",
      stopLossPct: 0,
      takeProfitPct: 0,
      trailingStopPct: 0,
      exitMatch: "all",
      maxBarsInTrade: 0,
      initialCapital: 10000,
      positionPct: 100,
      feePct: 0.1,
      slippagePct: 0.05,
      spreadPct: 0,
      intrabar: "worst",
    },
  };
  // Imported strategies are text from anywhere: settings come back as plain numbers or a known option.
  const cleanSetting = (k, v) =>
    k === "intrabar" ? (["worst", "ohlc", "magnifier"].includes(v) ? v : "worst") : Number(v) || 0;
  function strategyToUi(s) {
    const ind = s.indicators || {};
    const g = (k) =>
      (s[k] || []).map((r) => ({
        left: toOperand(r.left, ind),
        op: r.op,
        right: toOperand(r.right, ind),
      }));
    tState.groups = {
      entryLong: g("entryLong"),
      exitLong: g("exitLong"),
      entryShort: g("entryShort"),
      exitShort: g("exitShort"),
    };
    for (const k of ["stopLossPct", "takeProfitPct", "trailingStopPct", "maxBarsInTrade"])
      tState.settings[k] = cleanSetting(k, s[k] || 0);
    tState.settings.exitMatch = s.exitMatch === "any" ? "any" : "all";
  }
  if (!tState.groups) strategyToUi(EXAMPLE_STRATEGIES["EMA cross (9/21)"]);

  function readTester() {
    const groups = {};
    for (const k of ["entryLong", "exitLong", "entryShort", "exitShort"])
      groups[k] = readRules(bottom.querySelector(`[data-g="${k}"]`));
    tState.groups = groups;
    bottom.querySelectorAll("[data-s]").forEach((el) => {
      tState.settings[el.dataset.s] =
        el.type === "number" ? Number(el.value) : el.value;
    });
    return { ...compileRules(groups), ...tState.settings };
  }

  function renderTester() {
    const group = (k, title) =>
      `<h4>${title}</h4><div class="rules" data-g="${k}">${(tState.groups[k] || []).map(ruleHtml).join("")}</div><button class="btn small" data-add="${k}">+ Condition</button>`;
    const num = (k, label, step = "any") =>
      `<label class="field">${label}<input data-s="${k}" type="number" step="${step}" value="${esc(tState.settings[k])}"></label>`;
    const saved = Object.keys(app.state.strategies || {});
    bottom.innerHTML = `<div class="tester"><div class="left">
      <div class="row-flex"><select class="in" id="tPreset"><option value="">Load a strategy…</option><optgroup label="Examples">${Object.keys(
        EXAMPLE_STRATEGIES,
      )
        .map((n) => `<option value="ex:${esc(n)}">${esc(n)}</option>`)
        .join(
          "",
        )}</optgroup>${saved.length ? `<optgroup label="Saved">${saved.map((n) => `<option value="sv:${esc(n)}">${esc(n)}</option>`).join("")}</optgroup>` : ""}</select><button class="btn primary" id="tRun">Run on chart</button></div>
      <p class="hint-text">Entry conditions must all be true. Exits can need all of theirs or just one. Leave a section empty to skip it. Signals use the bar's close and fill at the next bar's open.</p>
      ${group("entryLong", "Buy (enter long) when")}${group("exitLong", "Sell (exit long) when")}${group("entryShort", "Enter short when")}${group("exitShort", "Exit short when")}
      <h4>Exits</h4><div class="row-flex"><label class="field">Exit when<select class="in" data-s="exitMatch"><option value="all"${tState.settings.exitMatch === "any" ? "" : " selected"}>all exit conditions are true</option><option value="any"${tState.settings.exitMatch === "any" ? " selected" : ""}>any one exit condition is true</option></select></label>${num("maxBarsInTrade", "Exit after this many bars (0 = off)", 1)}</div>
      <h4>Risk</h4><div class="row-flex">${num("stopLossPct", "Stop loss %")}${num("takeProfitPct", "Take profit %")}${num("trailingStopPct", "Trailing stop %")}</div>
      <h4>Money</h4><div class="row-flex">${num("initialCapital", "Starting capital")}${num("positionPct", "Position size %")}${num("feePct", "Fee % per side")}${num("slippagePct", "Slippage % per side")}${num("spreadPct", "Spread % (bid to ask)")}<button class="btn small" id="tSpread" title="Read the live bid and ask (crypto)">Live spread</button></div>
      <h4>Fills inside a bar</h4><div class="row-flex"><label class="field">Stops and targets<select class="in" data-s="intrabar">${[
        ["worst", "Stop first when a bar touches both (cautious)"],
        ["ohlc", "TradingView's path: open, nearer extreme, far extreme, close"],
        ["magnifier", "Bar magnifier: real lower-timeframe bars inside each bar"],
      ]
        .map(([v, t]) => `<option value="${v}"${tState.settings.intrabar === v ? " selected" : ""}>${t}</option>`)
        .join("")}</select></label></div>
      <h4>Your own data</h4><div class="row-flex"><button class="btn small" id="tImpBars">Import bars (CSV)</button><button class="btn small" id="tImpSig">Import signal (CSV)</button><input type="file" id="tImpFile" accept=".csv,.txt,text/csv" hidden></div>
      <p class="hint-text">Bars: time, open, high, low, close and volume, one symbol per file (an Alpaca export works as it is). They chart as CSV:NAME on their own timeframe and longer. Signal: time and position, 1 long, 0 flat, -1 short, from that bar's close. It loads here as rules, so Run on chart and the quant checks test your strategy as written.</p>
      <div class="row-flex" style="margin-top:12px"><button class="btn" id="tSave">Save strategy</button><button class="btn" id="tJson">Edit as JSON</button></div>
    </div><div class="right" id="tOut"><div class="hint-text">Pick or build a strategy, then press <b>Run on chart</b>. It runs on the active chart's symbol and timeframe.</div></div></div>`;
    for (const k of ["entryLong", "exitLong", "entryShort", "exitShort"])
      bindRules(bottom.querySelector(`[data-g="${k}"]`));
    bottom.querySelectorAll("[data-add]").forEach((b) => {
      b.onclick = () => {
        bottom
          .querySelector(`[data-g="${b.dataset.add}"]`)
          .insertAdjacentHTML("beforeend", ruleHtml(defaultRule()));
      };
    });
    $("#tPreset").onchange = (e) => {
      const v = e.target.value;
      if (!v) return;
      const s = v.startsWith("ex:")
        ? EXAMPLE_STRATEGIES[v.slice(3)]
        : app.state.strategies[v.slice(3)];
      strategyToUi(s);
      tState.name = v.slice(3);
      for (const k of [
        "initialCapital",
        "positionPct",
        "feePct",
        "slippagePct",
        "spreadPct",
        "intrabar",
      ])
        if (s[k] != null) tState.settings[k] = cleanSetting(k, s[k]);
      renderTester();
    };
    $("#tRun").onclick = runTester;
    let impKind = "bars";
    const pickFile = (kind) => {
      impKind = kind;
      $("#tImpFile").value = "";
      $("#tImpFile").click();
    };
    $("#tImpBars").onclick = () => pickFile("bars");
    $("#tImpSig").onclick = () => pickFile("signal");
    $("#tImpFile").onchange = async (e) => {
      const f = e.target.files[0];
      if (!f) return;
      try {
        app.toast(`Reading ${f.name}…`);
        const r = await (impKind === "bars" ? api.importBars : api.importSignal)(f.name, await f.text());
        if (impKind === "bars") {
          const pane = app.active;
          if (pane && parseTf(pane.cfg.tf).seconds < parseTf(r.tf).seconds) pane.cfg.tf = r.tf;
          app.setSymbol(r.symbol);
          app.toast(`Imported ${r.bars.toLocaleString()} ${r.tf} bars as ${r.symbol}${r.skipped ? ` (skipped ${r.skipped} rows with no price)` : ""}. Pick any timeframe from ${r.tf} up.`);
        } else {
          strategyToUi(r.strategy);
          tState.name = `Signal ${r.name}`;
          renderTester();
          app.toast(`Loaded your signal ${r.name}: ${r.changes.toLocaleString()} position changes. Open the bars it was made on, then press Run on chart.`);
        }
      } catch (err) {
        app.toast(err.message, "err");
      }
    };
    $("#tSpread").onclick = async () => {
      const sym = app.active?.cfg.symbol;
      try {
        const r = await api.spread(sym);
        bottom.querySelector('[data-s="spreadPct"]').value = Number(r.spreadPct.toPrecision(2));
        app.toast(`${ticker(r.symbol)} on ${r.source}: bid ${fmtPrice(r.bid)}, ask ${fmtPrice(r.ask)}. Spread set to ${Number(r.spreadPct.toPrecision(2))}%.`);
      } catch (e) {
        app.toast(e.message, "err");
      }
    };
    $("#tSave").onclick = async () => {
      const name = (await askText("Name this strategy:"))?.trim();
      if (!name) return;
      app.state.strategies = {
        ...(app.state.strategies || {}),
        [name]: readTester(),
      };
      app.persist();
      app.toast(`Saved "${name}".`);
    };
    $("#tJson").onclick = () => {
      const card = app.modal(
        "Strategy JSON",
        `<p class="hint-text">Every setting of this strategy as text, to copy or change. Operands: numbers, price fields, indicator keys, or key.output.</p><textarea class="in" id="tJ" rows="22">${esc(JSON.stringify(readTester(), null, 2))}</textarea>`,
        {
          foot: '<button class="btn primary" id="tJOk">Apply</button>',
          wide: true,
        },
      );
      card.querySelector("#tJOk").onclick = () => {
        try {
          const s = JSON.parse(card.querySelector("#tJ").value);
          strategyToUi(s);
          for (const k of [
            "initialCapital",
            "positionPct",
            "feePct",
            "slippagePct",
            "spreadPct",
            "intrabar",
          ])
            if (s[k] != null) tState.settings[k] = cleanSetting(k, s[k]);
          app.closeModal();
          renderTester();
        } catch (e) {
          app.toast(`Invalid JSON: ${e.message}`, "err");
        }
      };
    };
    if (lastResult) showResult(lastResult);
  }

  async function runTester() {
    const p = app.active;
    if (!p?.bars.length)
      return app.toast("The active chart has no data yet.", "err");
    let strat;
    try {
      strat = readTester();
    } catch (e) {
      return app.toast(e.message, "err");
    }
    if (!strat.entryLong.length && !strat.entryShort.length)
      return app.toast("Add at least one entry condition.", "err");
    try {
      const bars = p.replay ? p.bars.slice(0, p.replay.index + 1) : p.bars;
      let subBars = null;
      if (strat.intrabar === "magnifier") {
        const sec = parseTf(p.cfg.tf).seconds;
        const m = magnifierTf(sec, bars.at(-1).time - bars[0].time + sec);
        if (!m) app.toast("This chart is already as fine as the bar magnifier goes, so it uses the OHLC path.");
        else {
          app.toast(`Loading ${m.tf} bars for the bar magnifier…`);
          const span = bars.at(-1).time - bars[0].time + sec;
          const r = await api.candles(p.cfg.symbol, m.tf, Math.ceil(span / m.seconds) + 10);
          subBars = r.candles.filter((c) => c.time >= bars[0].time && c.time < bars.at(-1).time + sec);
        }
      }
      const r = backtest(bars, strat, { subBars });
      lastResult = { ...r, symbol: p.cfg.symbol, tf: p.cfg.tf, bars, strat, subBars };
      p.extraMarkers = r.trades.flatMap((t) => [
        {
          time: t.entryTime,
          position: t.side === "long" ? "belowBar" : "aboveBar",
          shape: t.side === "long" ? "arrowUp" : "arrowDown",
          color: t.side === "long" ? "#2962ff" : "#ff6d00",
          text: t.side === "long" ? "Buy" : "Short",
        },
        {
          time: t.exitTime,
          position: t.side === "long" ? "aboveBar" : "belowBar",
          shape: "circle",
          color: t.pnl >= 0 ? "#089981" : "#f23645",
          text: `${t.pnlPct >= 0 ? "+" : ""}${t.pnlPct.toFixed(1)}%`,
        },
      ]);
      p.render(false);
      showResult(lastResult);
    } catch (e) {
      app.toast(e.message, "err");
    }
  }

  function showResult(r) {
    const out = $("#tOut");
    if (!out) return;
    const s = r.stats;
    const stat = (k, v, cls = "") =>
      `<div class="stat"><div class="k">${k}</div><div class="v ${cls}">${v ?? "—"}</div></div>`;
    const pc = (v) => (v == null ? "—" : `${v >= 0 ? "+" : ""}${v}%`);
    out.innerHTML = `<div class="row-flex"><b>${esc(ticker(r.symbol))} ${esc(r.tf)}</b><span class="hint-text">${r.bars.length} bars · ${new Date(r.bars[0].time * 1000).toLocaleDateString()} to ${new Date(r.bars.at(-1).time * 1000).toLocaleDateString()} · ${esc(s.feesAndSlippage)} · ${esc(s.fills)}</span><span class="spacer"></span><button class="btn small" id="tCsv">Export trades (CSV)</button><button class="btn small" id="tClear">Clear chart marks</button></div>
      <div class="stats">${stat("Net profit", pc(s.netProfitPct), s.netProfitPct >= 0 ? "up" : "down")}${stat("Buy and hold", pc(s.buyHoldPct), s.buyHoldPct >= 0 ? "up" : "down")}${stat("Max drawdown", s.maxDrawdownPct == null ? "—" : `-${s.maxDrawdownPct}%`, "down")}${stat("Trades", s.totalTrades)}${stat("Win rate", s.winRatePct == null ? "—" : `${s.winRatePct}%`)}${stat("Profit factor", s.profitFactor)}${stat("Sharpe", s.sharpe)}${stat("Sortino", s.sortino)}${stat("Avg trade", pc(s.avgTradePct))}${stat("Time in market", s.exposurePct == null ? "—" : `${s.exposurePct}%`)}</div>
      <div class="equity" id="tEq"></div>
      <div id="tQuant"></div>
      <table class="t"><thead><tr><th>Side</th><th>Entry</th><th>Exit</th><th>Entry price</th><th>Exit price</th><th>P&amp;L %</th><th>Bars</th><th class="l">Exit reason</th></tr></thead><tbody>${r.trades
        .slice()
        .reverse()
        .slice(0, 300)
        .map(
          (t) =>
            `<tr data-t="${t.entryTime}"><td>${t.side}</td><td>${new Date(t.entryTime * 1000).toLocaleString()}</td><td>${new Date(t.exitTime * 1000).toLocaleString()}</td><td>${fmtPrice(t.entryPrice)}</td><td>${fmtPrice(t.exitPrice)}</td><td class="${t.pnl >= 0 ? "up" : "down"}">${t.pnlPct.toFixed(2)}%</td><td>${t.bars}</td><td class="l">${esc(t.exitReason)}</td></tr>`,
        )
        .join("")}</tbody></table>`;
    $("#tCsv").onclick = () =>
      app.download(`${ticker(r.symbol)}-${r.tf}-trades.csv`, tradesCsv(r.trades));
    $("#tClear").onclick = () => {
      app.active.extraMarkers = [];
      app.active.render(false);
    };
    equityChart?.remove();
    const el = $("#tEq");
    equityChart = LW.createChart(el, {
      autoSize: true,
      layout: {
        attributionLogo: false,
        background: { type: "solid", color: css("--bg") },
        textColor: css("--text"),
        fontSize: 10,
      },
      grid: {
        vertLines: { visible: false },
        horzLines: { color: css("--grid") },
      },
      rightPriceScale: { borderVisible: false },
      timeScale: { borderVisible: false },
      localization: { locale: chartLocale(navigator.language) },
    });
    const eq = equityChart.addSeries(LW.AreaSeries, {
      lineColor: "#2962ff",
      topColor: "rgba(41,98,255,.3)",
      bottomColor: "rgba(41,98,255,0)",
      lineWidth: 2,
      title: "Strategy",
    });
    eq.setData(r.equity.map((e) => ({ time: e.time, value: e.value })));
    const bh = equityChart.addSeries(LW.LineSeries, {
      color: "#787b86",
      lineWidth: 1,
      title: "Buy & hold",
      priceLineVisible: false,
    });
    const c0 = r.bars[0].close;
    bh.setData(
      r.bars.map((b) => ({
        time: b.time,
        value: (r.strat.initialCapital * b.close) / c0,
      })),
    );
    equityChart.timeScale().fitContent();
    mountQuantChecks($("#tQuant"), r);
  }

  // ======================= SCREENER =======================
  const sc = {
    universe: "crypto",
    rows: [],
    sort: "volume",
    dir: -1,
    filters: {},
    scan: null,
    rule: {
      left: { kind: "ind", id: "rsi", params: { length: 14 }, output: "value" },
      op: "<",
      right: { kind: "value", v: 30 },
    },
    tf: "1D",
  };
  async function loadScreener() {
    $("#scTable").innerHTML = '<div class="pad hint-text">Loading…</div>';
    try {
      sc.rows = await api.screener(sc.universe);
      sc.scan = null;
    } catch (e) {
      sc.rows = [];
      app.toast(e.message, "err");
    }
    drawScreener();
  }
  function filtered() {
    const f = sc.filters;
    const term = (f.q || "").toLowerCase();
    return sc.rows
      .filter(
        (r) =>
          (!term || `${r.ticker} ${r.name}`.toLowerCase().includes(term)) &&
          (f.minPrice == null || r.price >= f.minPrice) &&
          (f.maxPrice == null || r.price <= f.maxPrice) &&
          (f.minChg == null || r.changePct >= f.minChg) &&
          (f.maxChg == null || r.changePct <= f.maxChg) &&
          (f.minVol == null || r.volume >= f.minVol) &&
          (f.minCap == null || (r.marketCap || 0) >= f.minCap) &&
          (!f.sector || r.sector === f.sector) &&
          (!sc.scan || sc.scan[r.symbol]?.pass),
      )
      .sort(
        (a, b) =>
          sc.dir *
          (typeof a[sc.sort] === "string"
            ? a[sc.sort].localeCompare(b[sc.sort])
            : (a[sc.sort] || 0) - (b[sc.sort] || 0)),
      );
  }
  function renderScreener() {
    const sectors = [
      ...new Set(sc.rows.map((r) => r.sector).filter(Boolean)),
    ].sort();
    const n = (k, label, w = 80) =>
      `<label class="field">${label}<input data-f="${k}" type="number" step="any" style="width:${w}px" value="${sc.filters[k] ?? ""}"></label>`;
    bottom.innerHTML = `<div class="pad"><div class="row-flex">
      <label class="field">Market<select id="scU"><option value="crypto">Crypto (USDT pairs)</option><option value="us">US stocks</option><option value="etf">US ETFs</option><option value="india">India (100 largest; every share is in Scanner)</option></select></label>
      <label class="field">Search<input data-f="q" value="${esc(sc.filters.q || "")}" style="width:120px"></label>
      ${n("minPrice", "Price from")}${n("maxPrice", "Price to")}${n("minChg", "Change % from", 70)}${n("maxChg", "Change % to", 70)}${n("minVol", "Min volume", 100)}${["us", "etf"].includes(sc.universe) ? n("minCap", "Min market cap", 110) : ""}
      ${sectors.length > 1 ? `<label class="field">Sector<select data-f="sector"><option value="">All</option>${sectors.map((s) => `<option ${s === sc.filters.sector ? "selected" : ""}>${esc(s)}</option>`).join("")}</select></label>` : ""}
      <button class="btn" id="scRefresh" style="align-self:end">Refresh</button></div>
      <div class="row-flex" style="margin-top:8px"><span class="hint-text">Technical filter:</span><div class="rules" id="scRule" style="margin:0">${ruleHtml(sc.rule)}</div><label class="field">On<select id="scTf">${["1h", "4h", "1D", "1W"].map((t) => `<option ${t === sc.tf ? "selected" : ""}>${t}</option>`).join("")}</select></label><button class="btn primary" id="scScan" style="align-self:end">Scan top 100</button>${sc.scan ? '<button class="btn" id="scClear" style="align-self:end">Clear scan</button>' : ""}</div></div>
      <div id="scTable"></div>`;
    $("#scU").value = sc.universe;
    $("#scU").onchange = (e) => {
      sc.universe = e.target.value;
      sc.filters = {};
      renderScreener();
      loadScreener();
    };
    bottom.querySelectorAll("[data-f]").forEach((el) => {
      el.oninput = () => {
        const v = el.value.trim();
        sc.filters[el.dataset.f] =
          v === "" ? null : el.type === "number" ? Number(v) : v;
        drawScreener();
      };
    });
    bindRules($("#scRule"));
    $("#scRule .x")?.remove();
    $("#scRefresh").onclick = loadScreener;
    $("#scClear") &&
      ($("#scClear").onclick = () => {
        sc.scan = null;
        renderScreener();
      });
    $("#scScan").onclick = async () => {
      const [rule] = readRules($("#scRule"));
      sc.rule = rule;
      sc.tf = $("#scTf").value;
      const c = compileRules({ rules: [rule] });
      const prev = sc.scan;
      sc.scan = null;
      const targets = filtered()
        .sort((a, b) => b.volume - a.volume)
        .slice(0, 100)
        .map((r) => r.symbol);
      sc.scan = prev;
      $("#scScan").textContent = `Scanning ${targets.length}…`;
      try {
        const res = await api.scan({
          symbols: targets,
          tf: sc.tf,
          indicators: c.indicators,
          rules: c.rules,
        });
        sc.scan = Object.fromEntries(res.map((x) => [x.symbol, x]));
        const hits = res.filter((x) => x.pass).length;
        app.toast(`${hits} of ${targets.length} match.`);
      } catch (e) {
        app.toast(e.message, "err");
      }
      renderScreener();
    };
    if (!sc.rows.length) loadScreener();
    else drawScreener();
  }
  function drawScreener() {
    const box = $("#scTable");
    if (!box) return;
    const rows = filtered();
    const cols = [
      ["ticker", "Symbol"],
      ["name", "Name"],
      ["price", "Price"],
      ["changePct", "Change %"],
      ["volume", sc.universe === "crypto" ? "Volume (USDT)" : "Volume"],
      ...(["us", "etf"].includes(sc.universe) ? [["marketCap", "Market cap"]] : []),
      ...(sc.universe !== "crypto" ? [["sector", "Sector"]] : []),
    ];
    box.innerHTML = `<table class="t"><thead><tr>${cols.map(([k, l]) => `<th data-k="${k}" class="${k === "name" || k === "sector" ? "l" : ""}">${l}${sc.sort === k ? (sc.dir < 0 ? " ↓" : " ↑") : ""}</th>`).join("")}</tr></thead><tbody>${rows
      .slice(0, 500)
      .map(
        (r) =>
          `<tr data-s="${esc(r.symbol)}"><td><b>${esc(r.ticker)}</b></td><td class="l muted">${esc((r.name || "").slice(0, 40))}</td><td>${fmtPrice(r.price)}</td><td class="${r.changePct >= 0 ? "up" : "down"}">${fmtPct(r.changePct)}</td><td>${fmtNum(r.volume, 0)}</td>${["us", "etf"].includes(sc.universe) ? `<td>${fmtNum(r.marketCap, 0)}</td>` : ""}${sc.universe !== "crypto" ? `<td class="l muted">${esc(r.sector)}</td>` : ""}</tr>`,
      )
      .join(
        "",
      )}</tbody></table><div class="pad hint-text">${rows.length} match${rows.length === 1 ? "" : "es"}${rows.length > 500 ? " (showing 500)" : ""}. Click a row to open its chart.${["us", "etf"].includes(sc.universe) ? " Live prices for the 200 largest companies; the rest show the last close." : sc.universe === "india" ? " Prices from Yahoo, in rupees. Volume is shares traded today." : ""}</div>`;
    box.querySelector("thead").onclick = (e) => {
      const k = e.target.closest("th")?.dataset.k;
      if (!k) return;
      sc.dir = sc.sort === k ? -sc.dir : -1;
      sc.sort = k;
      drawScreener();
    };
    box.querySelector("tbody").onclick = (e) => {
      const s = e.target.closest("tr")?.dataset.s;
      if (s) app.setSymbol(s);
    };
  }

  // ======================= HEATMAP =======================
  const hm = { universe: "us", size: "marketCap" };
  async function renderHeatmap() {
    bottom.innerHTML = `<div class="pad row-flex"><label class="field">Market<select id="hmU"><option value="us">US stocks (200 largest)</option><option value="crypto">Crypto (100 most traded)</option></select></label><label class="field">Size by<select id="hmS"><option value="marketCap">Market cap</option><option value="volume">Volume</option></select></label><span class="hint-text" style="align-self:end">Colour = today's change. Click a tile to open its chart.</span></div><div class="heatmap-wrap" style="height:calc(100% - 64px)"><canvas id="hmC"></canvas></div>`;
    $("#hmU").value = hm.universe;
    $("#hmS").value = hm.size;
    $("#hmU").onchange = (e) => {
      hm.universe = e.target.value;
      renderHeatmap();
    };
    $("#hmS").onchange = (e) => {
      hm.size = e.target.value;
      drawHeatmap();
    };
    try {
      const rows = await api.screener(hm.universe);
      hm.rows =
        hm.universe === "us"
          ? rows
              .filter((r) => r.marketCap > 0)
              .sort((a, b) => b.marketCap - a.marketCap)
              .slice(0, 200)
          : rows.sort((a, b) => b.volume - a.volume).slice(0, 100);
      drawHeatmap();
    } catch (e) {
      app.toast(e.message, "err");
    }
  }
  function squarify(items, x, y, w, h) {
    const out = [];
    let rest = items.filter((i) => i.value > 0);
    const total = rest.reduce((a, i) => a + i.value, 0);
    if (!total) return out;
    const scale = (w * h) / total;
    let rx = x,
      ry = y,
      rw = w,
      rh = h;
    while (rest.length) {
      const short = Math.min(rw, rh);
      const row = [];
      let best = Infinity;
      for (const it of rest) {
        const test = [...row, it];
        const s = test.reduce((a, i) => a + i.value * scale, 0);
        const max = Math.max(...test.map((i) => i.value * scale)),
          min = Math.min(...test.map((i) => i.value * scale));
        const worst = Math.max(
          (short * short * max) / (s * s),
          (s * s) / (short * short * min),
        );
        if (worst > best) break;
        best = worst;
        row.push(it);
      }
      const area = row.reduce((a, i) => a + i.value * scale, 0);
      const thick = area / short;
      let off = 0;
      for (const it of row) {
        const len = (it.value * scale) / thick;
        if (rw >= rh) out.push({ ...it, x: rx, y: ry + off, w: thick, h: len });
        else out.push({ ...it, x: rx + off, y: ry, w: len, h: thick });
        off += len;
      }
      if (rw >= rh) {
        rx += thick;
        rw -= thick;
      } else {
        ry += thick;
        rh -= thick;
      }
      rest = rest.slice(row.length);
    }
    return out;
  }
  function drawHeatmap() {
    const c = $("#hmC");
    if (!c || !hm.rows) return;
    const dpr = window.devicePixelRatio || 1,
      W = c.clientWidth,
      H = c.clientHeight;
    c.width = W * dpr;
    c.height = H * dpr;
    const ctx = c.getContext("2d");
    ctx.scale(dpr, dpr);
    ctx.clearRect(0, 0, W, H);
    const cap = hm.universe === "us" ? 3 : 8;
    const color = (ch) => {
      const t = Math.max(-1, Math.min(1, ch / cap));
      const base = [66, 69, 80],
        up = [8, 153, 129],
        dn = [242, 54, 69];
      const tgt = t >= 0 ? up : dn,
        k = Math.abs(t);
      return `rgb(${base.map((b, i) => Math.round(b + (tgt[i] - b) * k)).join(",")})`;
    };
    const val = (r) =>
      Math.max(
        1,
        hm.size === "volume"
          ? r.volume * (hm.universe === "us" ? r.price : 1)
          : r.marketCap || r.volume,
      );
    let tiles = [];
    if (hm.universe === "us") {
      const bySector = {};
      for (const r of hm.rows) (bySector[r.sector || "Other"] ||= []).push(r);
      const groups = Object.entries(bySector)
        .map(([name, rs]) => ({
          name,
          value: rs.reduce((a, r) => a + val(r), 0),
          rs,
        }))
        .sort((a, b) => b.value - a.value);
      for (const g of squarify(groups, 0, 0, W, H)) {
        const inner = squarify(
          g.rs
            .map((r) => ({ ...r, value: val(r) }))
            .sort((a, b) => b.value - a.value),
          g.x + 1,
          g.y + 14,
          g.w - 2,
          g.h - 15,
        );
        tiles.push(...inner);
        ctx.fillStyle = css("--panel");
        ctx.fillRect(g.x, g.y, g.w, g.h);
        ctx.fillStyle = css("--muted");
        ctx.font = "600 10px -apple-system, Segoe UI, sans-serif";
        ctx.textBaseline = "top";
        if (g.w > 50)
          ctx.fillText(
            g.name.toUpperCase().slice(0, Math.floor(g.w / 7)),
            g.x + 4,
            g.y + 2,
          );
      }
    } else
      tiles = squarify(
        hm.rows
          .map((r) => ({ ...r, value: val(r) }))
          .sort((a, b) => b.value - a.value),
        0,
        0,
        W,
        H,
      );
    for (const t of tiles) {
      ctx.fillStyle = color(t.changePct);
      ctx.fillRect(t.x + 0.5, t.y + 0.5, t.w - 1, t.h - 1);
      if (t.w > 34 && t.h > 22) {
        const fs = Math.max(10, Math.min(22, Math.sqrt(t.w * t.h) / 5));
        ctx.fillStyle = "#fff";
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.font = `600 ${fs}px -apple-system, Segoe UI, sans-serif`;
        ctx.fillText(
          t.ticker.replace(/USDT$/, ""),
          t.x + t.w / 2,
          t.y + t.h / 2 - (t.h > 40 ? fs * 0.45 : 0),
        );
        if (t.h > 40) {
          ctx.font = `${fs * 0.75}px -apple-system, Segoe UI, sans-serif`;
          ctx.fillText(
            fmtPct(t.changePct),
            t.x + t.w / 2,
            t.y + t.h / 2 + fs * 0.6,
          );
        }
        ctx.textAlign = "left";
      }
    }
    hm.tiles = tiles;
    let tip = document.querySelector(".tip");
    c.onmousemove = (e) => {
      const r = c.getBoundingClientRect(),
        x = e.clientX - r.left,
        y = e.clientY - r.top;
      const t = tiles.find(
        (q) => x >= q.x && x <= q.x + q.w && y >= q.y && y <= q.y + q.h,
      );
      if (!t) {
        tip?.remove();
        tip = null;
        return;
      }
      if (!tip) {
        tip = document.createElement("div");
        tip.className = "tip";
        document.body.appendChild(tip);
      }
      tip.innerHTML = `<b>${esc(t.ticker)}</b> ${esc(t.name || "")}<br>${fmtPrice(t.price)} <span class="${t.changePct >= 0 ? "up" : "down"}">${fmtPct(t.changePct)}</span>${t.marketCap ? `<br>Market cap ${fmtNum(t.marketCap)}` : ""}`;
      tip.style.left = `${e.clientX + 14}px`;
      tip.style.top = `${e.clientY + 14}px`;
    };
    c.onmouseleave = () => {
      tip?.remove();
      tip = null;
    };
    c.onclick = (e) => {
      const r = c.getBoundingClientRect(),
        x = e.clientX - r.left,
        y = e.clientY - r.top;
      const t = tiles.find(
        (q) => x >= q.x && x <= q.x + q.w && y >= q.y && y <= q.y + q.h,
      );
      if (t) app.setSymbol(t.symbol);
    };
  }
  window.addEventListener("resize", () => {
    if (bottomTab === "heatmap") drawHeatmap();
  });

  // ======================= INDICATOR EDITOR =======================
  let draft = null; // what is in the editor, kept while another tab or the other colour theme is on
  const edListHtml = (list) =>
    list.map((c) => `<div class="card" data-file="${esc(c.file)}"><div class="top"><span>${esc(c.file)}</span><span class="row-flex"><button class="btn small" data-act="open">Edit</button><button class="btn small" data-act="add">Add to chart</button><button class="btn small danger" data-act="del">Delete</button></span></div>${c.error ? `<div class="sub down" style="white-space:pre-line">${esc(c.error)}</div>` : ""}</div>`).join("") || '<p class="hint-text">None yet.</p>';
  async function renderEditor() {
    const [list, template] = await Promise.all([api.customList(), fetch("/examples/ema-ribbon-squeeze.js").then((r) => r.text())]);
    if (bottomTab !== "editor") return; // another tab was opened meanwhile
    bottom.innerHTML = `<div class="tester"><div class="left"><div class="row-flex"><button class="btn primary" id="edNew">New indicator</button></div>
      <h4>Your indicators</h4><div id="edList">${edListHtml(list)}</div>
      <p class="hint-text">Each indicator is a small JavaScript file in the app's <code>custom</code> folder. Press New indicator for one to start from. Each one is tried on test bars before it's saved. An indicator is a program that runs inside the app, so only add code you wrote or have read.</p></div>
      <div class="right"><div class="row-flex"><input class="in" id="edName" placeholder="Indicator name" style="flex:1"><button class="btn" id="edSave">Save</button><button class="btn primary" id="edSaveAdd">Save and add to chart</button></div><textarea class="in" id="edCode" spellcheck="false" style="flex:1;min-height:220px"></textarea><div id="edErr" class="down" style="white-space:pre-line"></div></div></div>`;
    const code = $("#edCode");
    const put = (name, src) => { $("#edName").value = name; code.value = src; draft = { name, src }; };
    if (draft) put(draft.name, draft.src);
    else put("EMA ribbon squeeze", template);
    code.oninput = $("#edName").oninput = () => { draft = { name: $("#edName").value, src: code.value }; };
    code.onkeydown = (e) => {
      if (e.key !== "Tab") return;
      e.preventDefault();
      const s = code.selectionStart;
      code.setRangeText("  ", s, code.selectionEnd, "end");
      code.oninput();
    };
    $("#edNew").onclick = () => put("My indicator", template.replace("'EMA ribbon squeeze'", "'My indicator'"));
    const save = async (add) => {
      $("#edErr").textContent = "";
      const name = $("#edName").value.trim() || "indicator";
      const src = code.value;
      try {
        const r = await api.saveCustom(name, src);
        app.toast(`Saved ${r.file}`);
        if (add) app.active.addIndicator(r.id);
        else app.panes.forEach((p) => p.render(false));
        renderEditorList();
      } catch (e) {
        $("#edErr").textContent = e.message;
      }
    };
    $("#edSave").onclick = () => save(false);
    $("#edSaveAdd").onclick = () => save(true);
    $("#edList").onclick = async (e) => {
      const btn = e.target.closest("[data-act]");
      if (!btn) return;
      const file = btn.closest("[data-file]").dataset.file;
      if (btn.dataset.act === "open") put(file.replace(/\.js$/, "").replace(/-/g, " "), await api.customSource(file));
      if (btn.dataset.act === "add") {
        const { id, error } = (await api.customList()).find((c) => c.file === file);
        if (error) app.toast(error, "err");
        else app.active.addIndicator(id);
      }
      if (btn.dataset.act === "del" && (await askYes(`Delete ${file}?`))) {
        await api.removeCustom(file);
        for (const p of app.panes) for (const x of p.cfg.indicators.filter((x) => x.id === `custom:${file.slice(0, -3)}`)) p.removeIndicator(x.uid);
        renderEditorList();
      }
    };
  }
  const renderEditorList = async () => {
    const box = $("#edList");
    if (box) box.innerHTML = edListHtml(await api.customList());
  };

  // ---------- hooks for the app ----------
  P.showBottom = showBottom;
  P.showSide = showSide;
  P.quote = (s) => quotes[s];
  P.openAlertDialog = openAlertDialog;
  let lastSymbol = null;
  P.onActiveChange = () => {
    if (sideTab === "watchlist") drawRows();
    const sym = app.active?.cfg.symbol;
    if (sym !== lastSymbol) {
      lastSymbol = sym;
      if (sideTab === "news") renderNews(side, app);
      if (sideTab === "details") renderDetails(side, app);
      if (!bottomEl.classList.contains("collapsed") && bottomTab === "seasonals") renderSeasonals(bottom, app);
      if (!bottomEl.classList.contains("collapsed") && bottomTab === "financials") renderFinancials(bottom, app);
    }
  };
  P.onAlertFired = () => {
    if (sideTab === "alerts") renderAlerts();
  };
  P.onTheme = () => {
    renderBottom();
  };
  showSide("watchlist");
  return P;
}
