// Tileable 3D noise for clouds: red = billowy base shape, green/blue/alpha = finer and finer cauliflower cells.
export function cloudNoise(n = 64) {
  const h = (x, y, z, s) => { let q = Math.imul(x, 374761393) ^ Math.imul(y, 668265263) ^ Math.imul(z, 1274126177) ^ Math.imul(s, 974711); q = Math.imul(q ^ (q >>> 13), 1274126177); return ((q ^ (q >>> 16)) >>> 0) / 4294967296; };
  const w = (a, m) => ((a % m) + m) % m, fade = (t) => t * t * t * (t * (t * 6 - 15) + 10);
  const grad = (x, y, z, m, s) => { const a = h(w(x, m), w(y, m), w(z, m), s) * 6.2832, c = h(w(x, m), w(y, m), w(z, m), s + 1) * 2 - 1, r = Math.sqrt(1 - c * c); return [Math.cos(a) * r, Math.sin(a) * r, c]; };
  const G = {}; for (const m of [4, 8, 16]) { const g = new Float32Array(m * m * m * 3); for (let z = 0; z < m; z++) for (let y = 0; y < m; y++) for (let x = 0; x < m; x++) g.set(grad(x, y, z, m, 5), (z * m * m + y * m + x) * 3); G[m] = g; }
  const perlin = (x, y, z, m) => { const X = Math.floor(x), Y = Math.floor(y), Z = Math.floor(z), fx = x - X, fy = y - Y, fz = z - Z, u = fade(fx), v = fade(fy), t = fade(fz), g = G[m]; let r = 0;
    for (let k = 0; k < 8; k++) { const i = k & 1, j = (k >> 1) & 1, l = k >> 2, o = (w(Z + l, m) * m * m + w(Y + j, m) * m + w(X + i, m)) * 3; r += (g[o] * (fx - i) + g[o + 1] * (fy - j) + g[o + 2] * (fz - l)) * (i ? u : 1 - u) * (j ? v : 1 - v) * (l ? t : 1 - t); } return r; };
  const P = {}; for (const m of [4, 8, 16, 32]) { const p = new Float32Array(m * m * m * 3); for (let z = 0; z < m; z++) for (let y = 0; y < m; y++) for (let x = 0; x < m; x++) p.set([h(x, y, z, 11), h(x, y, z, 12), h(x, y, z, 13)], (z * m * m + y * m + x) * 3); P[m] = p; }
  const worley = (x, y, z, m) => { const X = Math.floor(x), Y = Math.floor(y), Z = Math.floor(z), p = P[m]; let d = 9; for (let k = -1; k <= 1; k++) for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) { const o = (w(Z + k, m) * m * m + w(Y + j, m) * m + w(X + i, m)) * 3, a = X + i + p[o] - x, b = Y + j + p[o + 1] - y, c = Z + k + p[o + 2] - z, q = a * a + b * b + c * c; if (q < d) d = q; } return 1 - Math.min(Math.sqrt(d), 1); };
  const out = new Uint8Array(n * n * n * 4), c8 = (v) => Math.max(0, Math.min(255, v * 255)); let o = 0;
  for (let z = 0; z < n; z++) for (let y = 0; y < n; y++) for (let x = 0; x < n; x++, o += 4) {
    const u = x / n, v = y / n, t = z / n, p = 0.5 + (perlin(u * 4, v * 4, t * 4, 4) * 0.62 + perlin(u * 8, v * 8, t * 8, 8) * 0.31 + perlin(u * 16, v * 16, t * 16, 16) * 0.16) * 0.95;
    const w1 = worley(u * 4, v * 4, t * 4, 4), w2 = worley(u * 8, v * 8, t * 8, 8), w3 = worley(u * 16, v * 16, t * 16, 16), w4 = n >= 64 ? worley(u * 32, v * 32, t * 32, 32) : w3, wf = w1 * 0.55 + w2 * 0.3 + w3 * 0.15;
    out[o] = c8((p - (1 - wf) * 0.45) / (1 - (1 - wf) * 0.45) * 1.15); out[o + 1] = c8(w2 * 0.62 + w3 * 0.38); out[o + 2] = c8(w3 * 0.62 + w4 * 0.38); out[o + 3] = c8(p);
  }
  return out;
}
