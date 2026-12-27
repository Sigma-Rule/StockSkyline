// npm start builds the app only when it has to, and finds it on every system.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { builtApp, fingerprint, noteBuild, root, upToDate } from "../scripts/shared.mjs";

const write = (dir, file, text) => { fs.mkdirSync(path.dirname(path.join(dir, file)), { recursive: true }); fs.writeFileSync(path.join(dir, file), text); };

test("the built app is looked for in the right place on a Mac, Windows and Linux", () => {
  const at = (system) => path.relative("/here", builtApp(system, "/here")).replaceAll("\\", "/");
  assert.equal(at("darwin"), "src-tauri/target/release/bundle/macos/StockSkyline.app");
  assert.equal(at("win32"), "src-tauri/target/release/stockskyline.exe");
  assert.equal(at("linux"), "src-tauri/target/release/stockskyline");
});

test("the app is built again after its code changes, and not otherwise", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "stockskyline-test-"));
  try {
    for (const f of ["app/js/app.js", "src-tauri/src/main.rs", "package.json", "package-lock.json"]) write(dir, f, "one");
    assert.equal(upToDate("linux", dir), false, "nothing has been built yet");
    write(dir, "src-tauri/target/release/stockskyline", "the app");
    assert.equal(upToDate("linux", dir), false, "built, but nobody knows from what");
    noteBuild(fingerprint(dir), dir);
    assert.equal(upToDate("linux", dir), true);
    for (const f of ["README.md", "app/.DS_Store", "src-tauri/target/release/other", "src-tauri/gen/schema.json"]) write(dir, f, "not part of the app");
    assert.equal(upToDate("linux", dir), true, "files that aren't part of the app don't count");
    for (const f of ["app/js/app.js", "src-tauri/src/main.rs", "package.json"]) {
      write(dir, f, "two");
      assert.equal(upToDate("linux", dir), false, f);
      noteBuild(fingerprint(dir), dir);
    }
    fs.renameSync(path.join(dir, "app/js/app.js"), path.join(dir, "app/js/new.js"));
    assert.equal(upToDate("linux", dir), false, "a renamed file is a change");
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test("the licences shown in the app include this project's own", () => {
  const read = (f) => fs.readFileSync(path.join(root, f), "utf8").replaceAll("\r\n", "\n").trim(), shown = read("app/licences.txt");
  for (const f of ["LICENSE", "NOTICE", "app/vendor/lightweight-charts.LICENSE"]) assert.ok(shown.includes(read(f)), `${f} isn't in app/licences.txt. Run: npm run licences`);
});
