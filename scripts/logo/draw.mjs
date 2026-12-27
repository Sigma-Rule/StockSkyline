// StockSkyline's logo, drawn once here and used everywhere: three rising towers, which are also three
// rising bars on a chart, with the sun coming up behind them. Small sizes get wider gaps, so the shape
// stays clear at 16 dots. Run `npm run icons` after changing it.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { fileURLToPath, pathToFileURL } from "node:url";

const SUN = "#ffae33", TOWER = "#ffffff";
const n = (v) => String(+v.toFixed(2));

// The mark: four shapes inside one circle. `gap` is the space between them, `soft` rounds their corners.
export function mark({ cx, cy, r, gap, soft = 0, sun = SUN, tower = TOWER }) {
  const R = r - soft, g = gap / 2 + soft, k = r / 300;
  const cut = [cx - 100 * k, cx + 100 * k], top = [cy + 94 * k, cy - 18 * k, cy - 136 * k];
  const side = (y) => Math.sqrt(R * R - (y - cy) ** 2), foot = (x) => cy + Math.sqrt(R * R - (x - cx) ** 2);
  const arc = (x, y) => `A${n(R)} ${n(R)} 0 0 1 ${n(x)} ${n(y)}`;
  const [a, b] = cut, [t1, t2, t3] = top;
  const shapes = [
    [sun, `M${n(cx - side(t1 - g))} ${n(t1 - g)}${arc(cx + side(t3 - g), t3 - g)}H${n(b - g)}V${n(t2 - g)}H${n(a - g)}V${n(t1 - g)}Z`],
    [tower, `M${n(cx - side(t1 + g))} ${n(t1 + g)}H${n(a - g)}V${n(foot(a - g))}${arc(cx - side(t1 + g), t1 + g)}Z`],
    [tower, `M${n(a + g)} ${n(t2 + g)}H${n(b - g)}V${n(foot(b - g))}${arc(a + g, foot(a + g))}Z`],
    [tower, `M${n(b + g)} ${n(t3 + g)}H${n(cx + side(t3 + g))}${arc(b + g, foot(b + g))}Z`],
  ];
  const round = soft ? ` stroke-width="${n(soft * 2)}" stroke-linejoin="round"` : "";
  return shapes.map(([c, d]) => `<path d="${d}" fill="${c}"${soft ? ` stroke="${c}"${round}` : ""}/>`).join("");
}
// The rounded square Apple uses: the sides flow into the corners, with no visible join.
export function plate(x, y, s, r) {
  const at = (f, p) => p.map(([a, b]) => f(a * r, b * r).map(n).join(" "));
  const corner = (f) => {
    const [p0, p1, p2, p3, p4, p5, p6, p7, p8, p9, p10] = at(f, [[1.528665, 0], [1.088493, 0], [0.868407, 0], [0.669934, 0.065496], [0.631494, 0.074911], [0.372824, 0.169059], [0.16906, 0.372824], [0.074911, 0.631494], [0, 0.868407], [0, 1.088493], [0, 1.528665]]);
    return `L${p0}C${p1} ${p2} ${p3}L${p4}C${p5} ${p6} ${p7}C${p8} ${p9} ${p10}`;
  };
  const e = x + s, f = y + s;
  return `M${[corner((a, b) => [e - a, y + b]), corner((a, b) => [e - b, f - a]), corner((a, b) => [x + a, f - b]), corner((a, b) => [x + b, y + a])].join("").slice(1)}Z`;
}
// margin: Apple wants space around the square; Windows and Linux want it nearly full.
export function icon({ margin, small = false, shadow = false }) {
  const s = 1024 - margin * 2, d = plate(margin, margin, s, s * 0.225), k = s / 824;
  const m = mark({ cx: 512, cy: 512, r: (small ? 318 : 300) * k, gap: (small ? 66 : 38) * k, soft: (small ? 0 : 5) * k });
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1024 1024" width="1024" height="1024"><defs><linearGradient id="night" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#22345c"/><stop offset="1" stop-color="#0c1426"/></linearGradient><linearGradient id="edge" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fff" stop-opacity=".34"/><stop offset=".35" stop-color="#fff" stop-opacity=".06"/><stop offset="1" stop-color="#fff" stop-opacity=".1"/></linearGradient>${shadow ? '<filter id="shade" x="-20%" y="-20%" width="140%" height="140%"><feGaussianBlur stdDeviation="14"/></filter>' : ""}</defs>${shadow ? `<path d="${d}" fill="#000" fill-opacity=".3" transform="translate(0 10)" filter="url(#shade)"/>` : ""}<path d="${d}" fill="url(#night)"/>${small ? "" : `<path d="${plate(margin + 2, margin + 2, s - 4, (s - 4) * 0.225)}" fill="none" stroke="url(#edge)" stroke-width="4"/>`}${m}</svg>`;
}

// ---------- the files each system wants ----------
if (import.meta.url === pathToFileURL(process.argv[1] || "").href) {
  const here = path.dirname(fileURLToPath(import.meta.url)), root = path.join(here, "../.."), out = path.join(root, "src-tauri/icons");
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "stockskyline-logo-"));
  const make = (name, svg) => {
    const dir = path.join(tmp, name);
    fs.writeFileSync(`${dir}.svg`, svg);
    execFileSync("npx", ["tauri", "icon", `${dir}.svg`, "-o", dir], { cwd: root, stdio: "ignore", shell: process.platform === "win32" });
    return (f) => fs.readFileSync(path.join(dir, f));
  };
  const mac = make("mac", icon({ margin: 100, shadow: true })), macSmall = make("mac-small", icon({ margin: 100, small: true }));
  const app = make("app", icon({ margin: 40 })), appSmall = make("app-small", icon({ margin: 8, small: true }));

  // Mac: the smallest picture comes from the small drawing.
  const chunks = (b) => { const all = []; for (let p = 8; p < b.length;) { const size = b.readUInt32BE(p + 4); all.push([b.toString("latin1", p, p + 4), b.subarray(p, p + size)]); p += size; } return all; };
  // The old 16 and 32 dot pictures are left out: with them, new Macs put a grey frame around the icon.
  const tiny = new Map(chunks(macSmall("icon.icns"))), old = new Set(["icp4", "icp5", "ic04", "ic05", "is32", "il32", "s8mk", "l8mk"]);
  const body = Buffer.concat(chunks(mac("icon.icns")).filter(([t]) => !old.has(t)).map(([t, b]) => (t === "ic11" && tiny.get(t)) || b)), head = Buffer.alloc(8);
  head.write("icns", "latin1"); head.writeUInt32BE(body.length + 8, 4);

  // Windows: the same idea in its own file format.
  const entries = (b) => Array.from({ length: b.readUInt16LE(4) }, (_, i) => { const e = b.subarray(6 + i * 16, 22 + i * 16), at = e.readUInt32LE(12); return { w: e[0] || 256, e: Buffer.from(e), data: b.subarray(at, at + e.readUInt32LE(8)) }; });
  const small = entries(appSmall("icon.ico")), list = entries(app("icon.ico")).map((x) => (x.w <= 32 && small.find((y) => y.w === x.w)) || x);
  let at = 6 + list.length * 16;
  for (const x of list) { x.e.writeUInt32LE(at, 12); at += x.data.length; }
  const top = Buffer.alloc(6); top.writeUInt16LE(1, 2); top.writeUInt16LE(list.length, 4);

  fs.rmSync(out, { recursive: true, force: true });
  fs.mkdirSync(out, { recursive: true });
  fs.writeFileSync(path.join(out, "icon.icns"), Buffer.concat([head, body]));
  fs.writeFileSync(path.join(out, "icon.ico"), Buffer.concat([top, ...list.map((x) => x.e), ...list.map((x) => x.data)]));
  fs.writeFileSync(path.join(out, "32x32.png"), appSmall("32x32.png"));
  for (const f of ["128x128.png", "128x128@2x.png", "icon.png"]) fs.writeFileSync(path.join(out, f), app(f));
  fs.rmSync(tmp, { recursive: true, force: true });
  console.log(`icons ready (Windows sizes: ${list.map((x) => x.w).join(", ")})`);
}
