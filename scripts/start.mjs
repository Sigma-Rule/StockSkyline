// npm start: opens StockSkyline in its own window, on a Mac, Windows or Linux. The first time, and after
// the code has changed, it builds the app first.
import { spawn, spawnSync } from "node:child_process";
import { NAME, builtApp, run, script, upToDate } from "./shared.mjs";

const system = process.platform, mac = system === "darwin", windows = system === "win32";
const say = (text) => console.log(`\n${text}\n`);
const stop = (text) => { say(text); process.exit(1); };
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const isOpen = () => (windows
  ? /stockskyline\.exe/i.test(spawnSync("tasklist", ["/FI", "IMAGENAME eq stockskyline.exe", "/NH"], { encoding: "utf8" }).stdout || "")
  : spawnSync("pgrep", ["-x", "stockskyline"]).status === 0);
const NEEDS = mac ? "It also needs Apple's free Command Line Tools:  xcode-select --install"
  : windows ? "It also needs Microsoft's free C++ Build Tools: https://visualstudio.microsoft.com/visual-cpp-build-tools/"
  : "It also needs your system's window tools. On Ubuntu or Debian:  sudo apt install build-essential libwebkit2gtk-4.1-dev librsvg2-dev libxdo-dev libssl-dev patchelf";

if (!upToDate()) {
  if (run("cargo", ["--version"], { quiet: true }) !== 0)
    stop(`${NAME} has to be built once on this computer, and that needs Rust, a free building tool.\nGet it from https://rustup.rs and run npm start again.\n${NEEDS}`);
  if (isOpen()) {
    say(`${NAME} is open, and its code has changed. Close it, and the new version will be built and opened.`);
    while (isOpen()) await wait(1000);
  }
  say(`Building ${NAME} for ${mac ? "Mac" : windows ? "Windows" : "Linux"}. The first time takes a few minutes. After that it opens straight away.`);
  if (script("build.mjs", mac ? ["--bundles", "app"] : ["--no-bundle"]) !== 0)
    stop(`The build stopped. The reason is in the lines above.\n${NEEDS}`);
}

say(`Opening ${NAME}.`);
if (mac) process.exit(run("open", [builtApp()]) || 0);
// It keeps running after this window is closed. If it closes at once, something is wrong.
const child = spawn(builtApp(), { detached: true, stdio: "ignore" });
const failed = await Promise.race([new Promise((r) => { child.once("error", r); child.once("exit", (code) => r(code)); }), wait(2500)]);
if (failed) stop(`${NAME} couldn't open (${failed.message || failed}).`);
child.unref();
process.exit(0);
