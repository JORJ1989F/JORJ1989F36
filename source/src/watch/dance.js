// How the things in Just Watch fly: the way people swear they saw them fly. Dead stops, right angles, drops, zigzags and exits.
// A dance is a list of moves worked out before the scene starts, so the camera, the blur and the craft always agree on it.
// Units: one frame height at the camera's normal zoom. x across, z up, y away from the camera.
import { noise3, clamp, rng } from '../core/math.js';
const S = (u) => u * u * (3 - 2 * u), SNAP = (u) => { const a = clamp(u, 0, 1); return a < 0.5 ? 8 * a * a * a * a : 1 - 8 * (1 - a) ** 4; };
/** things that a wind, a wing or a rocket carries: wild, but never faster than such a thing could look */
export const SOFT = new Set(['birds', 'aircraft', 'plume', 'balloon', 'jellyfish', 'heat-spot', 'spy-balloon', 'yukon-cylinder', 'lake-huron-octagon', 'roswell-train', 'mantell-cone', 'sacramento-airship', 'aurora-airship', 'los-angeles-1942', 'gemini-cylinder', 'black-knight', 'sioux-city-wing', 'ghost-rocket', 'new-jersey-drone']);

export class Dance {
  /** o: { seed, total, low (starts on the ground), soft, dive (ends in the ground or the sea), space } */
  constructor(o) {
    this.o = o; const r = this.r = rng((o.seed * 2654435761) >>> 0), T = o.total; this.beats = []; this.spins = []; this.at = [0, 0, 0]; this.t = 0; this.seed = o.seed;
    if (o.soft) { this.amp = [0.42 + r() * 0.25, 0.20 + r() * 0.14, 0.5]; this.f = [0.9 + r() * 0.5, 1.4 + r() * 0.7, 0.6]; this.ph = [r() * 6, r() * 6, r() * 6]; this.gusts = Array.from({ length: Math.ceil(T / 2.6) }, (_, i) => ({ t: 1.6 + i * 2.6 + r() * 1.3, x: (r() - 0.5) * 0.7, z: (r() - 0.4) * 0.42 })); return; }
    const hold = (d) => this.push(d, () => [0, 0, 0]), low = o.low ? 0 : -0.24, dir = (len) => { let best = null; for (let k = 0; k < 14; k++) { const a = r() * 6.283, x = Math.cos(a) * len, z = Math.sin(a) * len * 0.72, nx = this.at[0] + x, nz = this.at[1] + z, bad = Math.max(0, Math.abs(nx) - 0.85) * 3 + Math.max(0, low - nz) * 6 + Math.max(0, nz - 0.95) * 3 + Math.abs(nx) * 0.25; if (!best || bad < best.bad) best = { x, z, bad }; } return best; };
    const dash = (len, dur, y = 0) => { const d = dir(len); this.push(dur, (u) => { const e = SNAP(u); return [d.x * e, d.z * e, y * e]; }); };
    const MOVES = {
      dash: () => { dash(0.55 + r() * 0.75, 0.16 + r() * 0.12); hold(0.35 + r() * 0.8); }, double: () => { dash(0.5 + r() * 0.5, 0.17); hold(0.12 + r() * 0.12); dash(0.5 + r() * 0.6, 0.17); hold(0.4 + r() * 0.5); },
      zig: () => { const n = 4 + Math.floor(r() * 4); for (let i = 0; i < n; i++) { const d = dir(0.34 + r() * 0.36); this.push(0.16 + r() * 0.1, (u) => [d.x * u, d.z * u, 0]); } hold(0.4 + r() * 0.5); },
      corner: () => { const s = this.at[0] > 0 ? -1 : 1, v = 0.75 + r() * 0.35, up = this.at[1] > 0.35 ? -1 : 1; this.push(0.62, (u) => [s * v * u, 0, 0]); this.push(0.3, (u) => [0, up * 0.5 * u, 0]); this.push(0.4, (u) => [s * -0.5 * u, 0, 0]); hold(0.4); },
      drop: () => { const d = Math.min(this.at[1] - low, 0.85); if (d < 0.25) { this.push(0.26, (u) => [0, 0.75 * SNAP(u), 0]); hold(0.5); } else { this.push(0.24, (u) => [0, -d * SNAP(u), 0]); hold(0.55); } },
      leaf: () => { const w = 0.17 + r() * 0.1, down = Math.min(0.42, Math.max(this.at[1] - low, 0.05)); this.push(2.1, (u) => [w * Math.sin(u * 12.566), -down * u + 0.055 * Math.cos(u * 25.13) - 0.055, 0]); hold(0.25); },
      spiral: () => { const d = dir(0.6), k = 0.11 + r() * 0.05, n = 3; this.push(1.25, (u) => { const a = u * n * 6.283, q = Math.sin(u * 3.1416); return [d.x * S(u) + Math.sin(a) * k * q, d.z * S(u) + (1 - Math.cos(a)) * k * q * 0.8, Math.cos(a) * k * q]; }); hold(0.35 + r() * 0.4); },
      ring: () => { const R = 0.2 + r() * 0.12, n = 1.5 + Math.round(r()), s = r() > 0.5 ? 1 : -1; this.push(n * 0.52, (u) => { const a = S(u) * Math.round(n) * 6.283; return [s * R * Math.sin(a), R * 0.55 * (1 - Math.cos(a)), 0]; }); hold(0.4); },
      skip: () => { const s = this.at[0] > 0 ? -1 : 1, n = 4, len = 1.0 + r() * 0.3; this.push(1.15, (u) => [s * len * u, 0.13 * Math.abs(Math.sin(u * n * 3.1416)) * (1 - 0.35 * u), 0]); hold(0.35); },
      wink: () => { const d = dir(0.9 + r() * 0.7); this.push(0.055, (u) => [d.x * u, d.z * u, 0]); hold(0.55 + r() * 0.5); }, rush: () => { this.push(0.42, (u) => [0.1 * u, 0.05 * u, -8 * S(u)]); hold(0.45); this.push(0.3, (u) => [-0.1 * u, -0.05 * u, 8 * SNAP(u)]); hold(0.45); },
      tumble: () => { this.spins.push({ t: this.t, d: 1.3, n: r() > 0.5 ? 1 : 2 }); hold(1.3); },
    };
    hold(o.low ? Math.min(T * 0.24, 4.2) : 1.5 + r() * 0.8); if (o.low) { this.push(1.0, (u) => [0, 0.34 * S(u), 0]); hold(0.5); }
    const names = Object.keys(MOVES), weight = { dash: 3, double: 2, zig: 2.4, corner: 1.8, drop: 1.5, leaf: 0.9, spiral: 1.2, ring: 1, skip: 1, wink: 1.3, rush: 0.8, tumble: 0.9 }; if (o.space) weight.leaf = weight.drop = 0; let last = '', used = {};
    while (this.t < T - 3.1) { let sum = 0; const w = names.map((n) => { const v = n === last ? 0 : weight[n] / (1 + (used[n] || 0) * 1.6); sum += v; return v; }); let q = r() * sum, k = 0; while ((q -= w[k]) > 0) k++; last = names[k]; used[last] = (used[last] || 0) + 1; MOVES[last](); }
    // the end: it leaves the way they always leave
    const rest = Math.max(T - this.t - 1.35, 0.2); hold(rest); const s = r() > 0.5 ? 1 : -1, way = o.dive ? 4 : Math.floor(r() * 4); this.exit = this.t;
    this.push(1.6, (u) => { const e = Math.pow(u, 3.4) * 34, g = Math.min(e, 60); return way === 0 ? [s * g, g * 0.55, 0] : way === 1 ? [s * g * 0.18, g, 0] : way === 2 ? [s * g * 0.9, g * 0.1, g * 6] : way === 3 ? [s * g, g * 0.04, 0] : [s * g * 0.2, -g, 0]; });
  }
  push(d, f) { const a = this.at.slice(); this.beats.push({ t: this.t, d, f, a }); const e = f(1); this.at = [a[0] + e[0], a[1] + e[1], a[2] + e[2]]; this.t += d; }
  /** offset at time t, written into out [x, z, y] */
  pos(t, out) {
    const n = (f, k) => noise3(t * f, k * 7.3, this.seed * 0.71, 6); if (this.o.soft) {
      const [a, b, c] = this.amp, [f, g, h] = this.f, p = this.ph, w = t + 0.35 * Math.sin(t * 0.9 + p[2]); let x = a * Math.sin(w * f + p[0]) - a * Math.sin(p[0]) + 0.16 * n(1.1, 1), z = b * Math.sin(w * g + p[1]) - b * Math.sin(p[1]) + 0.10 * n(1.5, 2); for (const q of this.gusts) { const u = clamp((t - q.t) / 0.55, 0, 1), k = S(u) * Math.exp(-Math.max(0, t - q.t - 0.55) * 0.9); x += q.x * k; z += q.z * k; } out[0] = x; out[1] = z; out[2] = c * Math.sin(t * h + p[2]); return out; }
    let b = this.beats[0]; for (const q of this.beats) { if (q.t > t) break; b = q; } const e = b.f(clamp((t - b.t) / b.d, 0, 1)), j = this.o.low && t < (this.beats[1] || b).t ? 0.15 : 1;
    out[0] = b.a[0] + e[0] + j * (0.010 * n(3.1, 1) + 0.0045 * n(9.0, 2) + 0.03 * n(0.5, 3)); out[1] = b.a[1] + e[1] + j * (0.009 * n(3.4, 4) + 0.004 * n(10.0, 5) + 0.022 * n(0.6, 6)); out[2] = b.a[2] + e[2]; return out;
  }
  /** full turns about the line of sight during a tumble, in radians */
  roll(t) { let a = 0; for (const q of this.spins || []) if (t > q.t) a += S(clamp((t - q.t) / q.d, 0, 1)) * 6.28318 * q.n; return a; }
  gone(t) { return !this.o.soft && t > this.exit + 0.75; }
}
