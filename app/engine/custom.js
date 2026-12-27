// Indicators you write yourself, or import as a signal: small JavaScript files in the app's "custom"
// folder. Each one is run on test bars first, so a file that doesn't work is refused and never saved
// over one that does.
import * as files from "../bridge/files.js";
import { registerIndicator, removeIndicator } from "../lib/indicators.js";
import { settings } from "./settings.js";

const errors = {}; // file -> why it couldn't be loaded
const bad = (message) => Object.assign(new Error(message), { status: 400 });
const pathOf = (file) => `custom/${file}`;
const idOf = (file) => `custom:${file.slice(0, -3)}`;
const fileFor = (name) => `${String(name).toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 60) || "indicator"}.js`;

export const list = () => files.list("custom").filter((f) => f.endsWith(".js")).map((file) => ({ file, id: idOf(file), error: errors[file] || null }));
export const source = (file) => files.read(pathOf(file));

async function run(file, code) {
  const url = settings.codeUrl(code);
  try {
    registerIndicator({ ...(await import(url)).default, id: idOf(file) });
  } finally {
    if (url.startsWith("blob:")) URL.revokeObjectURL(url);
  }
  delete errors[file];
}
export async function loadAll() {
  for (const { file } of list())
    try { await run(file, source(file)); } catch (e) { errors[file] = e.message; }
}
export async function save(name, code) {
  code = String(code || "");
  // The older way to write a module means the same thing, so take it.
  if (!/export\s+default/.test(code)) code = code.replace(/module\.exports\s*=/, "export default");
  if (!/export\s+default/.test(code))
    throw bad(/\/\/\s*@version|^\s*(indicator|study|strategy)\s*\(/m.test(code)
      ? "This is Pine Script, TradingView's own language. Indicators here are JavaScript, so it has to be rewritten first. Press New indicator to see the format."
      : "The code must `export default { name, calc(bars, params, ta) { ... } }`. Press New indicator to see one that works.");
  const file = fileFor(name);
  try { await run(file, code); } catch (e) { throw bad(e.message); }
  files.write(pathOf(file), code);
  return { file, id: idOf(file) };
}
export function remove(file) {
  files.remove(pathOf(file));
  removeIndicator(idOf(file));
  delete errors[file];
}
