// Yahoo's live price stream: no account, no key. Works for NSE, BSE, US shares and indices.
import { Buffer } from "./buffer.js";
import { EventEmitter } from "./events.js";
import { fields, zigzag, int } from "./protobuf.js";

const URL_DEFAULT = "wss://streamer.finance.yahoo.com/?version=2";

export function decodePrice(base64) {
  const m = {};
  const f32 = (v) => +v.toPrecision(7); // the stream sends 32-bit prices; drop the false extra digits
  for (const { f, v } of fields(Buffer.from(base64, "base64"))) {
    if (f === 1) m.symbol = v.toString("utf8");
    else if (f === 2) m.price = f32(v);
    else if (f === 3) m.time = zigzag(v);
    else if (f === 7) m.hours = int(v); // 0 pre-market, 1 open, 2 after hours
    else if (f === 8) m.changePct = f32(v);
    else if (f === 9) m.volume = zigzag(v);
    else if (f === 10) m.high = f32(v);
    else if (f === 11) m.low = f32(v);
    else if (f === 15) m.open = f32(v);
    else if (f === 16) m.prev = f32(v);
    else if (f === 23) m.bid = f32(v);
    else if (f === 25) m.ask = f32(v);
  }
  return m;
}

export class YahooLive extends EventEmitter {
  constructor({ url = URL_DEFAULT, Socket = globalThis.WebSocket } = {}) {
    super();
    Object.assign(this, { url, Socket, want: new Set(), ws: null, connected: false, wait: 1000, lastTick: 0, timer: null, beat: null });
  }
  set(symbols) {
    const next = new Set(symbols);
    const add = [...next].filter((s) => !this.want.has(s)), drop = [...this.want].filter((s) => !next.has(s));
    this.want = next;
    if (!next.size) return this.close();
    if (!this.ws) return this.open();
    if (add.length) this.say("subscribe", add);
    if (drop.length) this.say("unsubscribe", drop);
  }
  say(what, list) {
    if (this.connected && list.length) this.ws.send(JSON.stringify({ [what]: list }));
  }
  open() {
    if (!this.Socket || this.ws) return;
    clearTimeout(this.timer);
    clearInterval(this.beat);
    this.beat = setInterval(() => this.say("subscribe", [...this.want]), 15000);
    const ws = (this.ws = new this.Socket(this.url));
    ws.onopen = () => {
      this.connected = true;
      this.openedAt = Date.now();
      this.wait = 1000;
      this.say("subscribe", [...this.want]);
      this.emit("status");
    };
    ws.onmessage = (e) => {
      try {
        const j = JSON.parse(e.data);
        const m = decodePrice(j.message || e.data);
        if (!m.symbol || !(m.price > 0)) return;
        this.lastTick = Date.now();
        this.emit("price", m);
      } catch { /* a message we can't read is skipped */ }
    };
    ws.onerror = () => {};
    ws.onclose = () => {
      if (this.ws !== ws) return;
      this.ws = null;
      this.connected = false;
      this.emit("status");
      if (this.want.size) {
        this.timer = setTimeout(() => this.open(), this.wait);
        this.wait = Math.min(60000, this.wait * 2);
      }
    };
  }
  close() {
    clearTimeout(this.timer);
    clearInterval(this.beat);
    const ws = this.ws;
    this.ws = null;
    this.connected = false;
    ws?.close();
  }
}
