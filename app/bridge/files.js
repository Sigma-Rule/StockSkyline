// The app's own files (the data and custom folders). They are read into memory when the app opens, so
// the rest of the code can use them straight away; every change goes to the Rust side, which writes it to
// disk in one go, so a crash can't leave half a file. Paths look like "data/state.json". Files ending in
// .gz are packed and unpacked by the Rust side.
const files = new Map(), waiting = new Set(), encoder = new TextEncoder(), decoder = new TextDecoder();
let backend = { write: async () => {}, remove: async () => {} }, busy = null, failed = null;
export const connect = (b) => { backend = b; };
export const put = (path, bytes, time) => files.set(path, { bytes, time });

/** The file as text, or null when there is no such file. */
export const read = (path) => (files.has(path) ? decoder.decode(files.get(path).bytes) : null);
/** The file as data, or `fallback` when it is missing or can't be read. */
export function readJson(path, fallback = null) {
  try { return JSON.parse(read(path)) ?? fallback; } catch { return fallback; }
}
export const has = (path) => files.has(path);
/** When the file last changed, in milliseconds, or 0. */
export const changedAt = (path) => files.get(path)?.time || 0;
/** The names of the files directly inside a folder, A to Z. */
export const list = (folder) => [...files.keys()].filter((p) => p.startsWith(`${folder}/`) && !p.includes("/", folder.length + 1)).map((p) => p.slice(folder.length + 1)).sort();

export function write(path, text) {
  files.set(path, { bytes: encoder.encode(text), time: Math.max(Date.now(), changedAt(path) + 1) });
  save(path);
}
export const writeJson = (path, value) => write(path, JSON.stringify(value, null, 2));
export function remove(path) { if (files.delete(path)) save(path); }

// Changes are written in the background, one at a time; several quick saves of one file become one.
function save(path) {
  waiting.add(path);
  busy ||= Promise.resolve().then(async () => {
    while (waiting.size) {
      const [p] = waiting, f = files.get(p);
      waiting.delete(p);
      try { await (f ? backend.write(p, f.bytes) : backend.remove(p)); } catch (e) { failed = e instanceof Error ? e : new Error(String(e)); }
    }
    busy = null;
  });
}
/** Resolves when everything so far is on disk, or says why it isn't. */
export async function flush() {
  while (busy) await busy;
  if (failed) { const e = failed; failed = null; throw e; }
}
