// Ring races: a course of lit rings around a named place, always the same for that place. Times earn bronze, silver or gold.
import { AdditiveBlending, Group, Mesh, MeshBasicMaterial, Quaternion, SphereGeometry, TorusGeometry, Vector3 } from 'three';
import { noise3, clamp, DEG } from '../core/math.js';

export const MEDALS = ['gold', 'silver', 'bronze'];
/** Points of the course on the place's own plane: [east, north, metres above ground]. */
export function course(site) {
  const seed = Math.abs(Math.round(site.lat * 131 + site.lon * 17)), km = clamp(site.view[1] * 0.42, 0.55, 3.2), n = km > 2 ? 10 : 8, out = [], a0 = (site.view[0] + 180) * DEG;
  for (let i = 0; i < n; i++) { const t = i / (n - 1), a = a0 + Math.PI + t * 4.7, r = km * 1000 * (0.72 + 0.42 * noise3(i * 0.9, seed * 0.13, 0, 3) + 0.25 * Math.sin(t * 6.283)); out.push([Math.sin(a) * r, Math.cos(a) * r, 95 + 150 * (0.5 + noise3(i * 1.1, seed * 0.07, 4, 5)) + (i % 3 === 1 ? 70 : 0)]); }
  return out;
}
export class RingRun {
  constructor(scene, site, frame, surf, R, size) {
    this.scene = scene; this.site = site; this.radius = size; this.i = 0; this.time = 0; this.on = false; this.prev = null; this.root = new Group(); scene.add(this.root); const U = new Vector3(...frame.U), E = new Vector3(...frame.E), N = new Vector3(...frame.N);
    this.pts = course(site).map(([e, n, h]) => { const d = U.clone().addScaledVector(E, e / R).addScaledVector(N, n / R).normalize(); let g = -1e9; for (const [x, y] of [[0, 0], [60, 0], [-60, 0], [0, 60], [0, -60]]) { const q = U.clone().addScaledVector(E, (e + x) / R).addScaledVector(N, (n + y) / R).normalize(); g = Math.max(g, surf.height(q.x, q.y, q.z, 2), surf.waterAt ? surf.waterAt(q.x, q.y, q.z) : -1e9); } return d.multiplyScalar(R + g + h + size * 0.5); });
    this.geo = new TorusGeometry(size, size * 0.045, 10, 64); this.dot = new SphereGeometry(size * 0.09, 12, 8); this.items = this.pts.map((p, i) => { const g = new Group(), m = new MeshBasicMaterial({ color: 0x2fd6a8, transparent: true, opacity: 0.8, blending: AdditiveBlending, depthWrite: false }), t = new Mesh(this.geo, m); g.add(t); for (let k = 0; k < 8; k++) { const d = new Mesh(this.dot, m); d.position.set(Math.cos(k * 0.785) * size, Math.sin(k * 0.785) * size, 0); g.add(d); } const a = this.pts[Math.max(i - 1, 0)], b = this.pts[Math.min(i + 1, this.pts.length - 1)]; g.userData.q = new Quaternion().setFromUnitVectors(new Vector3(0, 0, 1), b.clone().sub(a).normalize()); this.root.add(g); return g; });
    this.length = this.pts.reduce((s, p, i) => s + (i ? p.distanceTo(this.pts[i - 1]) : 0), 0); this._v = new Vector3(); this._w = new Vector3();
  }
  /** Seconds for each medal, for a craft that can hold `speed` m/s here. */
  par(speed) { const v = clamp(speed, 4, 240); return [this.length / (v * 0.82) + this.pts.length * 0.35, this.length / (v * 0.58) + this.pts.length * 0.6, this.length / (v * 0.36) + this.pts.length]; }
  medal(t, speed) { const p = this.par(speed), k = p.findIndex((x) => t <= x); return k < 0 ? null : MEDALS[k]; }
  /** craft: position in body axes. Returns 'pass' when a ring is flown through, 'done' at the last one. */
  tick(dt, craft) {
    if (this.on) this.time += dt; if (!this.prev) this.prev = craft.clone(); const c = this.pts[this.i]; let r = null; if (c) { const d = this._v.copy(craft).sub(this.prev), l = d.lengthSq(), t = l > 0 ? clamp(this._w.copy(c).sub(this.prev).dot(d) / l, 0, 1) : 0; if (this._w.copy(this.prev).addScaledVector(d, t).distanceTo(c) < this.radius * 1.08) { this.i++; if (this.i === 1) { this.on = true; this.time = 0; } r = this.i >= this.pts.length ? 'done' : 'pass'; if (r === 'done') this.on = false; } } this.prev.copy(craft); return r;
  }
  update(body, cam, time) {
    this.items.forEach((g, i) => { g.visible = i >= this.i && i < this.i + 4; if (!g.visible) return; g.position.copy(this.pts[i]).applyQuaternion(body.quat).add(body.pos).sub(cam); g.quaternion.copy(body.quat).multiply(g.userData.q); const next = i === this.i, m = g.children[0].material; m.color.setHex(next ? 0xffb03a : 0x2fd6a8); m.opacity = next ? 0.85 + 0.15 * Math.sin(time * 5) : 0.42; const s = next ? 1 + 0.03 * Math.sin(time * 5) : 1; g.scale.setScalar(s); });
  }
  dispose() { this.root.removeFromParent(); this.geo.dispose(); this.dot.dispose(); for (const g of this.items) g.children[0].material.dispose(); }
}
