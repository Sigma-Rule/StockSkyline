// npm run build: makes the installer for the computer it runs on (a DMG on a Mac, an EXE on Windows, and
// deb, rpm and AppImage files on Linux). Rust normally writes the builder's own folder names, user name
// included, into the app; this swaps them for a plain word, since the app goes to other people.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { NAME, builtApp, fingerprint, noteBuild, root as project, tauri } from "./shared.mjs";

const root = path.join(project, "src-tauri"), print = fingerprint(), mac = process.platform === "darwin", args = process.argv.slice(2);
const wanted = args.indexOf("--bundles"), dmg = mac && (wanted < 0 || args[wanted + 1].split(",").includes("dmg"));
if (dmg) wanted < 0 ? args.push("--bundles", "app") : (args[wanted + 1] = "app");
// Kept apart by an unprintable mark instead of spaces, since a folder name can have a space in it.
const flags = [...(process.env.RUSTFLAGS || "").split(" ").filter(Boolean), `--remap-path-prefix=${os.homedir()}=/build`].join("\x1f");
const status = tauri(["build", ...args], { extra: { CI: "true", CARGO_ENCODED_RUSTFLAGS: flags } });
if (status !== 0) process.exit(status ?? 1);
if (fs.existsSync(builtApp())) noteBuild(print);

// The Mac installer: a window with the app on the left, Applications on the right and an arrow between.
// The usual tool makes that window by taking control of Finder, which needs a permission. This doesn't.
if (dmg) {
  const { version } = JSON.parse(fs.readFileSync(path.join(project, "package.json"), "utf8"));
  const bundle = path.join(root, "target/release/bundle"), out = path.join(bundle, "dmg"), box = fs.mkdtempSync(path.join(os.tmpdir(), "stockskyline-dmg-"));
  const file = path.join(out, `${NAME}_${version}_${process.arch === "arm64" ? "aarch64" : "x64"}.dmg`);
  fs.mkdirSync(out, { recursive: true });
  fs.chmodSync(box, 0o755);
  fs.mkdirSync(path.join(box, ".background"));
  execFileSync("ditto", [builtApp(), path.join(box, `${NAME}.app`)]);
  fs.symlinkSync("/Applications", path.join(box, "Applications"));
  fs.copyFileSync(path.join(root, "installer/background.tiff"), path.join(box, ".background/background.tiff"));
  fs.copyFileSync(path.join(root, "installer/window.DS_Store"), path.join(box, ".DS_Store"));
  fs.copyFileSync(path.join(root, "icons/icon.icns"), path.join(box, ".VolumeIcon.icns"));
  // The disk itself shows the app's icon too. Finder only uses it once the disk is marked as having one.
  const draft = path.join(box, "..", `${path.basename(box)}.dmg`), at = path.join(box, "..", `${path.basename(box)}-disk`), disk = (...a) => execFileSync("hdiutil", [...a, "-quiet"], { stdio: "inherit" });
  disk("create", "-volname", NAME, "-srcfolder", box, "-fs", "HFS+", "-format", "UDRW", draft);
  disk("attach", draft, "-nobrowse", "-mountpoint", at);
  try { execFileSync("xattr", ["-wx", "com.apple.FinderInfo", `${"00".repeat(8)}0400${"00".repeat(22)}`, at]); } finally { disk("detach", at); }
  disk("convert", draft, "-format", "UDZO", "-imagekey", "zlib-level=9", "-ov", "-o", file);
  fs.rmSync(draft);
  fs.rmSync(box, { recursive: true, force: true });
  console.log(file);
}
