// What the craft feels at a point: gravity, air, wind, ground, water, the moving frame of the nearest body.
import { Vector3, Quaternion } from 'three';
import { DEG, DAY, fbm3, clamp } from '../core/math.js';
import { airAt } from './air.js';

const _q = new Quaternion(), _air = {};

export class Environment {
  /**
   * world: World. surfaceFor(def) -> surface object with height(x,y,z,cell) (see planet/surfaces.js) or null.
   */
  constructor(world, surfaceFor = () => null) { this.world = world; this.surfaceFor = surfaceFor; this.windScale = 1; }

  /** Sample conditions at local position p. Reuses `out` if given. */
  sample(p, out = {}) {
    const sys = this.world.system;
    out.body = null; out.altitude = Infinity; out.density = 0; out.underwater = false;
    out.gravity = out.gravity || new Vector3(); out.up = out.up || new Vector3(0, 1, 0); out.wind = out.wind || new Vector3(); out.frameVel = out.frameVel || new Vector3();
    out.omega = out.omega || new Vector3(); out.bodyDir = out.bodyDir || new Vector3();
    if (!sys) { out.gravity.set(0, 0, 0); out.wind.set(0, 0, 0); out.frameVel.set(0, 0, 0); out.nearestDistance = this.world.nearestStar(p).distance; out.flux = 0; return out; }
    const near = sys.nearest(p), b = near.body, def = b.def;
    // Gravity relative to the nearest body: its own pull plus the tidal difference of everything else.
    // (The craft's position is carried along with that body, so the pull common to both must not be counted twice.)
    sys.gravity(p, out.gravity);
    const gc = out._gc || (out._gc = new Vector3()); gc.set(0, 0, 0);
    for (const o of sys.bodies) { if (o === b) continue; const dx = o.pos.x - b.pos.x, dy = o.pos.y - b.pos.y, dz = o.pos.z - b.pos.z, r2 = dx * dx + dy * dy + dz * dz, k = o.mu / (r2 * Math.sqrt(r2)); gc.x += dx * k; gc.y += dy * k; gc.z += dz * k; }
    out.gravity.sub(gc);
    out.body = b; out.radial = p.distanceTo(b.pos); out.up.copy(p).sub(b.pos).multiplyScalar(1 / out.radial);
    out.flux = sys.flux(p);
    // ground and sea
    const surf = this.surfaceFor(def);
    out.bodyDir.copy(out.up).applyQuaternion(_q.copy(b.quat).invert());
    const closeEnough = near.altitude < def.radius * 0.5;
    out.ground = surf && closeEnough ? surf.height(out.bodyDir.x, out.bodyDir.y, out.bodyDir.z, 0.75) : 0;
    if (surf && closeEnough && surf.places) for (const p of surf.places) if (p.site.solids) { const l = p.local(out.bodyDir.x, out.bodyDir.y, out.bodyDir.z); if (l) for (const s of p.solidList()) { const q = Math.max(Math.abs(l[0] - s.e), Math.abs(l[1] - s.n)) / s.half; if (q < 1) out.ground = Math.max(out.ground, s.base + s.h * (1 - q)); } }      // pyramids are solid
    out.altitudeRef = out.radial - def.radius;                          // above the reference sphere ("sea level")
    out.seaLevel = surf && surf.hasOcean ? surf.seaLevel : null; if (surf && surf.waterAt && closeEnough && surf.places.length) { const w = surf.waterAt(out.bodyDir.x, out.bodyDir.y, out.bodyDir.z); out.seaLevel = w > -1e8 ? w : null; }
    out.surface = out.seaLevel != null ? Math.max(out.ground, out.seaLevel) : out.ground;
    out.altitude = out.altitudeRef - out.ground;                        // above solid ground / sea floor
    out.clearance = out.altitudeRef - out.surface;                      // above whatever is on top (water or ground)
    out.underwater = out.seaLevel != null && out.altitudeRef < out.seaLevel && out.ground < out.seaLevel;
    out.overWater = out.seaLevel != null && out.ground < out.seaLevel;
    // air
    const atm = def.atmosphere, h = out.altitudeRef;
    if (atm && h < atm.top) { airAt(def, h, _air); out.density = _air.rho; out.soundSpeed = _air.a; out.pressureBar = _air.p / 1e5; out.temperature = _air.T; }
    else { out.density = 0; out.soundSpeed = 0; out.pressureBar = 0; out.temperature = 0; }
    if (out.underwater) out.density = 1000;
    // moving frame: the ground and air turn with the body; fades out with height so orbits stay inertial
    const rot = def.rot, k = 1 - clamp((near.altitude - def.radius * 0.02) / (def.radius * 0.3), 0, 1);
    if (rot) out.omega.set(0, 1, 0).applyQuaternion(b.quat).multiplyScalar((rot.Wrate * DEG) / DAY);
    else out.omega.set(0, 0, 0);
    out.frameVel.copy(p).sub(b.pos); out.frameVel.crossVectors(out.omega, out.frameVel).multiplyScalar(k);
    out.frameBlend = k;
    // wind: slow, large-scale pattern, stronger with height up to the jet stream, tangent to the ground
    if (out.density > 1e-6 && !out.underwater) {
      const d = out.bodyDir, s = 7, hk = clamp(h / 11000, 0, 1.6), agl = Math.max(out.clearance, 0), shear = agl < 300 ? 0.45 + 0.55 * Math.pow(agl / 300, 0.143 * 2) : 1, speed = (4 + 26 * hk * Math.exp(1 - hk)) * shear * this.windScale * Math.min(1, out.density / (atm.density0 * 0.02));
      const a = fbm3(d.x * s, d.y * s, d.z * s, 3, 71) * 6.283 * 2, wx = Math.cos(a), wz = Math.sin(a);
      const east = out._e || (out._e = new Vector3()), north = out._n || (out._n = new Vector3());
      east.set(0, 1, 0).applyQuaternion(b.quat).cross(out.up).normalize(); north.crossVectors(out.up, east);
      out.wind.copy(east).multiplyScalar(wx * speed).addScaledVector(north, wz * speed * 0.6);
    } else out.wind.set(0, 0, 0);
    out.nearestDistance = Math.max(near.altitude - out.ground, 1);
    return out;
  }
}
