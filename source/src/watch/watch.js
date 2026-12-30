// Just Watch: plays every reported sighting live, first the way someone standing there would have seen it, then through the
// kind of camera that filmed it. The viewer only watches. This file flies the craft and holds the camera; the game draws it.
import { AdditiveBlending, CanvasTexture, Matrix4, Mesh, PlaneGeometry, Quaternion, ShaderMaterial, Sprite, SpriteMaterial, Vector3 } from 'three';
import { clamp, lerp, smoothstep, noise3, DEG } from '../core/math.js';
import { latLonToDir } from '../universe/orbits.js';

const ROUND = new Set(['orb', 'glow-orb', 'balloon', 'jellyfish', 'star', 'glare', 'cube', 'diamond', 'spiral']), UNLIT = new Set(['glow-orb', 'glare', 'spiral', 'birds', 'balloon', 'jellyfish']);
const V3 = (x, y, z) => new Vector3(x, y, z), ease = (u) => u * u * (3 - 2 * u);
export const PACES = { quick: [5, 5.5], normal: [8.5, 9.5], slow: [14, 16] };
export const WATCH_VIEWS = { auto: 'Witness, then camera', eye: 'Witness only', film: 'Camera only', close: 'Close look' };

// the glowing spiral a tumbling, venting rocket stage paints across a dark sky
function spiralGlow() {
  const m = new ShaderMaterial({ transparent: true, depthWrite: false, blending: AdditiveBlending, uniforms: { uT: { value: 0 }, uA: { value: 1 } }, vertexShader: '#include <common>\n#include <logdepthbuf_pars_vertex>\nvarying vec2 vP; void main(){ vP = position.xy * 2.0; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);\n#include <logdepthbuf_vertex>\n}',
    fragmentShader: '#include <common>\n#include <logdepthbuf_pars_fragment>\nuniform float uT, uA; varying vec2 vP; void main(){\n#include <logdepthbuf_fragment>\n float r = length(vP), a = atan(vP.y, vP.x), grow = 0.25 + 0.75 * smoothstep(0.0, 6.0, uT); float q = a / 6.2832 - uT * 0.45 + 4.6 * pow(max(r, 0.0) / grow, 0.72); float arm = pow(0.5 + 0.5 * cos(6.2832 * q), 3.0), f = smoothstep(1.0, 0.25, r / grow) * smoothstep(0.0, 0.03, r); vec3 c = mix(vec3(0.75, 0.95, 1.0), vec3(0.10, 0.38, 0.95), smoothstep(0.0, 0.7, r / grow)); float beam = exp(-abs(vP.x + vP.y * 0.25) * 60.0) * smoothstep(-1.0, 0.0, vP.y) * step(vP.y, 0.0); gl_FragColor = vec4((c * (arm * f * 0.55 + f * f * 0.10) + vec3(0.9, 0.97, 1.0) * exp(-r * 42.0) * 3.0 + vec3(0.25, 0.75, 0.9) * beam * 0.35) * uA, 1.0); }' });
  const g = new Mesh(new PlaneGeometry(1, 1), m); g.frustumCulled = false; g.renderOrder = 40; g.visible = false; return g;
}
function lampSprites() {
  const cv = document.createElement('canvas'); cv.width = cv.height = 64; const x = cv.getContext('2d'), gr = x.createRadialGradient(32, 32, 0, 32, 32, 32); gr.addColorStop(0, '#fff'); gr.addColorStop(0.16, 'rgba(255,255,255,.75)'); gr.addColorStop(0.45, 'rgba(255,255,255,.14)'); gr.addColorStop(1, 'rgba(255,255,255,0)'); x.fillStyle = gr; x.fillRect(0, 0, 64, 64);
  const map = new CanvasTexture(cv); return Array.from({ length: 12 }, () => { const s = new Sprite(new SpriteMaterial({ map, blending: AdditiveBlending, depthWrite: false, transparent: true })); s.visible = false; s.renderOrder = 45; return s; });
}

export class Watch {
  /** c: { world, env, director, rig, scene(), fm(), hull(), members(), formation(), setCraft(id), atBody(...), loadNear(dir), setCam(i) } */
  constructor(c) { this.c = c; this.m = new Matrix4(); this.q = new Quaternion(); this.a = V3(); this.b = V3(); this.aim = V3(); this.glow = null; this.lamps = null; this.t = 0; this.black = true; }
  // ---- a flat frame on the ground: metres east, north and up from the sighting's position
  _frame(lat, lon) { const c = this.c; this.body = c.world.system.get('earth'); this.R = this.body.def.radius; const U = latLonToDir(lat, lon), P = V3(0, 1, 0), E = P.clone().cross(U).normalize(), N = U.clone().cross(E); Object.assign(this, { U, E, N }); this.surf = c.director.surfaceFor(this.body.def); this.g0 = 0; this.g0 = this.ground(0, 0); }
  _dir(e, n, o) { return o.copy(this.U).addScaledVector(this.E, e / this.R).addScaledVector(this.N, n / this.R).normalize(); }
  ground(e, n) { const d = this._dir(e, n, this.a); let h = this.surf.height(d.x, d.y, d.z, 1); const w = this.surf.waterAt ? this.surf.waterAt(d.x, d.y, d.z) : this.surf.hasOcean ? this.surf.seaLevel : -1e9; if (h < w) h = w; return h - this.g0; }
  overWater(e, n) { const d = this._dir(e, n, this.a), w = this.surf.waterAt ? this.surf.waterAt(d.x, d.y, d.z) : -1e9; return this.surf.height(d.x, d.y, d.z, 1) < w; }
  _place(p, o) { this._dir(p.x, p.y, o); return o.multiplyScalar(this.R + this.g0 + p.z); }
  _world(p, o) { return this._place(p, o).applyQuaternion(this.body.quat).add(this.body.pos); }
  _vec(v, o) { return o.set(0, 0, 0).addScaledVector(this.E, v.x).addScaledVector(this.N, v.y).addScaledVector(this.U, v.z).applyQuaternion(this.body.quat); }

  /** Set the scene: craft, place, time of day. s: one entry of the watch plan. */
  async open(s) {
    const c = this.c; this.s = s; this.rnd = (k) => clamp(noise3(s.seed * 1.37 + k * 7.1, k * 3.3, s.seed * 0.61, 9) * 0.9 + 0.5, 0, 1); await c.loadNear(latLonToDir(s.lat, s.lon)); c.setCam(0); c.setCraft(s.craft); c.director.cloudMore = s.space ? 0 : s.clouds ? 0.12 : s.night ? -0.2 : -0.08;
    c.atBody('earth', s.lat, s.lon, s.alt, 0.4, s.hour, true); this._frame(s.lat, s.lon); const hull = c.hull(), n = c.members().length; this.size = Math.max(hull.radius * 2, 0.16); this.span = this.size * (n ? (s.craft === 'birds' ? Math.min(1.6 + n * 0.4, 4) : Math.min(3 + n * 0.9, 9)) : 1); this.round = !!s.round || ROUND.has(s.craft); this.fast = !this.round && s.move !== 'hover'; this.flat = !!s.flat || s.craft === 'disc' || s.craft === 'triangle'; this.group = n > 0; this.foot = hull.box.isEmpty() ? this.size * 0.7 : -hull.box.min.y + 0.12 + 0.02 * this.size;
    if (s.color) hull.object.traverse((o) => { const u = o.userData; if (u.glow) { u.glow.shell.material.uniforms.uC.value.set(s.color); u.glow.light.color.set(s.color); } if (u.halo) o.material.color.set(s.color); });
    if (!this.glow) { this.glow = spiralGlow(); c.scene().add(this.glow); this.lamps = lampSprites(); for (const l of this.lamps) c.scene().add(l); } c.fm().landed = false;
  }
  /** cut: { cam: 'eye' | 'record' | 'air' | 'space' | 'pod' | 'close', sensor, dur }, t0: seconds already played, total: length of the whole scene */
  begin(cut, t0, total) {
    const s = this.s, r = this.rnd, w = this.span; this.cut = cut; this.t = 0; this.t0 = t0; this.total = total; this.first = true; this.spin = r(20) * 6; this.head = r(1) * 6.283; let D = clamp(w * (this.group ? 5.5 : this.fast ? 12 : 8), w < 0.35 ? 2.6 : 9, 2600), el = (this.size < 0.35 ? 2 : 9 + r(2) * 9) * DEG; if (s.low) D = clamp(w * 6.5, 7, 420); this.D = D; this.eye = V3(0, 0, 0); this.lift = 0; const air = s.air || s.space;
    if (s.space) { this.eye.z = s.alt; this.H = s.alt - D * 0.16; } else if (s.air) { this.eye.z = s.alt; this.H = s.alt + D * (s.below ? -0.85 : 0.02); }
    else { this.eye.z = this.ground(0, 0) + (this.overWater(0, 0) ? 8 : 1.7); if (s.low) { let best = 1e9, h0 = this.head; for (let j = 0; j < 12; j++) { const h = h0 + (j / 12) * 6.283, sx = Math.sin(h), sn = Math.cos(h), ge = this.ground(sx * D, sn * D); let top = 0; for (let i = 1; i < 8; i++) { const u = i / 8, g = this.ground(sx * D * u, sn * D * u); top = Math.max(top, g + 0.6 - lerp(this.eye.z, ge + this.foot, u)); } const cost = top * 3 + Math.abs(ge - this.eye.z) * 0.5 + (this.overWater(sx * D, sn * D) ? D : 0); if (cost < best) { best = cost; this.head = h; } } }      // it came down where the witness could see it
      const fx = Math.sin(this.head), fn = Math.cos(this.head); let top = -1e9; for (let i = 1; i <= 14; i++) { const q = (D * i) / 11; top = Math.max(top, (this.ground(fx * q, fn * q) + 2 - this.eye.z) / q); } this.H = s.low ? this.ground(fx * D, fn * D) + this.foot : this.eye.z + D * Math.max(Math.tan(el), top + 0.05); }
    if (cut.cam === 'pod') { this.D = clamp(w / (0.26 * cut.fov * DEG), 60, 60e3); this.H = Math.max(s.podAlt || 0, 900 + r(4) * 2200) + Math.max(0, this.ground(0, 0)); this.podA = r(5) * 6.283; }
    else if (!air && s.move !== 'dive') { let l = 0; for (let i = 0; i <= 10; i++) { const p = this.path((cut.dur * i) / 10, this.b).clone(); for (let k = 1; k < 10; k++) { const u = k / 10, g = this.ground(lerp(this.eye.x, p.x, u), lerp(this.eye.y, p.y, u)) + Math.min(2, Math.hypot(p.x, p.y) * u * 0.05); l = Math.max(l, this.eye.z + (g - this.eye.z) / u - p.z + w * 0.5); } } this.lift = Math.max(l, 0); }      // never lose it behind a hill
    this.c.rig.mode = 'watch'; this.c.setCam({ eye: 0, handheld: 6, film: 5, nvg: 4, swir: 3, ir: cut.pol === 'black' ? 2 : 1 }[cut.sensor] ?? 0); this.move(0); this.camera(0);
  }
  /** where the craft is, t seconds into the cut, in scene metres */
  path(t, o) {
    const c = this.cut, s = this.s, w = this.span, r = this.rnd, T = this.t0 + t, U = clamp(T / this.total, 0, 1), fx = Math.sin(this.head), fn = Math.cos(this.head), rx = fn, rn = -fx, wob = (f, q) => noise3(T * f, q, s.seed, 4);
    if (c.cam === 'pod') { const v = w * (s.move === 'hover' ? 0.12 : s.move === 'drift' ? 0.5 : s.move === 'streak' ? 2.2 : 1.3), k = s.move === 'dart' ? 0.5 : 0.06; o.set(fx * v * t + rx * w * k * 6 * wob(1.0, 1), fn * v * t + rn * w * k * 6 * wob(1.0, 1), this.H + w * k * 5 * wob(0.9, 2)); if (s.move === 'dive') o.z -= w * 1.2 * t; if (s.move === 'rise' || s.move === 'launch') o.z += w * 0.8 * t; return o; }
    const D = this.D, side = r(6) > 0.5 ? 1 : -1; let x = 0, y = D, z = this.H;
    switch (s.move) {
      case 'hover': x = (s.low ? 0.006 : 0.03) * D * wob(0.5, 1); z += (s.low ? 0.012 * (1 + wob(0.6, 2)) : 0.02 * wob(0.6, 2)) * D; if (s.leave && U > 0.86) { const q = Math.pow((U - 0.86) / 0.14, 2); x += side * q * D * 2.6; z += q * D * 1.2; } break;
      case 'dart': { const n = Math.max(4, Math.round(this.total / 2.1)), i = Math.min(Math.floor(U * n), n - 1), f = clamp((U * n - i) * 3.4, 0, 1), P = (j) => [noise3(j * 3.7, s.seed, 1, 3) * D * 0.8, this.H + (noise3(j * 2.9, s.seed, 5, 3) * 0.24 + 0.06) * D, D * (1.05 + 0.3 * noise3(j * 2.1, s.seed, 9, 3))], a = P(i), b = P(i + 1), e = ease(f); x = lerp(a[0], b[0], e) + 0.012 * D * wob(1.6, 1); z = lerp(a[1], b[1], e) + 0.012 * D * wob(1.6, 2); y = lerp(a[2], b[2], e); break; }
      case 'dive': x = side * D * lerp(-0.4, 0.12, U); z = lerp(this.H + D * 0.12, this.ground(rx * x + fx * y, rn * x + fn * y) - w * 0.6, Math.pow(U, 2.2)); break;
      case 'rise': { const q = s.low ? Math.max(0, (U - 0.45) / 0.55) : U; x = side * D * 0.14 * q + (s.low ? 0 : 0.02 * D * wob(0.5, 1)); z += D * 0.75 * q * q; break; }
      case 'launch': y = D * 1.6; x = side * D * lerp(-0.2, 0.25, U); z += D * lerp(-0.1, 0.65, U); break;
      case 'drift': x = side * D * lerp(-0.30, 0.30, U) + 0.02 * D * wob(0.4, 1); z += 0.04 * D * Math.sin(T * 0.6 + r(7) * 6); break;
      case 'streak': { const q = T * 0.78 - 1.5; x = side * D * 1.55 * Math.sin(q); y = D * (1.25 + 0.3 * Math.cos(q)); z += D * 0.08 * Math.sin(q * 1.7); break; }
      default: x = side * D * lerp(-1.35, 1.35, U); y = D * (1.35 - 0.32 * Math.sin(U * 3.1416)); z += D * 0.05 * Math.sin(U * 3.1 + r(8));
    }
    o.set(rx * x + fx * y, rn * x + fn * y, z + this.lift); if (s.move !== 'dive' && !s.air && !s.space) o.z = Math.max(o.z, this.ground(o.x, o.y) + (s.low ? this.foot : w * 0.7)); return o;
  }
  move(dt) {
    const c = this.c, s = this.s, fm = c.fm(), t = (this.t += dt), p = (this.p = this.path(t, this.b).clone()), v = this.path(t + 0.05, this.b).clone().sub(p).multiplyScalar(20), sp = v.length(), rocket = fm.spec.flightClass === 'rocket';
    this._place(p, this.a); fm.attached = this.body; (fm.rel || (fm.rel = V3())).copy(this.a).applyQuaternion(this.body.quat); fm.pos.copy(this.body.pos).add(fm.rel); fm._sys = c.world.system; this._vec(v, fm.vs); if (fm.vs.length() > 240) fm.vs.setLength(240); const e = c.env.sample(fm.pos, this._e || (this._e = {})); fm.vel.copy(fm.vs).add(e.frameVel);
    // things with a front point along their path and bank into it; round things turn slowly
    const h = this.head, up = this._vec(V3(0, 0, 1), V3()), T = fm.telemetry; let f; if (rocket) f = this._vec(V3(Math.sin(h + 1.5) * 0.3, Math.cos(h + 1.5) * 0.3, 1).normalize(), V3()); else if (!this.round && !s.face && sp > this.size * 0.12) { const d = v.clone().normalize(); { let q = Math.hypot(d.x, d.y); if (q < 0.25) { d.x = Math.sin(h + 1.2); d.y = Math.cos(h + 1.2); q = 1; if (!this.flat) d.z *= 2; } const k = (this.flat ? 0.12 : 0.62) * q; d.z = clamp(d.z, -k, k); } f = this._vec(d.normalize(), V3()); } else if (s.face) { const d = this.eye.clone().sub(p), a = Math.atan2(d.x, d.y) + (s.face - 1) * Math.PI / 2 + 0.25 * Math.sin(t * 0.3); f = this._vec(V3(Math.sin(a), Math.cos(a), 0), V3()); } else { const a = h + this.spin + t * (this.round ? 0.3 : 0.07); f = this._vec(V3(Math.sin(a), Math.cos(a), 0), V3()); }
    const want = new Quaternion().setFromRotationMatrix(this.m.lookAt(V3(0, 0, 0), f, rocket ? this._vec(V3(1, 0, 0), V3()) : up)); if (!this.round && !rocket) { const v2 = this.path(t + 0.35, this.b).clone().sub(this.path(t + 0.30, this.b)).multiplyScalar(20), turn = Math.atan2(v2.x * v.y - v2.y * v.x, v2.x * v.x + v2.y * v.y) || 0; want.multiply(new Quaternion().setFromAxisAngle(V3(0, 0, 1), clamp(-turn * 2.2, this.flat ? -0.3 : -0.9, this.flat ? 0.3 : 0.9))); } if (this.s.craft === 'glare') want.multiply(new Quaternion().setFromAxisAngle(V3(0, 0, 1), t * 0.4));
    if (dt === 0) fm.quat.copy(want); else fm.quat.slerp(want, 1 - Math.exp(-dt * 5)); Object.assign(T, { clearance: e.clearance, altitude: e.altitude, altitudeMSL: e.altitudeRef, airspeed: Math.min(sp, 240), speed: sp, g: 1, mach: 0, verticalSpeed: clamp(v.z, -200, 200), landed: false, failed: null, stall: false, dynamicPressure: 0, heading: 0, body: this.body.name }); fm.failed = null; fm.fuel = 1;
    const fo = c.formation(); if (fo) fo.members.forEach((m, i) => { m.pos.copy(fo.offsets[i]).applyQuaternion(fm.quat).add(fm.pos); m.quat.copy(fm.quat); m.phase += dt; });
  }
  camera(dt) {
    const c = this.cut, s = this.s, rig = this.c.rig, t = this.t, w = this.span, up = this._vec(V3(0, 0, 1), V3()), p = this.p, sd = s.seed; const n3 = (a, b) => noise3(t * a, b, sd, 2), shake = (a, f = 1) => V3(n3(1.7 * f, 1) + 0.4 * n3(6 * f, 2), n3(1.9 * f, 5) + 0.4 * n3(7 * f, 6), n3(1.5 * f, 9) + 0.4 * n3(6.5 * f, 3)).multiplyScalar(a);
    const look = (eye, at, roll = 0) => { this._world(eye, rig.pos); rig.quat.setFromRotationMatrix(this.m.lookAt(V3(0, 0, 0), this._world(at, V3()).sub(rig.pos), up)); if (roll) rig.quat.multiply(this.q.setFromAxisAngle(V3(0, 0, 1), roll)); };
    if (this.first || dt === 0) { this.aim.copy(p); this.first = false; }
    if (c.cam === 'eye' || c.cam === 'air' || c.cam === 'space') {      // someone looking at nothing much, who notices it, then cannot look away
      this.aim.lerp(p, 1 - Math.exp(-dt * 2.8)); const eye = this.eye.clone().add(V3(0.05 * n3(0.35, 1), 0.05 * n3(0.3, 2), 0.02 * Math.sin(t * 1.5))), d = this.aim.clone().sub(eye), D = Math.hypot(d.x, d.y), el = Math.atan2(d.z, D), keep = c.cam === 'eye' ? 0.52 : c.cam === 'space' ? 1.25 : 0.92, see = ease(clamp((t - 0.7) / 1.5, 0, 1)), az = Math.atan2(d.x, d.y), a0 = az + (this.rnd(12) > 0.5 ? 1 : -1) * (c.cam === 'eye' ? 0.62 : 0.3), azim = lerp(a0, az, see), elev = lerp(c.cam === 'eye' ? 0.05 : el * 0.8, el * Math.max(keep, 1 - 0.27 / Math.max(Math.abs(el), 0.01)), see);
      const at = V3(eye.x + Math.sin(azim) * D, eye.y + Math.cos(azim) * D, eye.z + D * Math.tan(elev)).add(V3(n3(0.5, 3), n3(0.45, 4), n3(0.55, 5)).multiplyScalar(D * 0.022)); look(eye, at, n3(0.4, 7) * 0.02); rig.fov = c.cam === 'eye' ? 58 - 20 * smoothstep(2.5, c.dur * 0.85, t) : 46;
    } else if (c.cam === 'record') {      // someone filming: finds it, zooms in, overshoots, holds on
      this.aim.lerp(p, 1 - Math.exp(-dt * (s.move === 'streak' ? 11 : s.move === 'dart' ? 7 : 4.5))); const eye = this.eye.clone().add(shake(0.02)), D = eye.distanceTo(p), want = clamp(w / D / (this.group ? 0.8 : 0.4) / DEG, 1.2, 34), z = 1 + 1.9 * Math.exp(-t * 1.9), tight = 1 - 0.22 * smoothstep(4.5, 6, t); rig.fov = Math.min(want * z * tight, 46); const drop = D * 0.28 * Math.exp(-t * 3.2); look(eye, this.aim.clone().add(V3(0, 0, -drop)).add(shake(D * rig.fov * DEG * 0.14, 1.15)), n3(1.1, 4) * 0.06);
    } else if (c.cam === 'pod') { this.aim.lerp(p, 1 - Math.exp(-dt * 5)); const a = this.podA + t * 0.035, D = this.D, eye = V3(p.x + Math.sin(a) * D, p.y + Math.cos(a) * D, p.z + D * 0.22); eye.z = Math.max(eye.z, this.ground(eye.x, eye.y) + 60); rig.fov = c.fov * (t > c.dur * 0.55 ? 0.72 : 1); look(eye, this.aim.clone().add(shake(D * c.fov * DEG * 0.045, 0.8))); }
    else { const a = this.head + 3.14 + 0.7 + t * 0.16, D = w > this.size ? Math.max(this.size * 5.6, w * 1.25) : this.size * 2.0, eye = V3(p.x + Math.sin(a) * D, p.y + Math.cos(a) * D, p.z + D * (0.06 + 0.12 * Math.sin(0.3 + t * 0.25))); if (!s.air && !s.space) eye.z = Math.max(eye.z, this.ground(eye.x, eye.y) + 1.5); look(eye, p); rig.fov = 42; }
    this._extras();
  }
  /** the sky spiral, and running lights on things seen after dark */
  _extras() {
    const s = this.s, fm = this.c.fm(), rig = this.c.rig, g = this.glow; g.visible = s.craft === 'spiral'; if (g.visible) { g.position.copy(fm.pos).sub(rig.pos); g.quaternion.copy(rig.quat); g.scale.setScalar(this.span * 11); g.material.uniforms.uT.value = this.t0 + this.t + 1.2; g.material.uniforms.uA.value = 0.18 + 0.82 * clamp(0.2 - (this.c.director.state.upDotSun ?? 0) * 4, 0, 1); }
    for (const l of this.lamps) l.visible = false; if (!s.night || s.own || UNLIT.has(s.craft)) return; const fo = this.c.formation(), at = [], r = this.size * 0.42; if (fo) { at.push([fm.pos, fm.quat, 0, 0]); for (const m of fo.members) at.push([m.pos, m.quat, 0, 0]); } else for (const [x, z] of [[-1, 0.5], [1, 0.5], [0, -0.9]]) at.push([fm.pos, fm.quat, x * r, z * r]);
    const warm = this.rnd(30) > 0.45, w = this.size * (fo ? 1.3 : this.cut.sensor === 'nvg' ? 0.2 : 0.4); at.slice(0, this.lamps.length).forEach(([p, q, x, z], i) => { const l = this.lamps[i]; l.visible = true; l.position.set(x, -this.size * 0.06, z).applyQuaternion(q).add(p).sub(rig.pos); l.scale.setScalar(w * (0.92 + 0.08 * Math.sin(this.t * 9 + i * 2))); l.material.color.setRGB(...(warm ? [3.2, 2.2, 1.1] : [2.6, 2.9, 3.4])); });
  }
  /** cuts for a view choice, with their lengths */
  cuts(s, view, pace) {
    const [a, b] = PACES[pace] || PACES.normal, wide = { cam: s.space ? 'space' : s.air ? 'air' : 'eye', sensor: 'eye' }, rec = { cam: s.sensor === 'ir' || s.sensor === 'swir' ? (s.space ? 'space' : 'pod') : s.space ? 'space' : 'record', sensor: s.sensor, pol: s.pol, fov: s.fov || 2.2 };
    return view === 'eye' ? [{ ...wide, dur: a + b }] : view === 'film' ? [{ ...rec, dur: a + b }] : view === 'close' ? [{ cam: 'close', sensor: 'eye', dur: a + b }] : [{ ...wide, dur: a }, { ...rec, dur: b }];
  }
  stop() { if (this.glow) this.glow.visible = false; if (this.lamps) for (const l of this.lamps) l.visible = false; }
}
