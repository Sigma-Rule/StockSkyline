// Just enough protobuf to read live price messages: a list of { f: field number, v: value }.
// Whole numbers come back as Number, doubles and floats as Number, everything else as bytes.
export function fields(buf) {
  const out = [];
  let p = 0;
  const varint = () => {
    let lo = 0, shift = 1, n = 0, big = null;
    for (;;) {
      if (p >= buf.length) throw new Error("Message ended early");
      const b = buf[p++];
      if (n < 7) { lo += (b & 127) * shift; shift *= 128; }
      else { big ??= BigInt(lo); big |= BigInt(b & 127) << BigInt(7 * n); }
      n++;
      if (b < 128) return big == null ? lo : big;
      if (n > 10) throw new Error("Bad number in message");
    }
  };
  while (p < buf.length) {
    const key = Number(varint()), f = Math.floor(key / 8), w = key & 7;
    if (w === 0) out.push({ f, v: varint() });
    else if (w === 1) { out.push({ f, v: buf.readDoubleLE(p) }); p += 8; }
    else if (w === 5) { out.push({ f, v: buf.readFloatLE(p) }); p += 4; }
    else if (w === 2) {
      const n = Number(varint());
      if (p + n > buf.length) throw new Error("Message ended early");
      out.push({ f, v: buf.subarray(p, p + n) });
      p += n;
    } else throw new Error("Unknown field type");
  }
  return out;
}
export const int = (v) => (typeof v === "bigint" ? Number(BigInt.asIntN(64, v)) : v);
// Signed numbers packed as 0, -1, 1, -2, 2 ... ("zigzag").
export const zigzag = (v) => {
  const b = BigInt(v);
  return Number((b >> 1n) ^ -(b & 1n));
};
export const one = (list, f) => list.find((x) => x.f === f)?.v;
