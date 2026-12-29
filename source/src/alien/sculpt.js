// A small digital-clay sculptor: shapes are blended together in a distance field and turned into one smooth,
// continuous skin with baked soft shadowing in the creases. Used for beings (and any organic hull).
import { BufferAttribute, BufferGeometry } from 'three';

const V = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const len = (v) => Math.hypot(v[0], v[1], v[2]);
/** Rotation rows from Euler angles (x, then y, then z), used to orient shapes. */
function rot(e) {
  const [cx, sx, cy, sy, cz, sz] = [Math.cos(e[0]), Math.sin(e[0]), Math.cos(e[1]), Math.sin(e[1]), Math.cos(e[2]), Math.sin(e[2])];
  return [cy * cz, sx * sy * cz - cx * sz, cx * sy * cz + sx * sz, cy * sz, sx * sy * sz + cx * cz, cx * sy * sz - sx * cz, -sy, sx * cy, cx * cy];
}
const SHAPES = {
  ellipsoid(c, r, e) {
    const [cx, cy, cz] = c, [a, b, d] = r, ia = 1 / a, ib = 1 / b, id = 1 / d, R = e ? rot(e) : null, m = Math.max(a, b, d), box = R ? [m, m, m] : r;
    return { lo: [cx - box[0], cy - box[1], cz - box[2]], hi: [cx + box[0], cy + box[1], cz + box[2]], d: (x, y, z) => {
      let px = x - cx, py = y - cy, pz = z - cz;
      if (R) { const qx = R[0] * px + R[3] * py + R[6] * pz, qy = R[1] * px + R[4] * py + R[7] * pz, qz = R[2] * px + R[5] * py + R[8] * pz; px = qx; py = qy; pz = qz; }
      const ux = px * ia, uy = py * ib, uz = pz * id, k0 = Math.sqrt(ux * ux + uy * uy + uz * uz), vx = ux * ia, vy = uy * ib, vz = uz * id, k1 = Math.sqrt(vx * vx + vy * vy + vz * vz);
      return k1 < 1e-9 ? -Math.min(a, b, d) : (k0 * (k0 - 1)) / k1; } };
  },
  cone(a, b, ra, rb) {           // capsule whose radius changes along its length
    const ab = V(b, a), L2 = Math.max(ab[0] ** 2 + ab[1] ** 2 + ab[2] ** 2, 1e-12), m = Math.max(ra, rb);
    return { lo: [0, 1, 2].map((i) => Math.min(a[i], b[i]) - m), hi: [0, 1, 2].map((i) => Math.max(a[i], b[i]) + m), d: (x, y, z) => {
      const px = x - a[0], py = y - a[1], pz = z - a[2]; let t = (px * ab[0] + py * ab[1] + pz * ab[2]) / L2; t = t < 0 ? 0 : t > 1 ? 1 : t;
      const qx = px - ab[0] * t, qy = py - ab[1] * t, qz = pz - ab[2] * t; return Math.sqrt(qx * qx + qy * qy + qz * qz) - (ra + (rb - ra) * t); } };
  },
  box(c, h, r, e) {
    const R = e ? rot(e) : null, m = Math.hypot(...h) + r, bx = R ? [m, m, m] : h.map((v) => v + r);
    return { lo: c.map((v, i) => v - bx[i]), hi: c.map((v, i) => v + bx[i]), d: (x, y, z) => {
      let px = x - c[0], py = y - c[1], pz = z - c[2]; if (R) { const qx = R[0] * px + R[3] * py + R[6] * pz, qy = R[1] * px + R[4] * py + R[7] * pz, qz = R[2] * px + R[5] * py + R[8] * pz; px = qx; py = qy; pz = qz; }
      const ax = Math.abs(px) - h[0], ay = Math.abs(py) - h[1], az = Math.abs(pz) - h[2], mx = Math.max(ax, 0), my = Math.max(ay, 0), mz = Math.max(az, 0);
      return Math.sqrt(mx * mx + my * my + mz * mz) + Math.min(Math.max(ax, ay, az), 0) - r; } };
  },
  field(lo, hi, fn) { return { lo, hi, d: fn }; },
};

export class Sculpt {
  constructor() { this.prims = []; this.def = { k: 0.02, col: [0.6, 0.6, 0.6], cloth: 0 }; }
  _push(s, o = {}) { this.prims.push({ ...s, k: o.k ?? this.def.k, col: o.col ?? this.def.col, cloth: o.cloth ?? this.def.cloth, op: o.op ?? 0, mix: o.mix ?? 1, tag: this.tag || 0 }); return this; }
  ell(c, r, o = {}) { return this._push(SHAPES.ellipsoid(c, Array.isArray(r) ? r : [r, r, r], o.rot), o); }
  cone(a, b, ra, rb, o) { return this._push(SHAPES.cone(a, b, ra, rb ?? ra), o); }
  box(c, h, r, o = {}) { return this._push(SHAPES.box(c, h, r, o.rot), o); }
  field(lo, hi, fn, o) { return this._push(SHAPES.field(lo, hi, fn), o); }
  /** chain of cones through points [[x,y,z,r], ...] */
  chain(pts, o) { for (let i = 0; i < pts.length - 1; i++) this.cone(pts[i].slice(0, 3), pts[i + 1].slice(0, 3), pts[i][3], pts[i + 1][3], o); return this; }
  /** mirrored copy helper: fn(side) with side -1 and 1 */
  both(fn) { fn(-1); fn(1); return this; }

  bounds() { const lo = [9, 9, 9], hi = [-9, -9, -9]; for (const p of this.prims) if (p.op !== 1) for (let i = 0; i < 3; i++) { lo[i] = Math.min(lo[i], p.lo[i]); hi[i] = Math.max(hi[i], p.hi[i]); } return { lo, hi }; }

  /**
   * Mesh the part of the clay inside box {lo, hi} with the given cell size.
   * skip: list of boxes already meshed more finely elsewhere. finish(v): per-vertex hook to paint and displace.
   */
  mesh({ lo, hi, cell, skip = [], finish = null }) {
    const b = this.bounds(), pad = cell * 3;
    lo = lo.map((v, i) => Math.max(v, b.lo[i] - pad)); hi = hi.map((v, i) => Math.min(v, b.hi[i] + pad));
    const N = [0, 1, 2].map((i) => Math.max(2, Math.ceil((hi[i] - lo[i]) / cell) + 1)), [nx, ny, nz] = N, nxy = nx * ny, T = nx * ny * nz;
    const D = new Float32Array(T).fill(1), C = new Float32Array(T * 4);
    for (const p of this.prims) {
      const m = p.k * 1.2 + cell * 9, i0 = Math.max(0, Math.floor((p.lo[0] - m - lo[0]) / cell)), i1 = Math.min(nx - 1, Math.ceil((p.hi[0] + m - lo[0]) / cell)), j0 = Math.max(0, Math.floor((p.lo[1] - m - lo[1]) / cell)), j1 = Math.min(ny - 1, Math.ceil((p.hi[1] + m - lo[1]) / cell)), k0 = Math.max(0, Math.floor((p.lo[2] - m - lo[2]) / cell)), k1 = Math.min(nz - 1, Math.ceil((p.hi[2] + m - lo[2]) / cell));
      const k = Math.max(p.k, 1e-5), f = p.d, c = p.col, cl = p.cloth, op = p.op, mx = p.mix;
      for (let kz = k0; kz <= k1; kz++) { const z = lo[2] + kz * cell; for (let j = j0; j <= j1; j++) { const y = lo[1] + j * cell; let q = kz * nxy + j * nx + i0; for (let i = i0; i <= i1; i++, q++) {
        const d = f(lo[0] + i * cell, y, z), a = D[q];
        if (op === 0) {              // add clay
          if (d > a + k) continue;
          let h = 0.5 + (0.5 * (a - d)) / k; h = h < 0 ? 0 : h > 1 ? 1 : h; D[q] = a + (d - a) * h - k * h * (1 - h);
          const w = h * mx, o = q * 4; C[o] += (c[0] - C[o]) * w; C[o + 1] += (c[1] - C[o + 1]) * w; C[o + 2] += (c[2] - C[o + 2]) * w; C[o + 3] += (cl - C[o + 3]) * h;
        } else if (op === 1) {       // carve
          if (-d < a - k) continue;
          let h = 0.5 - (0.5 * (a + d)) / k; h = h < 0 ? 0 : h > 1 ? 1 : h; D[q] = a + (-d - a) * h + k * h * (1 - h);
          const w = h * mx, o = q * 4; C[o] += (c[0] - C[o]) * w; C[o + 1] += (c[1] - C[o + 1]) * w; C[o + 2] += (c[2] - C[o + 2]) * w;
        } else {                     // paint only
          let h = 1 - d / k; h = h < 0 ? 0 : h > 1 ? 1 : h; if (!h) continue; const w = h * mx, o = q * 4; C[o] += (c[0] - C[o]) * w; C[o + 1] += (c[1] - C[o + 1]) * w; C[o + 2] += (c[2] - C[o + 2]) * w; if (p.cloth != null && op === 3) C[o + 3] += (cl - C[o + 3]) * h;
        }
      } } }
    }
    const samp = (x, y, z) => { let fx = (x - lo[0]) / cell, fy = (y - lo[1]) / cell, fz = (z - lo[2]) / cell; fx = fx < 0 ? 0 : fx > nx - 1.001 ? nx - 1.001 : fx; fy = fy < 0 ? 0 : fy > ny - 1.001 ? ny - 1.001 : fy; fz = fz < 0 ? 0 : fz > nz - 1.001 ? nz - 1.001 : fz;
      const i = fx | 0, j = fy | 0, k = fz | 0, u = fx - i, v = fy - j, w = fz - k, q = k * nxy + j * nx + i;
      const a = D[q] + (D[q + 1] - D[q]) * u, b2 = D[q + nx] + (D[q + nx + 1] - D[q + nx]) * u, c = D[q + nxy] + (D[q + nxy + 1] - D[q + nxy]) * u, d = D[q + nxy + nx] + (D[q + nxy + nx + 1] - D[q + nxy + nx]) * u;
      const e = a + (b2 - a) * v, g = c + (d - c) * v; return e + (g - e) * w; };
    // surface nets: one vertex per boundary cell, placed at the average crossing
    const idx = new Int32Array(T).fill(-1), P = [], S = [], tri = [];
    const inSkip = (x, y, z) => { for (const s of skip) if (x > s.lo[0] + cell && x < s.hi[0] - cell && y > s.lo[1] + cell && y < s.hi[1] - cell && z > s.lo[2] + cell && z < s.hi[2] - cell) return true; return false; };
    for (let k = 0; k < nz - 1; k++) for (let j = 0; j < ny - 1; j++) { let q = k * nxy + j * nx; for (let i = 0; i < nx - 1; i++, q++) {
      const a0 = D[q], a1 = D[q + 1], a2 = D[q + nx], a3 = D[q + nx + 1], a4 = D[q + nxy], a5 = D[q + nxy + 1], a6 = D[q + nxy + nx], a7 = D[q + nxy + nx + 1];
      const m = (a0 < 0) + (a1 < 0) + (a2 < 0) + (a3 < 0) + (a4 < 0) + (a5 < 0) + (a6 < 0) + (a7 < 0); if (m === 0 || m === 8) continue;
      let x = 0, y = 0, z = 0, n = 0; const E = (u, v, ax, ay, az, bx, by, bz) => { if ((u < 0) !== (v < 0)) { const t = u / (u - v); x += ax + (bx - ax) * t; y += ay + (by - ay) * t; z += az + (bz - az) * t; n++; } };
      E(a0, a1, 0, 0, 0, 1, 0, 0); E(a2, a3, 0, 1, 0, 1, 1, 0); E(a4, a5, 0, 0, 1, 1, 0, 1); E(a6, a7, 0, 1, 1, 1, 1, 1); E(a0, a2, 0, 0, 0, 0, 1, 0); E(a1, a3, 1, 0, 0, 1, 1, 0); E(a4, a6, 0, 0, 1, 0, 1, 1); E(a5, a7, 1, 0, 1, 1, 1, 1); E(a0, a4, 0, 0, 0, 0, 0, 1); E(a1, a5, 1, 0, 0, 1, 0, 1); E(a2, a6, 0, 1, 0, 0, 1, 1); E(a3, a7, 1, 1, 0, 1, 1, 1);
      idx[q] = P.length / 3; P.push(lo[0] + (i + x / n) * cell, lo[1] + (j + y / n) * cell, lo[2] + (k + z / n) * cell); S.push(q);
    } }
    const quad = (a, b2, c, d, flip) => { if (a < 0 || b2 < 0 || c < 0 || d < 0) return; if (skip.length && inSkip(P[a * 3], P[a * 3 + 1], P[a * 3 + 2]) && inSkip(P[c * 3], P[c * 3 + 1], P[c * 3 + 2])) return; if (flip) tri.push(a, c, b2, a, d, c); else tri.push(a, b2, c, a, c, d); };
    for (let k = 1; k < nz - 1; k++) for (let j = 1; j < ny - 1; j++) { let q = k * nxy + j * nx + 1; for (let i = 1; i < nx - 1; i++, q++) {
      const s = D[q] < 0;
      if (s !== D[q + 1] < 0) quad(idx[q - nx - nxy], idx[q - nxy], idx[q], idx[q - nx], !s);
      if (s !== D[q + nx] < 0) quad(idx[q - 1 - nxy], idx[q - 1], idx[q], idx[q - nxy], !s);
      if (s !== D[q + nxy] < 0) quad(idx[q - 1 - nx], idx[q - nx], idx[q], idx[q - 1], !s);
    } }
    const n = P.length / 3, pos = new Float32Array(P), nor = new Float32Array(n * 3), col = new Float32Array(n * 3), surf = new Float32Array(n * 2), v = { x: 0, y: 0, z: 0, nx: 0, ny: 0, nz: 0, r: 0, g: 0, b: 0, cloth: 0, ao: 1, push: 0 }, e = cell * 0.9;
    for (let i = 0; i < n; i++) {
      const x = P[i * 3], y = P[i * 3 + 1], z = P[i * 3 + 2]; let gx = samp(x + e, y, z) - samp(x - e, y, z), gy = samp(x, y + e, z) - samp(x, y - e, z), gz = samp(x, y, z + e) - samp(x, y, z - e); const gl = Math.hypot(gx, gy, gz) || 1; gx /= gl; gy /= gl; gz /= gl;
      let ao = 0, wt = 0; for (const [h, w] of [[2.2, 0.45], [5, 0.33], [9, 0.22]]) { const hh = h * cell; ao += w * Math.min(1, Math.max(0, samp(x + gx * hh, y + gy * hh, z + gz * hh) / hh)); wt += w; }
      const o = S[i] * 4; v.x = x; v.y = y; v.z = z; v.nx = gx; v.ny = gy; v.nz = gz; v.r = C[o]; v.g = C[o + 1]; v.b = C[o + 2]; v.cloth = C[o + 3]; v.ao = ao / wt; v.push = 0;
      if (finish) finish(v);
      pos[i * 3] = v.x + v.nx * v.push; pos[i * 3 + 1] = v.y + v.ny * v.push; pos[i * 3 + 2] = v.z + v.nz * v.push; nor[i * 3] = v.nx; nor[i * 3 + 1] = v.ny; nor[i * 3 + 2] = v.nz;
      col[i * 3] = v.r; col[i * 3 + 1] = v.g; col[i * 3 + 2] = v.b; surf[i * 2] = v.cloth; surf[i * 2 + 1] = 0.22 + 0.78 * v.ao;
    }
    const g = new BufferGeometry(); g.setAttribute('position', new BufferAttribute(pos, 3)); g.setAttribute('normal', new BufferAttribute(nor, 3)); g.setAttribute('color', new BufferAttribute(col, 3)); g.setAttribute('aSurf', new BufferAttribute(surf, 2));
    g.setIndex(new BufferAttribute(n > 65535 ? new Uint32Array(tri) : new Uint16Array(tri), 1)); return g;
  }
}
export const ADD = 0, CARVE = 1, PAINT = 2, PAINT_CLOTH = 3;
export { len };
