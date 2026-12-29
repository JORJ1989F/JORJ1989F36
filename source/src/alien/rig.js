// A skeleton for the sculpted beings: bones, skin weights worked out from the clay itself, and natural movement
// (planted feet, shifting weight, breathing, looking around, walking).
import { Bone, BufferAttribute, Matrix4, Quaternion, Skeleton, SkinnedMesh, Vector3 } from 'three';
import { clamp, lerp, smoothstep } from '../core/math.js';

const v3 = (a) => new Vector3(...a), ease = (t) => t * t * (3 - 2 * t);
export class Rig {
  /** j: { shY, hipY, neckY, chinY, headPivot:[x,y,z], arms:[{ sh, el, wr, tag, d }], legs:[{ hp, kn, an, tag, d }] }, all in units of standing height. */
  constructor(parts, j, style = {}) {
    this.j = j; this.style = style; this.bones = []; this.at = []; this.by = {};
    const add = (name, p, parent) => { const b = new Bone(); b.name = name; const w = v3(p), pw = parent ? parent.userData.w : new Vector3(); b.position.copy(w).sub(pw); b.userData.w = w; b.userData.rest = b.position.clone(); (parent || parts).add(b); this.by[name] = b; b.userData.i = this.bones.length; this.bones.push(b); return b; };
    const hips = add('hips', [0, j.hipY + 0.02, 0.004]), spine = add('spine', [0, lerp(j.hipY, j.shY, 0.36), 0.004], hips), chest = add('chest', [0, lerp(j.hipY, j.shY, 0.66), 0.004], spine), neck = add('neck', [0, j.neckY, 0.006], chest); add('head', j.headPivot, neck);
    j.arms.forEach((a, i) => { const s = add('sh' + i, a.sh, chest), e = add('el' + i, a.el, s); add('wr' + i, a.wr, e); }); j.legs.forEach((l, i) => { const h = add('hp' + i, l.hp, hips), k = add('kn' + i, l.kn, h); add('an' + i, l.an, k); });
    parts.updateMatrixWorld(true); this.skeleton = new Skeleton(this.bones); this.meshes = [];
    this.t = Math.random() * 20; this.shift = style.side ?? (Math.random() < 0.5 ? 1 : -1); this.goal = this.shift; this.hold = 4 + Math.random() * 6; this.look = 0; this.lookGoal = 0; this.nod = 0; this.nodGoal = 0; this.nextLook = 1.2; this.blink = 0; this.nextBlink = 1.5; this.gait = 0; this.phase = 0; this.sat = 0;
  }
  /** Skin weights for one mesh, from which limb's clay each point belongs to and how far along that limb it sits. */
  weigh(geo, prims) {
    const p = geo.attributes.position, n = p.count, I = new Uint8Array(n * 4), W = new Float32Array(n * 4), { j } = this, ix = (s) => this.by[s].userData.i, tags = [...new Set(prims.filter((q) => q.op === 0).map((q) => q.tag || 0))], by = tags.map((t) => prims.filter((q) => q.op === 0 && (q.tag || 0) === t)), M = 0.045;
    const along = (a, b, x, y, z) => { const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2], L = Math.hypot(ux, uy, uz); return ((x - a[0]) * ux + (y - a[1]) * uy + (z - a[2]) * uz) / L - L; };      // signed distance past the far joint
    const limb = new Map(); j.arms.forEach((a, i) => limb.set(a.tag, (x, y, z, k, put) => { const e = smoothstep(-0.017, 0.017, along(a.sh, a.el, x, y, z)), w = smoothstep(-0.01, 0.008, along(a.el, a.wr, x, y, z)) * e; put(ix('sh' + i), k * (1 - e)); put(ix('el' + i), k * (e - w)); put(ix('wr' + i), k * w); }));
    j.legs.forEach((l, i) => limb.set(l.tag, (x, y, z, k, put) => { const e = smoothstep(-0.026, 0.026, along(l.hp, l.kn, x, y, z)), w = smoothstep(0.012, -0.012, y - l.an[1] - 0.006) * e, up = smoothstep(-0.02, 0.035, y - l.hp[1]) * 0.7; put(ix('hips'), k * up * (1 - e)); put(ix('hp' + i), k * (1 - e) * (1 - up)); put(ix('kn' + i), k * (e - w)); put(ix('an' + i), k * w); }));
    const ys = [j.hipY + 0.045, lerp(j.hipY, j.shY, 0.52), j.shY - 0.004, lerp(j.neckY, j.chinY, 0.72)], bw = [0.05, 0.05, 0.02, 0.03], core = ['hips', 'spine', 'chest', 'neck', 'head'].map(ix), acc = new Float32Array(this.bones.length), put = (b, k) => { acc[b] += k; };
    for (let v = 0; v < n; v++) {
      const x = p.getX(v), y = p.getY(v), z = p.getZ(v); acc.fill(0); let sum = 0; const g = [];
      for (let t = 0; t < tags.length; t++) { let d = 1; for (const q of by[t]) { if (x < q.lo[0] - M || x > q.hi[0] + M || y < q.lo[1] - M || y > q.hi[1] + M || z < q.lo[2] - M || z > q.hi[2] + M) continue; const e = q.d(x, y, z); if (e < d) d = e; } g[t] = d; }
      const best = Math.min(...g); for (let t = 0; t < tags.length; t++) { g[t] = Math.exp(-(g[t] - best) / 0.0055); sum += g[t]; }
      for (let t = 0; t < tags.length; t++) { const k = g[t] / sum; if (k < 0.004) continue; const f = limb.get(tags[t]); if (f) f(x, y, z, k, put); else { let left = k; for (let b = 4; b > 0; b--) { const w = smoothstep(ys[b - 1] - bw[b - 1], ys[b - 1] + bw[b - 1], y) * left; put(core[b], w); left -= w; } put(core[0], left); } }
      let tot = 0; for (let s = 0; s < 4; s++) { let m = 0, mi = 0; for (let b = 0; b < acc.length; b++) if (acc[b] > m) { m = acc[b]; mi = b; } I[v * 4 + s] = mi; W[v * 4 + s] = m; tot += m; acc[mi] = 0; } for (let s = 0; s < 4; s++) W[v * 4 + s] /= tot || 1;
    }
    geo.setAttribute('skinIndex', new BufferAttribute(I, 4)); geo.setAttribute('skinWeight', new BufferAttribute(W, 4)); return geo;
  }
  mesh(geo, material) { const m = new SkinnedMesh(geo, material); m.frustumCulled = false; this.meshes.push(m); return m; }
  bind() { for (const m of this.meshes) if (!m.skeleton) m.bind(this.skeleton, new Matrix4()); }
  /** Hang a rigid thing (helmet, eye, tool, wing) on a bone, keeping where it was sculpted. */
  hang(obj, bone) { const b = this.by[bone] || this.by.chest; obj.position.sub(b.userData.w); b.add(obj); return obj; }
  turn(name, x, y, z) { const b = this.by[name]; if (b) b.quaternion.setFromEuler(_e.set(x, y, z, 'YXZ')); }
  /** Bend a two-part limb so its end reaches a point; `pole` says which way the joint folds. Points are in the parts' own space. */
  reach(root, mid, end, parentQ, rootPos, target, pole, endQ) {
    const A = this.by[root], B = this.by[mid], C = this.by[end], a = _a.copy(B.userData.rest), b = _b.copy(C.userData.rest), la = a.length(), lb = b.length(), to = _t.copy(target).sub(rootPos), d = clamp(to.length(), Math.abs(la - lb) + 1e-4, la + lb - 1e-5); to.normalize();
    const bend = _p.copy(pole).addScaledVector(to, -pole.dot(to)).normalize(), c = (la * la + d * d - lb * lb) / (2 * la * d), s = Math.sqrt(Math.max(1 - c * c, 0)), kn = _k.copy(to).multiplyScalar(c * la).addScaledVector(bend, s * la), sh = _s.copy(to).multiplyScalar(d).sub(kn).normalize();
    const qa = _qa.setFromUnitVectors(a.normalize(), _n.copy(kn).normalize()), qb = _qb.setFromUnitVectors(b.normalize(), sh); A.quaternion.copy(_q.copy(parentQ).invert()).multiply(qa); B.quaternion.copy(_q.copy(qa).invert()).multiply(qb); C.quaternion.copy(_q.copy(qb).invert()).multiply(endQ);
  }
  /** o: { speed (body heights per second), sit 0..1, still }. */
  animate(dt, o = {}) {
    const { j, by, style } = this, S = style, t = (this.t += dt), k = (r) => 1 - Math.exp(-dt * r);
    this.hold -= dt; if (this.hold < 0) { this.goal = -this.goal * (0.7 + Math.random() * 0.3); if (Math.abs(this.goal) < 0.5) this.goal = Math.sign(this.goal || 1); this.hold = 5 + Math.random() * 9; }
    const speed = o.speed || 0, walk = (this.gait += (clamp(speed / 0.5, 0, 1) - this.gait) * k(6)), sit = (this.sat += ((o.sit || 0) - this.sat) * k(5)); this.shift += (this.goal * (1 - walk) - this.shift) * k(1.3); const sh = this.shift * (S.calm ?? 1);
    this.nextLook -= dt; if (this.nextLook < 0) { const q = S.quick ? 0.55 : 1; this.lookGoal = (Math.random() - 0.5) * 1.15; this.nodGoal = (Math.random() - 0.45) * 0.22; this.nextLook = q * (1.4 + Math.random() * 3.4); }
    const r = k(S.quick ? 9 : 3.4); this.look += (this.lookGoal * (1 - walk * 0.6) - this.look) * r; this.nod += (this.nodGoal - this.nod) * r;
    this.nextBlink -= dt; if (this.nextBlink < 0) { this.nextBlink = Math.random() < 0.16 ? 0.24 : 2 + Math.random() * 4.5; this._b = 0; } this._b = (this._b ?? 9) + dt; this.blink = this._b < 0.17 ? 1 - Math.abs(this._b / 0.085 - 1) : 0;
    const breath = Math.sin(t * (S.breath ?? 1.45)), sway = Math.sin(t * 0.61) * 0.5 + Math.sin(t * 0.37 + 1) * 0.5, L = j.legs.length, biped = L === 2 && !S.robe;
    // walking: each foot swings forward in the air and carries the weight back along the ground
    const stride = clamp(0.13 + speed * 0.14, 0.1, 0.27) * walk, rate = speed > 0.02 ? speed / Math.max(stride * 2, 0.1) : 0; this.phase = (this.phase + dt * rate) % 1; const ph = this.phase, bob = walk * 0.012 * Math.cos(ph * Math.PI * 4), sideW = walk * 0.012 * Math.sin(ph * Math.PI * 2);
    const drop = biped ? 0.005 + 0.004 * Math.abs(sh) + walk * 0.004 : 0, hips = by.hips; hips.position.copy(hips.userData.rest).add(_v.set((biped ? sh * 0.017 : sh * 0.006) + sway * 0.002 + sideW, -drop + bob - sit * j.hipY * 0.44, S.robe ? 0 : -walk * 0.006 + sit * 0.05));
    const hy = Math.sin(ph * Math.PI * 2) * 0.13 * walk, roll = biped ? sh * -0.055 : sh * -0.02; this.turn('hips', (S.lean || 0) * 0.35 + walk * 0.05, -hy + sh * 0.05, roll); this.turn('spine', (S.lean || 0) * 0.4 + breath * 0.006 - sit * 0.06, hy * 0.9 - sh * 0.05, -roll * 0.9 + sway * 0.008); this.turn('chest', (S.lean || 0) * 0.5 + breath * -0.012, hy * 0.9 - sh * 0.04, -roll * 0.75); by.chest.scale.setScalar(1 + breath * 0.008);
    const hl = this.look; this.turn('neck', -(S.lean || 0) * 0.7 + this.nod * 0.4, hl * 0.4, sh * -0.02); this.turn('head', -(S.lean || 0) * 0.55 + this.nod * 0.7 - breath * 0.004, hl * 0.6, sh * 0.035 + hl * -0.05 + (S.tilt || 0) * Math.sin(t * 0.23));
    // legs: hips move, feet stay planted
    if (!S.robe) { _hq.copy(hips.quaternion); const hw = hips.userData.w; j.legs.forEach((l, i) => {
      const d = l.d || (i ? 1 : -1), rp = _r.set(l.hp[0], l.hp[1], l.hp[2]).sub(hw).applyQuaternion(_hq).add(hips.position), free = clamp(-sh * d, 0, 1) * (1 - walk), u = (ph + (d > 0 ? 0.5 : 0) + (i >> 1) * 0.25) % 1, swing = u < 0.4, w = swing ? ease(u / 0.4) : 1 - (u - 0.4) / 0.6, fz = lerp(stride * 0.5, -stride * 0.5, w) * 1, fy = swing ? Math.sin((u / 0.4) * Math.PI) * 0.05 * walk : 0;
      const tg = _g.set(l.an[0] + d * (0.006 + free * 0.018 + (S.wide || 0)) * (1 - walk * 0.7), l.an[1] + fy + free * 0.004, l.an[2] - free * 0.026 + fz); if (sit > 0.01) tg.lerp(_v.set(l.an[0] + d * 0.02, l.an[1], l.an[2] - 0.13), sit);
      const heel = walk * (swing ? Math.sin((u / 0.4) * Math.PI) * 0.5 : u > 0.82 ? (u - 0.82) * 2.4 : 0); this.reach('hp' + i, 'kn' + i, 'an' + i, _hq, rp, tg, _v2.set(d * (0.10 + free * 0.18), 0, -1), _fq.setFromEuler(_e.set(-heel, -d * (0.13 + free * 0.17) * (1 - walk * 0.7), 0, 'YXZ'))); }); }
    if (o.hands && !S.fold) {      // hands resting on something
      const cq = _cq.copy(hips.quaternion).multiply(by.spine.quaternion).multiply(by.chest.quaternion), cp = _cp.copy(by.chest.position).applyQuaternion(_q.copy(hips.quaternion).multiply(by.spine.quaternion)).add(_v.copy(by.spine.position).applyQuaternion(hips.quaternion)).add(hips.position);
      j.arms.forEach((a, i) => { const d = a.d, h = o.hands[d > 0 ? 1 : 0], rp = _r.copy(by['sh' + i].userData.rest).applyQuaternion(cq).add(cp), tg = _g.copy(h).add(_v.set(Math.sin(t * 0.8 + i * 2) * 0.004, 0.012 + Math.sin(t * 1.1 + i) * 0.002, 0.04 + Math.sin(t * 0.6 + i * 3) * 0.004)); this.reach('sh' + i, 'el' + i, 'wr' + i, cq, rp, tg, _v2.set(d * 0.9, -0.7, 0.55), _fq.setFromAxisAngle(_z, d * 1.45).multiply(_q3.setFromAxisAngle(_x, 1.42))); }); return;
    }
    // arms: relaxed, never symmetrical; they swing against the legs
    j.arms.forEach((a, i) => { const d = a.d, on = Math.max(sh * d, 0), sw = Math.sin((ph + (d > 0 ? 0 : 0.5)) * Math.PI * 2) * 0.42 * walk, br = breath * 0.008, idle = Math.sin(t * 0.43 + i * 1.7) * 0.025, B = S.arms || [0.07, -0.03, 0.3];
      if (S.fold) { this.turn('sh' + i, -0.1 + Math.sin(t * 0.9 + i * 2) * 0.05, 0, d * 0.03); this.turn('el' + i, Math.sin(t * 1.3 + i) * 0.07, 0, 0); this.turn('wr' + i, Math.sin(t * 1.9 + i * 3) * 0.12, 0, 0); return; }
      this.turn('sh' + i, B[0] * (d > 0 ? 1.25 : 0.6) + sw + idle + sit * 0.5, d * -0.12, d * (B[1] + on * 0.05) + br * d - roll * 0.3); this.turn('el' + i, B[2] * (d > 0 ? 1.15 : 0.75) + Math.max(sw, 0) * 0.5 + idle + walk * 0.2 + sit * 0.6, d * -0.16, 0); this.turn('wr' + i, -0.08 + idle * 1.5, d * 0.1, d * -0.06); });
  }
  dispose() { this.skeleton.dispose(); }
}
import { Euler } from 'three';
const _cq = new Quaternion(), _cp = new Vector3(), _q3 = new Quaternion(), _z = new Vector3(0, 0, 1), _x = new Vector3(1, 0, 0), _e = new Euler(), _a = new Vector3(), _b = new Vector3(), _t = new Vector3(), _p = new Vector3(), _k = new Vector3(), _s = new Vector3(), _n = new Vector3(), _v = new Vector3(), _v2 = new Vector3(), _r = new Vector3(), _g = new Vector3(), _q = new Quaternion(), _qa = new Quaternion(), _qb = new Quaternion(), _hq = new Quaternion(), _fq = new Quaternion();
