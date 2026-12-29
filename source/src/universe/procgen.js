// Deterministic universe generator: galaxies -> star systems -> planets.
// The same seed always yields the same universe, so nothing has to be stored.
import { Vector3, Quaternion, Matrix4 } from 'three';
import { AU, LY, PC, KLY, MLY, DAY, DEG, G, rng, hash32, clamp, colourIndexToRGB } from '../core/math.js';
import { orbitalPeriod } from './orbits.js';
import { SOLAR_SYSTEM } from './solarsystem.js';

export const UNIVERSE_SEED = 1947;
const EARTH_R = 6.371e6, EARTH_M = 5.97237e24, SUN_R = 6.9634e8, SUN_M = 1.98847e30;

// ------------------------------------------------------------------ galaxies
const KIND_DEFAULTS = {
  spiral: { arms: 2, wind: 3.2, bulge: 0.16, thickness: 0.018, bar: 0 },
  barred: { arms: 2, wind: 2.8, bulge: 0.14, thickness: 0.018, bar: 0.28 },
  elliptical: { arms: 0, wind: 0, bulge: 1, thickness: 0.6, bar: 0 },
  lenticular: { arms: 0, wind: 0, bulge: 0.35, thickness: 0.05, bar: 0 },
  irregular: { arms: 0, wind: 0, bulge: 0.05, thickness: 0.2, bar: 0 },
  ring: { arms: 0, wind: 0, bulge: 0.12, thickness: 0.02, bar: 0 },
};

function finishGalaxy(g) {
  const r = rng(hash32('galaxy', g.id, UNIVERSE_SEED));
  const d = KIND_DEFAULTS[g.kind] || KIND_DEFAULTS.spiral;
  g.seed = hash32('gseed', g.id, UNIVERSE_SEED);
  g.radius = (g.diameterKly * KLY) / 2;
  g.arms = g.arms ?? (d.arms ? r.weighted([[2, 6], [3, 1.5], [4, 2]]) : 0);
  g.wind = g.wind ?? d.wind * r.range(0.8, 1.25);
  g.bulge = g.bulge ?? d.bulge * r.range(0.8, 1.2);
  g.thickness = g.thickness ?? d.thickness * r.range(0.8, 1.3);
  g.bar = g.bar ?? d.bar * r.range(0.8, 1.2);
  g.tint = g.tint ?? (g.kind === 'elliptical' || g.kind === 'lenticular' ? [1.0, 0.86, 0.68] : [0.8 + r() * 0.2, 0.86 + r() * 0.1, 1.0]);
  if (!g.orient) {
    // tilt the disc normal away from the line of sight by the known inclination
    const los = g.upos.clone().normalize();
    if (los.lengthSq() < 0.5) los.set(0, 1, 0);
    const perp = new Vector3(r.gauss(), r.gauss(), r.gauss()).cross(los).normalize();
    const normal = los.clone().applyAxisAngle(perp, (g.inclinationDeg ?? r.range(0, 90)) * DEG);
    g.orient = new Quaternion().setFromUnitVectors(new Vector3(0, 1, 0), normal)
      .multiply(new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), r() * Math.PI * 2));
  }
  g.normal = new Vector3(0, 1, 0).applyQuaternion(g.orient);
  return g;
}

export class Universe {
  /** data = parsed galaxies.json */
  constructor(data) {
    const north = new Vector3().fromArray(data.galacticNorth);
    const toCentre = new Vector3().fromArray(data.galacticCentreDir);
    // Milky Way local axes: Y = galactic north, X = from the centre toward the Sun
    const x = toCentre.clone().negate().addScaledVector(north, toCentre.dot(north)).normalize();
    const z = new Vector3().crossVectors(x, north).normalize();
    const m = new Quaternion().setFromRotationMatrix(new Matrix4().makeBasis(x, north, z));
    this.solG = new Vector3().fromArray(data.solInMilkyWay);
    this.milkyWay = finishGalaxy({ id: 'milkyway', name: 'Milky Way', catalog: 'Home', kind: 'barred', distanceMly: 0, diameterKly: 105.7, note: 'Home galaxy',
      upos: new Vector3(), orient: m, arms: 4, wind: 3.0, bulge: 0.15, bar: 0.3, thickness: 0.02, real: true });
    this.named = [this.milkyWay, ...data.galaxies.map((g) => finishGalaxy({ ...g, upos: new Vector3().fromArray(g.upos), real: true }))];
    this.byId = new Map(this.named.map((g) => [g.id, g]));
    this._cells = new Map();
  }

  /** Generated galaxies filling space beyond the catalogued ones. Cell = 20 Mly cube. */
  cellGalaxies(cx, cy, cz) {
    const key = `${cx},${cy},${cz}`;
    let list = this._cells.get(key);
    if (list) return list;
    list = [];
    const S = 20 * MLY, r = rng(hash32('cell', cx, cy, cz, UNIVERSE_SEED));
    const n = r.weighted([[0, 3], [1, 4], [2, 2.5], [3, 1], [5, 0.3]]);
    for (let i = 0; i < n; i++) {
      const upos = new Vector3((cx + r()) * S, (cy + r()) * S, (cz + r()) * S);
      if (upos.length() < 70 * MLY && this.named.some((g) => g.upos.distanceTo(upos) < 2.5 * MLY)) continue;
      const kind = r.weighted([['spiral', 5], ['barred', 4], ['elliptical', 3], ['lenticular', 1.5], ['irregular', 2.5], ['ring', 0.2]]);
      const id = `g${cx}_${cy}_${cz}_${i}`.replace(/-/g, 'm');
      const g = finishGalaxy({ id, name: galaxyName(hash32(id)), catalog: id.toUpperCase(), kind, upos, real: false,
        diameterKly: kind === 'irregular' ? r.range(6, 40) : kind === 'elliptical' ? r.range(20, 260) : r.range(40, 190),
        distanceMly: upos.distanceTo(this.solG) / MLY, note: 'Uncharted' });
      list.push(g); this.byId.set(id, g);
    }
    this._cells.set(key, list);
    return list;
  }

  /** All galaxies within radius (metres) of a universe position. */
  galaxiesNear(upos, radius) {
    const S = 20 * MLY, out = this.named.filter((g) => g.upos.distanceTo(upos) < radius);
    const c = [Math.floor(upos.x / S), Math.floor(upos.y / S), Math.floor(upos.z / S)], n = Math.ceil(radius / S);
    for (let i = -n; i <= n; i++) for (let j = -n; j <= n; j++) for (let k = -n; k <= n; k++)
      for (const g of this.cellGalaxies(c[0] + i, c[1] + j, c[2] + k)) if (g.upos.distanceTo(upos) < radius) out.push(g);
    return out;
  }
  nearestGalaxy(upos, searchRadius = 40 * MLY) {
    let best = null, bd = Infinity;
    for (const g of this.galaxiesNear(upos, searchRadius)) { const d = g.upos.distanceTo(upos) - g.radius; if (d < bd) { bd = d; best = g; } }
    return best || this.milkyWay;
  }
  galaxy(id) { return this.byId.get(id); }

  /** Relative star density (1 = solar neighbourhood) at a position in galaxy-local metres. */
  density(g, gposLocal) {
    const p = gposLocal, R = Math.hypot(p.x, p.z) / g.radius, h = Math.abs(p.y) / g.radius;
    if (g.kind === 'elliptical') { const r = Math.hypot(R, h * 1.4); return 6 * Math.exp(-r * 4.5); }
    const disc = Math.exp(-(R - 0.5) * 4.2) * Math.exp(-h / (g.thickness * 0.6));
    const bulge = 12 * Math.exp(-Math.hypot(R, h * 2) / (g.bulge * 0.5));
    return (R > 1.4 ? 0 : disc) + bulge;
  }

  /** Visitable generated stars in one 10 pc sector of a galaxy. Positions are galaxy-frame metres (universe axes). */
  sectorStars(g, sx, sy, sz) {
    const S = SECTOR, centre = new Vector3((sx + 0.5) * S, (sy + 0.5) * S, (sz + 0.5) * S);
    if (g.id === 'milkyway' && centre.distanceTo(this.solG) < 60 * PC) return [];   // real catalogue covers this bubble
    const local = centre.clone().applyQuaternion(g.orient.clone().invert());
    const dens = this.density(g, local);
    const r = rng(hash32('sector', g.id, sx, sy, sz));
    const mean = 4 * dens, n = Math.min(40, Math.floor(mean) + (r() < mean % 1 ? 1 : 0));
    const out = [];
    for (let i = 0; i < n; i++) {
      const gpos = new Vector3((sx + r()) * S, (sy + r()) * S, (sz + r()) * S);
      out.push(makeStar(`${g.id}:${sx},${sy},${sz}:${i}`, gpos, r));
    }
    return out;
  }
  starsNear(g, gpos, radiusSectors = 2) {
    const S = SECTOR, c = [Math.floor(gpos.x / S), Math.floor(gpos.y / S), Math.floor(gpos.z / S)], out = [];
    for (let i = -radiusSectors; i <= radiusSectors; i++) for (let j = -radiusSectors; j <= radiusSectors; j++) for (let k = -radiusSectors; k <= radiusSectors; k++)
      out.push(...this.sectorStars(g, c[0] + i, c[1] + j, c[2] + k));
    return out;
  }
}
export const SECTOR = 10 * PC;

// ------------------------------------------------------------------ stars
const CLASSES = {
  O: [35000, 20, 9, 1e5, -5.0, -0.3], B: [15000, 5, 3.5, 800, -1.5, -0.17], A: [8500, 2, 1.8, 20, 1.5, 0.08],
  F: [6500, 1.3, 1.3, 3.5, 3.4, 0.44], G: [5700, 1, 1, 1, 4.8, 0.65], K: [4500, 0.75, 0.75, 0.25, 6.5, 1.1],
  M: [3200, 0.3, 0.35, 0.012, 10.5, 1.5], 'K III': [4400, 1.5, 22, 160, -0.3, 1.2], 'M III': [3500, 1.3, 70, 700, -1.2, 1.6], D: [12000, 0.6, 0.012, 0.002, 12, 0.1],
};
function makeStar(id, gpos, r) {
  const cls = r.weighted([['M', 60], ['K', 16], ['G', 9], ['F', 5], ['A', 2], ['B', 0.5], ['O', 0.03], ['K III', 2], ['M III', 0.6], ['D', 5]]);
  const [T, m, R, L, M, ci] = CLASSES[cls], j = r.range(0.85, 1.18);
  return { id, gpos, generated: true, spectral: cls.length === 1 ? `${cls}${r.int(0, 9)}V` : cls, temperature: T * r.range(0.93, 1.07), mass: m * j * SUN_M, radius: R * j * SUN_R,
    luminosity: L * j * j, absMag: M - 2.5 * Math.log10(j * j), ci: ci + r.range(-0.05, 0.05), name: starName(hash32(id)), seed: hash32('star', id) };
}
/** Build a star record from a real catalogue entry (absolute magnitude + colour index). */
export function starFromCatalog(index, gpos, absMag, ci, name) {
  const L = Math.pow(10, (4.83 - absMag) / 2.5);
  const T = 4600 * (1 / (0.92 * ci + 1.7) + 1 / (0.92 * ci + 0.62));
  const R = Math.sqrt(L) * Math.pow(5772 / T, 2);
  return { id: `hyg:${index}`, catalogIndex: index, gpos, generated: false, spectral: classFromTemp(T, R), temperature: T, luminosity: L, radius: R * SUN_R,
    mass: clamp(Math.pow(L, 1 / 3.6), 0.08, 40) * SUN_M, absMag, ci, name: name || `HYG ${index}`, seed: hash32('hyg', index) };
}
const classFromTemp = (T, R) => (T > 30000 ? 'O' : T > 10000 ? 'B' : T > 7500 ? 'A' : T > 6000 ? 'F' : T > 5200 ? 'G' : T > 3700 ? 'K' : 'M') + (R > 8 ? ' III' : 'V');

const SYL = ['ka', 'zen', 'tor', 'vy', 'lu', 'mar', 'eth', 'os', 'ri', 'qua', 'sha', 'ne', 'bel', 'dra', 'ix', 'ul', 'the', 'no', 'cae', 'ar', 'ys', 'ko', 've', 'mi', 'ran', 'tal', 'eri', 'ho', 'zu', 'an'];
function word(r, n) { let s = ''; for (let i = 0; i < n; i++) s += r.pick(SYL); return s[0].toUpperCase() + s.slice(1); }
export function starName(seed) { const r = rng(seed); return r() < 0.45 ? `${word(r, r.int(2, 3))}` : `${r.pick(['KX', 'VR', 'TS', 'QN', 'ZL', 'HV'])}-${r.int(100, 9999)}`; }
export function galaxyName(seed) { const r = rng(seed); return `${word(r, r.int(2, 3))} ${r.pick(['Drift', 'Spiral', 'Cloud', 'Wheel', 'Veil', 'Crown', 'Reach', 'Lantern'])}`; }

// ------------------------------------------------------------------ planetary systems
const ROMAN = ['I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X', 'XI'];
const _cache = new Map();

/** Full system description (same shape as SOLAR_SYSTEM) for any star record. Sol returns the real one. */
export function generateSystem(star) {
  if (star.id === 'sol' || star.isSol) return SOLAR_SYSTEM;
  if (_cache.has(star.id)) return _cache.get(star.id);
  const r = rng(star.seed), L = star.luminosity, Msun = star.mass / SUN_M;
  const sys = {
    id: star.id, name: star.name, real: false,
    star: { id: `${star.id}/star`, name: star.name, kind: 'star', radius: star.radius, mass: star.mass, temperature: star.temperature, luminosity: L, spectral: star.spectral,
      rot: randomRot(r, 600), surface: { type: 'star', temperature: star.temperature } },
    bodies: [],
  };
  const isRemnant = star.spectral === 'D';
  const count = isRemnant ? r.int(0, 2) : r.weighted([[0, 1], [1, 1], [2, 2], [3, 3], [4, 3], [5, 3], [6, 2], [7, 1.5], [8, 1], [9, 0.5]]);
  const frost = 2.7 * Math.sqrt(L);
  let a = Math.max(star.radius * 4 / AU, r.range(0.18, 0.5) * Math.sqrt(L) + 0.02);
  for (let i = 0; i < count; i++) {
    const T = 278 * Math.pow(L, 0.25) / Math.sqrt(a);
    let type;
    if (a > frost) type = r.weighted([['gas', 4], ['icegiant', 3], ['ice', 2.5], ['rock', 0.5]]);
    else if (T > 900) type = 'lava';
    else if (T > 340) type = r.weighted([['desert', 3], ['venusian', 2], ['rock', 2]]);
    else if (T > 245) type = r.weighted([['terran', 4.5], ['ocean', 1.5], ['desert', 2.5], ['rock', 1.5]]);
    else if (T > 150) type = r.weighted([['desert', 3], ['ice', 2], ['rock', 2], ['gas', 1]]);
    else type = r.weighted([['ice', 4], ['rock', 2], ['icegiant', 1]]);
    const p = makePlanet(sys, `${star.id}/p${i}`, `${star.name} ${ROMAN[i]}`, type, T, r, star, 'planet');
    p.parent = sys.star.id;
    p.orbit = { a: a * AU, e: clamp(Math.abs(r.gauss()) * 0.06, 0, 0.4), i: Math.abs(r.gauss()) * 2.2, L0: r() * 360, peri: r() * 360, node: r() * 360, period: orbitalPeriod(a * AU, star.mass) };
    p.equilibriumTemp = T;
    sys.bodies.push(p);
    // moons
    const giant = type === 'gas' || type === 'icegiant';
    const moons = giant ? r.int(1, 5) : r.weighted([[0, 5], [1, 3], [2, 1]]);
    let ma = p.radius * r.range(giant ? 3 : 8, giant ? 6 : 30);
    for (let k = 0; k < moons; k++) {
      const mt = T > 200 ? r.weighted([['rock', 4], ['asteroid', 3], ['desert', 1]]) : r.weighted([['ice', 4], ['rock', 2], ['asteroid', 2]]);
      const m = makePlanet(sys, `${p.id}/m${k}`, `${p.name}${String.fromCharCode(97 + k)}`, mt, T, r, star, 'moon', giant ? 0.42 : 0.27);
      m.parent = p.id;
      m.orbit = { a: ma, e: r() * 0.03, i: r() * 3, L0: r() * 360, peri: r() * 360, node: r() * 360, period: orbitalPeriod(ma, p.mass) };
      sys.bodies.push(m);
      ma *= r.range(1.5, 2.4);
    }
    a *= r.range(1.45, 2.05);
  }
  _cache.set(star.id, sys);
  return sys;
}

function randomRot(r, hoursMax = 60) {
  const tilt = Math.abs(r.gauss()) * 22, hours = r.range(7, hoursMax);
  return { poleRA: r() * 360, poleDec: 90 - 23.44 - tilt * (r() < 0.5 ? 1 : -1), W0: r() * 360, Wrate: (360 / (hours / 24)) * (r() < 0.08 ? -1 : 1) };
}

function makePlanet(sys, id, name, type, T, r, star, kind, sizeCap = 1) {
  const seed = hash32('planet', id);
  const starTint = colourIndexToRGB(star.ci ?? 0.65);
  let radius, density, atmosphere = null, surface, rings = null;
  const sky = (scale, tint, H, dens, extra = {}) => ({
    top: H * 11, betaR: [5.8e-6 * scale * tint[0], 13.5e-6 * scale * tint[1], 33.1e-6 * scale * tint[2]], HR: H,
    betaM: 2.1e-5 * scale * (extra.haze ?? 1), HM: H * 0.15 * (extra.hazeH ?? 1), g: 0.76, mieColor: extra.mieColor, density0: dens, scaleHeight: H, pressureBar: dens / 1.2, soundSpeed: 300 + r() * 80 });
  if (type === 'gas' || type === 'icegiant') {
    radius = (type === 'gas' ? r.range(6, 12.5) : r.range(3, 5.2)) * EARTH_R; density = type === 'gas' ? r.range(700, 1500) : r.range(1200, 1700);
    const hue = type === 'gas' ? r.pick([[0.85, 0.7, 0.5], [0.8, 0.6, 0.45], [0.9, 0.85, 0.7], [0.6, 0.5, 0.75], [0.75, 0.45, 0.35]]) : r.pick([[0.45, 0.75, 0.85], [0.3, 0.45, 0.9], [0.5, 0.85, 0.7], [0.55, 0.5, 0.9]]);
    surface = { type: 'gas', seed, palette: hue, bands: r.int(6, 18), storms: r.int(0, 4), oblateness: r.range(0.01, 0.1) };
    atmosphere = { top: 400e3, betaR: [3e-7 * (1.3 - hue[0]), 5e-7 * (1.3 - hue[1]), 9e-7 * (1.3 - hue[2])], HR: 27000, betaM: 2.5e-6, HM: 20000, g: 0.7, mieColor: hue, density0: 0.2, scaleHeight: 27000, pressureBar: 1, soundSpeed: 800 };
    if (r() < 0.38) rings = { inner: radius * r.range(1.25, 1.6), outer: radius * r.range(1.9, 2.6), seed, color: [0.7 + r() * 0.25, 0.65 + r() * 0.25, 0.55 + r() * 0.3], opacity: r.range(0.3, 0.95) };
  } else {
    const sizes = { terran: [0.7, 1.6], ocean: [0.8, 1.9], desert: [0.35, 1.3], venusian: [0.7, 1.3], lava: [0.4, 1.5], rock: [0.2, 0.9], ice: [0.15, 1.1], asteroid: [0.002, 0.04] }[type];
    radius = r.range(sizes[0], sizes[1]) * EARTH_R * sizeCap; density = type === 'ice' ? r.range(1500, 2600) : r.range(3300, 5600);
    surface = { type: 'procedural', preset: type, seed };
    if (type === 'terran' || type === 'ocean') {
      // sky colour follows atmosphere chemistry: mostly blue, sometimes teal, violet or amber
      const tint = r.weighted([[[1, 1, 1], 6], [[0.6, 1.3, 0.9], 1.5], [[1.5, 0.8, 1.2], 1], [[2.2, 1.2, 0.45], 1]]);
      atmosphere = sky(r.range(0.6, 1.8), tint, r.range(6500, 11000), r.range(0.7, 2.2));
      surface.ocean = true; surface.seaLevel = 0; surface.clouds = true; surface.life = r() < 0.6;
    } else if (type === 'desert') { if (r() < 0.8) atmosphere = sky(r.range(0.05, 0.6), [1.4, 0.9, 0.5], r.range(8000, 13000), r.range(0.01, 0.4), { haze: 4, hazeH: 6, mieColor: [1, 0.75, 0.5] }); }
    else if (type === 'venusian') { atmosphere = sky(r.range(3, 6), [1.0, 0.9, 0.55], 15000, r.range(20, 70), { haze: 3, hazeH: 5, mieColor: [1, 0.9, 0.65] }); surface.cloudDeck = { altitude: 50e3, color: [0.92, 0.85, 0.65], opacity: 1 }; }
    else if (type === 'lava') { if (r() < 0.5) atmosphere = sky(0.3, [1.6, 0.7, 0.4], 9000, 0.2, { haze: 5, hazeH: 4, mieColor: [1, 0.5, 0.3] }); }
    else if (type === 'ice' && r() < 0.25) atmosphere = sky(r.range(0.05, 0.4), [0.8, 1, 1.2], 20000, 0.1);
  }
  const mass = density * (4 / 3) * Math.PI * radius ** 3;
  return { id, name, kind, type, radius, mass, rot: randomRot(r), atmosphere, surface, rings, starTint, gravity: (G * mass) / (radius * radius) };
}

export { AU, LY, PC, KLY, MLY };
