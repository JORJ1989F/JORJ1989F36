// The film director: flies any craft along a planned path and films it the way a witness on the ground, a hand-held camera,
// a targeting pod or a film crew would. Used for the narrated film; steps at a fixed rate so every frame can be drawn in full.
import { Matrix4, Quaternion, Vector3 } from 'three';
import { clamp, lerp, smoothstep, noise3, DEG } from '../src/core/math.js';
import { latLonToDir } from '../src/universe/orbits.js';
import { siteStart } from '../src/places/sites.js';

const RAD = { earth: 6.371e6, moon: 1.7374e6, mars: 3.3895e6 }, ROUND = new Set(['orb', 'glow-orb', 'balloon', 'heat-spot', 'jellyfish', 'star', 'glare', 'cube', 'diamond', 'spiral']);
const ease = (u) => u * u * (3 - 2 * u), V3 = (x, y, z) => new Vector3(x, y, z);

export class Film {
  constructor(c) { this.c = c; this.on = false; this.t = 0; this.m = new Matrix4(); this.q = new Quaternion(); this.a = V3(); this.b = V3(); this.aim = V3(); this.pos = V3(); this.prev = null; }
  /** frame of the scene: metres east, north and up from a point on the ground */
  frame(bodyId, lat, lon) { const c = this.c; this.body = c.world.system.get(bodyId); this.R = this.body.def.radius; const U = latLonToDir(lat, lon), P = V3(0, 1, 0), E = P.clone().cross(U).normalize(), N = U.clone().cross(E); Object.assign(this, { U, E, N }); this.surf = c.director.surfaceFor(this.body.def); this.g0 = 0; this.g0 = this.ground(0, 0); }
  dir(e, n, o) { return o.copy(this.U).addScaledVector(this.E, e / this.R).addScaledVector(this.N, n / this.R).normalize(); }
  ground(e, n) { const d = this.dir(e, n, this.a); let h = this.surf.height(d.x, d.y, d.z, 1); const w = this.surf.waterAt ? this.surf.waterAt(d.x, d.y, d.z) : this.surf.hasOcean ? this.surf.seaLevel : -1e9; if (h < w) h = w; return h - this.g0; }
  overWater(e, n) { const d = this.dir(e, n, this.a), h = this.surf.height(d.x, d.y, d.z, 1), w = this.surf.waterAt ? this.surf.waterAt(d.x, d.y, d.z) : -1e9; return h < w; }
  place(p, o) { this.dir(p.x, p.y, o); return o.multiplyScalar(this.R + this.g0 + p.z); }                         // scene metres -> body axes
  world(p, o) { return this.place(p, o).applyQuaternion(this.body.quat).add(this.body.pos); }
  vec(v, o) { return o.set(0, 0, 0).addScaledVector(this.E, v.x).addScaledVector(this.N, v.y).addScaledVector(this.U, v.z).applyQuaternion(this.body.quat); }

  async open(s) {
    const c = this.c; this.s = s; this.on = false; this.rnd = (k) => noise3(s.seed * 1.37 + k * 7.1, k * 3.3, s.seed * 0.61, 9) + 0.5; c.save.craft = s.craft; const go = { drive: 'origin', craft: s.craft, kind: 'free', name: '', brief: '' };
    if (s.site) { const site = c.placeOf(s.site); this.site = site; await c.flyTo(site, go); this.frame(site.body, site.lat, site.lon); }
    else { this.site = null; c.startMission({ ...go, id: 'free', go: () => c.atBody('earth', s.lat, s.lon, s.alt || 40, 0.4, s.hour) }); this.frame('earth', s.lat, s.lon); }
    const fm = c.fm(); this.size = Math.max(c.hull().radius * 2, 0.4); this.span = this.size * (c.members().length ? Math.min(3 + c.members().length * 0.9, 9) : 1); this.round = ROUND.has(s.craft); fm.landed = false; this.on = true; return { size: this.size, span: this.span };
  }
  /** cut: { cam, dur, move, ... }. Sets the camera and path up; call before settling the ground. */
  begin(cut) {
    this.cut = cut; this.t = 0; this.prev = null; this.first = true; const r = this.rnd, s = this.span, k = cut.k || 0; this.spin = r(20 + k) * 6;
    if (cut.cam === 'eye' || cut.cam === 'record' || cut.cam === 'air' || cut.cam === 'space') {
      this.head = r(1) * 6.283; const D = clamp(s * (cut.near || 11), 13, 2600), el = (cut.elev ?? 15 + r(2) * 11) * DEG; this.D = D; this.H = D * Math.tan(el); this.eye = V3(0, 0, 0); let eh = 1.7;
      if (cut.cam === 'air' || cut.air) { this.eye.z = s ? (this.s.alt || 9000) : 9000; this.H = this.eye.z + D * 0.02; } else { if (this.overWater(0, 0)) eh = 8; this.eye.z = this.ground(0, 0) + eh; const fx = Math.sin(this.head), fn = Math.cos(this.head); let top = -1e9; for (let i = 1; i <= 14; i++) { const q = D * i / 11, g = this.ground(fx * q, fn * q); top = Math.max(top, (g + 6 - this.eye.z) / q); } this.H = this.eye.z + D * Math.max(Math.tan(el), top + 0.05); }
    } else if (cut.cam === 'pod') { this.head = r(3) * 6.283; this.D = clamp(s / (0.26 * cut.fov * DEG), 60, 60e3); this.H = Math.max(this.s.alt || 0, 900 + r(4) * 2200) + Math.max(0, this.ground(0, 0)); this.podA = r(5) * 6.283; }
    else if (cut.cam === 'vista') { const st = siteStart(this.site, this.R), d = latLonToDir(st.lat, st.lon), q = this.toScene(d); this.v0 = V3(q[0], q[1], this.ground(q[0], q[1]) + st.alt); this.to = V3(-q[0], -q[1], 0).normalize(); this.head = Math.atan2(this.to.x, this.to.y); this.far = Math.hypot(q[0], q[1]); }
    else if (cut.cam === 'human') this._stand(); else if (cut.cam === 'hero' || cut.cam === 'pass' || cut.cam === 'seat') { const st = siteStart(this.site, this.R), d = latLonToDir(st.lat, st.lon), q = this.toScene(d); const to = V3(-q[0], -q[1], 0).normalize(), f = clamp(Math.hypot(q[0], q[1]) * 0.06, 0, 900); this.v0 = V3(q[0] + to.x * f, q[1] + to.y * f, 0); this.v0.z = Math.max(this.ground(this.v0.x, this.v0.y) + Math.max(this.site.view[2] * 0.55, s * 1.6), this.ground(q[0], q[1]) + this.site.view[2] * 0.5); this.to = to; this.head = Math.atan2(to.x, to.y); if (cut.cam === 'seat') { this.c.rig.setMode('cockpit'); this.c.rig.yaw = 0; this.c.rig.pitch = 0.18; } }
    this.lift = 0; if (['eye', 'record', 'human'].includes(cut.cam) && !cut.air && cut.move !== 'dive') { let l = 0; for (let i = 0; i <= 8; i++) { const p = this.path((cut.dur * i) / 8, this.b).clone(); for (let k = 1; k < 10; k++) { const u = k / 10, g = this.ground(lerp(this.eye.x, p.x, u), lerp(this.eye.y, p.y, u)) + 2; l = Math.max(l, this.eye.z + (g - this.eye.z) / u - p.z + s * 0.5); } } this.lift = Math.max(l, 0); }      // never lose it behind a hill
    if (cut.cam !== 'seat') this.c.rig.mode = 'film'; this.move(0); this.camera(0);
  }
  toScene(d) { const q = d.dot(this.U); return [(d.dot(this.E) / q) * this.R, (d.dot(this.N) / q) * this.R]; }
  /** somewhere to stand near the landmark with a clear view of it */
  _stand() {
    const v = this.site.view, near = (this.site.models || []).length ? clamp(v[1] * 260, 22, 900) : clamp(v[1] * 330, 260, 6500); let best = null; const top = this.ground(0, 0) + (near < 60 ? 2 : near * 0.05);
    for (const m of [1, 1.5, 0.7]) for (let i = 0; i < 10; i++) { const a = v[0] * DEG + (i % 2 ? 1 : -1) * Math.ceil(i / 2) * 0.42, q = near * m, e = Math.sin(a) * q, n = Math.cos(a) * q, z = this.ground(e, n) + 1.7; let clear = 1; for (let k = 1; k < 12; k++) { const u = k / 12, g = this.ground(e * (1 - u), n * (1 - u)), l = lerp(z, top, u); clear = Math.min(clear, (l - g) / (q * 0.02) + 1); } const score = clear - i * 0.05 - Math.abs(Math.log(m)) * 0.3 - (this.overWater(e, n) ? 0.6 : 0); if (!best || score > best.score) best = { score, e, n, z, q }; }
    this.eye = V3(best.e, best.n, best.z + (this.overWater(best.e, best.n) ? 6 : 0)); this.to = V3(-best.e, -best.n, 0).normalize(); this.head = Math.atan2(this.to.x, this.to.y); this.far = best.q;
  }
  // where the craft is at time t, in scene metres
  path(t, o) {
    const c = this.cut, T = c.dur, u = clamp(t / T, 0, 1), s = this.span, r = this.rnd, k = c.k || 0, fx = Math.sin(this.head), fn = Math.cos(this.head), rx = fn, rn = -fx, at = (x, y, z) => o.set((this.eye ? this.eye.x : 0) + rx * x + fx * y, (this.eye ? this.eye.y : 0) + rn * x + fn * y, z);
    const wob = (f, q) => noise3(t * f, q, this.s.seed, 4);
    if (c.cam === 'eye' || c.cam === 'record' || c.cam === 'air' || c.cam === 'space') {
      const D = this.D, up = this.H, side = r(6) > 0.5 ? 1 : -1; let x = 0, y = D, z = up; const g = this.t0 || 0, U = clamp((g + t) / (this.total || T), 0, 1);
      switch (c.move) {
        case 'hover': x = 0.02 * D * wob(0.7, 1); z += 0.012 * D * wob(0.9, 2); if (c.leave && U > 0.8) { const q = Math.pow((U - 0.8) / 0.2, 2); x += side * q * D * 2.4; z += q * D * 1.1; } break;
        case 'dart': { const n = 5, i = Math.min(Math.floor(U * n), n - 1), f = clamp((U * n - i) * 3.2, 0, 1), p = (j) => [(noise3(j * 3.7, this.s.seed, 1, 3)) * D * 0.42, up + noise3(j * 2.9, this.s.seed, 5, 3) * D * 0.16], a = p(i), b = p(i + 1), e = ease(f); x = lerp(a[0], b[0], e) + 0.01 * D * wob(2, 1); z = lerp(a[1], b[1], e) + 0.01 * D * wob(2, 2); break; }
        case 'dive': x = side * D * lerp(-0.35, 0.12, U); z = lerp(up * 1.25, this.ground(o.x, o.y) - s, Math.pow(U, 1.7)); break;
        case 'rise': x = side * D * 0.1 * U; z = up * 0.35 + D * 1.1 * U * U; break;
        case 'launch': y = D * 1.6; x = side * D * lerp(-0.2, 0.25, U); z = up + D * lerp(-0.25, 0.75, U); break;
        case 'drift': x = side * D * lerp(-0.20, 0.20, U) + 0.02 * D * wob(0.5, 1); z += 0.03 * D * Math.sin(t * 0.8 + r(7) * 6); break;
        case 'streak': x = side * D * lerp(-1.9, 1.9, U); z += D * 0.12 * (0.5 - U); y = D * 1.15; break;
        default: x = side * D * lerp(-0.62, 0.62, U); z += D * 0.05 * Math.sin(U * 3.1 + r(8)); y = D * (1.05 - 0.1 * Math.sin(U * 3.14));
      } at(x, y, z + (this.lift || 0)); if (c.move !== 'dive' && !(c.cam === 'air' || c.air || this.s.space)) o.z = Math.max(o.z, this.ground(o.x, o.y) + s * 0.7); return o;
    }
    if (c.cam === 'pod') { const v = c.move === 'hover' ? 3 : c.move === 'drift' ? 14 : 70, w = c.move === 'dart' ? 0.35 : 0.05; o.set(rx * 0 + fx * v * t + rx * this.span * w * 6 * wob(1.3, 1), fn * v * t + rn * this.span * w * 6 * wob(1.3, 1), this.H + this.span * w * 5 * wob(1.1, 2)); if (c.move === 'dive') o.z = this.H - 40 * t; return o; }
    if (c.cam === 'vista') { const side = r(9 + k) > 0.5 ? 1 : -1, near = s * 3.4, w = Math.pow(u, 3.8), y = near + w * Math.max(this.far * 0.75, 500), x = side * s * (1.15 - 0.5 * u) + side * w * this.far * 0.10, z = this.v0.z - s * 0.32 + w * Math.max(this.site.view[2] * 0.22, 60) + s * 0.1 * wob(0.8, 1); o.set(this.v0.x + this.to.x * y + rx * x, this.v0.y + this.to.y * y + rn * x, z); o.z = Math.max(o.z, this.ground(o.x, o.y) + s * 1.2); return o; }
    if (c.cam === 'human') { const side = r(11) > 0.5 ? 1 : -1, D = clamp(s * 7, 16, 900), q = ease(clamp(u * 1.35, 0, 1)), out = Math.pow(clamp((u - 0.80) / 0.2, 0, 1), 2), x = side * D * lerp(1.15, 0.28, q) - side * out * D * 3, y = D * lerp(1.6, 1.0, q) + out * D * 4, z = this.eye.z + D * lerp(0.62, 0.30, q) + out * D * 1.6 + D * 0.02 * wob(1, 2); at(x, y, z + (this.lift || 0)); o.z = Math.max(o.z, this.ground(o.x, o.y) + s * 0.8); return o; }
    if (c.cam === 'pass') { const side = r(12) > 0.5 ? 1 : -1, y = lerp(-8, 34, u * u * 0.6 + u * 0.4) * s; o.set(this.v0.x + this.to.x * y + rx * side * s * 1.2, this.v0.y + this.to.y * y + rn * side * s * 1.2, this.v0.z + s * (0.9 + 0.6 * u)); o.z = Math.max(o.z, this.ground(o.x, o.y) + s * 1.1); return o; }
    { const v = Math.min(28, s * 1.4) * t; o.set(this.v0.x + this.to.x * v, this.v0.y + this.to.y * v, this.v0.z + s * 0.06 * wob(0.6, 3)); return o; }      // hero, seat
  }
  move(dt) {
    const c = this.c, fm = c.fm(), t = this.t += dt, p = this.path(t, this.b).clone(), p1 = this.path(t + 0.05, this.b).clone(), v = p1.sub(p).multiplyScalar(20), sp = v.length(); this.p = p; this.v = v;
    this.place(p, this.a); fm.attached = this.body; (fm.rel || (fm.rel = V3())).copy(this.a).applyQuaternion(this.body.quat); fm.pos.copy(this.body.pos).add(fm.rel); fm._sys = c.world.system; this.vec(v, fm.vs); if (fm.vs.length() > 240) fm.vs.setLength(240); const e = c.env.sample(fm.pos); fm.vel.copy(fm.vs).add(e.frameVel);
    // attitude: things with a front point along their path and bank into it, round things just turn slowly
    const up = this.vec(V3(0, 0, 1), V3()), T = fm.telemetry; let f; const h = this.head; if (fm.spec.flightClass === 'rocket') f = this.vec(V3(Math.sin(h) * 0.35, Math.cos(h) * 0.35, 1).normalize(), V3()); else if (!this.round && sp > 1.5) { const vv = v.clone().normalize(); vv.z = clamp(vv.z, -0.55, 0.55); f = this.vec(vv.normalize(), V3()); } else f = this.vec(V3(Math.sin(h + this.spin + t * (this.round ? 0.35 : 0.08)), Math.cos(h + this.spin + t * (this.round ? 0.35 : 0.08)), 0), V3());
    const want = new Quaternion().setFromRotationMatrix(this.m.lookAt(V3(0, 0, 0), f, fm.spec.flightClass === 'rocket' ? this.vec(V3(1, 0, 0), V3()) : up)); if (!this.round && fm.spec.flightClass !== 'rocket') { const v2 = this.path(t + 0.35, this.b).clone().sub(this.path(t + 0.30, this.b)).multiplyScalar(20), turn = Math.atan2(v2.x * v.y - v2.y * v.x, v2.x * v.x + v2.y * v.y) || 0; want.multiply(new Quaternion().setFromAxisAngle(V3(0, 0, 1), clamp(-turn * 2.2, -0.9, 0.9) + (this.cut.cam === 'hero' ? 0.12 * Math.sin(t * 0.7) : 0))); } if (this.s.craft === 'glare') want.multiply(new Quaternion().setFromAxisAngle(V3(0, 0, 1), t * 0.4));
    if (this.first || dt === 0) fm.quat.copy(want); else fm.quat.slerp(want, 1 - Math.exp(-dt * 6)); T.clearance = e.clearance; T.altitude = e.altitude; T.altitudeMSL = e.altitudeRef; T.airspeed = Math.min(sp, 240); T.speed = sp; T.g = 1; T.mach = 0; T.verticalSpeed = clamp(v.z, -200, 200); T.landed = false; T.failed = null; T.dynamicPressure = 0; T.heading = 0; T.body = this.body.name; fm.failed = null; fm.fuel = 1;
    const fo = c.formation(); if (fo) { if (dt === 0) fo.reset(fm); else fo.update(dt, fm, 1); if (fm.vs.length() > 1) fo.members.forEach((m, i) => { m.pos.copy(fo.offsets[i]).applyQuaternion(fm.quat).add(fm.pos); m.quat.copy(fm.quat); }); }
  }
  camera(dt) {
    const c = this.cut, rig = this.c.rig, t = this.t, s = this.span, up = this.vec(V3(0, 0, 1), V3()), r = this.rnd, k = c.k || 0; if (c.cam === 'seat') return false; const look = (eye, at, roll = 0) => { this.world(eye, rig.pos); const d = this.world(at, V3()).sub(rig.pos); rig.quat.setFromRotationMatrix(this.m.lookAt(V3(0, 0, 0), d, up)); if (roll) rig.quat.multiply(this.q.setFromAxisAngle(V3(0, 0, 1), roll)); };
    const shake = (a, f = 1) => V3(noise3(t * 1.7 * f, 1, this.s.seed, 2) + 0.4 * noise3(t * 6 * f, 2, 0, 2), noise3(t * 1.9 * f, 5, this.s.seed, 2) + 0.4 * noise3(t * 7 * f, 6, 0, 2), noise3(t * 1.5 * f, 9, this.s.seed, 2) + 0.4 * noise3(t * 6.5 * f, 3, 0, 2)).multiplyScalar(a);
    const p = this.p; if (this.first || dt === 0) { this.aim.copy(p); this.first = false; }
    if (c.cam === 'eye' || c.cam === 'air' || c.cam === 'space') {      // a person watching: finds it, follows it, keeps some ground in view
      this.aim.lerp(p, 1 - Math.exp(-dt * 3.2)); const eye = this.eye.clone(); eye.add(shake(0.035)); const d = this.aim.clone().sub(eye), D = Math.hypot(d.x, d.y), el = Math.atan2(d.z, D), ground = c.cam === 'eye' ? 0.52 : 0.92; const at = V3(eye.x + d.x, eye.y + d.y, eye.z + D * Math.tan(el * ground)).add(shake(D * 0.012)); look(eye, at, noise3(t * 0.8, 3, 3, 3) * 0.03); rig.fov = c.cam === 'eye' ? 54 : 46;
    } else if (c.cam === 'record') {      // someone filming: zooms in, overshoots, hunts for it
      this.aim.lerp(p, 1 - Math.exp(-dt * 4)); const eye = this.eye.clone().add(shake(0.02)), D = eye.distanceTo(p), want = clamp((s / D) / 0.30 / DEG, 1.6, 34), z = 1 + 1.7 * Math.exp(-t * 2.6); rig.fov = Math.min(want * z, 44); look(eye, this.aim.clone().add(shake(D * rig.fov * DEG * 0.16, 1.25)), noise3(t * 1.1, 4, 1, 3) * 0.07);
    } else if (c.cam === 'pod') { this.aim.lerp(p, 1 - Math.exp(-dt * 5)); const a = this.podA + t * 0.05, D = this.D, eye = V3(p.x + Math.sin(a) * D, p.y + Math.cos(a) * D, p.z + D * (c.look ?? 0.22)); eye.z = Math.max(eye.z, this.ground(eye.x, eye.y) + 60); rig.fov = c.fov; look(eye, this.aim.clone().add(shake(D * c.fov * DEG * 0.05, 0.9))); }
    else if (c.cam === 'vista') { const w = t / c.dur, eye = this.v0.clone().addScaledVector(this.to, s * 0.9 * w).add(shake(s * 0.004)); const L = V3(this.v0.x + this.to.x * this.far, this.v0.y + this.to.y * this.far, 0); L.z = Math.max(this.ground(L.x, L.y), this.v0.z - this.far * 0.34); const da = p.clone().sub(eye).normalize(), dl = L.sub(eye).normalize(), m = dl.lerp(da, 0.45 * (1 - ease(clamp(w * 1.3, 0, 1)))).normalize(); look(eye, eye.clone().addScaledVector(m, 1000)); rig.fov = 50 - 5 * w; }
    else if (c.cam === 'human') { this.aim.lerp(p, 1 - Math.exp(-dt * 3.4)); const eye = this.eye.clone().add(shake(0.03)), a = this.aim.clone().sub(eye).normalize(), l = V3(this.to.x, this.to.y, 0.05).normalize(), m = a.lerp(l, 0.42).normalize(); look(eye, eye.clone().addScaledVector(m, 500).add(shake(4)), noise3(t * 0.8, 3, 3, 3) * 0.025); rig.fov = 60; }
    else if (c.cam === 'pass') { const eye = V3(this.v0.x, this.v0.y, this.v0.z); eye.z = Math.max(eye.z, this.ground(eye.x, eye.y) + 2); this.aim.lerp(p, 1 - Math.exp(-dt * 12)); look(eye, this.aim); rig.fov = clamp((s * 3.4) / Math.max(eye.distanceTo(p), 1) / DEG, 8, 62); }
    else { const yaw = this.head + 3.14 + 0.75 + r(14) * 0.5 + (t / c.dur) * 0.95 * (r(15) > 0.5 ? 1 : -1), D = this.size * (this.span > this.size ? 5.2 : 1.75) * (1.12 - 0.12 * (t / c.dur)); const eye = V3(p.x + Math.sin(yaw) * D, p.y + Math.cos(yaw) * D, p.z + D * (0.16 + 0.10 * Math.sin(t * 0.5))); eye.z = Math.max(eye.z, this.ground(eye.x, eye.y) + 1.5); look(eye, p); rig.fov = 42; }
    return true;
  }
}
