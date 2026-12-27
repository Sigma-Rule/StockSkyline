// Small charts for the desk pages: plain SVG and HTML, one hover style, colours from the theme.
import { esc } from "./api.js";

export const pct = (v, d = 2) => (Number.isFinite(v) ? `${v > 0 ? "+" : v < 0 ? "−" : ""}${Math.abs(v).toFixed(d)}%` : "–");
export const tone = (v) => (v > 0 ? "up" : v < 0 ? "down" : "muted");
export const chg = (v, d) => `<span class="${tone(v)}">${pct(v, d)}</span>`;

// ---------- the one tooltip ----------
let tipEl = null;
export function tip(html, x, y) {
  if (!tipEl) { tipEl = document.createElement("div"); tipEl.className = "tip"; document.body.appendChild(tipEl); }
  tipEl.innerHTML = html;
  const w = tipEl.offsetWidth, h = tipEl.offsetHeight;
  tipEl.style.left = `${x + 16 + w > innerWidth ? Math.max(4, x - w - 12) : x + 16}px`;
  tipEl.style.top = `${y + 16 + h > innerHeight ? Math.max(4, y - h - 12) : y + 16}px`;
}
export const untip = () => { tipEl?.remove(); tipEl = null; };
// Elements with data-tip show it on hover and on keyboard focus.
export function bindTips(root) {
  root.addEventListener("mousemove", (e) => { const t = e.target.closest?.("[data-tip]"); if (t && root.contains(t)) tip(t.dataset.tip, e.clientX, e.clientY); else untip(); });
  root.addEventListener("mouseleave", untip);
  root.addEventListener("focusin", (e) => { const t = e.target.closest?.("[data-tip]"); if (t && t.matches(":focus-visible")) { const r = t.getBoundingClientRect(); tip(t.dataset.tip, r.left, r.bottom - 8); } });
  root.addEventListener("focusout", untip);
}

export function spark(v, w = 72, h = 22, cls = "") {
  const a = (v || []).filter(Number.isFinite);
  if (a.length < 2) return `<svg class="spark ${cls}" width="${w}" height="${h}" aria-hidden="true"></svg>`;
  const lo = Math.min(...a), hi = Math.max(...a), k = hi - lo || 1;
  const pts = a.map((x, i) => `${((i / (a.length - 1)) * w).toFixed(1)},${(h - 2 - ((x - lo) / k) * (h - 4)).toFixed(1)}`).join(" ");
  return `<svg class="spark ${cls}" viewBox="0 0 ${w} ${h}" width="${w}" height="${h}" preserveAspectRatio="none" aria-hidden="true"><polyline points="${pts}" fill="none" stroke="var(--${a.at(-1) >= a[0] ? "up" : "down"})" vector-effect="non-scaling-stroke"/></svg>`;
}

const ticks = (lo, hi, n = 4) => {
  const raw = (hi - lo) / n || 1, p = 10 ** Math.floor(Math.log10(raw)), s = [1, 2, 2.5, 5, 10].map((x) => x * p).find((x) => x >= raw), out = [];
  for (let v = Math.ceil(lo / s) * s; v <= hi + s * 1e-6; v += s) out.push(Math.abs(v) < s * 1e-9 ? 0 : v);
  return out;
};
// Draws now and again whenever the box changes size.
function responsive(el, h, draw) {
  el.classList.add("viz");
  el.style.height = `${h}px`;
  let last = 0;
  const go = () => { const w = el.clientWidth; if (w > 40 && w !== last) { last = w; draw(w); } };
  const ro = new ResizeObserver(go);
  ro.observe(el);
  go();
}

// series: [{ name, color, values, dash }]; x: labels (or numbers with xNum). refs: [{ y | x, label }]
export function lines(el, { series, x, xNum = false, h = 220, fmt = (v) => v.toFixed(0), xfmt = (v) => v, refs = [], area = false, zeroFill = false, fromZero = false, tipHead }) {
  const n = x.length;
  responsive(el, h, (w) => {
    const all = series.flatMap((s) => s.values).filter(Number.isFinite).concat(refs.filter((r) => r.y != null).map((r) => r.y));
    if (!all.length) { el.innerHTML = '<div class="empty">No history yet.</div>'; return; }
    let lo = Math.min(...all, ...(fromZero ? [0] : [])), hi = Math.max(...all, ...(fromZero ? [0] : []));
    const padY = (hi - lo) * 0.06 || 1; if (!(fromZero && lo === 0)) lo -= padY; hi += padY;
    const T = ticks(lo, hi), ml = Math.max(...T.map((t) => fmt(t).length)) * 6.6 + 10, mr = series.length > 1 ? 8 : 14, mt = 10, mb = 22;
    const x0 = xNum ? Math.min(...x) : 0, x1 = xNum ? Math.max(...x) : n - 1;
    const X = (v) => ml + ((v - x0) / (x1 - x0 || 1)) * (w - ml - mr), Y = (v) => mt + (1 - (v - lo) / (hi - lo)) * (h - mt - mb), at = (i) => X(xNum ? x[i] : i);
    const path = (vals) => { let d = "", pen = false; vals.forEach((v, i) => { if (!Number.isFinite(v)) { pen = false; return; } d += `${pen ? "L" : "M"}${at(i).toFixed(1)},${Y(v).toFixed(1)}`; pen = true; }); return d; };
    const every = xNum ? null : Math.max(1, Math.ceil(n / Math.max(2, Math.floor((w - ml) / 90))));
    const xt = xNum ? ticks(x0, x1, Math.max(3, Math.floor(w / 110))).filter((v) => v >= x0 && v <= x1).map((v) => [X(v), xfmt(v)]) : x.map((l, i) => [at(i), xfmt(l), i]).filter(([, , i]) => i % every === 0 && (n - 1 - i >= every * 0.6 || i === 0));
    const fill = (s) => {
      if (zeroFill) { const z = Y(0), d = path(s.values); return `<clipPath id="a${el.dataset.vid}"><rect x="${ml}" y="0" width="${w}" height="${Math.max(0, z)}"/></clipPath><clipPath id="b${el.dataset.vid}"><rect x="${ml}" y="${z}" width="${w}" height="${Math.max(0, h - z)}"/></clipPath><path d="${d}L${at(n - 1)},${z}L${at(0)},${z}Z" fill="var(--up)" opacity=".14" clip-path="url(#a${el.dataset.vid})"/><path d="${d}L${at(n - 1)},${z}L${at(0)},${z}Z" fill="var(--down)" opacity=".14" clip-path="url(#b${el.dataset.vid})"/>`; }
      return area ? `<path d="${path(s.values)}L${at(n - 1)},${h - mb}L${at(s.values.findIndex(Number.isFinite))},${h - mb}Z" fill="${s.color}" opacity=".1"/>` : "";
    };
    el.dataset.vid ||= Math.random().toString(36).slice(2, 8);
    el.innerHTML = `<svg viewBox="0 0 ${w} ${h}" role="img">${T.map((t) => `<line x1="${ml}" x2="${w - mr}" y1="${Y(t)}" y2="${Y(t)}" stroke="var(--border)"/><text x="${ml - 7}" y="${Y(t) + 4}" text-anchor="end">${esc(fmt(t))}</text>`).join("")}${xt.map(([px, l]) => `<text x="${px}" y="${h - 6}" text-anchor="${px < ml + 14 ? "start" : px > w - 34 ? "end" : "middle"}">${esc(l)}</text>`).join("")}${fill(series[0])}${series.map((s) => `<path d="${path(s.values)}" fill="none" stroke="${s.color}" stroke-width="2" stroke-linejoin="round" stroke-linecap="round" ${s.dash ? 'stroke-dasharray="5 4"' : ""}/>`).join("")}${refs.map((r) => (r.y != null ? `<line x1="${ml}" x2="${w - mr}" y1="${Y(r.y)}" y2="${Y(r.y)}" stroke="var(--muted)" stroke-width="1.5" stroke-dasharray="6 4"/><text class="strong" x="${w - mr}" y="${Y(r.y) - 5}" text-anchor="end">${esc(r.label)}</text>` : r.x >= x0 && r.x <= x1 ? `<line x1="${X(r.x)}" x2="${X(r.x)}" y1="${mt}" y2="${h - mb}" stroke="var(--muted)" stroke-width="1.5" stroke-dasharray="6 4"/><text class="strong" x="${X(r.x) + (X(r.x) > w - 90 ? -5 : 5)}" y="${mt + 9 + (r.row || 0) * 13}" text-anchor="${X(r.x) > w - 90 ? "end" : "start"}">${esc(r.label)}</text>` : "")).join("")}<g class="hv" visibility="hidden"><line y1="${mt}" y2="${h - mb}" stroke="var(--muted)"/>${series.map((s) => `<circle r="4.5" fill="${s.color}" stroke="var(--panel)" stroke-width="2"/>`).join("")}</g></svg>`;
    const g = el.querySelector(".hv"), ln = g.querySelector("line"), dots = g.querySelectorAll("circle");
    el.onmousemove = (e) => {
      const r = el.getBoundingClientRect(), v = x0 + ((e.clientX - r.left - ml) / (w - ml - mr)) * (x1 - x0);
      let i = xNum ? x.reduce((a, q, k) => (Math.abs(q - v) < Math.abs(x[a] - v) ? k : a), 0) : Math.round(v);
      i = Math.max(0, Math.min(n - 1, i));
      g.setAttribute("visibility", "visible");
      ln.setAttribute("x1", at(i)); ln.setAttribute("x2", at(i));
      series.forEach((s, k) => { const ok = Number.isFinite(s.values[i]); dots[k].setAttribute("visibility", ok ? "visible" : "hidden"); if (ok) { dots[k].setAttribute("cx", at(i)); dots[k].setAttribute("cy", Y(s.values[i])); } });
      tip(`<b>${esc((tipHead || xfmt)(x[i]))}</b>${series.map((s) => `<div class="tr"><span><i style="background:${s.color}"></i>${esc(s.name)}</span><span>${Number.isFinite(s.values[i]) ? esc(fmt(s.values[i])) : "–"}</span></div>`).join("")}`, e.clientX, e.clientY);
    };
    el.onmouseleave = () => { g.setAttribute("visibility", "hidden"); untip(); };
  });
}
export const legend = (items) => `<div class="legend-row">${items.map(([name, color, line]) => `<span><i class="${line ? "ln" : ""}" style="background:${color}"></i>${esc(name)}</span>`).join("")}</div>`;

// Side-by-side columns per label: calls and puts by strike.
export function columns(el, { labels, series, h = 240, fmt, mark }) {
  responsive(el, h, (w) => {
    const all = series.flatMap((s) => s.values), hi = Math.max(1, ...all), lo = Math.min(0, ...all);
    const T = ticks(lo, hi), ml = Math.max(...T.map((t) => fmt(t).length)) * 6.6 + 10, mb = 22, mt = 16, slot = (w - ml - 6) / labels.length, bw = Math.max(2, Math.min(18, (slot - 6) / series.length - 1));
    const Y = (v) => mt + (1 - (v - lo) / (hi - lo || 1)) * (h - mt - mb), z = Y(0), cx = (i) => ml + slot * (i + 0.5), every = Math.max(1, Math.ceil(56 / slot));
    const bar = (v, i, k, color) => { const x = cx(i) + (k - series.length / 2) * (bw + 2) + 1, y = Math.min(z, Y(v)), hh = Math.max(v ? 1 : 0, Math.abs(Y(v) - z)), r = Math.min(4, bw / 2, hh); return v >= 0 ? `<path d="M${x},${z}V${y + r}Q${x},${y} ${x + r},${y}H${x + bw - r}Q${x + bw},${y} ${x + bw},${y + r}V${z}Z" fill="${color}"/>` : `<path d="M${x},${z}V${y + hh - r}Q${x},${y + hh} ${x + r},${y + hh}H${x + bw - r}Q${x + bw},${y + hh} ${x + bw},${y + hh - r}V${z}Z" fill="${color}"/>`; };
    el.innerHTML = `<svg viewBox="0 0 ${w} ${h}" role="img">${T.map((t) => `<line x1="${ml}" x2="${w}" y1="${Y(t)}" y2="${Y(t)}" stroke="var(--border)"/><text x="${ml - 7}" y="${Y(t) + 4}" text-anchor="end">${esc(fmt(t))}</text>`).join("")}<rect class="hb0" y="${mt}" width="${slot}" height="${h - mt - mb}" fill="var(--hover)" visibility="hidden"/>${series.map((s, k) => s.values.map((v, i) => bar(v, i, k, s.color)).join("")).join("")}${labels.map((l, i) => (i % every === 0 ? `<text x="${cx(i)}" y="${h - 6}" text-anchor="middle">${esc(l)}</text>` : "")).join("")}${mark && mark.i >= 0 ? `<line x1="${ml + slot * mark.i}" x2="${ml + slot * mark.i}" y1="${mt}" y2="${h - mb}" stroke="var(--muted)" stroke-width="1.5" stroke-dasharray="6 4"/><text class="strong" x="${ml + slot * mark.i + 5}" y="${mt - 4}">${esc(mark.label)}</text>` : ""}</svg>`;
    const hb = el.querySelector(".hb0");
    el.onmousemove = (e) => { const r = el.getBoundingClientRect(), i = Math.floor((e.clientX - r.left - ml) / slot); if (i < 0 || i >= labels.length) return el.onmouseleave(); hb.setAttribute("x", ml + slot * i); hb.setAttribute("visibility", "visible"); tip(`<b>${esc(labels[i])}</b>${series.map((s) => `<div class="tr"><span><i style="background:${s.color}"></i>${esc(s.name)}</span><span>${esc(fmt(s.values[i]))}</span></div>`).join("")}`, e.clientX, e.clientY); };
    el.onmouseleave = () => { hb.setAttribute("visibility", "hidden"); untip(); };
  });
}

// Horizontal bars. rows: { label, value, tip, s, color }. Bars start at zero and run left or right.
export function hbars(rows, { fmt = (v) => pct(v), max, color } = {}) {
  const v = rows.map((r) => r.value).filter(Number.isFinite), hi = Math.max(0, ...v), lo = Math.min(0, ...v), span = (max || hi - lo) || 1, room = 0.8, zero = (-lo / span) * room * 100 + (lo < 0 ? 10 : 0);
  return `<div class="hb" style="--zero:${zero}%">${rows.map((r) => {
    const w = (Math.abs(r.value || 0) / span) * room * 100, neg = r.value < 0;
    const c = r.color || color || `var(--${neg ? "down" : "up"})`;
    return `${r.s ? `<button class="lb" data-s="${esc(r.s)}">${esc(r.label)}</button>` : `<span class="lb" title="${esc(r.label)}">${esc(r.label)}</span>`}<div class="tr" ${r.tip ? `data-tip="${esc(r.tip)}"` : ""}><i style="${neg ? `right:${100 - zero}%` : `left:${zero}%`};width:${w}%;background:${c};border-radius:${neg ? "4px 0 0 4px" : "0 4px 4px 0"}"></i><span style="${neg ? `right:calc(${100 - zero}% + ${w}% + 6px)` : `left:calc(${zero}% + ${w}% + 6px)`}">${esc(fmt(r.value))}</span></div>`;
  }).join("")}</div>`;
}

// Diverging shade for change tiles: grey at zero, the theme's rise and fall colours at the ends.
export function shade(v, cap = 4) {
  const k = Math.min(1, Math.abs(v || 0) / cap);
  return `color-mix(in srgb, var(--${v >= 0 ? "up" : "down"}) ${Math.round(18 + k * 72)}%, #2e333c)`;
}
export function squarify(items, x, y, w, h) {
  const out = [];
  let rest = items.filter((i) => i.value > 0).sort((a, b) => b.value - a.value);
  const total = rest.reduce((a, i) => a + i.value, 0);
  if (!total) return out;
  const scale = (w * h) / total;
  while (rest.length) {
    const side = Math.min(w, h), row = [];
    let best = Infinity, sum = 0;
    for (const it of rest) {
      const a = it.value * scale, s = sum + a, mx = Math.max(row[0]?.value * scale || a, a), worst = Math.max((side * side * mx) / (s * s), (s * s) / (side * side * a));
      if (worst > best) break;
      best = worst; sum = s; row.push(it);
    }
    const thick = sum / side;
    let off = 0;
    for (const it of row) { const len = (it.value * scale) / thick; out.push(w >= h ? { ...it, x, y: y + off, w: thick, h: len } : { ...it, x: x + off, y, w: len, h: thick }); off += len; }
    if (w >= h) { x += thick; w -= thick; } else { y += thick; h -= thick; }
    rest = rest.slice(row.length);
  }
  return out;
}
// groups: [{ name, rows: [{ s, t, n, value, chg, tip }] }]
export function treemap(el, groups, { h = 560, cap = 4 } = {}) {
  el.classList.add("tree");
  el.style.height = `${h}px`;
  let last = 0;
  const draw = () => {
    const w = el.clientWidth;
    if (w < 60 || w === last) return;
    last = w;
    el.innerHTML = squarify(groups.map((g) => ({ ...g, value: g.rows.reduce((a, r) => a + r.value, 0) })), 0, 0, w, h).map((g) => {
      const named = g.w > 60 && g.h > 34;
      return `<div class="grp" style="left:${g.x}px;top:${g.y}px;width:${g.w - 2}px;height:${g.h - 2}px">${named ? `<em>${esc(g.name)}</em>` : ""}${squarify(g.rows, 0, named ? 17 : 0, g.w - 2, g.h - 2 - (named ? 17 : 0)).map((t) => {
        const fs = Math.min(22, Math.sqrt(t.w * t.h) / 5.5, (t.w - 6) / (t.t.length * 0.66)), room = fs >= 8 && t.h > fs + 4, small = Math.max(8.5, fs * 0.78);
        return `<button data-s="${esc(t.s)}" data-tip="${esc(t.tip)}" aria-label="${esc(t.t)} ${pct(t.chg)}" style="left:${t.x}px;top:${t.y}px;width:${Math.max(1, t.w - 1)}px;height:${Math.max(1, t.h - 1)}px;background:${shade(t.chg, cap)};font-size:${fs}px">${room ? `<b>${esc(t.t)}</b>${t.h > fs + small + 8 && t.w > small * 3.7 ? `<span style="font-size:${small}px">${pct(t.chg)}</span>` : ""}` : ""}</button>`;
      }).join("")}</div>`;
    }).join("");
  };
  new ResizeObserver(draw).observe(el);
  draw();
}

// Relative rotation: strength across, momentum up, with a tail showing the last few weeks.
export function rotationPlot(el, rows, { h = 460, on = new Set() } = {}) {
  responsive(el, h, (w) => {
    const p = rows.flatMap((r) => r.pts), dx = Math.max(1, ...p.map((q) => Math.abs(q.x - 100))) * 1.12, dy = Math.max(0.5, ...p.map((q) => Math.abs(q.y - 100))) * 1.15, m = 30;
    const X = (v) => m + ((v - 100 + dx) / (2 * dx)) * (w - m - 12), Y = (v) => 12 + (1 - (v - 100 + dy) / (2 * dy)) * (h - 12 - m);
    const placed = [];
    const label = (x, y, t) => { let yy = y; for (let i = 0; i < 12; i++) { if (!placed.some((q) => Math.abs(q.y - yy) < 13 && Math.abs(q.x - x) < (q.t.length + t.length) * 3.6)) break; yy += i % 2 ? 13 * (i + 1) : -13 * (i + 1); } placed.push({ x, y: yy, t }); return yy; };
    el.innerHTML = `<svg viewBox="0 0 ${w} ${h}" role="img"><line x1="${X(100)}" x2="${X(100)}" y1="12" y2="${h - m}" stroke="var(--border)"/><line x1="${m}" x2="${w - 12}" y1="${Y(100)}" y2="${Y(100)}" stroke="var(--border)"/>
      <text class="strong" x="${w - 14}" y="24" text-anchor="end">Leading</text><text class="strong" x="${m + 4}" y="24">Improving</text><text class="strong" x="${m + 4}" y="${h - m - 6}">Lagging</text><text class="strong" x="${w - 14}" y="${h - m - 6}" text-anchor="end">Weakening</text>
      <text x="${w - 14}" y="${h - 10}" text-anchor="end">Stronger than Nifty 50 →</text><text x="14" y="${Y(100)}" transform="rotate(-90 14 ${Y(100)})" text-anchor="middle">Gaining strength →</text>
      ${rows.map((r) => {
        const hot = !on.size || on.has(r.s), end = r.pts.at(-1), c = hot ? "var(--s1)" : "var(--neutral)", lx = X(end.x), ly = label(lx, Y(end.y), r.n), right = lx > w - 120;
        return `<g opacity="${hot ? 1 : 0.55}"><polyline points="${r.pts.map((q) => `${X(q.x)},${Y(q.y)}`).join(" ")}" fill="none" stroke="${c}" stroke-width="2" stroke-opacity="${on.has(r.s) ? 0.9 : 0.35}" stroke-linejoin="round"/><circle data-s="${esc(r.s)}" data-tip="${esc(`<b>${esc(r.n)}</b><br>${r.q}<br>Strength ${end.x.toFixed(1)} · Momentum ${end.y.toFixed(1)}`)}" cx="${lx}" cy="${Y(end.y)}" r="6" fill="${c}" stroke="var(--panel)" stroke-width="2" style="cursor:pointer"/><text class="${hot ? "strong" : ""}" x="${lx + (right ? -10 : 10)}" y="${ly + 4}" text-anchor="${right ? "end" : "start"}">${esc(r.n)}</text></g>`;
      }).join("")}</svg>`;
  });
}
