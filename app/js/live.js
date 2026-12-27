// Live prices on screen. Each part of the screen says which shares it shows; their prices then arrive
// several times a second.
import { api } from "./api.js";

const last = new Map(), sets = new Map(), listeners = new Set(), statusFns = new Set();
let status = null, timer = null, tickAt = 0;

// The streamed price, unless the stream has been quiet on it: then a fresh request knows better.
export const quote = (s) => { const q = last.get(s); return q && Date.now() - q.at < 20000 ? q : undefined; };
export const onTicks = (fn) => { listeners.add(fn); return () => listeners.delete(fn); };
export const onStatus = (fn) => { statusFns.add(fn); if (status) fn(status); };
export const liveStatus = () => status;
export const lastTickAt = () => tickAt;

export function take(list) {
  tickAt = Date.now();
  for (const q of list) last.set(q.s, { ...last.get(q.s), at: tickAt, ...Object.fromEntries(Object.entries(q).filter(([, v]) => v != null)) });
  for (const fn of listeners) fn(list);
}
export function setStatus(s) { status = s; for (const fn of statusFns) fn(s); }

const streamed = (s) => /^(NSE|BSE|US|YAHOO):/.test(s);
export function show(key, symbols) {
  const next = [...new Set((symbols || []).filter(streamed))];
  if (next.join() === (sets.get(key) || []).join()) return;
  if (next.length) sets.set(key, next); else sets.delete(key);
  clearTimeout(timer);
  timer = setTimeout(watch, 250);
}
export const watch = async () => setStatus(await api.watch([...sets.values()].flat()));
setInterval(watch, 40000);
document.addEventListener("visibilitychange", () => { if (!document.hidden) watch(); });
