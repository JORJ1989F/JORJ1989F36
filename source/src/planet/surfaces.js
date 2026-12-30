// Planet surfaces: where the ground is (height in metres for any direction) and what colour it is.
// Real bodies read real maps; everything else is generated from a seed. CPU-side and renderer-free:
// colour maps are returned as raw RGBA pixel arrays.
import { withPlaces } from './ground.js';
import { DEG, clamp, lerp, smoothstep, fbm3, ridged3, bowls3, noise3, rng, hash32 } from '../core/math.js';

/** Equirectangular raster with bilinear sampling by direction (body axes). */
export class EquirectMap {
  constructor(width, height, data, channels = 4) { this.w = width; this.h = height; this.d = data; this.c = channels; }
  sample(dx, dy, dz, ch = 0) {
    const n = Math.hypot(dx, dy, dz) || 1;
    const lon = Math.atan2(-dz, dx), lat = Math.asin(clamp(dy / n, -1, 1));
    let x = (lon / (2 * Math.PI) + 0.5) * this.w - 0.5, y = (0.5 - lat / Math.PI) * this.h - 0.5;
    y = clamp(y, 0, this.h - 1);
    const x0 = Math.floor(x), y0 = Math.floor(y), fx = x - x0, fy = y - y0, w = this.w;
    const xa = ((x0 % w) + w) % w, xb = (xa + 1) % w, ya = y0, yb = Math.min(y0 + 1, this.h - 1), c = this.c, d = this.d;
    const a = d[(ya * w + xa) * c + ch], b = d[(ya * w + xb) * c + ch], e = d[(yb * w + xa) * c + ch], f = d[(yb * w + xb) * c + ch];
    return (a * (1 - fx) + b * fx) * (1 - fy) + (e * (1 - fx) + f * fx) * fy;
  }
}

// number of noise octaves that are still larger than two grid cells at this LOD level
const octavesFor = (wavelength, cell, max) => clamp(Math.floor(Math.log2(wavelength / (cell * 2))) + 1, 0, max);

const craterField = bowls3;
function craters(x, y, z, R, cell, seed, scales, weight = 1) {
  let h = 0;
  for (let i = 0; i < scales.length; i++) {
    const [size, depth] = scales[i];
    if (size < cell * 3) break;
    const f = R / size; h += craterField(x * f, y * f, z * f, seed + i * 17, depth) * Math.min(1, (size / cell - 3) / 3);
  }
  return h * weight;
}

// ------------------------------------------------------------------ Earth
export const HANGAR = [Math.cos(35.05 * DEG) * Math.cos(-117.6 * DEG), Math.sin(35.05 * DEG), -Math.cos(35.05 * DEG) * Math.sin(-117.6 * DEG)];      // the dry lake bed the hangar stands on
export function earthSurface(def, heightMap) {
  const R = def.radius;
  const height = (x, y, z, cell) => {
    const land = heightMap.sample(x, y, z, 0) * 24.5, depth = heightMap.sample(x, y, z, 1) * 32, wm = heightMap.sample(x, y, z, 2) / 255;
    const f1 = R / 45e3, coast = fbm3(x * f1, y * f1, z * f1, octavesFor(45e3, cell, 6), 11);
    const w = smoothstep(0.38, 0.62, wm + 0.2 * coast) * (1 - smoothstep(40, 140, land));
    const rug = clamp(land / 2400, 0.12, 1.7);
    const hd = Math.hypot(x - HANGAR[0], y - HANGAR[1], z - HANGAR[2]) * R, far = smoothstep(3500, 14e3, hd);
    let h = Math.max(land, 2);
    const o1 = octavesFor(70e3, cell, 9);
    if (o1 > 0) {
      const f = R / 70e3, amp = 900 + 2100 * clamp(rug - 0.45, 0, 1.25), wf = R / 26e3, wx = noise3(x * wf, y * wf, z * wf, 61) * 0.16, wz = noise3(x * wf + 9, y * wf, z * wf, 67) * 0.16;      // bent ridgelines
      h += rug * (ridged3(x * f + wx, y * f, z * f + wz, o1, 3) * amp - amp * 0.38);
      const hi = smoothstep(1.05, 1.7, rug), o6 = octavesFor(21e3, cell, 8);      // the great ranges: knife ridges a few kilometres above deep valleys
      if (hi > 0 && o6 > 0) { const q = R / 21e3, r6 = ridged3(x * q + wx * 2, y * q, z * q + wz * 2, o6, 71); h += hi * (Math.pow(r6, 1.5) * 4300 - 1500); }
      const o7 = octavesFor(30e3, cell, 9), mid = smoothstep(0.1, 0.22, rug) * (1 - hi);      // ordinary uplands: separate ranges with flat basins between them
      if (mid > 0 && o7 > 0) { const q = R / 30e3, r7 = ridged3(x * q + wx * 2, y * q, z * q + wz * 2, o7, 83); h += mid * smoothstep(0.50, 0.92, r7) * r7 * 1500 * far; }
      const o5 = octavesFor(9500, cell, 7); if (o5 > 0) { const q = R / 9500, r5 = ridged3(x * q + wx * 3, y * q, z * q + wz * 3, o5, 33); h += (60 + 760 * clamp(rug - 0.25, 0, 1.2)) * (r5 * r5 * 1.5 - 0.3); }      // spurs and gullies
    }
    const o2 = octavesFor(1800, cell, 7);
    if (o2 > 0) { const f = R / 1800; h += (0.25 + rug) * fbm3(x * f, y * f, z * f, o2, 5) * 60; }
    const o3 = octavesFor(40, cell, 5);
    if (o3 > 0) { const f = R / 40; h += fbm3(x * f, y * f, z * f, o3, 9) * 2.2; }
    h = Math.max(h, 0.5);
    if (w <= 0) return h;
    let s = -Math.max(depth, 4);
    const o4 = octavesFor(30e3, cell, 8);
    if (o4 > 0) { const f = R / 30e3; s += fbm3(x * f, y * f, z * f, o4, 21) * Math.min(depth * 0.35, 450) - 2; }
    return lerp(Math.min(h, 60), s, w);
  };
  return { height, seaLevel: 0, hasOcean: true, minHeight: -8200, maxHeight: 9000, waterColor: [0.012, 0.06, 0.13] };
}

// ------------------------------------------------------------------ Moon (real LOLA elevation + generated small craters)
export function moonSurface(def, heightMap) {
  const R = def.radius, lo = def.surface.heightMin, span = def.surface.heightMax - lo;
  const height = (x, y, z, cell) => {
    const v = heightMap.sample(x, y, z, 0) * 16 + heightMap.sample(x, y, z, 1) / 16;      // 12-bit
    let h = lo + (v / 4095) * span;
    h += craters(x, y, z, R, cell, 77, [[9000, 380], [2600, 150], [700, 55], [180, 16], [45, 4.5], [11, 1.2]]);
    const o = octavesFor(3000, cell, 8);
    if (o > 0) { const f = R / 3000; h += fbm3(x * f, y * f, z * f, o, 13) * 45; }
    return h;
  };
  const fine = (x, y, z, cell) => craters(x, y, z, R, cell, 77, [[2600, 110], [700, 50], [180, 15], [45, 4.2], [11, 1.1]], 0.85);      // small craters the measured maps are too coarse to hold
  return { height, fine, hasOcean: false, minHeight: lo, maxHeight: def.surface.heightMax };
}

// ------------------------------------------------------------------ Mars (feature model; see README for the data note)
const dirOf = (lat, lon) => { const a = lat * DEG, o = lon * DEG; return [Math.cos(a) * Math.cos(o), Math.sin(a), -Math.cos(a) * Math.sin(o)]; };
const MARS_BUMPS = [   // lat, lon, sigma km, height m, flat-top factor
  [-4, -108, 2300, 6200, 0], [18.65, -133.8, 190, 19500, 0.55], [11.9, -104.1, 120, 12500, 0.4], [1.5, -113.0, 110, 9500, 0.4], [-8.4, -120.1, 135, 12000, 0.5],
  [25.0, 147.2, 120, 10500, 0.3], [24, 150, 700, 3200, 0], [-42.4, 70.5, 820, -8200, 0.6], [-49.7, -44, 420, -4600, 0.5], [13, 88, 470, -3600, 0.5],
  [46.7, 117.5, 1300, -1400, 0], [88, 0, 420, 2600, 0.4], [-87, 0, 300, 3200, 0.4], [40.5, -117.6, 230, 5200, 0.3],
].map(([la, lo, s, h, flat]) => ({ d: dirOf(la, lo), s: s * 1e3, h, flat }));
const MARINERIS = [[-6, -100], [-7.5, -90], [-10, -78], [-13, -66], [-14.2, -58], [-12.5, -46], [-8, -37], [-3, -31]].map(([a, o]) => dirOf(a, o));
const LOWLAND_POLE = dirOf(68, -152);
export function marsSurface(def, mola = null) {
  const R = def.radius;
  if (mola) {      // NASA's laser altimeter map, with finer craters and roughness added below its 15 km grid
    const height = (x, y, z, cell) => {
      let h = mola.sample(x, y, z, 0) * 256 + mola.sample(x, y, z, 1) - 9000; const low = smoothstep(500, -3500, h);
      const o1 = octavesFor(24e3, cell, 8); if (o1 > 0) { const f = R / 24e3; h += fbm3(x * f, y * f, z * f, o1, 3) * lerp(260, 90, low); }
      h += craters(x, y, z, R, cell, 55, [[12e3, 300], [3000, 90], [800, 28], [200, 8], [50, 2.5]], lerp(1, 0.3, low)); const o2 = octavesFor(900, cell, 7); if (o2 > 0) { const f = R / 900; h += ridged3(x * f, y * f, z * f, o2, 7) * 30 - 10; } return h;
    };
    const fine = (x, y, z, cell) => craters(x, y, z, R, cell, 55, [[800, 26], [200, 8], [50, 2.4], [14, 0.5]], 0.7);
    return { height, fine, hasOcean: false, minHeight: -8500, maxHeight: 22000 };
  }
  const height = (x, y, z, cell) => {
    const f0 = R / 900e3, warp = fbm3(x * f0, y * f0, z * f0, octavesFor(900e3, cell, 6), 31);
    const dn = x * LOWLAND_POLE[0] + y * LOWLAND_POLE[1] + z * LOWLAND_POLE[2];
    const low = smoothstep(-0.12, 0.42, dn + 0.22 * warp);
    let h = lerp(1900, -3900, low);
    for (const b of MARS_BUMPS) {
      const c = clamp(x * b.d[0] + y * b.d[1] + z * b.d[2], -1, 1);
      if (c < 0.2 && b.s < 1.5e6) continue;
      const dist = Math.acos(c) * R, q = dist / b.s;
      if (q > 3.2) continue;
      let g = Math.exp(-q * q);
      if (b.flat) g = lerp(g, smoothstep(1.25, 0.55, q), b.flat);
      h += b.h * g;
      if (b.h > 9000 && q < 0.16) h -= 2600 * smoothstep(0.16, 0.08, q);       // summit caldera
    }
    // Valles Marineris: trough along a great-circle polyline
    let dmin = 1e9;
    for (let i = 0; i < MARINERIS.length - 1; i++) {
      const a = MARINERIS[i], b = MARINERIS[i + 1];
      const abx = b[0] - a[0], aby = b[1] - a[1], abz = b[2] - a[2];
      const t = clamp(((x - a[0]) * abx + (y - a[1]) * aby + (z - a[2]) * abz) / (abx * abx + aby * aby + abz * abz), 0, 1);
      const d = Math.hypot(x - a[0] - abx * t, y - a[1] - aby * t, z - a[2] - abz * t) * R;
      if (d < dmin) dmin = d;
    }
    if (dmin < 260e3) {
      const f = R / 120e3, wv = 1 + 0.45 * fbm3(x * f, y * f, z * f, octavesFor(120e3, cell, 5), 41);
      // walls cut by spurs and gullies, a bench halfway down, landslide aprons and a floor of low mesas
      const fg = R / 26e3, og = octavesFor(26e3, cell, 8), gul = og > 0 ? ridged3(x * fg, y * fg, z * fg, og, 43) : 0.4, e = dmin / wv + (0.45 - gul) * 26e3;
      h -= 3000 * smoothstep(92e3, 80e3, e) + 3400 * smoothstep(74e3, 60e3, e) + 1100 * smoothstep(60e3, 36e3, e);
      const fl = R / 17e3, ofl = octavesFor(17e3, cell, 7); if (ofl > 0 && e < 62e3) h += smoothstep(62e3, 50e3, e) * smoothstep(0.05, 0.16, fbm3(x * fl, y * fl, z * fl, ofl, 47)) * 700;
    }
    const o1 = octavesFor(400e3, cell, 10);
    if (o1 > 0) { const f = R / 400e3; h += fbm3(x * f, y * f, z * f, o1, 3) * 1500; }
    h += craters(x, y, z, R, cell, 55, [[160e3, 1500], [45e3, 700], [12e3, 300], [3000, 90], [800, 28], [200, 8], [50, 2.5]], lerp(1, 0.3, low));
    const o2 = octavesFor(900, cell, 7);
    if (o2 > 0) { const f = R / 900; h += ridged3(x * f, y * f, z * f, o2, 7) * 60 - 20; }
    return h;
  };
  return { height, hasOcean: false, minHeight: -9500, maxHeight: 22000 };
}

// ------------------------------------------------------------------ generated worlds
// palette stops: [height 0..1, r, g, b]
export const PRESETS = {
  terran: { amp: 5200, cont: 4200e3, ridge: 0.9, crater: 0, sea: 0.52, ice: 0.86, palette: [[0, 0.76, 0.7, 0.5], [0.08, 0.2, 0.36, 0.12], [0.35, 0.3, 0.38, 0.16], [0.6, 0.42, 0.36, 0.26], [0.85, 0.5, 0.47, 0.44], [1, 0.95, 0.95, 0.97]], water: [0.01, 0.07, 0.16], veg: true },
  ocean: { amp: 4200, cont: 3000e3, ridge: 0.5, crater: 0, sea: 0.74, ice: 0.9, palette: [[0, 0.8, 0.74, 0.55], [0.2, 0.25, 0.4, 0.2], [0.7, 0.45, 0.4, 0.33], [1, 0.9, 0.9, 0.9]], water: [0.008, 0.09, 0.17], veg: true },
  desert: { amp: 6500, cont: 3500e3, ridge: 1.1, crater: 0.5, sea: null, ice: 0.93, palette: [[0, 0.42, 0.24, 0.14], [0.3, 0.66, 0.4, 0.22], [0.6, 0.78, 0.55, 0.33], [0.85, 0.62, 0.45, 0.33], [1, 0.86, 0.78, 0.68]] },
  venusian: { amp: 5000, cont: 3800e3, ridge: 0.8, crater: 0.15, sea: null, ice: 2, palette: [[0, 0.33, 0.2, 0.1], [0.5, 0.6, 0.42, 0.2], [1, 0.8, 0.66, 0.4]] },
  volcanic: { amp: 5000, cont: 3800e3, ridge: 0.8, crater: 0.15, sea: null, ice: 2, palette: [[0, 0.33, 0.2, 0.1], [0.5, 0.6, 0.42, 0.2], [1, 0.8, 0.66, 0.4]] },
  lava: { amp: 4200, cont: 2600e3, ridge: 1.3, crater: 0.2, sea: null, ice: 2, palette: [[0, 1.0, 0.36, 0.05], [0.12, 0.42, 0.08, 0.02], [0.2, 0.07, 0.06, 0.06], [0.7, 0.16, 0.14, 0.13], [1, 0.3, 0.27, 0.25]], emissiveBelow: 0.14 },
  rock: { amp: 5200, cont: 2500e3, ridge: 0.7, crater: 1, sea: null, ice: 2, palette: [[0, 0.22, 0.21, 0.2], [0.5, 0.42, 0.4, 0.37], [1, 0.62, 0.6, 0.57]] },
  cratered: { amp: 4500, cont: 2500e3, ridge: 0.5, crater: 1.2, sea: null, ice: 2, palette: [[0, 0.25, 0.24, 0.23], [0.5, 0.45, 0.43, 0.41], [1, 0.66, 0.64, 0.6]] },
  darkcratered: { amp: 3500, cont: 2500e3, ridge: 0.3, crater: 1.3, sea: null, ice: 2, palette: [[0, 0.1, 0.09, 0.08], [0.6, 0.22, 0.2, 0.17], [1, 0.5, 0.48, 0.44]] },
  ice: { amp: 2600, cont: 2200e3, ridge: 1.4, crater: 0.25, sea: null, ice: 2, palette: [[0, 0.55, 0.62, 0.7], [0.4, 0.78, 0.84, 0.9], [0.75, 0.9, 0.93, 0.96], [1, 1, 1, 1]] },
  icerock: { amp: 3200, cont: 2400e3, ridge: 0.9, crater: 0.7, sea: null, ice: 2, palette: [[0, 0.3, 0.27, 0.24], [0.4, 0.5, 0.47, 0.43], [0.75, 0.74, 0.74, 0.76], [1, 0.93, 0.94, 0.96]] },
  sulfur: { amp: 3800, cont: 2200e3, ridge: 0.9, crater: 0.05, sea: null, ice: 2, palette: [[0, 0.35, 0.25, 0.08], [0.3, 0.8, 0.68, 0.2], [0.6, 0.93, 0.86, 0.4], [0.85, 0.85, 0.42, 0.14], [1, 0.95, 0.95, 0.8]] },
  titan: { amp: 1800, cont: 2600e3, ridge: 0.5, crater: 0.05, sea: 0.3, ice: 2, palette: [[0, 0.3, 0.2, 0.08], [0.4, 0.55, 0.4, 0.18], [1, 0.75, 0.6, 0.32]], water: [0.05, 0.035, 0.015] },
  asteroid: { amp: 0.16, relative: true, cont: 1, ridge: 0.4, crater: 1.4, sea: null, ice: 2, palette: [[0, 0.16, 0.15, 0.14], [0.5, 0.3, 0.28, 0.26], [1, 0.45, 0.43, 0.4]] },
};

export function proceduralSurface(def) {
  const s = def.surface, P = PRESETS[s.preset || s.relief] || PRESETS.rock, R = def.radius, seed = (s.seed ?? hash32('surf', def.id)) & 0xffff;
  const r = rng(hash32('surfp', def.id, seed));
  const amp = P.relative ? P.amp * R : (s.reliefScale ?? P.amp) * r.range(0.8, 1.2) * clamp(Math.sqrt(R / 6.4e6), 0.25, 1.3);
  const cont = P.relative ? R * 1.2 : Math.min(P.cont * r.range(0.75, 1.25), R * 1.3);
  const off = [r() * 50, r() * 50, r() * 50];
  const seaLevel = P.sea == null ? null : (P.sea - 0.5) * 2 * amp * 0.55;
  const raw = (x, y, z, cell) => {
    const f0 = R / cont, X = x + off[0] / f0, Y = y + off[1] / f0, Z = z + off[2] / f0;
    let c = fbm3(X * f0, Y * f0, Z * f0, octavesFor(cont, cell, 7), seed);             // continents -0.5..0.5
    let h = c * 2 * amp * 0.55;
    const m = smoothstep(-0.05, 0.35, c) * P.ridge;
    const o1 = octavesFor(cont / 6, cell, 10);
    if (o1 > 0 && m > 0.01) { const f = R / (cont / 6); h += m * (ridged3(x * f, y * f, z * f, o1, seed + 5) - 0.35) * amp * 0.7; }
    const o2 = octavesFor(2500, cell, 8);
    if (o2 > 0) { const f = R / 2500; h += fbm3(x * f, y * f, z * f, o2, seed + 9) * Math.min(90, amp * 0.03); }
    if (P.crater) h += craters(x, y, z, R, cell, seed + 3, [[R * 0.12, amp * 0.22], [R * 0.035, amp * 0.1], [R * 0.01, amp * 0.045], [R * 0.0028, amp * 0.016], [900, 30], [220, 9], [55, 2.6]].filter((q) => q[0] > 40), P.crater);
    return h;
  };
  const span = amp * 1.6;
  const stops = P.palette, water = s.waterColor || P.water || [0.01, 0.07, 0.16];
  /** Linear-light colour for a direction; used to bake the planet's global colour map. */
  const color = (x, y, z, cell, out) => {
    const h = raw(x, y, z, cell), lat = Math.abs(y);
    if (seaLevel != null && h < seaLevel) {
      const d = clamp((seaLevel - h) / (amp * 0.25), 0, 1);
      out[0] = lerp(water[0] * 3.2 + 0.03, water[0], d); out[1] = lerp(water[1] * 2.4 + 0.05, water[1], d); out[2] = lerp(water[2] * 1.8 + 0.06, water[2], d);
    } else {
      const base = seaLevel != null ? seaLevel : -span / 2;
      const t = clamp((h - base) / (span / 2 - base), 0, 1);
      let i = 0; while (i < stops.length - 2 && t > stops[i + 1][0]) i++;
      const a = stops[i], b = stops[i + 1], k = clamp((t - a[0]) / (b[0] - a[0] || 1), 0, 1);
      const n = 0.82 + 0.36 * (fbm3(x * 9 + 7, y * 9, z * 9, 4, seed + 77) + 0.5);
      out[0] = lerp(a[1], b[1], k) * n; out[1] = lerp(a[2], b[2], k) * n; out[2] = lerp(a[3], b[3], k) * n;
      if (P.veg) {                                               // dry belts and cold belts
        const dry = smoothstep(0.15, 0.4, lat) * smoothstep(0.6, 0.38, lat) * (0.6 + fbm3(x * 3, y * 3, z * 3, 3, seed + 81));
        out[0] = lerp(out[0], 0.72, dry * 0.75); out[1] = lerp(out[1], 0.58, dry * 0.75); out[2] = lerp(out[2], 0.36, dry * 0.75);
      }
    }
    const iceEdge = P.ice + 0.06 * fbm3(x * 6, y * 6, z * 6, 4, seed + 91);
    if (lat > iceEdge) { const k = smoothstep(iceEdge, iceEdge + 0.03, lat); out[0] = lerp(out[0], 0.93, k); out[1] = lerp(out[1], 0.95, k); out[2] = lerp(out[2], 0.98, k); }
    return out;
  };
  return { height: raw, color, seaLevel, hasOcean: seaLevel != null, minHeight: -span, maxHeight: span * 1.2, waterColor: water, emissive: P.emissiveBelow != null };
}

/** Generic relief under a real colour map (Mercury, Venus surface...). */
export function texturedSurface(def) {
  const p = proceduralSurface({ ...def, surface: { ...def.surface, preset: def.surface.relief || 'cratered' } });
  return { height: p.height, hasOcean: false, minHeight: p.minHeight, maxHeight: p.maxHeight };
}

/** Banded gas giant colours (generated). */
export function gasSurface(def) {
  const s = def.surface, seed = (s.seed ?? hash32('gas', def.id)) & 0xffff, pal = s.palette || [0.8, 0.7, 0.55], bands = s.bands || 12;
  const r = rng(seed), storms = [];
  for (let i = 0; i < (s.storms || 0); i++) storms.push({ lat: r.range(-0.6, 0.6), lon: r() * 6.283, size: r.range(0.03, 0.09), dark: r() < 0.5 });
  const color = (x, y, z, cell, out) => {
    const turb = fbm3(x * 4, y * 14, z * 4, 5, seed) * 0.05, lat = y + turb;
    let b = noise3(lat * bands, 3.3, 7.7, seed) * 0.5 + 0.5; b = smoothstep(0.2, 0.8, b);
    const fine = fbm3(x * 10, lat * 60, z * 10, 4, seed + 3) * 0.25;
    let k = clamp(0.55 + (b - 0.5) * 0.7 + fine, 0, 1.3);
    for (const st of storms) {
      const lon = Math.atan2(-z, x), dl = Math.atan2(Math.sin(lon - st.lon), Math.cos(lon - st.lon));
      const q = Math.hypot(dl * 0.5, y - st.lat) / st.size;
      if (q < 1) k = lerp(k, st.dark ? 0.3 : 1.2, (1 - q * q));
    }
    const pole = smoothstep(0.75, 0.98, Math.abs(y));
    out[0] = lerp(pal[0] * k, pal[0] * 0.55, pole) * (0.9 + b * 0.25); out[1] = lerp(pal[1] * k, pal[1] * 0.6, pole); out[2] = lerp(pal[2] * k, pal[2] * 0.7, pole) * (1.1 - b * 0.2);
    return out;
  };
  return { height: () => 0, color, flat: true, hasOcean: false, minHeight: 0, maxHeight: 0 };
}

const lin2srgb = (v) => { v = clamp(v, 0, 1); return Math.round((v <= 0.0031308 ? v * 12.92 : 1.055 * Math.pow(v, 1 / 2.4) - 0.055) * 255); };
/**
 * Generator that bakes a surface's colour function into an equirect RGBA (sRGB) pixel array, a few rows per step,
 * so callers can spread the work over frames:  for (const done of bakeColorMap(...)) { ... }
 */
export function* bakeColorMap(surface, width, height, pixels, rowsPerStep = 8, bottomUp = false) {
  const out = [0, 0, 0], cell = (Math.PI * 6.4e6) / height;
  for (let j = 0; j < height; j++) {
    const lat = (0.5 - (j + 0.5) / height) * Math.PI, cl = Math.cos(lat), sl = Math.sin(lat);
    for (let i = 0; i < width; i++) {
      const lon = ((i + 0.5) / width - 0.5) * 2 * Math.PI;
      surface.color(cl * Math.cos(lon), sl, -cl * Math.sin(lon), cell, out);
      const o = ((bottomUp ? height - 1 - j : j) * width + i) * 4;
      pixels[o] = lin2srgb(out[0]); pixels[o + 1] = lin2srgb(out[1]); pixels[o + 2] = lin2srgb(out[2]); pixels[o + 3] = 255;
    }
    if (j % rowsPerStep === rowsPerStep - 1) yield j / height;
  }
  yield 1;
}

/** Pick the surface model for a body definition. maps: { name: EquirectMap } for real height data. */
export function createSurface(def, maps = {}) {
  const s = rawSurface(def, maps); if (!s.flat && ['earth', 'moon', 'mars'].includes(def.id)) { const all = maps.$places || (maps.$places = {}); withPlaces(s, all[def.id] || (all[def.id] = [])); } return s;
}
function rawSurface(def, maps) {
  const t = def.surface?.type;
  if (t === 'earth' && maps[def.surface.height]) return earthSurface(def, maps[def.surface.height]);
  if (t === 'moon' && maps[def.surface.height]) return moonSurface(def, maps[def.surface.height]);
  if (t === 'mars') return marsSurface(def, maps[def.surface.height]);
  if (t === 'gas') return gasSurface(def);
  if (t === 'textured') return texturedSurface(def);
  if (t === 'star') return { height: () => 0, flat: true, hasOcean: false, minHeight: 0, maxHeight: 0 };
  return proceduralSurface(def);
}
