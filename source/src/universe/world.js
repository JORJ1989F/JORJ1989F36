// World state: where the observer is in the universe, which star system is loaded,
// where every body is right now. Precision is kept by nesting three frames:
//   universe frame  -> galaxy centres (metres, doubles)
//   galaxy frame    -> "anchor" = origin of the local frame (the loaded star, or a free point)
//   local frame     -> craft, planets, moons (metres from the anchor)
// All frames share the same fixed axes, so only translations change between them.
import { Vector3, Quaternion } from 'three';
import { AU, PC, LY, MLY, G, hash32 } from '../core/math.js';
import { orbitPosition, bodyOrientation, equatorPlaneQuat, secondsSinceJ2000 } from './orbits.js';
import { generateSystem, starFromCatalog } from './procgen.js';
import { SOLAR_SYSTEM } from './solarsystem.js';

/** Real star catalogue (positions in parsecs from the Sun, kit axes). */
export class StarCatalog {
  constructor(float32, meta) {
    this.data = float32; this.stride = meta.stride; this.count = meta.count;
    this.names = meta.names; this.constellations = meta.constellations;
    this.nameIndex = new Map(Object.entries(meta.names).map(([i, n]) => [n.toLowerCase(), +i]));
  }
  position(i, out = new Vector3()) { const o = i * this.stride; return out.set(this.data[o], this.data[o + 1], this.data[o + 2]); }
  absMag(i) { return this.data[i * this.stride + 3]; }
  colourIndex(i) { return this.data[i * this.stride + 4]; }
  find(name) { return this.nameIndex.get(name.toLowerCase()); }
  /** Nearest catalogued star to a point given in parsecs from the Sun. */
  nearest(p, skip = -1) {
    const d = this.data, s = this.stride; let best = -1, bd = Infinity;
    for (let i = 0, o = 0; i < this.count; i++, o += s) {
      if (i === skip) continue;
      const dx = d[o] - p.x, dy = d[o + 1] - p.y, dz = d[o + 2] - p.z, q = dx * dx + dy * dy + dz * dz;
      if (q < bd) { bd = q; best = i; }
    }
    return { index: best, distancePc: Math.sqrt(bd) };
  }
  /** Apparent magnitude of star i seen from a point (parsecs from the Sun). */
  apparentMag(i, p) { const q = this.position(i).distanceTo(p); return this.absMag(i) + 5 * Math.log10(Math.max(q, 1e-9) / 10); }
}

class BodyState {
  constructor(def, parent) {
    this.def = def; this.parent = parent; this.id = def.id; this.name = def.name;
    this.pos = new Vector3(); this.vel = new Vector3(); this.quat = new Quaternion(); this.mu = G * def.mass;
    this.plane = null; this.children = [];
    this._p0 = new Vector3(); this._p1 = new Vector3();
  }
}

export class SystemState {
  constructor(def, star) {
    this.def = def; this.starRecord = star; this.origin = new Vector3();      // star position in the local frame
    this.star = new BodyState(def.star, null);
    this.bodies = [this.star]; this.byId = new Map([[def.star.id, this.star]]);
    for (const b of def.bodies) {
      const parent = this.byId.get(b.parent) || this.star;
      const s = new BodyState(b, parent); parent.children.push(s);
      if (parent !== this.star && b.plane !== 'ecliptic' && parent.def.rot) s.plane = equatorPlaneQuat(parent.def.rot);
      this.bodies.push(s); this.byId.set(b.id, s);
    }
  }
  update(t) {
    for (const b of this.bodies) {
      if (!b.parent) { b.pos.copy(this.origin); b.vel.set(0, 0, 0); }
      else {
        orbitPosition(b.def.orbit, t, b._p0, b.plane); orbitPosition(b.def.orbit, t + 1, b._p1, b.plane);
        b.vel.copy(b._p1).sub(b._p0).add(b.parent.vel);
        b.pos.copy(b._p0).add(b.parent.pos);
      }
      if (b.def.rot) bodyOrientation(b.def.rot, t, b.quat);
    }
  }
  get(id) { return this.byId.get(id); }
  /** Body whose surface is closest to point p (local frame). */
  nearest(p) {
    let best = null, alt = Infinity;
    for (const b of this.bodies) { const a = b.pos.distanceTo(p) - b.def.radius; if (a < alt) { alt = a; best = b; } }
    return { body: best, altitude: alt };
  }
  /** Body that dominates gravity at p (largest pull). */
  dominant(p) {
    let best = this.star, ba = 0;
    for (const b of this.bodies) { const a = b.mu / Math.max(b.pos.distanceToSquared(p), 1); if (a > ba) { ba = a; best = b; } }
    return best;
  }
  gravity(p, out = new Vector3()) {
    out.set(0, 0, 0);
    for (const b of this.bodies) {
      const dx = b.pos.x - p.x, dy = b.pos.y - p.y, dz = b.pos.z - p.z, r2 = dx * dx + dy * dy + dz * dz;
      if (r2 < b.def.radius * b.def.radius * 0.25) continue;
      const k = b.mu / (r2 * Math.sqrt(r2)); out.x += dx * k; out.y += dy * k; out.z += dz * k;
    }
    return out;
  }
  /** Sunlight relative to Earth's (1 = 1361 W/m^2) at point p. */
  flux(p) { const d = Math.max(p.distanceTo(this.star.pos), this.star.def.radius) / AU; return this.star.def.luminosity / (d * d); }
}

export const SYSTEM_CAPTURE = 400 * AU;     // within this of a star, its system is loaded
const REBASE = 0.05 * LY;

export class World {
  constructor({ universe, stars }) {
    this.universe = universe; this.stars = stars;
    this.time = secondsSinceJ2000(); this.timeScale = 1;
    this.galaxy = universe.milkyWay;
    this.anchor = universe.solG.clone();
    this.sol = { id: 'sol', isSol: true, name: 'Sun', gpos: universe.solG.clone(), absMag: 4.83, ci: 0.656, luminosity: 1, catalogIndex: stars ? stars.find('Sol') : -1 };
    this.system = null; this.events = [];
    this._tick = 0; this._tmp = new Vector3(); this._pc = new Vector3();
    this.enterSystem(this.sol, new Vector3());
  }
  /** Load the planetary system of a star record and make the star the local origin. Returns the new local position of p. */
  enterSystem(star, pLocal) {
    const shift = this._tmp.copy(star.gpos).sub(this.anchor);      // anchor moves by this
    this.anchor.copy(star.gpos);
    pLocal.sub(shift);
    this.system = new SystemState(star.isSol ? SOLAR_SYSTEM : generateSystem(star), star);
    this.system.update(this.time);
    this.events.push({ type: 'system', star });
    return pLocal;
  }
  /** Observer position in the galaxy frame (metres). */
  galaxyPos(pLocal, out = new Vector3()) { return out.copy(this.anchor).add(pLocal); }
  universePos(pLocal, out = new Vector3()) { return out.copy(this.galaxy.upos).add(this.anchor).add(pLocal); }
  /** Position relative to the Sun in parsecs (used by the star renderer); only meaningful inside the Milky Way. */
  solPc(pLocal, out = new Vector3()) { return out.copy(this.anchor).sub(this.universe.solG).add(pLocal).multiplyScalar(1 / PC); }
  /** Vector from the observer to a point in some galaxy's frame, in metres. */
  toGalaxyPoint(pLocal, galaxy, gpos, out = new Vector3()) {
    return out.copy(galaxy.upos).sub(this.galaxy.upos).add(gpos).sub(this.anchor).sub(pLocal);
  }
  starRecord(index) {
    if (index === this.sol.catalogIndex) return this.sol;
    const g = this.stars.position(index).multiplyScalar(PC).add(this.universe.solG);
    return starFromCatalog(index, g, this.stars.absMag(index), this.stars.colourIndex(index), this.stars.names[index]);
  }
  /** Nearest star (real or generated) to the observer. */
  nearestStar(pLocal) {
    const gp = this.galaxyPos(pLocal, new Vector3());
    let best = null, bd = Infinity;
    if (this.galaxy === this.universe.milkyWay && this.stars) {
      const n = this.stars.nearest(this.solPc(pLocal, this._pc));
      if (n.index >= 0) { best = this.starRecord(n.index); bd = n.distancePc * PC; }
    }
    for (const s of this.universe.starsNear(this.galaxy, gp, 1)) { const d = s.gpos.distanceTo(gp); if (d < bd) { bd = d; best = s; } }
    return { star: best, distance: bd };
  }
  /**
   * Advance time and keep frames healthy. pLocal is the observer/craft position and is modified
   * in place when the local frame is re-centred. Returns events since the last call.
   */
  update(dt, pLocal) {
    this.time += dt * this.timeScale;
    if (this.system) this.system.update(this.time);
    if (++this._tick % 20 === 0) {
      const starDist = this.system ? pLocal.distanceTo(this.system.origin) : Infinity;
      if (starDist > SYSTEM_CAPTURE) {
        const n = this.nearestStar(pLocal);
        if (n.star && n.distance < SYSTEM_CAPTURE && (!this.system || n.star.id !== this.system.starRecord.id)) this.enterSystem(n.star, pLocal);
        else if (pLocal.length() > REBASE) {                        // interstellar: slide the anchor along
          this.anchor.add(pLocal); if (this.system) this.system.origin.sub(pLocal); pLocal.set(0, 0, 0);
          this.events.push({ type: 'rebase' });
        }
        if (this._tick % 200 === 0) this._checkGalaxy(pLocal);
      }
    }
    const e = this.events; this.events = []; return e;
  }
  _checkGalaxy(pLocal) {
    const up = this.universePos(pLocal, new Vector3());
    const cur = up.distanceTo(this.galaxy.upos) / this.galaxy.radius;
    if (cur < 1.2) return;
    const g = this.universe.nearestGalaxy(up);
    if (g !== this.galaxy && up.distanceTo(g.upos) / g.radius < cur) {
      this.anchor.add(this.galaxy.upos).sub(g.upos);
      this.galaxy = g; this.events.push({ type: 'galaxy', galaxy: g });
    }
  }
  /** Teleport helpers used by tools and tests. */
  jumpToGalaxy(galaxy, gposInGalaxy, pLocal) {
    this.galaxy = galaxy; this.anchor.copy(gposInGalaxy); this.system = null; pLocal.set(0, 0, 0);
    this.events.push({ type: 'galaxy', galaxy });
    return pLocal;
  }
  seed() { return hash32('world', this.galaxy.id); }
}
export { AU, PC, LY, MLY };
