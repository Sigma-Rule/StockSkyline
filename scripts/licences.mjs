// Writes app/licences.txt, shown under About: this app's licence, the chart library's, and one for every
// Rust package inside the app. Run after changing Cargo.toml, LICENSE or NOTICE.
import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { NAME, root } from "./shared.mjs";
const meta = JSON.parse(execFileSync("cargo", ["metadata", "--format-version", "1", "--locked"], { cwd: path.join(root, "src-tauri"), maxBuffer: 1 << 28 }));
// Only what the app is made of, not the tools used to build it.
const nodes = new Map(meta.resolve.nodes.map((n) => [n.id, n])), used = new Set(), todo = [meta.resolve.root];
while (todo.length) {
  const id = todo.pop();
  if (used.has(id)) continue;
  used.add(id);
  for (const d of nodes.get(id).deps) if (d.dep_kinds.some((k) => k.kind === null)) todo.push(d.pkg);
}
const texts = new Map(), missing = [];
for (const p of meta.packages.filter((x) => used.has(x.id) && x.id !== meta.resolve.root)) {
  const dir = path.dirname(p.manifest_path), files = fs.readdirSync(dir).filter((f) => /^(licen[sc]e|copying|notice|copyright)/i.test(f) && fs.statSync(path.join(dir, f)).isFile());
  const name = `${p.name} ${p.version} (${p.license || "see text"})${p.repository ? ` ${p.repository}` : ""}`;
  if (!files.length) missing.push(name);
  for (const f of files) {
    const text = fs.readFileSync(path.join(dir, f), "utf8").replace(/\r/g, "").trim();
    texts.set(text, [...(texts.get(text) || []), name]);
  }
}
const read = (f) => fs.readFileSync(path.join(root, f), "utf8");
const out = [`${NAME} is based on Quant Terminal.\n`, read("LICENSE"), "----------\n", read("NOTICE"), "----------\nTradingView Lightweight Charts\n", read("app/vendor/lightweight-charts.LICENSE"), "----------\nRust packages used in the app\n", missing.length ? `These name their licence without including its text:\n${missing.join("\n")}\n` : ""];
for (const [text, names] of texts) out.push(`----------\n${names.join("\n")}\n\n${text}\n`);
fs.writeFileSync(path.join(root, "app/licences.txt"), out.join("\n"));
console.log(`${used.size - 1} packages, ${texts.size} different texts, ${missing.length} without a text`);
