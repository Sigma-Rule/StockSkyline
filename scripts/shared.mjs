// What `npm start` and `npm run build` both need to know: where the built app is, whether it is still up
// to date with the code, and how to run the build tools.
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

export const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
export const NAME = "StockSkyline";
const release = (dir) => path.join(dir, "src-tauri/target/release");

/** The finished app on this kind of computer. */
export const builtApp = (system = process.platform, dir = root) =>
  path.join(release(dir), { darwin: `bundle/macos/${NAME}.app`, win32: "stockskyline.exe" }[system] || "stockskyline");

/** A fingerprint of everything the app is made of. It changes when any of it changes. */
export function fingerprint(dir = root) {
  const hash = crypto.createHash("sha256");
  const add = (file) => {
    const full = path.join(dir, file);
    if (fs.statSync(full).isFile()) return void hash.update(`${file}\0`).update(fs.readFileSync(full)).update("\0");
    for (const name of fs.readdirSync(full).sort()) if (!name.startsWith(".") && !["target", "gen"].includes(name)) add(`${file}/${name}`);
  };
  ["app", "src-tauri", "package.json", "package-lock.json"].forEach(add);
  return hash.digest("hex");
}
const noteFile = (dir) => path.join(release(dir), "built-from.txt");
export const noteBuild = (print, dir = root) => fs.writeFileSync(noteFile(dir), print);
export const forgetBuild = (dir = root) => fs.rmSync(noteFile(dir), { force: true });
/** True when the app has been built from the code as it is now. */
export const upToDate = (system = process.platform, dir = root) =>
  fs.existsSync(builtApp(system, dir)) && fs.existsSync(noteFile(dir)) && fs.readFileSync(noteFile(dir), "utf8") === fingerprint(dir);

// A terminal opened before Rust was installed doesn't know where it is yet, so look in its usual places too.
const usual = [path.join(os.homedir(), ".cargo/bin"), "/opt/homebrew/opt/rustup/bin", "/usr/local/opt/rustup/bin"];
const pathName = Object.keys(process.env).find((k) => k.toUpperCase() === "PATH") || "PATH";
const env = { ...process.env, [pathName]: [process.env[pathName], ...usual].join(path.delimiter) };
/** Runs a program in the project's folder and gives its exit code (0 is good, null is not found). */
export const run = (program, args, { quiet = false, extra = {}, shell = false } = {}) =>
  spawnSync(program, args, { cwd: root, stdio: quiet ? "ignore" : "inherit", shell, env: { ...env, ...extra } }).status;
// Settings for the app that goes to other people. Rust normally writes the builder's own folder names, user
// name included, into the app; this swaps them for a plain word. The parts are kept apart by an unprintable
// mark instead of spaces, since a folder name can have a space in it.
export const finished = {
  CI: "true",
  CARGO_ENCODED_RUSTFLAGS: [...(process.env.RUSTFLAGS || "").split(" ").filter(Boolean), `--remap-path-prefix=${os.homedir()}=/build`].join("\x1f"),
};
/** Runs a script with this same Node.js. */
export const node = (script, args, options) => run(process.execPath, [script, ...args], options);
/** Runs a script from the scripts folder. */
export const script = (name, args) => node(path.join(root, "scripts", name), args);
/** Runs the build tool, Tauri. It is fetched the first time, and again whenever package-lock.json changes. */
export function tauri(args, options) {
  const have = path.join(root, "node_modules/.package-lock.json"), lock = path.join(root, "package-lock.json"), npm = process.env.npm_execpath;
  if (!fs.existsSync(have) || fs.statSync(have).mtimeMs < fs.statSync(lock).mtimeMs) {
    const how = ["ci", "--no-fund", "--no-audit"];
    const status = npm?.endsWith("npm-cli.js") ? node(npm, how) : run("npm", how, { shell: process.platform === "win32" });
    if (status !== 0) { console.error("Couldn't download the build tool. Check the internet connection and try again."); return status ?? 1; }
  }
  return node(path.join(root, "node_modules/@tauri-apps/cli/tauri.js"), args, options);
}
