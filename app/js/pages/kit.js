// Shared pieces for the desk pages.
import { esc, fmtPrice } from "../api.js";
import { inr, short, rupees } from "../../lib/india.js";
import { chg, pct, spark, tone } from "../viz.js";

export const $ = (s, el) => el.querySelector(s);
export const longDay = (d) => (d ? new Date(`${d}T00:00:00Z`).toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" }) : "");
export const seg = (name, items, on) => `<div class="seg" role="tablist" data-seg="${name}">${items.map(([v, l]) => `<button role="tab" data-v="${esc(v)}" class="${v === on ? "on" : ""}" aria-selected="${v === on}">${esc(l)}</button>`).join("")}</div>`;
export const opts = (list, on) => list.map(([v, l]) => `<option value="${esc(v)}" ${String(v) === String(on) ? "selected" : ""}>${esc(l)}</option>`).join("");
export const px = (r) => (/^(NSE|BSE):/.test(r.s) ? inr(r.p) : fmtPrice(r.p));
export const waiting = (msg) => `<div class="pg"><div class="empty"><b>${esc(msg)}</b></div></div>`;

const COLS = {
  p: ["Price", (r) => px(r)],
  chg: ["Change", (r) => chg(r.chg)],
  vr: ["Volume vs normal", (r) => (r.vr == null ? "–" : `${r.vr >= 100 ? r.vr.toFixed(0) : r.vr.toFixed(1)}×`)],
  to: ["Traded", (r) => rupees(r.to)],
  dp: ["Delivered", (r) => (r.dp == null ? "–" : `${r.dp.toFixed(0)}%`)],
  oic: ["Open interest", (r) => pct(r.oic, 1)],
  sp: ["30 days", (r) => spark(r.sp, 64, 20)],
};
export const table = (rows, cols) => `<div class="scroll-x"><table class="grid-t"><thead><tr><th class="l">Share</th>${cols.map((c) => `<th>${COLS[c][0]}</th>`).join("")}</tr></thead><tbody>${rows.map((r) => `<tr data-s="${esc(r.s)}"><td class="l"><b>${esc(r.t)}</b><span class="nm">${esc(r.n)}</span></td>${cols.map((c) => `<td>${COLS[c][1](r)}</td>`).join("")}</tr>`).join("")}</tbody></table></div>`;
// A page keeps itself fresh while it is open; the returned function stops it.
export function every(ms, fn) {
  let t = null, dead = false;
  const go = async () => { try { if (!document.hidden) await fn(); } catch { /* try again next time */ } if (!dead) t = setTimeout(go, ms); };
  t = setTimeout(go, ms);
  return () => { dead = true; clearTimeout(t); };
}
// Shown in place of "Loading…" when a request fails.
export const failed = (e) => `<div class="empty"><b>This part didn't load.</b>${esc(e.message)}</div>`;
export { inr, short, rupees, chg, pct, spark, tone, esc };
