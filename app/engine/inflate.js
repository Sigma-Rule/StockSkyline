// Unpacks "deflate" data, the format inside .zip files (RFC 1951). The exchanges zip some daily files.
const LEN = [3, 4, 5, 6, 7, 8, 9, 10, 11, 13, 15, 17, 19, 23, 27, 31, 35, 43, 51, 59, 67, 83, 99, 115, 131, 163, 195, 227, 258];
const LEN_X = [0, 0, 0, 0, 0, 0, 0, 0, 1, 1, 1, 1, 2, 2, 2, 2, 3, 3, 3, 3, 4, 4, 4, 4, 5, 5, 5, 5, 0];
const DIST = [1, 2, 3, 4, 5, 7, 9, 13, 17, 25, 33, 49, 65, 97, 129, 193, 257, 385, 513, 769, 1025, 1537, 2049, 3073, 4097, 6145, 8193, 12289, 16385, 24577];
const DIST_X = [0, 0, 0, 0, 1, 1, 2, 2, 3, 3, 4, 4, 5, 5, 6, 6, 7, 7, 8, 8, 9, 9, 10, 10, 11, 11, 12, 12, 13, 13];
const ORDER = [16, 17, 18, 0, 8, 7, 9, 6, 10, 5, 11, 4, 12, 3, 13, 2, 14, 1, 15];
const bad = () => new Error("Damaged zip file");

// Codes grouped by length: how many of each, and the symbols in order.
function table(lengths) {
  const count = new Uint16Array(16), at = new Uint16Array(16), symbols = new Uint16Array(lengths.length);
  for (const n of lengths) count[n]++;
  count[0] = 0;
  for (let i = 1; i < 16; i++) at[i] = at[i - 1] + count[i - 1];
  lengths.forEach((n, s) => { if (n) symbols[at[n]++] = s; });
  return { count, symbols };
}
let fixed;
export function inflateRaw(src) {
  let out = new Uint8Array(Math.max(1024, src.length * 4)), n = 0, p = 0, bits = 0, have = 0;
  const room = (k) => { if (n + k > out.length) { const b = new Uint8Array(Math.max(out.length * 2, n + k)); b.set(out); out = b; } };
  const take = (k) => {
    while (have < k) { if (p >= src.length) throw bad(); bits |= src[p++] << have; have += 8; }
    const v = bits & ((1 << k) - 1);
    bits >>>= k; have -= k;
    return v;
  };
  const symbol = ({ count, symbols }) => {
    let code = 0, first = 0, index = 0;
    for (let len = 1; len < 16; len++) {
      code |= take(1);
      const c = count[len];
      if (code - c < first) return symbols[index + (code - first)];
      index += c; first = (first + c) << 1; code <<= 1;
    }
    throw bad();
  };
  for (let last = 0; !last;) {
    last = take(1);
    const type = take(2);
    if (type === 0) {
      bits = 0; have = 0;
      const size = src[p] | (src[p + 1] << 8);
      if (p + 4 + size > src.length || size !== (~(src[p + 2] | (src[p + 3] << 8)) & 0xffff)) throw bad();
      room(size); out.set(src.subarray(p + 4, p + 4 + size), n); n += size; p += 4 + size;
      continue;
    }
    let lit, dist;
    if (type === 1) {
      fixed ||= [table([...Array(144).fill(8), ...Array(112).fill(9), ...Array(24).fill(7), ...Array(8).fill(8)]), table(Array(30).fill(5))];
      [lit, dist] = fixed;
    } else if (type === 2) {
      const nl = take(5) + 257, nd = take(5) + 1, nc = take(4) + 4, cl = Array(19).fill(0), all = [];
      for (let i = 0; i < nc; i++) cl[ORDER[i]] = take(3);
      const codes = table(cl);
      while (all.length < nl + nd) {
        const s = symbol(codes);
        if (s < 16) all.push(s);
        else {
          if (s === 16 && !all.length) throw bad();
          const v = s === 16 ? all.at(-1) : 0;
          for (let k = s === 16 ? 3 + take(2) : s === 17 ? 3 + take(3) : 11 + take(7); k; k--) all.push(v);
        }
      }
      lit = table(all.slice(0, nl)); dist = table(all.slice(nl, nl + nd));
    } else throw bad();
    for (;;) {
      const s = symbol(lit);
      if (s === 256) break;
      if (s < 256) { room(1); out[n++] = s; continue; }
      if (s > 285) throw bad();
      const len = LEN[s - 257] + take(LEN_X[s - 257]), d = symbol(dist);
      if (d > 29) throw bad();
      const back = DIST[d] + take(DIST_X[d]);
      if (back > n) throw bad();
      room(len);
      for (let i = 0; i < len; i++, n++) out[n] = out[n - back];
    }
  }
  return out.slice(0, n);
}
