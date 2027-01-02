// Hard Tide - soldiers, weapons and arms. Produced by Jack Orville Rose Jr
import { THREE, kitMaterial, CAMOS, b64 } from './render.js';
const AR = { '<f4': Float32Array, '|i1': Int8Array, '|u1': Uint8Array, '<u2': Uint16Array, '<u4': Uint32Array };
export function geom(h, buf, off = 0) {
  const g = new THREE.BufferGeometry(), names = { color: 'kcol' };
  for (const [k, t, n, o, c] of h.parts) { const a = new AR[t](buf.buffer.slice(buf.byteOffset + off + o, buf.byteOffset + off + o + c * AR[t].BYTES_PER_ELEMENT)); k === 'index' ? g.setIndex(new THREE.BufferAttribute(a, 1)) : g.setAttribute(names[k] || k, new THREE.BufferAttribute(a, n, k !== 'position' && k !== 'skinIndex')); }
  return g;
}
export class Models {
  constructor(j) {
    this.sh = j.soldier; this.anim = j.anim; this.sg = geom(j.soldier, b64(j.soldier_b)); this.sg.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 1, 0), 1.6);
    const gb = b64(j.guns_b), ab = b64(j.arms_b); this.guns = {}; for (const k in j.guns) { const G = this.guns[k] = { info: j.guns[k].info, parts: {} }; for (const p in j.guns[k].parts) G.parts[p] = geom(j.guns[k].parts[p], gb, j.guns[k].parts[p].off); }
    this.arms = { R: geom(j.arms.R, ab, j.arms.R.off), L: geom(j.arms.L, ab, j.arms.L.off) };
    this.gunMat = kitMaterial(); this.clips = {};
    for (const c in this.anim.clips) this.clips[c] = this.anim.clips[c];
  }
  gun(k, mat) { const o = new THREE.Group(); for (const p in this.guns[k].parts) { const m = new THREE.Mesh(this.guns[k].parts[p], mat || this.gunMat); m.castShadow = !mat; m.receiveShadow = true; m.name = p; if (mat) m.frustumCulled = false; o.add(m); o[p] = m; } return o; }
  soldier(team, color) { return new Soldier(this, team, color); }
}
const Q = THREE.Quaternion, V3 = THREE.Vector3, _q = new Q, _q2 = new Q, _q3 = new Q, _v = new V3, _w = new V3, _e = new THREE.Euler();
const LOWER = ['LeftUpLeg', 'LeftLeg', 'LeftFoot', 'RightUpLeg', 'RightLeg', 'RightFoot'];
export class Soldier {
  constructor(M, team, color) {
    this.M = M; this.mat = kitMaterial({ camo: CAMOS[team], team: color }); this.root = new THREE.Group(); this.B = {}; const list = [], inv = [], heads = {};
    for (const [n, p, x, y, z] of M.sh.bones) { const b = new THREE.Bone(); b.name = n; heads[n] = new V3(x, y, z); b.position.copy(heads[n]); if (p) { b.position.sub(heads[p]); this.B[p].add(b); } this.B[n] = b; list.push(b); inv.push(new THREE.Matrix4().makeTranslation(-x, -y, -z)); }
    this.heads = heads; this.mesh = new THREE.SkinnedMesh(M.sg, this.mat); this.mesh.add(this.B.Hips); this.mesh.bind(new THREE.Skeleton(list, inv), new THREE.Matrix4()); this.mesh.castShadow = this.mesh.receiveShadow = true; this.mesh.frustumCulled = false; this.root.add(this.mesh);
    this.aim = {}; for (const k in M.anim.aim) this.aim[k] = new Q(...M.anim.aim[k]); this.holder = new THREE.Group(); this.holder.position.set(...M.anim.gun.pos); this.holder.quaternion.set(...M.anim.gun.quat); this.B.Spine2.add(this.holder);
    for (const k in this.aim) this.B[k].quaternion.copy(this.aim[k]);
    this.phase = Math.random(); this.wI = 1; this.wW = 0; this.wR = 0; this.crouch = 0; this.flash = 0; this.reload = 0; this.rag = null; this.legYaw = 0; this.hipY = 1;
  }
  setGun(k) { this.holder.clear(); this.gunKey = k; const g = this.M.gun(k); this.gunObj = g; this.holder.add(g); this.muzzle = new THREE.Object3D(); this.muzzle.position.set(...this.M.guns[k].info.muzzle); this.holder.add(this.muzzle); }
  sample(c, ph, bone, out) { const C = this.M.clips[c], n = C.length, f = ((ph % 1) + 1) % 1 * n, a = Math.floor(f) % n, b = (a + 1) % n, i = this.M.anim.bones.indexOf(bone) * 4 + 1, A = C[a], D = C[b]; out.set(A[i], A[i + 1], A[i + 2], A[i + 3]); _q3.set(D[i], D[i + 1], D[i + 2], D[i + 3]); out.slerp(_q3, f - Math.floor(f)); return out; }
  hip(c, ph) { const C = this.M.clips[c], f = ((ph % 1) + 1) % 1 * C.length, a = Math.floor(f) % C.length; return C[a][0] + (C[(a + 1) % C.length][0] - C[a][0]) * (f % 1); }
  // speed in m/s, move = direction of travel relative to facing (radians), pitch up positive
  update(dt, { speed, move, pitch, crouch, air, slide }) {
    if (this.rag) return this.ragStep(dt); const k = Math.min(1, dt * 9), run = THREE.MathUtils.clamp((speed - 2.6) / 1.6, 0, 1), go = THREE.MathUtils.clamp(speed / 1.2, 0, 1);
    this.wR += (go * run - this.wR) * k; this.wW += (go * (1 - run) - this.wW) * k; this.wI = Math.max(0, 1 - this.wR - this.wW); this.crouch += ((slide ? 1.25 : crouch ? 1 : 0) - this.crouch) * Math.min(1, dt * 10);
    const back = Math.cos(move) < -.2; let ly = back ? move - Math.PI * Math.sign(move || 1) : move; ly = THREE.MathUtils.clamp(ly, -1.15, 1.15) * go; this.legYaw += (ly - this.legYaw) * k;
    this.phase += dt * (back ? -1 : 1) * (this.wR > this.wW ? speed / 3.55 : Math.max(.35, speed / 1.75)) * (go > .05 ? 1 : 0); this.idle = (this.idle || 0) + dt / 3.2;
    const B = this.B, c = this.crouch, hy = this.hip('Idle', this.idle) * this.wI + this.hip('Walk', this.phase) * this.wW + this.hip('Run', this.phase) * this.wR;
    for (const n of LOWER) { this.sample('Walk', this.phase, n, _q); const s = this.wW + this.wR; if (s > .001) { this.sample('Run', this.phase, n, _q2); _q.slerp(_q2, this.wR / s); } _q2.set(0, 0, 0, 1); if (n === 'LeftUpLeg') _q2.setFromEuler(_e.set(-.20, .18, .07)); if (n === 'RightUpLeg') _q2.setFromEuler(_e.set(.14, -.38, -.07)); if (n === 'LeftLeg') _q2.setFromEuler(_e.set(.22, 0, 0)); if (n === 'RightLeg') _q2.setFromEuler(_e.set(.12, 0, 0)); if (n === 'RightFoot') _q2.setFromEuler(_e.set(-.2, 0, 0)); _q.slerp(_q2, this.wI); B[n].quaternion.copy(_q); }
    if (c > .01) { const a = c * (1 - this.wR * .5); _e.set(-.95 * a, 0, 0); B.LeftUpLeg.quaternion.premultiply(_q.setFromEuler(_e)); B.LeftLeg.quaternion.multiply(_q.setFromEuler(_e.set(1.35 * a, 0, 0))); B.LeftFoot.quaternion.multiply(_q.setFromEuler(_e.set(-.35 * a, 0, 0))); B.RightUpLeg.quaternion.premultiply(_q.setFromEuler(_e.set(-.35 * a, 0, 0))); B.RightLeg.quaternion.multiply(_q.setFromEuler(_e.set(1.55 * a, 0, 0))); B.RightFoot.quaternion.multiply(_q.setFromEuler(_e.set(.3 * a, 0, 0))); }
    if (air) { B.LeftUpLeg.quaternion.premultiply(_q.setFromEuler(_e.set(-.5, 0, 0))); B.LeftLeg.quaternion.multiply(_q.setFromEuler(_e.set(.7, 0, 0))); }
    B.Hips.position.y = Math.min(hy, .995) - .02 - c * .36; B.Hips.quaternion.setFromEuler(_e.set(0, this.legYaw, 0));
    // torso ignores the legs and follows the aim
    const bob = Math.sin(this.phase * Math.PI * 4) * .025 * (this.wW + this.wR * 1.6), lean = .05 + this.wR * .13 + c * .18; const aimQ = _q.setFromEuler(_e.set(lean - pitch * .92 + bob + (this.recoil || 0) * -.05, 0, 0, 'YXZ')); this.recoil = (this.recoil || 0) * Math.exp(-dt * 14);
    _q2.copy(B.Hips.quaternion).invert().multiply(aimQ); _q3.set(0, 0, 0, 1); B.Spine.quaternion.copy(_q3).slerp(_q2, .34); B.Spine1.quaternion.copy(B.Spine.quaternion); _q3.copy(B.Spine.quaternion).multiply(B.Spine1.quaternion).invert().multiply(_q2); B.Spine2.quaternion.copy(_q3).multiply(_q3.copy(this.aim.Spine || _q3.identity()));
    _q3.setFromEuler(_e.set(-lean * .7, 0, 0)); B.Neck.quaternion.copy(_q3).multiply(this.aim.Neck); 
    if (this.reload > 0) { this.reload -= dt; const r = Math.sin(Math.min(1, Math.max(0, this.reload) / 1.6) * Math.PI); B.LeftForeArm.quaternion.copy(this.aim.LeftForeArm).multiply(_q.setFromEuler(_e.set(.5 * r, -.7 * r, .2 * r))); this.holder.rotation.z = r * .35; } else B.LeftForeArm.quaternion.copy(this.aim.LeftForeArm);
    this.flash *= Math.exp(-dt * 16); this.mat.ex.uFlash.value = this.flash;
  }
  // ---- death: verlet body, driven by joint positions, then mapped back to bones
  ragStart(imp, at) {
    const P = {}, N = ['Hips', 'Spine2', 'Head', 'LeftArm', 'LeftForeArm', 'LeftHand', 'RightArm', 'RightForeArm', 'RightHand', 'LeftUpLeg', 'LeftLeg', 'LeftFoot', 'RightUpLeg', 'RightLeg', 'RightFoot']; this.root.updateMatrixWorld(true);
    for (const n of N) { const p = new V3().setFromMatrixPosition(this.B[n].matrixWorld); P[n] = { p, q: p.clone(), r: n === 'Head' ? .11 : n.includes('Foot') ? .06 : n.includes('Hand') ? .05 : n === 'Spine2' || n === 'Hips' ? .13 : .08 }; }
    P.Top = { p: P.Head.p.clone().addScaledVector(_v.set(0, 1, 0), .17), q: null, r: .1 }; P.Top.q = P.Top.p.clone(); const C = [], ln = (a, b, s = 1, mn) => C.push([P[a], P[b], P[a].p.distanceTo(P[b].p), s, mn]);
    for (const [a, b] of [['Hips', 'Spine2'], ['Spine2', 'Head'], ['Head', 'Top'], ['Spine2', 'LeftArm'], ['Spine2', 'RightArm'], ['LeftArm', 'RightArm'], ['Hips', 'LeftArm'], ['Hips', 'RightArm'], ['Hips', 'LeftUpLeg'], ['Hips', 'RightUpLeg'], ['LeftUpLeg', 'RightUpLeg'], ['Spine2', 'LeftUpLeg'], ['Spine2', 'RightUpLeg'], ['LeftArm', 'RightUpLeg'], ['RightArm', 'LeftUpLeg'], ['LeftArm', 'LeftForeArm'], ['LeftForeArm', 'LeftHand'], ['RightArm', 'RightForeArm'], ['RightForeArm', 'RightHand'], ['LeftUpLeg', 'LeftLeg'], ['LeftLeg', 'LeftFoot'], ['RightUpLeg', 'RightLeg'], ['RightLeg', 'RightFoot'], ['Head', 'LeftArm'], ['Head', 'RightArm']]) ln(a, b);
    for (const [a, b, m] of [['Hips', 'Top', .55], ['Hips', 'LeftFoot', .38], ['Hips', 'RightFoot', .38], ['LeftFoot', 'RightFoot', .14], ['LeftLeg', 'RightLeg', .15], ['LeftHand', 'Spine2', .2], ['RightHand', 'Spine2', .2], ['LeftArm', 'LeftHand', .2], ['RightArm', 'RightHand', .2]]) C.push([P[a], P[b], m, 1, true]);
    for (const n in P) { const o = P[n], f = Math.exp(-((o.p.y - at.y) ** 2) * 5) * 1 + .28; o.q.addScaledVector(imp, -f / 60); o.q.x -= (Math.random() - .5) * .006; o.q.z -= (Math.random() - .5) * .006; }
    const W = {}; for (const n in this.B) { W[n] = this.B[n].getWorldQuaternion(new Q); } this.rag = { P, C, W, t: 0, init: {}, acc: 0 };
    const R = this.rag; R.seg = { LeftArm: ['LeftArm', 'LeftForeArm'], LeftForeArm: ['LeftForeArm', 'LeftHand'], RightArm: ['RightArm', 'RightForeArm'], RightForeArm: ['RightForeArm', 'RightHand'], LeftUpLeg: ['LeftUpLeg', 'LeftLeg'], LeftLeg: ['LeftLeg', 'LeftFoot'], RightUpLeg: ['RightUpLeg', 'RightLeg'], RightLeg: ['RightLeg', 'RightFoot'], Head: ['Head', 'Top'] };
    for (const k in R.seg) { const [a, b] = R.seg[k]; R.init[k] = P[b].p.clone().sub(P[a].p).normalize(); } R.fr = this.frame(P, 'LeftUpLeg', 'RightUpLeg', 'Hips', 'Spine2').invert(); R.fr2 = this.frame(P, 'LeftArm', 'RightArm', 'Hips', 'Spine2').invert(); this.mat.ex.uFlash.value = 0;
  }
  frame(P, l, r, a, b) { const x = new V3().subVectors(P[l].p, P[r].p).normalize(), y = new V3().subVectors(P[b].p, P[a].p).normalize(), z = new V3().crossVectors(x, y).normalize(); y.crossVectors(z, x); return new Q().setFromRotationMatrix(new THREE.Matrix4().makeBasis(x, y, z)); }
  ragStep(dt) {
    const R = this.rag; R.t += dt; if (R.t > 3.2 && R.done) return; R.acc = Math.min(.08, R.acc + dt); const h = 1 / 60;
    while (R.acc >= h) { R.acc -= h; for (const n in R.P) { const o = R.P[n]; _v.subVectors(o.p, o.q).multiplyScalar(.988); o.q.copy(o.p); o.p.add(_v); o.p.y -= 9.8 * h * h; }
      for (let i = 0; i < 7; i++) { for (const [a, b, l, s, m] of R.C) { _v.subVectors(b.p, a.p); const d = _v.length() || 1e-4; if (m && d > l) continue; _v.multiplyScalar((d - l) / d * .5 * s); a.p.add(_v); b.p.sub(_v); } for (const n in R.P) { const o = R.P[n]; this.collide && this.collide(o.p, o.r, o.q); } } }
    if (R.t > 3) R.done = true;
    const inv = this.mesh.getWorldQuaternion(new Q).invert(), G = {}, B = this.B; const hw = this.frame(R.P, 'LeftUpLeg', 'RightUpLeg', 'Hips', 'Spine2').multiply(R.fr).multiply(R.W.Hips), sw = this.frame(R.P, 'LeftArm', 'RightArm', 'Hips', 'Spine2').multiply(R.fr2).multiply(R.W.Spine2);
    G.Hips = hw; G.Spine = hw.clone().slerp(sw, .33); G.Spine1 = hw.clone().slerp(sw, .66); G.Spine2 = sw; B.Hips.position.copy(this.mesh.worldToLocal(_v.copy(R.P.Hips.p)));
    for (const k in R.seg) { const [a, b] = R.seg[k]; _w.subVectors(R.P[b].p, R.P[a].p).normalize(); G[k] = new Q().setFromUnitVectors(R.init[k], _w).multiply(R.W[k]); }
    const walk = (b, pq) => { const g = G[b.name]; const q = g || pq.clone().multiply(b.quaternion); if (g) b.quaternion.copy(pq).invert().multiply(g); for (const c of b.children) if (c.isBone) walk(c, q); }; walk(B.Hips, inv.invert());
  }
  reset() { this.rag = null; for (const k in this.B) this.B[k].quaternion.identity(); for (const k in this.aim) this.B[k].quaternion.copy(this.aim[k]); this.B.Hips.position.copy(this.heads.Hips); this.mat.ex.uFade.value = 0; this.crouch = 0; this.reload = 0; this.holder.rotation.z = 0; this.holder.quaternion.set(...this.M.anim.gun.quat); }
}
