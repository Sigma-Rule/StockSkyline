// Windows slow down a minimised window's timers. Waits of a second or more are kept here instead, and
// the Rust side taps this list every second, so alerts and prices keep their pace.
const jobs = new Map();
let next = 1e9;
export function tick(now = Date.now()) {
  for (const [id, j] of [...jobs]) {
    if (j.due - now > j.every) j.due = now + j.every; // the clock was moved back
    if (now < j.due || !jobs.has(id)) continue;
    if (j.once) jobs.delete(id); else j.due = j.due + j.every > now ? j.due + j.every : now + j.every; // keep the beat, skip what was slept through
    try { j.run(); } catch (e) { console.error(e); }
  }
}
export function install(w = window) {
  const every = w.setInterval.bind(w), after = w.setTimeout.bind(w), stopEvery = w.clearInterval.bind(w), stopAfter = w.clearTimeout.bind(w);
  const add = (fn, ms, args, once) => { jobs.set(++next, { run: () => fn(...args), every: ms, due: Date.now() + ms, once }); return next; };
  w.setInterval = (fn, ms = 0, ...args) => (ms >= 1000 && typeof fn === "function" ? add(fn, ms, args, false) : every(fn, ms, ...args));
  w.setTimeout = (fn, ms = 0, ...args) => (ms >= 1000 && typeof fn === "function" ? add(fn, ms, args, true) : after(fn, ms, ...args));
  w.clearInterval = (id) => { if (!jobs.delete(id)) stopEvery(id); };
  w.clearTimeout = (id) => { if (!jobs.delete(id)) stopAfter(id); };
  every(tick, 100);
}
