// Files, timers, unzipping and the small byte readers, checked against Node's own.
import test from "node:test";
import assert from "node:assert/strict";
import nodeZlib from "node:zlib";
import crypto from "node:crypto";
import { inflateRaw } from "../app/engine/inflate.js";
import { Buffer as Small } from "../app/engine/buffer.js";
import { EventEmitter } from "../app/engine/events.js";
import * as files from "../app/bridge/files.js";
import * as timers from "../app/bridge/timers.js";

test("unzipping gives the same bytes as Node", () => {
  const texts = ["", "a", "abc".repeat(5000), Array.from({ length: 20000 }, (_, i) => `RELIANCE,EQ,${(i * 7919) % 100003},${Math.sin(i).toFixed(4)}\n`).join("")];
  const all = [...texts.map((t) => Buffer.from(t)), crypto.randomBytes(200000), Buffer.concat([crypto.randomBytes(70000), Buffer.alloc(90000, 7)])];
  for (const data of all) for (const level of [0, 1, 6, 9]) for (const strategy of [0, 4]) {
    const got = inflateRaw(new Uint8Array(nodeZlib.deflateRawSync(data, { level, strategy })));
    assert.ok(data.equals(got), `${data.length} bytes at level ${level}, strategy ${strategy}`);
  }
});
test("damaged zips are refused, never read forever", () => {
  const good = new Uint8Array(nodeZlib.deflateRawSync(Buffer.from("hello world ".repeat(400))));
  assert.throws(() => inflateRaw(good.slice(0, good.length >> 1)));
  assert.throws(() => inflateRaw(new Uint8Array(0)));
  for (let i = 0; i < 300; i++) { const b = new Uint8Array(crypto.randomBytes(60)); try { inflateRaw(b); } catch (e) { assert.match(e.message, /Damaged/); } }
});

test("buffers read numbers and text like Node's", () => {
  const n = crypto.randomBytes(64), s = Small.from(new Uint8Array(n));
  for (let i = 0; i < 50; i++) {
    assert.equal(s.readUInt16LE(i), n.readUInt16LE(i)); assert.equal(s.readUInt32LE(i), n.readUInt32LE(i));
    assert.deepEqual(s.subarray(3).readDoubleLE(i), n.subarray(3).readDoubleLE(i)); assert.deepEqual(s.readFloatLE(i), n.readFloatLE(i));
  }
  assert.equal(Small.from("₹ नमस्ते").toString(), "₹ नमस्ते");
  assert.deepEqual([...Small.from(n.toString("base64"), "base64")], [...n]);
  assert.equal(Small.from("hello").subarray(1, 3).toString(), "el");
});

test("events reach everyone listening", () => {
  const e = new EventEmitter(), got = [];
  e.on("x", (v) => got.push(v)); e.on("x", (v) => got.push(-v));
  e.emit("x", 1); e.emit("y", 2);
  assert.deepEqual(got, [1, -1]);
});

test("files: quick saves become one, the latest wins, and failures are reported", async () => {
  const log = []; let broken = false;
  files.connect({ write: async (p, b) => { if (broken) throw "disk full"; log.push(["write", p, new TextDecoder().decode(b)]); }, remove: async (p) => { log.push(["remove", p]); } });
  files.write("data/state.json", "one"); files.writeJson("data/state.json", { a: 2 });
  await files.flush();
  assert.deepEqual(log, [["write", "data/state.json", '{\n  "a": 2\n}']]);
  assert.deepEqual(files.readJson("data/state.json"), { a: 2 });
  const at = files.changedAt("data/state.json"); files.writeJson("data/state.json", {}); assert.ok(files.changedAt("data/state.json") > at);
  files.remove("data/state.json"); await files.flush();
  assert.deepEqual(log.at(-1), ["remove", "data/state.json"]);
  assert.equal(files.read("data/state.json"), null); assert.deepEqual(files.readJson("data/state.json", []), []);
  files.write("custom/b.js", "y"); files.write("custom/a.js", "x"); files.write("custom/old/c.js", "z"); files.write("data/bad.json", "{ not");
  assert.deepEqual(files.list("custom"), ["a.js", "b.js"]); assert.equal(files.readJson("data/bad.json"), null);
  await files.flush(); broken = true;
  files.write("data/x.json", "{}");
  await assert.rejects(files.flush(), /disk full/);
  broken = false; await files.flush();
});

test("waits of a second or more keep time even when only the Rust side taps them", () => {
  const real = {}, w = {}; let made = 0;
  for (const k of ["setInterval", "setTimeout", "clearInterval", "clearTimeout"]) w[k] = real[k] = () => { made++; return 5; };
  timers.install(w);
  const start = made, got = []; const t0 = Date.now();
  const a = w.setInterval(() => got.push("every"), 1000), b = w.setTimeout((v) => got.push(v), 2000, "once"), c = w.setTimeout(() => got.push("never"), 1500);
  w.clearTimeout(c); assert.equal(made, start);
  timers.tick(t0 + 500); assert.deepEqual(got, []);
  timers.tick(t0 + 1100); timers.tick(t0 + 2200); timers.tick(t0 + 2300);
  assert.deepEqual(got, ["every", "every", "once"]);
  w.clearInterval(a); timers.tick(t0 + 9000); assert.equal(got.length, 3); assert.ok(b);
  w.setTimeout(() => {}, 10); assert.equal(made, start + 1);
  // Tapped once a second but never quite on time, a one-second job still runs every time.
  let n = 0; const from = Date.now(); w.setInterval(() => n++, 1000);
  for (let i = 1; i <= 20; i++) timers.tick(from + i * 1000 + (i * 137) % 400 + 5);
  assert.equal(n, 20);
  timers.tick(from + 3600e3); assert.equal(n, 21, "an hour asleep is one catch-up, not thousands");
});
