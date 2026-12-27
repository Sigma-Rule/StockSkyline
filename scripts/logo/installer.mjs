// The pictures around the installers: the Mac's "drag to Applications" window and the Windows set-up
// screens. Only needed after changing the logo or the name, on a Mac: npm run installer-art
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { mark } from "./draw.mjs";

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "../.."), out = path.join(root, "src-tauri/installer");
const NAME = JSON.parse(fs.readFileSync(path.join(root, "src-tauri/tauri.conf.json"), "utf8")).productName;
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "stockskyline-art-"));
const run = (cmd, ...args) => execFileSync(cmd, args, { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
const svg = (w, h, k, body) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}" width="${w * k}" height="${h * k}">${body}</svg>`;
const draw = (name, text, ...more) => { const f = path.join(tmp, name); fs.writeFileSync(`${f}.svg`, text); run("sips", "-s", "format", ...more, `${f}.svg`, "--out", f); return f; };

// ---------- Windows: a small picture for the top of each screen, a tall one for the first and last ----------
const night = '<defs><linearGradient id="n" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#22345c"/><stop offset="1" stop-color="#0c1426"/></linearGradient></defs>';
for (const [name, w, h, body] of [
  ["header.bmp", 150, 57, `<rect width="150" height="57" fill="#fff"/>${mark({ cx: 120, cy: 28.5, r: 19, gap: 3, soft: 0.3, tower: "#14213d" })}`],
  ["sidebar.bmp", 164, 314, `${night}<rect width="164" height="314" fill="url(#n)"/>${mark({ cx: 82, cy: 150, r: 46, gap: 6, soft: 0.7 })}`],
]) fs.writeFileSync(path.join(out, name), plain(fs.readFileSync(draw(name, svg(w, h, 1, body), "bmp")), w, h));
// Windows' set-up program only reads the oldest, simplest kind of picture file.
function plain(from, w, h) {
  const row = Math.ceil((w * 3) / 4) * 4, to = Buffer.alloc(54 + row * h), at = from.readUInt32LE(10), size = from.readUInt16LE(28) / 8, down = from.readInt32LE(22) < 0, step = Math.ceil((w * size) / 4) * 4;
  to.write("BM"); to.writeUInt32LE(to.length, 2); to.writeUInt32LE(54, 10); to.writeUInt32LE(40, 14); to.writeInt32LE(w, 18); to.writeInt32LE(h, 22); to.writeUInt16LE(1, 26); to.writeUInt16LE(24, 28);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) from.copy(to, 54 + y * row + x * 3, at + (down ? h - 1 - y : y) * step + x * size, at + (down ? h - 1 - y : y) * step + x * size + 3);
  return to;
}

// ---------- Mac: the window that opens from the .dmg file ----------
const W = 640, H = 400, X = [170, 470], Y = 180;
const arrow = `<rect width="${W}" height="${H}" fill="#f4f5f7"/><path d="M286 ${Y}H350M334 ${Y - 16}L350 ${Y}L334 ${Y + 16}" fill="none" stroke="#a7afbd" stroke-width="5" stroke-linecap="round" stroke-linejoin="round"/>`;
const one = draw("one.png", svg(W, H, 1, arrow), "png"), two = draw("two.png", svg(W, H, 2, arrow), "png");
run("sips", "-s", "dpiWidth", "144", "-s", "dpiHeight", "144", two);
run("tiffutil", "-cathidpicheck", one, two, "-out", path.join(out, "background.tiff"));

// Finder keeps a window's look in a .DS_Store file. This makes a small disk with the same name, asks
// macOS how to point at the picture on it, and writes that file. build.mjs puts it in every .dmg.
const disk = path.join(tmp, "disk.dmg"), at = `/Volumes/${NAME}`;
if (fs.existsSync(at)) throw new Error(`Eject the ${NAME} disk first`);
run("hdiutil", "create", "-size", "4m", "-fs", "HFS+", "-volname", NAME, disk);
run("hdiutil", "attach", "-nobrowse", "-noverify", disk);
let bookmark;
try {
  fs.mkdirSync(path.join(at, ".background"));
  const picture = path.join(at, ".background/background.tiff");
  fs.copyFileSync(path.join(out, "background.tiff"), picture);
  bookmark = Buffer.from(run("osascript", "-l", "JavaScript", "-e", `ObjC.import("Foundation"); $.NSURL.fileURLWithPath(${JSON.stringify(picture)}).bookmarkDataWithOptionsIncludingResourceValuesForKeysRelativeToURLError(0, $(), $(), null).base64EncodedStringWithOptions(0).js`).trim(), "base64");
  var alias = oldAlias(picture);
} finally { run("hdiutil", "detach", at); }

// The older kind of pointer, for older Macs.
function oldAlias(file) {
  const mac = (ms) => Math.floor(ms / 1000) + 2082844800, vol = fs.statSync(at), dir = fs.statSync(path.dirname(file)), f = fs.statSync(file), name = path.basename(file);
  const u16 = (...v) => { const b = Buffer.alloc(v.length * 2); v.forEach((x, i) => b.writeUInt16BE(x & 0xffff, i * 2)); return b; }, u32 = (v) => { const b = Buffer.alloc(4); b.writeUInt32BE(v >>> 0); return b; };
  const pascal = (s, size) => { const b = Buffer.alloc(size); b[0] = s.length; b.write(s, 1, "latin1"); return b; };
  const wide = (s) => Buffer.concat([u16(s.length), Buffer.from(s, "utf16le").swap16()]);
  const extra = (tag, data) => Buffer.concat([u16(tag, data.length), data, Buffer.alloc(data.length % 2)]);
  const rest = Buffer.concat([
    u16(0), pascal(NAME, 28), u32(mac(vol.birthtimeMs)), Buffer.from("H+"), u16(5), u32(dir.ino), pascal(name, 64), u32(f.ino), u32(mac(f.birthtimeMs)), Buffer.alloc(8), u16(-1, -1), u32(0), Buffer.alloc(12),
    extra(0, Buffer.from(".background")), extra(1, u32(dir.ino)), extra(2, Buffer.from(`${NAME}:.background:${name}`)), extra(14, wide(name)), extra(15, wide(NAME)),
    extra(18, Buffer.from(`/.background/${name}`)), extra(19, Buffer.from(at)), u16(-1, 0),
  ]);
  return Buffer.concat([Buffer.alloc(4), u16(rest.length + 8, 2), rest]);
}

const plist = (body) => { const f = path.join(tmp, "p.plist"); fs.writeFileSync(f, `<?xml version="1.0"?><plist version="1.0"><dict>${body}</dict></plist>`); run("plutil", "-convert", "binary1", f); return fs.readFileSync(f); };
const flags = (o) => Object.entries(o).map(([k, v]) => `<key>${k}</key>${typeof v === "boolean" ? `<${v}/>` : typeof v === "string" ? `<string>${v}</string>` : Buffer.isBuffer(v) ? `<data>${v.toString("base64")}</data>` : `<real>${v}</real>`}`).join("");
const bar = 28, blob = (b) => { const n = Buffer.alloc(4); n.writeUInt32BE(b.length); return ["blob", Buffer.concat([n, b])]; };
const place = (x, y) => { const b = Buffer.alloc(16, 255); b.writeUInt32BE(x, 0); b.writeUInt32BE(y, 4); b.writeUInt16BE(0, 14); return blob(b); };
const records = [
  [".", "bwsp", ...blob(plist(flags({ ShowStatusBar: false, ShowToolbar: false, ShowTabView: false, ShowSidebar: false, ShowPathbar: false, ContainerShowSidebar: false, WindowBounds: `{{320, 260}, {${W}, ${H + bar}}}` })))],
  [".", "icvp", ...blob(plist(`<key>viewOptionsVersion</key><integer>1</integer><key>backgroundType</key><integer>2</integer>${flags({ backgroundColorRed: 1, backgroundColorGreen: 1, backgroundColorBlue: 1, backgroundImageAlias: alias, iconSize: 120, gridSpacing: 100, gridOffsetX: 0, gridOffsetY: 0, textSize: 13, labelOnBottom: true, showIconPreview: true, showItemInfo: false, arrangeBy: "none" })}`))],
  [".", "pBBk", ...blob(bookmark)],
  [".", "vSrn", "long", Buffer.from([0, 0, 0, 1])],
  ["Applications", "Iloc", ...place(X[1], Y)],
  [`${NAME}.app`, "Iloc", ...place(X[0], Y)],
].map(([name, code, type, data]) => { const n = Buffer.alloc(4); n.writeUInt32BE(name.length); return Buffer.concat([n, Buffer.from(name, "utf16le").swap16(), Buffer.from(code), Buffer.from(type), data]); });

// The file itself: a header, a list of blocks, and one block with every record in it.
const words = (...v) => { const b = Buffer.alloc(v.length * 4); v.forEach((x, i) => b.writeUInt32BE(x, i * 4)); return b; };
const leaf = Buffer.concat([words(0, records.length), ...records]);
const width = Math.max(12, Math.ceil(Math.log2(leaf.length))), start = 2 ** width; // blocks sit at multiples of their size
const root_ = words(2, 0, records.length, 1, 0x1000), info = 2048;
const free = Array.from({ length: 32 }, () => []);
const used = [[0, 32], [32, 32], [info, 2048], [start, start]]; // header, the small block, the list, the records
for (let n = 5; n < 31; n++) for (let p = 0, size = 2 ** n; p < 2 ** 31; p += size) {
  // Every gap is written down as the largest piece that fits, as Finder does.
  if (p > start * 2 && p !== start * 2) { if (p !== size) break; }
  const clear = used.every(([a, s]) => p + size <= a || p >= a + s), pair = Math.floor(p / (size * 2)) * size * 2;
  if (clear && !used.every(([a, s]) => pair + size * 2 <= a || pair >= a + s)) free[n].push(p);
}
const list = Buffer.concat([
  words(3, 0, info | 11, 32 | 5, start | width), Buffer.alloc((256 - 3) * 4), words(1), Buffer.from([4]), Buffer.from("DSDB"), words(1),
  ...free.map((f) => words(f.length, ...f)),
]);
const file = Buffer.alloc(4 + start * 2);
words(1).copy(file, 0); Buffer.from("Bud1").copy(file, 4); words(info, 2048, info).copy(file, 8); Buffer.from("0000100c0000008700002000", "hex").copy(file, 20);
root_.copy(file, 4 + 32); list.copy(file, 4 + info); leaf.copy(file, 4 + start);
fs.writeFileSync(path.join(out, "window.DS_Store"), file);
fs.rmSync(tmp, { recursive: true, force: true });
console.log(`installer pictures ready in ${path.relative(root, out)}`);
