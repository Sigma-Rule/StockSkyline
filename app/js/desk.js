// The shell around the charts: section rail, index strip, live status, command palette and the
// "connect live data" guide.
import { api, esc, fmtPrice, ticker } from "./api.js";
import { normTf } from "../lib/series.js";
import { chg, pct, tone, bindTips, untip } from "./viz.js";
import * as live from "./live.js";
import { markets } from "./pages/markets.js";
import { scanner } from "./pages/scanner.js";
import { options } from "./pages/options.js";
import { risk } from "./pages/risk.js";
import { planner } from "./pages/planner.js";

const $ = (s, el = document) => el.querySelector(s);
const PAGES = { markets, scanner, options, risk, planner };
const NAMES = { chart: "Charts", markets: "Markets", scanner: "Scanner", options: "Options", risk: "Portfolio", planner: "Trade planner" };
const STRIP = [["NSE:NIFTY", "Nifty"], ["BSE:SENSEX", "Sensex"], ["NSE:BANKNIFTY", "Bank Nifty"], ["NSE:INDIAVIX", "VIX"], ["YAHOO:INR=X", "USD/INR"], ["YAHOO:^GSPC", "S&P 500"]];
const mac = /Mac|iPhone|iPad/.test(navigator.platform);

export function initDesk(app) {
  const page = $("#wsPage"), chart = $("#wsChart"), quotes = {};
  let now = "chart", cleanup = null;
  const D = {};

  // ---------- sections ----------
  D.go = (id, arg) => {
    if (!NAMES[id]) return;
    cleanup?.(); cleanup = null; untip();
    now = id;
    app.state.section = id;
    document.querySelectorAll("#rail [data-ws]").forEach((b) => { b.classList.toggle("active", b.dataset.ws === id); b.toggleAttribute("aria-current", b.dataset.ws === id); });
    chart.classList.toggle("hidden", id !== "chart");
    page.classList.toggle("hidden", id === "chart");
    live.show("page", []);
    if (id === "chart") page.innerHTML = "";
    else {
      const el = document.createElement("div");
      el.style.height = "100%";
      page.replaceChildren(el);
      page.scrollTop = 0;
      cleanup = PAGES[id](el, app, arg) || null;
    }
    document.title = id === "chart" ? "StockSkyline" : `${NAMES[id]} · StockSkyline`;
    app.persist();
  };
  D.section = () => now;
  $("#rail").onclick = (e) => { const b = e.target.closest("[data-ws]"); if (b) D.go(b.dataset.ws); };
  bindTips(page);

  // ---------- index strip ----------
  const strip = $("#strip");
  const drawStrip = () => {
    strip.innerHTML = STRIP.map(([s, n]) => { const q = quotes[s]; return `<button data-s="${s}" title="Open ${esc(n)}"><b>${esc(n)}</b><span>${fmtPrice(q?.price)}</span>${chg(q?.changePct)}</button>`; }).join("");
  };
  const loadStrip = async () => { try { for (const [s, q] of Object.entries(await api.quotes(STRIP.map(([s]) => s)))) if (q.price) quotes[s] = q; drawStrip(); } catch { /* the status chip says so */ } };
  strip.onclick = (e) => { const b = e.target.closest("[data-s]"); if (b) app.setSymbol(b.dataset.s); };
  drawStrip(); loadStrip(); setInterval(loadStrip, 30000);
  live.show("strip", STRIP.map(([s]) => s));
  live.onTicks((list) => {
    for (const q of list) {
      app.onPrice(q.s, q.p);
      if (quotes[q.s] || STRIP.some(([s]) => s === q.s)) { quotes[q.s] = { ...quotes[q.s], price: q.p, changePct: q.c ?? quotes[q.s]?.changePct }; const b = strip.querySelector(`[data-s="${CSS.escape(q.s)}"]`); if (b) { b.children[1].textContent = fmtPrice(q.p); b.children[2].className = tone(quotes[q.s].changePct); b.children[2].textContent = pct(quotes[q.s].changePct); } }
    }
  });

  // ---------- live status ----------
  const chip = $("#liveBtn"), text = $("#liveText");
  const drawStatus = (s) => {
    if (!s) return;
    const open = s.india.state === "open" || s.india.state === "auction", ticking = Date.now() - live.lastTickAt() < 15000;
    text.textContent = open ? (ticking ? "NSE live" : "NSE open") : s.us === "open" ? (ticking ? "US live" : "US open") : `NSE ${s.india.state === "pre" ? "pre-open" : "closed"}`;
    chip.classList.toggle("ticking", ticking);
    chip.title = `${s.india.label}. Prices from ${s.source === "upstox" ? "your Upstox account" : "Yahoo's free live feed"}. Click for details.`;
  };
  live.onStatus(drawStatus);
  setInterval(() => drawStatus(live.liveStatus()), 5000);
  chip.onclick = () => D.connect();

  D.connect = async () => {
    let s = {}, m = {};
    try { [s, m] = await Promise.all([api.liveStatus(), api.indiaStatus()]); } catch (e) { return app.toast(e.message, "err"); }
    const on = s.upstox.saved, ago = s.yahoo.lastTick || s.upstox.lastTick ? `${Math.max(0, Math.round((Date.now() - Math.max(s.yahoo.lastTick || 0, s.upstox.lastTick || 0)) / 1000))} seconds ago` : "none yet";
    const card = app.modal("Live prices", `
      <dl class="kv"><dt>Indian market</dt><dd>${esc(s.india.label)}</dd><dt>Prices come from</dt><dd>${s.source === "upstox" ? "Your Upstox account" : "Yahoo's free live feed"}</dd><dt>Last live price</dt><dd>${ago}</dd><dt>Exchange files</dt><dd>${m.ready ? `NSE ${esc(m.day)}, BSE ${esc(m.bseDay || "–")}` : esc(m.progress?.step || "loading")}</dd><dt>Shares covered</dt><dd>${(m.counts?.nse || 0).toLocaleString("en-IN")} NSE, ${(m.counts?.bse || 0).toLocaleString("en-IN")} BSE</dd></dl>
      ${on ? `<p class="note">Your Upstox token is saved on this computer${s.upstox.error ? `, but there is a problem: <b class="down">${esc(s.upstox.error)}</b>. Make a new token and paste it below` : " and is only sent to Upstox. It can read prices. It can't place orders"}.</p>` : `<p class="note">Live prices already work with nothing to set up. Connecting your own free Upstox account adds buyers and sellers waiting at each price, live option chains, the whole market updating at once, and minute charts back to 2022.</p>`}
      <h4>${on ? "Replace the token" : "Connect Upstox (optional, free)"}</h4>
      <ol class="steps"><li>Open an Upstox account if you don't have one, then sign in to their <a class="link" href="https://account.upstox.com/developer/apps" target="_blank" rel="noopener noreferrer">Developer Apps page</a>.</li><li>Open the <b>Analytics</b> tab and generate an Analytics Token. It is free, lasts a year and is read-only.</li><li>Paste it here. It stays on this computer. Don't share it with anyone, or paste it into a chat.</li></ol>
      <label class="f">Analytics Token<input id="upTok" type="password" autocomplete="off" spellcheck="false" placeholder="Paste the token"></label><p class="note down" id="upErr" role="alert"></p>`,
      { foot: `${on ? '<button class="btn danger" data-off style="margin-right:auto">Disconnect Upstox</button>' : ""}<button class="btn primary" data-save>Check and save</button>` });
    card.querySelector("[data-save]").onclick = async (e) => {
      const v = $("#upTok").value.trim(), b = e.currentTarget;
      if (!v) { $("#upErr").textContent = "Paste the token first."; return; }
      b.disabled = true; b.textContent = "Checking with Upstox…";
      try { live.setStatus(await api.saveToken(v)); app.closeModal(); app.toast("Upstox connected. Prices now come from your account."); live.watch(); app.panes.forEach((p) => p.load({ keepView: true })); }
      catch (err) { $("#upErr").textContent = err.message; b.disabled = false; b.textContent = "Check and save"; }
    };
    const off = card.querySelector("[data-off]");
    if (off) off.onclick = async () => { live.setStatus(await api.removeToken()); app.closeModal(); app.toast("Upstox disconnected and the token was deleted from this computer."); };
  };

  // ---------- command palette ----------
  const icon = { go: '<path d="M5 12h14M13 6l6 6-6 6"/>', run: '<path d="M7 5l10 7-10 7z"/>', sym: '<path d="M4 16l5-6 4 3 7-8"/>' };
  const commands = () => [
    ...Object.entries(NAMES).map(([id, n]) => ({ n: `Go to ${n}`, k: "go", run: () => D.go(id) })),
    { n: "Show the sector heatmap", k: "go", run: () => D.go("markets", { tab: "heatmap" }) }, { n: "Show sector rotation", k: "go", run: () => D.go("markets", { tab: "rotation" }) },
    { n: "Create an alert", k: "run", run: () => { D.go("chart"); app.panels.openAlertDialog(); } }, { n: "Add an indicator", k: "run", run: () => { D.go("chart"); app.openIndicatorPicker(); } },
    { n: "Open the strategy tester", k: "run", run: () => { D.go("chart"); app.panels.showBottom("tester"); } }, { n: "Open company accounts", k: "run", run: () => { D.go("chart"); app.panels.showBottom("financials"); } },
    { n: "Start bar replay", k: "run", run: () => { D.go("chart"); $("#replayBtn").click(); } }, { n: "Save chart as a picture", k: "run", run: () => { D.go("chart"); $("#snapBtn").click(); } },
    { n: "Switch light or dark theme", k: "run", run: () => $("#themeBtn").click() }, { n: "Live prices and Upstox connection", k: "run", run: () => D.connect() }, { n: "Settings", k: "run", run: () => app.openSettings() }, { n: "Keyboard shortcuts", k: "run", run: () => D.keys() },
    ...[["1", "1 chart"], ["2v", "2 charts side by side"], ["4", "4 charts"]].map(([v, n]) => ({ n: `Layout: ${n}`, k: "run", run: () => { D.go("chart"); app.setLayout(v); } })),
  ];
  // "reliance 15m" opens the share on that timeframe.
  const splitTf = (v) => { const m = /^(.+?)\s+(\d{1,3}\s?(?:s|m|h|d|w|min|hr)|[DWM])$/i.exec(v.trim()); if (!m) return [v.trim(), null]; try { return [m[1], normTf(/^\d+\s?([dwDW]|M)$/.test(m[2]) ? m[2].toUpperCase() : /^[dwm]$/i.test(m[2]) ? m[2].toUpperCase() : m[2].toLowerCase())]; } catch { return [v.trim(), null]; } };
  D.palette = () => {
    const card = app.modal("Search", `<input class="search-in" id="palQ" placeholder="Try “reliance 15m”, “tcs”, “heatmap” or “alert”" autocomplete="off" aria-label="Search shares or commands"><div class="list" id="palL"></div>`);
    card.classList.add("pal");
    const q = $("#palQ"), list = $("#palL"), cmds = commands();
    let items = [], sel = 0, timer, turn = 0;
    const draw = () => {
      list.innerHTML = items.map((it, i) => `<div class="item ${i === sel ? "sel" : ""}" data-i="${i}"><span><span class="ic"><svg viewBox="0 0 24 24">${icon[it.k]}</svg></span>${it.html || esc(it.n)}</span><span class="meta">${esc(it.meta || "")}</span></div>`).join("") || '<div class="pad hint-text">Nothing matches that.</div>';
      list.querySelector(".sel")?.scrollIntoView({ block: "nearest" });
    };
    const match = (v) => cmds.filter((c) => v.toLowerCase().split(/\s+/).every((w) => c.n.toLowerCase().includes(w)));
    const go = async () => {
      const v = q.value.trim(), t = ++turn;
      if (!v) { items = cmds.slice(0, 9); sel = 0; return draw(); }
      const [name, tf] = splitTf(v), mine = match(v);
      items = [...mine.slice(0, 5)]; sel = 0; draw();
      try {
        const found = await api.search(name);
        if (t !== turn) return;
        const syms = found.slice(0, 12).map((r) => ({ k: "sym", html: `<b>${esc(ticker(r.symbol))}</b> <span class="muted">${esc(r.name || "")}</span>`, meta: `${tf ? `${tf} · ` : ""}${r.exchange}`, run: () => app.setSymbol(r.symbol, app.active, tf) }));
        items = mine.length && mine[0].n.toLowerCase().includes(v.toLowerCase()) && v.length > 3 ? [...mine.slice(0, 5), ...syms] : [...syms, ...mine.slice(0, 5)];
        sel = 0; draw();
      } catch { /* commands still work */ }
    };
    const pick = (i) => { const it = items[i]; if (!it) return; app.closeModal(); it.run(); };
    q.oninput = () => { clearTimeout(timer); timer = setTimeout(go, 140); };
    q.onkeydown = async (e) => {
      if (e.key === "ArrowDown" || e.key === "ArrowUp") { e.preventDefault(); sel = Math.max(0, Math.min(items.length - 1, sel + (e.key === "ArrowDown" ? 1 : -1))); draw(); }
      if (e.key === "Enter") { e.preventDefault(); clearTimeout(timer); const typed = q.value; if (list.dataset.for !== typed) { list.dataset.for = typed; await go(); } pick(sel); }
    };
    list.onclick = (e) => { const it = e.target.closest("[data-i]"); if (it) pick(+it.dataset.i); };
    q.focus(); go();
  };
  D.keys = () => app.modal("Keyboard shortcuts", `<dl class="kv">${[[mac ? "⌘K" : "Ctrl K", "Search shares and commands"], ["Any letter", "Change the symbol"], ["Alt 1 to 6", "Switch section"], ["Alt A", "New alert"], ["Alt I", "Add an indicator"], ["Alt T", "Light or dark"], ["Esc", "Close, or drop the drawing tool"], ["Delete", "Remove the selected drawing"]].map(([k, v]) => `<dt style="color:var(--text)">${v}</dt><dd><kbd>${k}</kbd></dd>`).join("")}</dl>`);
  if (!mac) $("#cmdKey").textContent = "Ctrl K";
  $("#cmdBtn").onclick = () => D.palette();
  document.addEventListener("keydown", (e) => {
    if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") { e.preventDefault(); return D.palette(); }
    if (!e.altKey || e.metaKey || e.ctrlKey || !$("#modal").classList.contains("hidden")) return;
    const n = /^Digit([1-6])$/.exec(e.code)?.[1];
    if (n) { e.preventDefault(); D.go(Object.keys(NAMES)[n - 1]); }
    if (e.code === "KeyA") { e.preventDefault(); D.go("chart"); app.panels.openAlertDialog(); }
    if (e.code === "KeyI") { e.preventDefault(); D.go("chart"); app.openIndicatorPicker(); }
    if (e.code === "KeyT") { e.preventDefault(); $("#themeBtn").click(); }
  });
  return D;
}
