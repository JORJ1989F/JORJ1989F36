// Measured ground: real elevation laid over the general relief around each named place. Renderer-free, so the flight
// engine and the background threads use exactly the same heights as the picture.
import { DEG, clamp, lerp, smoothstep, fbm3, ridged3, noise3 } from '../core/math.js';
const octavesFor = (wavelength, cell, max) => clamp(Math.floor(Math.log2(wavelength / (cell * 2))) + 1, 0, max);

/** Smooth (cubic) sample of an n x n raster at fractional pixel x, y; also hides the steps of 8-bit heights. */
function cubic(d, n, x, y) {
  const i = Math.floor(x), j = Math.floor(y), u = x - i, v = y - j, u2 = u * u, u3 = u2 * u, v2 = v * v, v3 = v2 * v;
  const a0 = (1 - 3 * u + 3 * u2 - u3) / 6, a1 = (4 - 6 * u2 + 3 * u3) / 6, a2 = (1 + 3 * u + 3 * u2 - 3 * u3) / 6, a3 = u3 / 6; let s = 0;
  for (let k = 0; k < 4; k++) { const w = k === 0 ? (1 - 3 * v + 3 * v2 - v3) / 6 : k === 1 ? (4 - 6 * v2 + 3 * v3) / 6 : k === 2 ? (1 + 3 * v + 3 * v2 - 3 * v3) / 6 : v3 / 6; let q = j - 1 + k; q = (q < 0 ? 0 : q >= n ? n - 1 : q) * n;
    const x0 = i < 1 ? 0 : i - 1, x1 = i < 0 ? 0 : i >= n ? n - 1 : i, x2 = i + 1 >= n ? n - 1 : i + 1 < 0 ? 0 : i + 1, x3 = i + 2 >= n ? n - 1 : i + 2 < 0 ? 0 : i + 2; s += w * (d[q + Math.min(x0, n - 1)] * a0 + d[q + x1] * a1 + d[q + x2] * a2 + d[q + x3] * a3); }
  return s;
}
function linear(d, n, x, y) { x = clamp(x, 0, n - 1.001); y = clamp(y, 0, n - 1.001); const i = x | 0, j = y | 0, u = x - i, v = y - j, o = j * n + i; return (d[o] * (1 - u) + d[o + 1] * u) * (1 - v) + (d[o + n] * (1 - u) + d[o + n + 1] * u) * v; }

export class Place {
  /** site: entry of SITES; meta: { f: [half m, n, lowest, step], w: [...] }; bytes: { f: Uint8Array, w: Uint8Array }; R: body radius */
  constructor(site, meta, bytes, R) {
    this.site = site; this.id = site.id; this.R = R; const la = site.lat * DEG, lo = site.lon * DEG;       // body axes: x at lon 0, y north pole, z at lon -90
    this.U = [Math.cos(la) * Math.cos(lo), Math.sin(la), -Math.cos(la) * Math.sin(lo)]; this.E = [-Math.sin(lo), 0, -Math.cos(lo)]; this.N = [-Math.sin(la) * Math.cos(lo), Math.cos(la), Math.sin(la) * Math.sin(lo)];
    const mk = (m, b) => { const [half, n, low, step] = m, h = new Float32Array(n * n), px = (2 * half) / n; for (let i = 0; i < h.length; i++) h[i] = low + b[i] * step; const s = new Float32Array(n * n); for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) { const a = Math.min(i + 1, n - 1), c = Math.max(i - 1, 0), e = Math.min(j + 1, n - 1), g = Math.max(j - 1, 0); s[j * n + i] = Math.min(Math.hypot((h[j * n + a] - h[j * n + c]) / ((a - c) * px), (h[e * n + i] - h[g * n + i]) / ((e - g) * px)), 1.6); } return { half, n, h, s, px }; };
    this.f = mk(meta.f, bytes.f); this.w = mk(meta.w, bytes.w); this.reach = Math.cos(Math.atan((this.w.half * 1.45) / R)); this.seed = (site.lat * 97 + site.lon * 13) & 0xffff;
    const f = this.f, xy = (lat, lon) => { const a = lat * DEG, b = lon * DEG, d = [Math.cos(a) * Math.cos(b), Math.sin(a), -Math.cos(a) * Math.sin(b)], q = this.dot(d, this.U); return [(this.dot(d, this.E) / q) * R, (this.dot(d, this.N) / q) * R]; }, low = (x, y, r) => { const l = []; for (let k = 0; k < 40; k++) { const a = k * 0.157, h = this.raw(f, x + Math.cos(a) * r, y + Math.sin(a) * r); l.push(h); } l.sort((p, q) => p - q); return l; };
    // solid rock shapes that the grid is too coarse for
    this.shapes = (site.buttes || []).map(([lat, lon, a, b, h, steep]) => { const [x, y] = xy(lat, lon); return { x, y, a, b, h, brg: (lat * 1e4) % 3, base: low(x, y, a * 1.9)[8], steep: steep || 1, talus: steep ? 0.12 : 0.34 }; });
    if (site.dome) { const d = site.dome; this.shapes.push({ x: 0, y: 0, a: d.a, b: d.b, h: d.h, brg: (90 - d.brg) * DEG, base: low(0, 0, d.a * 1.6)[12], steep: 0.55, talus: 0.03, round: 1 }); }
    if (site.crater) { const l = low(0, 0, site.crater.r * 2.6); this.crater = { ...site.crater, base: l[20] }; }
    if (site.lake) this._lake(site.lake[0]); this.dry = site.id === 'death-valley' || (this.w.h.every((q) => q > 0.5) && site.lat !== undefined && !!site.inland);
  }
  solidList() { return this._solid || (this._solid = this.site.solids.map(([lat, lon, half, h]) => { const a = lat * DEG, b = lon * DEG, l = this.local(Math.cos(a) * Math.cos(b), Math.sin(a), -Math.cos(a) * Math.sin(b)); return { e: l[0], n: l[1], half, h, base: this.raw(this.f, l[0], l[1]) }; })); }
  dot(a, b) { return a[0] * b[0] + a[1] * b[1] + a[2] * b[2]; }
  raw(g, x, y) { return cubic(g.h, g.n, ((x / g.half) * 0.5 + 0.5) * g.n - 0.5, (0.5 - (y / g.half) * 0.5) * g.n - 0.5); }
  slope(g, x, y) { return linear(g.s, g.n, ((x / g.half) * 0.5 + 0.5) * g.n - 0.5, (0.5 - (y / g.half) * 0.5) * g.n - 0.5); }
  _lake(level) {      // the pixels of the lake: everything below its level that is joined to its deepest point
    const { h, n } = this.f, m = new Float32Array(n * n); let b = 0; for (let i = 0; i < h.length; i++) { const x = i % n, y = (i / n) | 0; if (Math.hypot(x - n / 2, y - n / 2) < n * 0.42 && h[i] < h[b] && h[i] < level - 2) b = i; } if (!(h[b] < level - 2)) { this.lakeLevel = null; return; }
    const st = [b]; m[b] = 1; while (st.length) { const i = st.pop(), x = i % n; for (const q of [x > 0 ? i - 1 : -1, x < n - 1 ? i + 1 : -1, i - n, i + n]) if (q >= 0 && q < h.length && !m[q] && h[q] < level - 0.2) { m[q] = 1; st.push(q); } } this.lakeMask = m; this.lakeLevel = level;
  }
  /** where a direction falls on this place's plane, in metres east and north; null when out of reach */
  local(x, y, z) { const U = this.U, d = x * U[0] + y * U[1] + z * U[2]; if (d < this.reach) return null; const k = this.R / d, e = (x * this.E[0] + z * this.E[2]) * k, n = (x * this.N[0] + y * this.N[1] + z * this.N[2]) * k, a = Math.max(Math.abs(e), Math.abs(n)); return a < this.w.half ? [e, n, a] : null; }
  cover(a) { return 1 - smoothstep(this.w.half * 0.7, this.w.half * 0.985, a); }
  height(l, x, y, z, cell) {
    const [e, n, a] = l, R = this.R, S = this.site, f = this.f, w = this.w, k = 1 - smoothstep(f.half * 0.8, f.half * 0.985, a); let hw = 0, sw = 0, hf = 0, sf = 0;
    const det = (s, wave, cap) => { let h = 0; const o1 = octavesFor(wave, cell, 6); if (o1 > 0) { const q = R / wave; h += (ridged3(x * q, y * q, z * q, o1, this.seed) - 0.42) * wave * 0.20 * Math.min(s, cap); } const o2 = octavesFor(70, cell, 5); if (o2 > 0) { const q = R / 70; h += fbm3(x * q, y * q, z * q, o2, this.seed + 7) * (0.35 + 11 * Math.min(s, 0.9)); } return h; };
    if (k < 1) { hw = this.raw(w, e, n); sw = this.slope(w, e, n); hw += det(sw, w.px * 2.1, 0.8); } if (k > 0) { hf = this.raw(f, e, n); sf = this.slope(f, e, n); hf += det(sf, Math.min(f.px * 2.4, 420), 1.1); }
    let h = k <= 0 ? hw : k >= 1 ? hf : lerp(hw, hf, k); const sl = lerp(sw, sf, k);
    if (S.palO && S.palO.flat) h = lerp(h, this.raw(f, 0, 0) + fbm3(x * R / 3, y * R / 3, z * R / 3, octavesFor(3, cell, 3), 5) * 0.03, 1 - smoothstep(0.01, 0.04, sl));
    if (S.dunes && a < f.half) { const [amp, wave, dir] = S.dunes, c = Math.cos(dir * DEG), s = Math.sin(dir * DEG), q = (e * s + n * c) / wave + noise3(e / (wave * 5), n / (wave * 5), 3, 5) * 2.2 + noise3(e / (wave * 1.7), n / (wave * 1.7), 1, 6) * 0.5, t = q - Math.floor(q), p = t < 0.72 ? smoothstep(0, 0.72, t) : 1 - (t - 0.72) / 0.28; if (wave > cell * 3) h += amp * (p - 0.45) * (0.55 + 0.9 * (noise3(e / (wave * 3), n / (wave * 3), 9, 8) + 0.5)) * (1 - smoothstep(0.12, 0.3, sl)) * k; }
    if (this.crater) { const c = this.crater, th = Math.atan2(n, e), q = Math.hypot(e, n) / (c.r * (1 + 0.035 * Math.cos(4 * th + 0.6) + 0.02 * noise3(Math.cos(th) * 3, Math.sin(th) * 3, 1, 4))); if (q < 3) { const rough = fbm3(e / 60, n / 60, 2, octavesFor(60, cell, 5), 12), g = Math.abs(Math.sin(th * 17 + rough * 3)), z0 = q < 1 ? c.rim - c.depth + c.depth * Math.pow(smoothstep(0.24, 1.02, q) * 0.45 + 0.55 * Math.pow(q, 3.2), 1.0) - (1 - g) * 7 * smoothstep(0.35, 0.7, q) * smoothstep(1, 0.9, q) : c.rim * Math.exp(-(q - 1) / 0.42); h = lerp(c.base + z0 + rough * (q < 0.3 ? 1 : 6), h, smoothstep(1.7, 2.9, q)); } }
    if (S.strata && a < f.half) { const nz = noise3(e / 900, n / 900, 0, 21) * 26; h = lerp(h, this.terrace(h + nz) - nz, k * smoothstep(0.10, 0.28, sl)); }
    if (S.peak) { const [top, sl0, base] = S.peak, r = Math.hypot(e, n); if (r < 6000) { const th = Math.atan2(n, e), jag = 1 + 0.20 * Math.cos(3 * th + 0.8) + 0.10 * Math.cos(5 * th + 2) + 0.16 * noise3(Math.cos(th) * 3, Math.sin(th) * 3, r / 900, 14), q = top - r * sl0 * jag - 0.00003 * r * r + (r > 30 ? ridged3(x * R / 420, y * R / 420, z * R / 420, octavesFor(420, cell, 5), 9) * Math.min(r * 0.12, 60) - Math.min(r * 0.06, 30) : 0); const o = Math.max(h, q), dd = Math.abs(h - q); h = o + Math.max(0, 60 - dd) * Math.max(0, 60 - dd) / 240 * (r > 200 ? 1 : 0); void base; } }      // summits above the top of the elevation tiles
    for (const s of this.shapes) { const dx = e - s.x, dy = n - s.y, c = Math.cos(s.brg), q = Math.sin(s.brg), u = (dx * c + dy * q) / s.a, v = (dy * c - dx * q) / s.b; if (Math.abs(u) > 4 || Math.abs(v) > 4) continue;
      const th = Math.atan2(v, u), jag = 1 + 0.10 * noise3(Math.cos(th) * 2.2, Math.sin(th) * 2.2, s.a, 31) + 0.035 * noise3(Math.cos(th) * 9, Math.sin(th) * 9, s.a, 32) * (cell < s.b * 0.2 ? 1 : 0), r = Math.pow(Math.pow(Math.abs(u), 2.6) + Math.pow(Math.abs(v), 2.6), 1 / 2.6) / jag, wall = s.round ? Math.pow(clamp(1 - Math.pow(clamp(r, 0, 1), 5.5), 0, 1), 0.5) : 1 - smoothstep(s.steep > 1 ? 0.62 : 0.86, 1, r), tal = s.h * s.talus * clamp(1 - (r - 0.85) / (s.round ? 0.2 : 1.5), 0, 1); if (r < 4) { const top = s.base + s.talus * s.h + (s.h * (1 - s.talus)) * wall + fbm3(e / 45, n / 45, 4, octavesFor(45, cell, 4), 33) * 5 * wall; h = Math.max(h, wall > 0.002 ? top : lerp(h, s.base + tal, smoothstep(0, 0.4, clamp(1 - (r - 0.85) / (s.round ? 0.2 : 1.5), 0, 1)))); } }
    return h;
  }
  /** layered rock: hard beds stand as cliffs, soft beds lie back as slopes and benches */
  terrace(h) { const b = this.site.strata; if (h <= b[0][0]) return h; for (let i = 0; i < b.length; i++) { const lo = b[i][0], hi = i + 1 < b.length ? b[i + 1][0] : lo + 55; if (h < hi || i === b.length - 1) { const t = clamp((h - lo) / (hi - lo), 0, 1), hard = b[i][1], w = lerp(0.5, 0.10, hard); return h > hi ? h : lo + (hi - lo) * lerp(t, smoothstep(0.5 - w, 0.5 + w, t), hard); } } return h; }
  /** level of standing water here, NaN when the general sea level applies, -1e9 for dry land below sea level */
  water(l) { if (this.lakeMask && l[2] < this.f.half) { const g = this.f; if (linear(this.lakeMask, g.n, ((l[0] / g.half) * 0.5 + 0.5) * g.n - 0.5, (0.5 - (l[1] / g.half) * 0.5) * g.n - 0.5) > 0.4) return this.lakeLevel; } return this.dry && l[2] < this.w.half * 0.9 ? -1e9 : NaN; }
}
/** Wraps a surface so that any place in the (growing) list replaces the general relief around it. */
export function withPlaces(surf, places) {
  const base = surf.height, sea = surf.hasOcean ? surf.seaLevel : -1e9;
  surf.places = places; surf.height = (x, y, z, cell) => { for (let i = places.length - 1; i >= 0; i--) { const p = places[i], l = p.local(x, y, z); if (l) { const c = p.cover(l[2]), h = p.height(l, x, y, z, cell) + (surf.fine ? surf.fine(x, y, z, cell) * ((p.site.models || []).length ? smoothstep(12, 90, Math.hypot(l[0], l[1])) : 1) : 0); return c >= 1 ? h : lerp(base(x, y, z, cell), h, c); } } return base(x, y, z, cell); };
  surf.waterAt = (x, y, z) => { for (let i = places.length - 1; i >= 0; i--) { const p = places[i]; if (!p.lakeMask && !p.dry) continue; const l = p.local(x, y, z); if (l) { const w = p.water(l); if (w === w) return w; } } return sea; };
  surf.oddWater = (d, ang) => places.some((p) => (p.lakeMask || p.dry) && Math.acos(clamp(p.dot(d, p.U), -1, 1)) < ang + (p.lakeMask ? p.f.half : p.w.half) * 1.42 / p.R); return surf;
}
/**
 * Light on a place from its own relief: red = how open the sky is, green = whether the sun reaches it (soft-edged).
 * sun: direction to the sun on the place's plane [east, north, up]. Returns RGBA bytes, first row at the south edge.
 */
export function shadeRaster(g, outer, sun) {
  const { h, n, px } = g, out = new Uint8Array(n * n * 4), el = sun[2] / Math.max(Math.hypot(sun[0], sun[1]), 1e-4), sx = sun[0] / Math.max(Math.hypot(sun[0], sun[1]), 1e-4), sy = -sun[1] / Math.max(Math.hypot(sun[0], sun[1]), 1e-4), top = h.reduce((a, b) => Math.max(a, b), -1e9), D = [[1, 0], [0.7, 0.7], [0, 1], [-0.7, 0.7], [-1, 0], [-0.7, -0.7], [0, -1], [0.7, -0.7]];
  const outAt = outer ? (x, y) => { const k = g.half / outer.half, X = ((((x + 0.5) / n) * 2 - 1) * k * 0.5 + 0.5) * outer.n - 0.5, Y = ((((y + 0.5) / n) * 2 - 1) * k * 0.5 + 0.5) * outer.n - 0.5; return linear(outer.h, outer.n, X, Y); } : null;
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
    const z = h[j * n + i]; let open = 0; for (const [dx, dy] of D) { let m = 0; for (const r of [1.5, 3, 6, 12, 24]) { const x = i + dx * r, y = j + dy * r; if (x < 0 || y < 0 || x >= n - 1 || y >= n - 1) break; const s = (h[(y | 0) * n + (x | 0)] - z) / (r * px); if (s > m) m = s; } open += 1 / Math.sqrt(1 + m * m) ** 1.6; }
    let vis = el <= -0.02 ? 0 : 1; if (vis) { let r = 1.2, b = 1; for (let k = 0; k < 64; k++) { const x = i + sx * r, y = j + sy * r, ray = z + el * r * px; if (ray > top + 5 && !outAt) break; let q; if (x < 0 || y < 0 || x >= n - 1 || y >= n - 1) { if (!outAt || r * px > 60000 || ray > 9200) break; q = outAt(x, y) - 25; } else q = linear(h, n, x, y); const c = (ray - q) / (r * px * 0.011 + px * 0.10); if (c < b) b = c; if (b < -1) break; r *= 1.075; r += 0.35; } vis = clamp(b * 0.5 + 0.5, 0, 1); }
    const o = ((n - 1 - j) * n + i) * 4; out[o] = clamp((open / 8) * 255, 0, 255); out[o + 1] = vis * 255; out[o + 3] = 255;
  }
  return out;
}
