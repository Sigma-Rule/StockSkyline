// Opens the app inside its own window. The Rust side does three things: it fetches from the internet,
// reads and writes the app's files, and keeps time. This connects the rest of the app to it.
import * as timers from "./timers.js";
import * as files from "./files.js";

const NAME = "StockSkyline", VERSION = window.__version;
const { invoke } = window.__TAURI__.core, { listen } = window.__TAURI__.event;
const html = document.documentElement, $ = (s) => document.querySelector(s);
const page = window.fetch.bind(window);
timers.install();
listen("beat", () => timers.tick());

// ---------- the app's files ----------
// An answer from the Rust side: a small JSON head with its length first, then the bytes.
const parts = async (cmd, args) => {
  const all = new Uint8Array(await invoke(cmd, args)), at = 4 + new DataView(all.buffer).getUint32(0, true);
  return [JSON.parse(new TextDecoder().decode(all.subarray(4, at))), all.subarray(at)];
};
files.connect({
  write: (path, bytes) => invoke("file_write", bytes, { headers: { path: encodeURIComponent(path) } }),
  remove: (path) => invoke("file_remove", { path }),
});
const [saved, bodies] = await parts("files_load");
saved.files.reduce((at, f) => (files.put(f.path, bodies.subarray(at, at + f.size), f.time), at + f.size), 0);
// The first time the app opens, a few example indicators to look at and change.
if (saved.first) for (const f of ["ema-ribbon-squeeze.js", "trend-signals.js", "alert-signals.js"]) files.write(`custom/${f}`, await (await page(`/examples/${f}`)).text());

// ---------- the internet ----------
async function online(url, { method = "GET", headers = {}, body = null, signal }) {
  signal?.throwIfAborted();
  const job = parts("net_fetch", { url, method, headers: Object.entries(headers).map(([k, v]) => [k, String(v)]), body });
  const [head, bytes] = await (signal ? Promise.race([job, new Promise((_, no) => signal.addEventListener("abort", () => no(signal.reason), { once: true }))]) : job)
    .catch((e) => { throw typeof e === "string" ? Object.assign(new TypeError("fetch failed"), { cause: { code: e } }) : e; });
  return new Response([204, 205, 304].includes(head.status) ? null : bytes, { status: head.status, headers: head.headers });
}
// The app's own files, and the window's own line to the Rust side, stay as they are.
window.fetch = (what, options = {}) => {
  const url = new URL(what.url || what, location.href);
  return url.origin === location.origin || url.protocol === "ipc:" || url.hostname === "ipc.localhost" ? page(what, options) : online(url.href, options);
};

// ---------- the app ----------
const { app } = await import("/js/app.js"), live = await import("/js/live.js"), engine = await import("/engine/api.js");
window.app = app;
// Links open in your own browser.
addEventListener("click", (e) => {
  const a = e.target.closest?.("a[href]");
  if (!a || !/^https?:/.test(a.href) || new URL(a.href).origin === location.origin) return;
  e.preventDefault();
  invoke("open_link", { url: a.href }).catch((x) => app.toast(String(x), "err"));
}, true);
await listen("closing", async () => {
  try {
    if (app.saveTimer) await app.save();
    await files.flush();
  } catch (e) { console.error(e); }
  invoke("close_now");
});
await engine.start({ onTicks: live.take, onAlert: (e) => app.onAlert(e) });
await app.init();

// ---------- welcome and about ----------
const logo = (size) => { const l = $(".brand .logo").cloneNode(true); l.style.width = l.style.height = `${size}px`; return l.outerHTML; };
// The chart engine's licence asks for its notice and this link somewhere people can see them. The chart has no logo, so keep this.
const CREDIT = `TradingView Lightweight Charts™, © 2025 TradingView, Inc. <a class="link" href="https://www.tradingview.com/" target="_blank">https://www.tradingview.com/</a>`;
const LICENCES = `<details><summary>Licences and credits</summary>
  <pre class="licences">Loading…</pre></details>`;
const point = (path, title, text) => `<li><svg viewBox="0 0 24 24">${path}</svg><b>${title}</b><span>${text}</span></li>`;
const box = (title, body, width) => {
  const card = app.modal(title, `<div class="hello">${logo(64)}${body}${LICENCES}</div>`);
  card.style.width = `min(${width}px, 94vw)`;
  card.querySelector("details").ontoggle = async (e) => { e.target.ontoggle = null; e.target.querySelector("pre").textContent = await (await page("/licences.txt")).text(); };
  return card;
};
const welcome = () => {
  const go = box(`Welcome to ${NAME}`, `<h1>Welcome to ${NAME}</h1><p class="lead">Indian and US markets, in one app on your computer.</p>
    <ul>
      ${point('<path d="M7 4v3M7 15v4M5 7h4v8H5zM17 3v4M17 14v6M15 7h4v7h-4z"/>', "Every NSE and BSE share", "Plus US shares, world indices, currencies and crypto.")}
      ${point('<path d="M3 17l5-6 4 3 6-8 3 3"/>', "Charts, scanner, options and a planner", "Tools for studying the market. The app can't place orders.")}
      ${point('<rect x="5" y="11" width="14" height="9" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/>', "Your lists stay with you", "Saved only on this computer. No account needed.")}
    </ul>
    <button class="btn primary go" data-ok>Get started</button>
    <p class="fine">Prices come from public sources and can be late or wrong. Use them for your own study only. Nothing here is financial advice.</p>`, 460).querySelector("[data-ok]");
  go.onclick = () => app.closeModal();
  go.focus({ focusVisible: false });
};
const about = () => box(`About ${NAME}`, `<h1>${NAME}</h1><p class="lead">Version ${VERSION}</p>
    <p class="fine" style="margin-top:20px">Prices come from public sources (Yahoo Finance, NSE, BSE, Nasdaq, Binance and others), each under its own terms. They can be late, wrong or stop working. Use them for your own personal study only; don't pass them on.</p>
    <p class="fine">Nothing here is financial advice, and the app can't place orders.</p>
    <p class="fine" data-credit>Charts are drawn with ${CREDIT}</p>
    <p class="fine">${NAME} is based on Quant Terminal, © 2026 Lewis Jackson, MIT licence. It isn't affiliated with or endorsed by TradingView, Inc., NSE or BSE.</p>`, 420);
$(".brand").onclick = about;

// ---------- the window ----------
// The Mac's menu bar presses the same buttons a person would.
const press = { about, settings: () => app.openSettings(), look: () => $("#themeBtn").click(), search: () => app.desk.palette(), keys: () => app.desk.keys() };
listen("menu", ({ payload: id }) => (id.startsWith("go-") ? app.desk.go(id.slice(3)) : press[id]?.()));
const win = window.__TAURI__.window.getCurrentWindow();
// Full screen has no round buttons, so the side bar doesn't leave room for them.
const full = () => win.isFullscreen().then((yes) => html.toggleAttribute("data-full", yes), () => {});
// The Mac says it has left full screen only a moment after the last change of size, so look again then.
if (html.dataset.system === "mac") { let later = []; addEventListener("resize", () => { later.forEach(clearTimeout); later = [80, 500, 1200, 2500].map((ms) => setTimeout(full, ms)); }); full(); }
new MutationObserver(() => win.setTheme(html.dataset.theme).catch(() => {})).observe(html, { attributeFilter: ["data-theme"] });

if (saved.first) welcome();
const splash = $("#splash");
splash.classList.add("gone");
setTimeout(() => splash.remove(), 400);
html.dataset.ready = "1";
