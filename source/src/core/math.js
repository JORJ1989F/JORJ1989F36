// Shared constants, seeded randomness and noise. No rendering dependencies.

export const AU = 1.495978707e11;            // metres
export const LY = 9.4607304725808e15;
export const PC = 3.0856775814913673e16;
export const KLY = LY * 1e3;
export const MLY = LY * 1e6;
export const G = 6.6743e-11;
export const C = 299792458;
export const DEG = Math.PI / 180;
export const DAY = 86400;

export const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
export const lerp = (a, b, t) => a + (b - a) * t;
export const smoothstep = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };

// ---------------------------------------------------------------- seeded RNG
export function hash32(...parts) {
  let h = 0x811c9dc5;
  for (const p of parts) {
    const s = typeof p === 'number' ? String(Math.round(p * 1000) / 1000) : String(p);
    for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193); }
    h ^= 0x9e; h = Math.imul(h, 0x01000193);
  }
  h ^= h >>> 15; h = Math.imul(h, 0x2c1b3c6d); h ^= h >>> 12; h = Math.imul(h, 0x297a2d39); h ^= h >>> 15;
  return h >>> 0;
}

export function rng(seed) {
  let a = (seed >>> 0) || 1;
  const f = () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  f.range = (lo, hi) => lo + (hi - lo) * f();
  f.int = (lo, hi) => Math.floor(f.range(lo, hi + 1));
  f.pick = (arr) => arr[Math.floor(f() * arr.length)];
  f.gauss = () => { let u = 0, v = 0; while (!u) u = f(); v = f(); return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v); };
  f.weighted = (pairs) => { let t = 0; for (const p of pairs) t += p[1]; let r = f() * t; for (const p of pairs) { r -= p[1]; if (r <= 0) return p[0]; } return pairs[pairs.length - 1][0]; };
  return f;
}

// ---------------------------------------------------------------- 3D value-gradient noise
function h3(x, y, z, s) {
  let h = Math.imul(x, 0x27d4eb2d) ^ Math.imul(y, 0x165667b1) ^ Math.imul(z, 0x1b873593) ^ s;
  h ^= h >>> 15; h = Math.imul(h, 0x2c1b3c6d); h ^= h >>> 12; h = Math.imul(h, 0x297a2d39); h ^= h >>> 15;
  return h;
}
const grad = (h, x, y, z) => {
  switch (h & 15) {
    case 0: return x + y; case 1: return -x + y; case 2: return x - y; case 3: return -x - y;
    case 4: return x + z; case 5: return -x + z; case 6: return x - z; case 7: return -x - z;
    case 8: return y + z; case 9: return -y + z; case 10: return y - z; case 11: return -y - z;
    case 12: return x + y; case 13: return -x + y; case 14: return -y + z; default: return -y - z;
  }
};
/** Perlin noise, roughly -1..1. */
export function noise3(x, y, z, seed = 0) {
  const X = Math.floor(x), Y = Math.floor(y), Z = Math.floor(z);
  const fx = x - X, fy = y - Y, fz = z - Z;
  const u = fx * fx * fx * (fx * (fx * 6 - 15) + 10), v = fy * fy * fy * (fy * (fy * 6 - 15) + 10), w = fz * fz * fz * (fz * (fz * 6 - 15) + 10);
  const g = (i, j, k) => grad(h3(X + i, Y + j, Z + k, seed), fx - i, fy - j, fz - k);
  const x00 = lerp(g(0, 0, 0), g(1, 0, 0), u), x10 = lerp(g(0, 1, 0), g(1, 1, 0), u);
  const x01 = lerp(g(0, 0, 1), g(1, 0, 1), u), x11 = lerp(g(0, 1, 1), g(1, 1, 1), u);
  return lerp(lerp(x00, x10, v), lerp(x01, x11, v), w);
}
export function fbm3(x, y, z, octaves = 5, seed = 0, lac = 2.03, gain = 0.5) {
  let a = 0.5, f = 1, s = 0;
  for (let i = 0; i < octaves; i++) { s += a * noise3(x * f, y * f, z * f, seed + i * 131); f *= lac; a *= gain; }
  return s;
}
export function ridged3(x, y, z, octaves = 5, seed = 0) {
  let a = 0.5, f = 1, s = 0, prev = 1;
  for (let i = 0; i < octaves; i++) {
    let n = 1 - Math.abs(noise3(x * f, y * f, z * f, seed + i * 71)); n *= n;
    s += n * a * prev; prev = n; f *= 2.07; a *= 0.5;
  }
  return s;
}
/** Cellular distance: returns distance to nearest feature point (0..~1) and a per-cell random. */
export function cell3(x, y, z, seed = 0) {
  const X = Math.floor(x), Y = Math.floor(y), Z = Math.floor(z);
  let best = 9, id = 0;
  for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) for (let k = -1; k <= 1; k++) {
    const h = h3(X + i, Y + j, Z + k, seed);
    const px = X + i + (h & 1023) / 1023, py = Y + j + ((h >>> 10) & 1023) / 1023, pz = Z + k + ((h >>> 20) & 1023) / 1023;
    const d = (px - x) ** 2 + (py - y) ** 2 + (pz - z) ** 2;
    if (d < best) { best = d; id = h; }
  }
  return { d: Math.sqrt(best), id: (id >>> 0) / 4294967296 };
}

/** Every bowl within reach of a point, added together, so overlapping craters meet without a step. Bowls are mostly small, a few large. */
export function bowls3(x, y, z, seed, depth) {
  const X = Math.floor(x), Y = Math.floor(y), Z = Math.floor(z); let sum = 0;
  for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) for (let k = -1; k <= 1; k++) {
    const h = h3(X + i, Y + j, Z + k, seed), dx = X + i + (h & 1023) / 1023 - x, dy = Y + j + ((h >>> 10) & 1023) / 1023 - y, dz = Z + k + ((h >>> 20) & 1023) / 1023 - z, d2 = dx * dx + dy * dy + dz * dz; if (d2 > 0.5) continue;
    const id = (Math.imul(h, 2654435761) >>> 0) / 4294967296, r = 0.13 + 0.34 * id * id, d = Math.sqrt(d2), a = depth * (0.35 + 1.1 * id * id), rim = 0.22 * a; if (d < r) { const q = d / r; sum += a * (q * q - 1) + rim * q * q * q * q; } else { const e = (d - r) / (0.05 + r * 0.16); if (e < 3) sum += rim * Math.exp(-e * e); }
  }
  return sum;
}

/** B-V colour index to linear-ish RGB (black body approximation). */
export function colourIndexToRGB(ci) {
  const t = 4600 * (1 / (0.92 * ci + 1.7) + 1 / (0.92 * ci + 0.62));
  return kelvinToRGB(t);
}
export function kelvinToRGB(k) {
  const t = clamp(k, 1000, 40000) / 100;
  let r, g, b;
  if (t <= 66) { r = 255; g = 99.4708 * Math.log(t) - 161.1196; b = t <= 19 ? 0 : 138.5177 * Math.log(t - 10) - 305.0448; }
  else { r = 329.6987 * Math.pow(t - 60, -0.1332); g = 288.1222 * Math.pow(t - 60, -0.0755); b = 255; }
  return [clamp(r, 0, 255) / 255, clamp(g, 0, 255) / 255, clamp(b, 0, 255) / 255];
}

export function formatDistance(m) {
  const a = Math.abs(m);
  if (a < 1e3) return `${m.toFixed(0)} m`;
  if (a < 1e7) return `${(m / 1e3).toFixed(a < 1e5 ? 2 : 0)} km`;
  if (a < 0.05 * AU) return `${(m / 1e6).toFixed(1)} thousand km`;
  if (a < 0.2 * LY) return `${(m / AU).toFixed(a < 10 * AU ? 3 : 1)} AU`;
  if (a < 1e4 * LY) return `${(m / LY).toFixed(2)} ly`;
  if (a < 1e6 * LY) return `${(m / KLY).toFixed(1)} thousand ly`;
  return `${(m / MLY).toFixed(2)} million ly`;
}
export function formatSpeed(v) {
  const a = Math.abs(v);
  if (a < 2000) return `${(v * 3.6).toFixed(0)} km/h`;
  if (a < 0.01 * C) return `${(v / 1000).toFixed(1)} km/s`;
  if (a < 100 * C) return `${(v / C).toFixed(3)} c`;
  return `${(v / C).toExponential(2)} c`;
}
