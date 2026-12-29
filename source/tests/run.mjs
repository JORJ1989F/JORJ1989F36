// Engine checks that need no browser:  node tests/run.mjs
import fs from 'node:fs';
import { Vector3 } from 'three';
import { AU, LY, MLY, PC, DEG } from '../src/core/math.js';
import { orbitPosition, bodyOrientation, kitToRadec, secondsSinceJ2000, latLonToDir } from '../src/universe/orbits.js';
import { SOLAR_SYSTEM } from '../src/universe/solarsystem.js';
import { Universe, generateSystem } from '../src/universe/procgen.js';
import { World, StarCatalog, SYSTEM_CAPTURE } from '../src/universe/world.js';
import { marsSurface, proceduralSurface, createSurface } from '../src/planet/surfaces.js';
import { CraftCatalog, MPH, FT, G0 } from '../src/craft/catalog.js';
import { FlightModel, emptyControls, Formation } from '../src/flight/flightmodel.js';
import { Environment } from '../src/flight/environment.js';

let pass = 0, fail = 0;
const ok = (name, cond, info = '') => { if (cond) pass++; else fail++; console.log(`${cond ? 'PASS' : 'FAIL'}  ${name}${info ? '  [' + info + ']' : ''}`); };
const near = (a, b, tol) => Math.abs(a - b) <= tol;
const D = new URL('../data/', import.meta.url);
const galaxies = JSON.parse(fs.readFileSync(new URL('galaxies.json', D)));
const meta = JSON.parse(fs.readFileSync(new URL('stars.json', D)));
const buf = fs.readFileSync(new URL('stars.bin', D));
const stars = new StarCatalog(new Float32Array(buf.buffer, buf.byteOffset, buf.byteLength / 4), meta);
const craft = new CraftCatalog(JSON.parse(fs.readFileSync(new URL('workbook/craft.json', D))).craft);

// --- orbits
const earth = SOLAR_SYSTEM.bodies.find((b) => b.id === 'earth'), moon = SOLAR_SYSTEM.bodies.find((b) => b.id === 'moon');
const e0 = orbitPosition(earth.orbit, 0), m0 = orbitPosition(moon.orbit, 0);
ok('Earth is 0.983 AU from the Sun at J2000 (early January, near perihelion)', near(e0.length() / AU, 0.9833, 0.002), (e0.length() / AU).toFixed(4));
ok('Moon is 356,000-407,000 km from Earth', m0.length() > 3.56e8 && m0.length() < 4.07e8, (m0.length() / 1e6).toFixed(0) + ' thousand km');
const q = bodyOrientation(earth.rot, 0), green = kitToRadec(new Vector3(1, 0, 0).applyQuaternion(q));
ok('Greenwich meridian points to RA 280.1 deg at J2000 (sidereal time)', near(green.ra, 280.15, 0.5) && Math.abs(green.dec) < 0.01, green.ra.toFixed(2));
const year = orbitPosition(earth.orbit, earth.orbit.period).distanceTo(e0);
ok('Earth returns to the same place after one orbital period', year < 1e6, (earth.orbit.period / 86400).toFixed(3) + ' days');

// --- universe
const U = new Universe(galaxies), world = new World({ universe: U, stars });
const m31 = U.galaxy('m31');
ok('Andromeda is 2.54 million ly from the Sun', near(m31.upos.distanceTo(U.solG) / MLY, 2.54, 0.01));
const rd = kitToRadec(m31.upos.clone().sub(U.solG));
ok('Andromeda sits at RA 10.7, Dec +41.3 in our sky', near(rd.ra, 10.68, 0.1) && near(rd.dec, 41.27, 0.1), `${rd.ra.toFixed(2)}, ${rd.dec.toFixed(2)}`);
ok('Sun is 8.2 kpc from the galactic centre', near(U.solG.length() / PC, 8200, 1));
const far = U.galaxiesNear(new Vector3(800 * MLY, 300 * MLY, -500 * MLY), 60 * MLY);
ok('Generated galaxies fill space far from home, same every time', far.length > 20 && far.length === U.galaxiesNear(new Vector3(800 * MLY, 300 * MLY, -500 * MLY), 60 * MLY).length, far.length + ' within 60 Mly');
const sA = U.sectorStars(m31, 300, 2, -100), sB = U.sectorStars(m31, 300, 2, -100);
ok('Star sectors are deterministic', JSON.stringify(sA.map((s) => s.name)) === JSON.stringify(sB.map((s) => s.name)));
const sys = generateSystem(world.starRecord(stars.find('Vega')));
ok('Any star gets a planetary system; Sol gets the real one', sys.star.name === 'Vega' && generateSystem(world.sol) === SOLAR_SYSTEM, `Vega: ${sys.bodies.filter((b) => b.kind === 'planet').length} planets`);

// --- real stars and constellations from elsewhere
const sirius = stars.find('Sirius'), origin = new Vector3();
ok('Sirius: 2.64 pc away, magnitude -1.4 from here', near(stars.position(sirius).length(), 2.64, 0.03) && near(stars.apparentMag(sirius, origin), -1.44, 0.05));
ok('Catalogue has 89 constellation figures tied to real stars', stars.constellations.length === 89 && stars.constellations.every((c) => c.lines.length > 0));
const ac = stars.position(stars.find('Rigil Kentaurus')), sol = stars.find('Sol');
const sunFromAC = kitToRadec(stars.position(sol).sub(ac));
ok('From Alpha Centauri the Sun is a magnitude 0.5 star in Cassiopeia', near(stars.apparentMag(sol, ac), 0.5, 0.1) && near(sunFromAC.ra, 40, 3) && near(sunFromAC.dec, 60.8, 1.5), `mag ${stars.apparentMag(sol, ac).toFixed(2)}, RA ${sunFromAC.ra.toFixed(1)} Dec ${sunFromAC.dec.toFixed(1)}`);
const ori = stars.constellations.find((c) => c.id === 'Ori'), spread = (p) => { let m = 0; const v = ori.lines.flat().map((i) => stars.position(i).sub(p).normalize()); for (const a of v) for (const b of v) m = Math.max(m, a.angleTo(b)); return m / DEG; };
ok('Orion changes shape when seen from Sirius', Math.abs(spread(origin) - spread(stars.position(sirius))) > 1, `${spread(origin).toFixed(1)} deg wide from Earth, ${spread(stars.position(sirius)).toFixed(1)} from Sirius`);

// --- surfaces
const mars = SOLAR_SYSTEM.bodies.find((b) => b.id === 'mars'), ms = marsSurface(mars);
const hAt = (s, lat, lon) => { const d = latLonToDir(lat, lon); return s.height(d.x, d.y, d.z, 500); };
ok('Mars: Olympus Mons rises above 15 km, Hellas sinks below -5 km, Marineris is a deep trough', hAt(ms, 18.65, -133.8) > 15000 && hAt(ms, -42.4, 70.5) < -5000 && hAt(ms, -13.5, -62) < hAt(ms, -25, -62) - 3000,
  `${(hAt(ms, 18.65, -133.8) / 1000).toFixed(1)} km, ${(hAt(ms, -42.4, 70.5) / 1000).toFixed(1)} km, ${(hAt(ms, -13.5, -62) / 1000).toFixed(1)} km`);
const pdef = sys.bodies[0], ps = createSurface(pdef);
ok('Generated worlds have stable terrain', pdef && hAt(ps, 10, 20) === hAt(createSurface(pdef), 10, 20));

// --- flight, against the workbook's own numbers
const env = new Environment(world, (def) => (def.id === 'mars' ? ms : null));
env.windScale = 0;
const earthState = world.system.get('earth');
const startAt = (alt) => earthState.pos.clone().add(latLonToDir(35, -117.6).applyQuaternion(earthState.quat).multiplyScalar(earth.radius + alt));
function fly(id, seconds, ctlFn, alt = 2000, drive = 'asBuilt') {
  const fm = new FlightModel(craft.get(id), { drive }); fm.place(startAt(alt), env, 0.3);
  const log = []; const dt = 1 / 60; let t = 0;
  for (; t < seconds; t += dt) { const c = emptyControls(); ctlFn(c, t, fm); world.update(dt, fm.pos); fm.step(dt, c, env); log.push({ t, ...fm.telemetry, pos: fm.pos.clone(), heading: fm.heading }); }
  return { fm, log };
}
const row = (id) => craft.get(id).sheet.flight;
{ // orb: time to cruise speed
  const { log } = fly('orb', 8, (c) => { c.forward = 1; });
  const t = log.find((l) => l.airspeed >= craft.get('orb').flight.cruise * 0.995).t;
  ok('Orb reaches cruise speed in the workbook time', near(t, row('orb')['Time to cruise speed (sec)'], 0.15), `${t.toFixed(2)} s vs ${row('orb')['Time to cruise speed (sec)'].toFixed(2)} s`);
}
{ // disc: turn radius at cruise under full sideways pull
  const c0 = craft.get('disc'); const { log } = fly('disc', 150, (c, t) => { c.forward = 1; if (t > 60) c.yaw = 1; }, 3000);
  // radius measured from the path: speed / heading-rate equivalent -> use the engine's own reported value and a geometric check
  const seg = log.filter((l) => l.t > 60.5 && l.t < 120 && isFinite(l.turnRadius) && l.turnRadius > 0);
  const worst = Math.max(...seg.map((l) => (l.airspeed * l.airspeed) / l.turnRadius)) / G0, first = seg[0];
  ok('Disc never pulls more sideways g than the workbook allows (4 g)', seg.length > 0 && worst <= row('disc')['Sideways pull in turns (g)'] * 1.03, `peak ${worst.toFixed(2)} g`);
  ok('Disc turn radius entering a turn at cruise matches the workbook', near(first.turnRadius / FT, row('disc')['Turn radius at cruise (ft)'], 120), `${(first.turnRadius / FT).toFixed(0)} ft vs ${row('disc')['Turn radius at cruise (ft)'].toFixed(0)} ft`);
  void c0;
}
{ // winged: heat-spot drone turn-around time at cruise
  const sp = craft.get('heat-spot'); const { log } = fly('heat-spot', 60, (c, t) => { c.throttle = 1; if (t > 20) c.roll = 1; }, 3000);
  const a = log.find((l) => l.t > 20), b = log.find((l) => l.t > 20 && l.heading - a.heading >= Math.PI);
  ok('Jet drone turns around in the workbook time', b && near(b.t - a.t, row('heat-spot')['Time to turn around (sec)'], 0.6), b ? `${(b.t - a.t).toFixed(2)} s vs ${row('heat-spot')['Time to turn around (sec)'].toFixed(2)} s` : 'no turn');
  ok('Winged craft never drop below their slowest speed', Math.min(...log.map((l) => l.airspeed)) >= sp.flight.min * 0.99);
}
{ // ceiling
  const c0 = craft.get('glow-orb'); const { log } = fly('glow-orb', 400, (c) => { c.lift = 1; }, 20);
  ok('Glowing orb stops climbing at its ceiling', log.at(-1).altitudeMSL <= c0.flight.ceiling * 1.02 && log.at(-1).altitudeMSL > c0.flight.ceiling * 0.8, `${log.at(-1).altitudeMSL.toFixed(0)} m vs ${c0.flight.ceiling.toFixed(0)} m`);
}
{ // balloon drifts with wind only
  env.windScale = 1; const { log, fm } = fly('balloon', 60, (c) => { c.forward = 1; c.strafe = 1; }, 1500);
  const e = env.sample(fm.pos); ok('Balloon cannot be steered sideways: it moves with the wind', near(log.at(-1).groundSpeed, e.wind.length(), 0.3), `${log.at(-1).groundSpeed.toFixed(1)} m/s, wind ${e.wind.length().toFixed(1)} m/s`); env.windScale = 0;
}
{ // rocket reaches orbital speed
  const { log } = fly('spiral', 400, (c, t) => { c.throttle = 1; c.pitch = t > 12 && t < 212 ? -0.0205 : 0; }, 1);
  console.log('      rocket peak g', Math.max(...log.map((l) => l.g)).toFixed(2), 'fuel left', log.at(-1).fuel.toFixed(2));
  ok('Rocket reaches orbital-class speed and leaves the air', log.at(-1).speed > 6000 && log.at(-1).altitudeMSL > 100e3, `${(log.at(-1).speed / 1000).toFixed(1)} km/s at ${(log.at(-1).altitudeMSL / 1000).toFixed(0)} km`);
}
{ // origin drive: surface to interstellar, frames stay healthy
  const fm = new FlightModel(craft.get('tic-tac'), { drive: 'origin' }); fm.place(startAt(50), env, 0);
  fm.quat.setFromUnitVectors(new Vector3(0, 0, -1), env.sample(fm.pos).up.clone());      // nose straight up
  let entered = null; const c = emptyControls(); c.forward = 1; c.level = false; fm.speedSetting = 1;
  let maxLocal = 0, t = 0;
  for (; t < 240 && world.galaxyPos(fm.pos).distanceTo(U.solG) < 3 * LY; t += 1 / 30) { fm.step(1 / 30, c, env); for (const ev of world.update(1 / 30, fm.pos)) if (ev.type === 'system') entered = ev.star; maxLocal = Math.max(maxLocal, fm.pos.length()); }
  ok('Origin drive goes from the ground to 3 light-years out in under four minutes', world.galaxyPos(fm.pos).distanceTo(U.solG) >= 3 * LY, `${t.toFixed(0)} s`);
  ok('Local coordinates are re-centred in deep space (precision kept)', maxLocal < 2 * LY && fm.pos.length() < 2 * LY, `largest local offset ${(maxLocal / LY).toFixed(3)} ly`);
  // drop next to Alpha Centauri and let the world load its system
  const acG = world.starRecord(stars.find('Rigil Kentaurus')).gpos; fm.pos.copy(acG).sub(world.anchor).add(new Vector3(50 * AU, 0, 0));
  for (let i = 0; i < 60; i++) for (const ev of world.update(1 / 30, fm.pos)) if (ev.type === 'system') entered = ev.star;
  ok('Arriving near another star loads its system and re-centres on it', entered && entered.name === 'Rigil Kentaurus' && near(fm.pos.length(), 50 * AU, AU), entered ? `${entered.name}, ${world.system.bodies.length - 1} bodies` : 'none');
  ok('System capture radius is sane', SYSTEM_CAPTURE > 100 * AU);
}
{ const f = new Formation(10, { spacing: 4 }); const lead = { pos: new Vector3(), vel: new Vector3(0, 0, -40), quat: new FlightModel(craft.get('formation')).quat };
  f.reset(lead); for (let i = 0; i < 600; i++) { lead.pos.addScaledVector(lead.vel, 1 / 60); f.update(1 / 60, lead); }
  const err = Math.max(...f.members.map((m, i) => m.pos.distanceTo(f.offsets[i].clone().add(lead.pos))));
  ok('Formation of ten holds its slots', f.members.length === 9 && err < 0.5, `worst slot error ${err.toFixed(2)} m`); }
ok('Every flyable workbook craft has a flight class and a hull shape', craft.list.length === 18 && craft.list.every((c) => c.flightClass && c.shape && !c.unmapped));
void MPH; void G0;
console.log(`\n${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0);
