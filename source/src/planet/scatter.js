// Things on the ground: pebbles, boulders, scrub, grass and trees placed around the observer from a fixed seed, so
// the same spot always looks the same. Two rings: small things close by, large things farther out.
import { BufferAttribute, BufferGeometry, Color, ConeGeometry, CylinderGeometry, Group, IcosahedronGeometry, InstancedMesh, Matrix4, MeshStandardMaterial, Quaternion, Vector3 } from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { noise3, rng, clamp, smoothstep } from '../core/math.js';
import { HANGAR } from './surfaces.js';
import { reliefTexture } from '../alien/flesh.js';

const paint = (g, c, vary = 0.2) => { const p = g.attributes.position, a = new Float32Array(p.count * 3); for (let i = 0; i < p.count; i++) { const k = 1 + vary * noise3(p.getX(i) * 3, p.getY(i) * 3, p.getZ(i) * 3, 5); a.set([c[0] * k, c[1] * k, c[2] * k], i * 3); } g.setAttribute('color', new BufferAttribute(a, 3)); if (g.index) g = g.toNonIndexed(); g.deleteAttribute('uv'); return g; };
const lump = (g, amt, f, seed) => { const p = g.attributes.position, v = new Vector3(); for (let i = 0; i < p.count; i++) { v.fromBufferAttribute(p, i); const n = v.clone().normalize(), k = 1 + amt * noise3(n.x * f, n.y * f, n.z * f, seed) + amt * 0.5 * Math.abs(noise3(n.x * f * 2.3, n.y * f * 2.3, n.z * f * 2.3, seed + 4)); v.multiplyScalar(k); p.setXYZ(i, v.x, v.y, v.z); } g.computeVertexNormals(); return g; };
function rock(seed, d = 3) {      // angular boulder: a sphere cut by random planes
  const g = new IcosahedronGeometry(1, d), p = g.attributes.position, r = rng(seed), v = new Vector3(), pl = Array.from({ length: 11 }, () => { const n = new Vector3(r.gauss(), r.gauss() * 0.8, r.gauss()).normalize(); return [n, r.range(0.52, 0.86)]; }); const sx = r.range(0.8, 1.35), sy = r.range(0.55, 0.9);
  for (let i = 0; i < p.count; i++) { v.fromBufferAttribute(p, i); for (const [n, d] of pl) { const q = v.dot(n); if (q > d) v.addScaledVector(n, (d - q) * 0.9); } const k = 1 + 0.09 * noise3(v.x * 4, v.y * 4, v.z * 4, seed) + 0.035 * noise3(v.x * 13, v.y * 13, v.z * 13, seed); p.setXYZ(i, v.x * k * sx, v.y * k * sy, v.z * k); }
  g.computeVertexNormals(); return paint(g, [1, 1, 1], 0.35);
}
function conifer(seed) {
  const r = rng(seed), parts = [paint(new CylinderGeometry(0.018, 0.035, 0.32, 7).translate(0, 0.16, 0), [0.11, 0.075, 0.05])]; for (let i = 0; i < 7; i++) { const t = i / 6, c = new ConeGeometry(0.235 * (1 - t * 0.86), 0.27 - t * 0.09, 13, 2, true), p = c.attributes.position; for (let k = 0; k < p.count; k++) { const a = Math.atan2(p.getZ(k), p.getX(k)), low = p.getY(k) < 0 ? 1 : 0.3, m = 1 + low * (0.28 * Math.sin(a * 6 + i * 2) + 0.2 * r.gauss() * 0.5); p.setXYZ(k, p.getX(k) * m, p.getY(k) - low * 0.035 * r(), p.getZ(k) * m); } c.computeVertexNormals(); parts.push(paint(c.translate(0, 0.3 + t * 0.6, 0), [0.03 + t * 0.012, 0.062 + t * 0.03, 0.028], 0.5)); }
  return mergeGeometries(parts);
}
function broadleaf(seed) { const r = rng(seed), parts = [paint(new CylinderGeometry(0.02, 0.042, 0.42, 8).translate(0, 0.21, 0), [0.12, 0.09, 0.065])]; for (let i = 0; i < 9; i++) { const a = r() * 6.283, q = 0.2 * Math.sqrt(r()), s = r.range(0.13, 0.22); parts.push(paint(lump(new IcosahedronGeometry(s, 1), 0.42, 4.5, seed + i).translate(Math.cos(a) * q, 0.5 + r() * 0.32, Math.sin(a) * q), [0.055 + r() * 0.03, 0.105 + r() * 0.04, 0.03], 0.7)); } return mergeGeometries(parts); }
function tuft(seed, cols, blades, spread) { const r = rng(seed), P = [], N = [], C = []; for (let i = 0; i < blades; i++) { const a = r() * 6.283, l = r.range(0.45, 1), w = 0.022, lean = r.range(0.1, spread), dx = Math.cos(a), dz = Math.sin(a), px = -dz * w, pz = dx * w, b = [dx * 0.05, 0, dz * 0.05], m = [dx * lean * 0.4, l * 0.6, dz * lean * 0.4], t = [dx * lean, l * 0.95, dz * lean], c = cols[Math.floor(r() * cols.length)]; const tri = (A, B, D, k) => { for (const [q, kk] of [[A, k[0]], [B, k[1]], [D, k[2]]]) { P.push(...q); N.push(dx * 0.35, 0.93, dz * 0.35); C.push(c[0] * kk, c[1] * kk, c[2] * kk); } }; const o = (q, s) => [q[0] + px * s, q[1], q[2] + pz * s]; tri(o(b, 1), o(b, -1), o(m, 0.8), [0.35, 0.35, 0.8]); tri(o(b, -1), o(m, -0.8), o(m, 0.8), [0.35, 0.8, 0.8]); tri(o(m, 0.8), o(m, -0.8), t, [0.8, 0.8, 1.15]); } const g = new BufferGeometry(); g.setAttribute('position', new BufferAttribute(new Float32Array(P), 3)); g.setAttribute('normal', new BufferAttribute(new Float32Array(N), 3)); g.setAttribute('color', new BufferAttribute(new Float32Array(C), 3)); return g; }

const FACES = [[[1, 0, 0], [0, 0, -1], [0, 1, 0]], [[-1, 0, 0], [0, 0, 1], [0, 1, 0]], [[0, 1, 0], [1, 0, 0], [0, 0, -1]], [[0, -1, 0], [1, 0, 0], [0, 0, 1]], [[0, 0, 1], [1, 0, 0], [0, 1, 0]], [[0, 0, -1], [-1, 0, 0], [0, 1, 0]]];
const dirOf = (f, u, v, o) => { const F = FACES[f]; return o.set(F[0][0] + F[1][0] * u + F[2][0] * v, F[0][1] + F[1][1] * u + F[2][1] * v, F[0][2] + F[1][2] * u + F[2][2] * v).normalize(); };
const locate = (d) => { let f = 0, b = -9; FACES.forEach((F, i) => { const q = d.x * F[0][0] + d.y * F[0][1] + d.z * F[0][2]; if (q > b) { b = q; f = i; } }); const F = FACES[f]; return [f, (d.x * F[1][0] + d.y * F[1][1] + d.z * F[1][2]) / b, (d.x * F[2][0] + d.y * F[2][1] + d.z * F[2][2]) / b]; };

export class Scatter {
  constructor(scene, density = 1) {
    this.root = new Group(); this.root.visible = false; scene.add(this.root); this.density = density; const relief = reliefTexture('leathery');
    this.rockMat = new MeshStandardMaterial({ vertexColors: true, roughness: 0.93 }); this.plantMat = new MeshStandardMaterial({ vertexColors: true, roughness: 0.85, side: 2 });
    const tri = (m, s) => { m.onBeforeCompile = (q) => { q.uniforms.uRel = { value: relief }; q.vertexShader = q.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vOP; varying vec3 vON;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvOP = position; vON = normal;'); q.fragmentShader = q.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vOP; varying vec3 vON; uniform sampler2D uRel;').replace('#include <color_fragment>', `#include <color_fragment>\nvec3 tw = abs(normalize(vON)); tw /= tw.x + tw.y + tw.z; vec3 rl = texture2D(uRel, vOP.zy * ${s}).rgb * tw.x + texture2D(uRel, vOP.xz * ${s}).rgb * tw.y + texture2D(uRel, vOP.xy * ${s}).rgb * tw.z; diffuseColor.rgb *= 0.5 + 0.95 * rl.b;`).replace('#include <normal_fragment_maps>', '#include <normal_fragment_maps>\nnormal = normalize(normal + vec3(rl.rg - 0.5, 0.0) * 1.1);'); }; m.customProgramCacheKey = () => 'scatter' + s; }; tri(this.rockMat, '1.3');
    const K = Math.round(1500 * density), M = Math.round(1100 * density), mk = (g, m, n) => { const o = new InstancedMesh(g, m, n); o.count = 0; o.frustumCulled = false; o.receiveShadow = true; o.setColorAt(0, new Color(1, 1, 1)); this.root.add(o); return o; };
    this.kinds = { pebble: mk(rock(3, 1), this.rockMat, K), rockA: mk(rock(11), this.rockMat, M), rockB: mk(rock(29), this.rockMat, M), sage: mk(tuft(5, [[0.16, 0.17, 0.10], [0.22, 0.2, 0.12], [0.12, 0.13, 0.075]], 46, 0.75), this.plantMat, K), grass: mk(tuft(9, [[0.10, 0.16, 0.035], [0.15, 0.19, 0.05], [0.2, 0.19, 0.075]], 34, 0.45), this.plantMat, K), conifer: mk(conifer(4), this.plantMat, M), broad: mk(broadleaf(7), this.plantMat, M) };
    this.at = null; this.body = null; this.anchor = new Vector3(); this._d = new Vector3(); this._q = new Quaternion(); this._m = new Matrix4(); this._s = new Vector3(); this._p = new Vector3(); this._c = new Color(); this._n = new Vector3(); this._up = new Vector3(0, 1, 0); this._q2 = new Quaternion(); this._d2 = new Vector3(); this._d3 = new Vector3();
  }
  /** b: body state; surf: its ground model; camBody: observer in body axes (m); rel/quat: body centre and turn relative to the camera; colour(dir) -> linear ground colour. */
  update(b, surf, camBody, rel, quat, altitude, colour, live, live0 = true) {
    const show = surf && !surf.flat && altitude < 900 && b; this.root.visible = !!show; if (!show) return;
    if (this.body !== b || (this.at && this.at.distanceTo(camBody) > 3000)) this.ready = false;
    if (this.body !== b || !this.at || this.at.distanceTo(camBody) > (altitude < 60 ? 9 : 45)) this._fill(b, surf, camBody, altitude, colour, live);
    if (!this.ready) { this.root.visible = false; if (!live0) return; this.ready = true; this.root.visible = true; }      // wait until the ground underneath has its full detail
    this.root.quaternion.copy(quat); this.root.position.copy(this.anchor).applyQuaternion(quat).add(rel);
  }
  _fill(b, surf, cam, altitude, colour, live) {
    this.body = b; this.at = (this.at || new Vector3()).copy(cam); const R = b.def.radius, d = this._d.copy(cam).normalize(), [f, u0, v0] = locate(d); this.anchor.copy(d).multiplyScalar(R + surf.height(d.x, d.y, d.z, 0.5)); for (const k of Object.values(this.kinds)) k.count = 0;
    const lake = b.def.id === 'earth' ? this._lake || (this._lake = new Vector3(...HANGAR)) : null;      // hardly anything grows on the dry lake bed around the hangar
    const put = (kind, dir, h, size, yaw, tilt, col, sink) => { if (lake) { const m = dir.distanceTo(lake) * R; if (m < 2600 && kind !== 'pebble' && ((Math.abs(Math.sin(size * 971.3 + yaw * 37.7)) > 0.10) || m < 16)) return; if (m < 2600) size *= 0.6; } const m = this.kinds[kind]; if (m.count >= m.instanceMatrix.count) return; this._p.copy(dir).multiplyScalar(R + h - sink).sub(this.anchor); this._q.setFromUnitVectors(this._up, tilt); this._q2.setFromAxisAngle(this._up, yaw); this._q.multiply(this._q2); this._m.compose(this._p, this._q, this._s.setScalar(size)); m.setMatrixAt(m.count, this._m); m.setColorAt(m.count, this._c.setRGB(...col)); m.count++; };
    const rings = altitude < 130 ? [[4.2, 34, 0], [34, 520, 1]] : [[46, 700, 1]], dir = new Vector3(), up2 = new Vector3(), airless = !b.def.atmosphere;
    for (const [cell, rad, big] of rings) {
      const s = cell / R, i0 = Math.floor(u0 / s), j0 = Math.floor(v0 / s), n = Math.ceil(rad / cell);
      for (let i = -n; i <= n; i++) for (let j = -n; j <= n; j++) {
        if (i * i + j * j > n * n) continue; const r = rng((Math.imul(i0 + i, 73856093) ^ Math.imul(j0 + j, 19349663) ^ (big * 7919) ^ (f * 99991)) >>> 0); dirOf(f, (i0 + i + 0.5) * s, (j0 + j + 0.5) * s, dir); const c = colour(dir), green = live ? clamp((c[1] - Math.max(c[0], c[2]) * 0.94) * 40, 0, 1) : 0, bright = (c[0] + c[1] + c[2]) / 3, clump = noise3((i0 + i) * 0.19, (j0 + j) * 0.19, f, 77);
        const items = big ? Math.floor((0.5 + r() * 1.3 + green * 1.6 + clump) * 1.0 + r()) : Math.floor(1 + r() * 2.6 + clump * 2);
        for (let k = 0; k < items; k++) {
          dirOf(f, (i0 + i + r()) * s, (j0 + j + r()) * s, dir); const h = surf.height(dir.x, dir.y, dir.z, 0.75), sea = surf.hasOcean ? surf.seaLevel : -1e9; if (h < sea + 1.5) continue;
          const alpine = smoothstep(2600, 3600, h), tone = r.range(0.75, 1.3), rc = [clamp(bright * 0.62 + c[0] * 0.35, 0.02, 0.6) * tone, clamp(bright * 0.6 + c[1] * 0.3, 0.02, 0.6) * tone, clamp(bright * 0.58 + c[2] * 0.25, 0.02, 0.6) * tone]; up2.copy(dir); const roll = r();
          if (big) {
            if (live && green > 0.12 && roll < green * 0.92 * (1 - alpine)) { const cold = clamp(Math.abs(dir.y) * 1.7 - 0.45 + h / 2600, 0, 1), kind = r() < cold ? 'conifer' : 'broad', sz = r.range(6, kind === 'conifer' ? 19 : 14), t = r.range(0.75, 1.25); put(kind, dir, h, sz, r() * 6.28, up2, [t, t * r.range(0.9, 1.1), t * 0.95], 0.25); }
            else if (roll > (airless ? 0.35 : 0.6)) { const sz = 0.35 * Math.pow(1 / Math.max(r(), 0.03), 0.62); up2.set(dir.x + r.gauss() * 0.16, dir.y + r.gauss() * 0.16, dir.z + r.gauss() * 0.16).normalize(); put(r() < 0.5 ? 'rockA' : 'rockB', dir, h, Math.min(sz, 3.6), r() * 6.28, up2, rc, sz * 0.22); }
          } else if (live && green > 0.2 && roll < 0.8) put('grass', dir, h, r.range(0.25, 0.6), r() * 6.28, up2, [r.range(0.8, 1.2), r.range(0.85, 1.15), 0.9], 0.02);
          else if (live && !airless && bright < 0.5 && roll < 0.2 + clump * 0.4 && h < 4200) put('sage', dir, h, r.range(0.3, 0.95), r() * 6.28, up2, [r.range(0.8, 1.25), r.range(0.85, 1.15), 0.95], 0.03);
          else { const sz = 0.03 * Math.pow(1 / Math.max(r(), 0.02), 0.62); up2.set(dir.x + r.gauss() * 0.3, dir.y + r.gauss() * 0.3, dir.z + r.gauss() * 0.3).normalize(); put('pebble', dir, h, Math.min(sz, 0.34), r() * 6.28, up2, rc, sz * 0.25); }
        }
      }
    }
    for (const k of Object.values(this.kinds)) { k.instanceMatrix.needsUpdate = true; if (k.instanceColor) k.instanceColor.needsUpdate = true; k.visible = k.count > 0; }
  }
  reset() { this.ready = false; this.at = null; this.body = null; }
  dispose() { for (const k of Object.values(this.kinds)) { k.geometry.dispose(); k.dispose(); } this.rockMat.dispose(); this.plantMat.dispose(); this.root.removeFromParent(); }
}
