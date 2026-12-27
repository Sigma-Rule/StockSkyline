// The parts of Node's Buffer the engine uses.
const text = new TextDecoder(), bytes = new TextEncoder();
export class Buffer extends Uint8Array {
  static from(v, encoding) {
    if (typeof v === "string") {
      if (encoding === "base64") {
        const s = atob(v), b = new Buffer(s.length);
        for (let i = 0; i < s.length; i++) b[i] = s.charCodeAt(i);
        return b;
      }
      v = bytes.encode(v);
    }
    return v instanceof ArrayBuffer ? new Buffer(v) : new Buffer(v.buffer, v.byteOffset, v.byteLength);
  }
  get view() { return new DataView(this.buffer, this.byteOffset, this.byteLength); }
  readUInt16LE(p) { return this.view.getUint16(p, true); }
  readUInt32LE(p) { return this.view.getUint32(p, true); }
  readFloatLE(p) { return this.view.getFloat32(p, true); }
  readDoubleLE(p) { return this.view.getFloat64(p, true); }
  toString() { return text.decode(this); }
}
