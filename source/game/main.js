// Unidentified: Test Flight — the game. Produced by Jack Orville Rose Jr.
// Pick a being, pick a craft, fly test cards and recreate the released sightings, or leave Earth for any galaxy.
import { Matrix4, Vector3, Quaternion } from 'three';
import { ASSETS } from './assets.gen.js';
import { AU, LY, DEG, formatDistance, formatSpeed, clamp } from '../src/core/math.js';
import { latLonToDir } from '../src/universe/orbits.js';
import { EARTH_SITES, MOON_SITES, MARS_SITES } from '../src/universe/solarsystem.js';
import { Universe } from '../src/universe/procgen.js';
import { World, StarCatalog } from '../src/universe/world.js';
import { Pipeline, QUALITY, RESOLUTIONS } from '../src/render/pipeline.js';
import { SITES, siteStart } from '../src/places/sites.js';
import { RingRun } from '../src/places/rings.js';
import { Place } from '../src/planet/ground.js';
import { loadMaps } from '../src/render/assets.js';
import { Director } from '../src/engine/director.js';
import { Sound } from '../src/audio/sound.js';
import { FlightEffects } from '../src/effects/effects.js';
import { Cockpit } from '../src/craft/cockpit.js';
import { setGroundSharpness } from '../src/planet/planet.js';
import { BuildCrew } from '../src/planet/builders.js';
import { TERRAIN_WORKER } from './worker.gen.js';
import { setGroundImages } from '../src/render/groundtex.js';
import { Environment } from '../src/flight/environment.js';
import { FlightModel, Formation, HOVER_CLASSES, emptyControls } from '../src/flight/flightmodel.js';
import { ViewRig, VIEWS } from '../src/flight/views.js';
import { Input, schemeFor, readControls } from '../src/input/controls.js';
import { CraftCatalog, MPH, FT } from '../src/craft/catalog.js';
import { buildHull } from '../src/craft/hullkit.js';
import '../src/craft/reported.js';
import { createTheater } from './theater.js';
import { createMeet } from '../src/meet/meet.js';
import { buildAlien } from '../src/alien/alienkit.js';

const $ = (id) => document.getElementById(id), stage = $('stage'), canvas = $('view'), ui = $('ui'), hud = $('hud'), msg = $('msg'), Q = new URLSearchParams(location.search);
const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const b64 = (s) => { const bin = atob(s), u = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i); return u; };
const said = (v) => v && !/^not stated$/i.test(v);

// ---------------------------------------------------------------- save (kept small; survives a missing or full store)
const KEY = 'unidentified-test-flight-v1';
const save = Object.assign({ pilot: null, craft: 'tic-tac', drive: 'origin', best: {}, voyages: {}, flown: {}, places: {}, medals: {}, settings: { size: 'half', res: 'auto', quality: 'medium', stars: false, noon: true, look: 2 } }, (() => { try { return JSON.parse(localStorage.getItem(KEY)) || {}; } catch { return {}; } })());
const persist = () => { try { localStorage.setItem(KEY, JSON.stringify(save)); } catch { /* play on without saving */ } };
const set = save.settings; if (set.look !== 2) Object.assign(set, { res: 'auto', quality: 'medium', look: 2 });      // saves from before the visual upgrade
 for (const k of ['size', 'res', 'quality']) if (Q.get(k)) set[k] = Q.get(k);

// ---------------------------------------------------------------- window: half the screen, drawn with a third-screen's pixels
const SIZES = { third: 1 / 3, half: 1 / 2, twothirds: 2 / 3, full: 1 };
let pipeline = null, watchCap = 0, scaleDown = 1, auto = { k: 0.667, top: 1, up: 0, down: 0 };
function layout() {
  window.Box || (window.Box = { get third() { return set.size !== 'full'; }, set(v) { set.size = v ? 'half' : 'full'; dispatchEvent(new Event('resize')); } }, document.addEventListener('fullscreenchange', () => dispatchEvent(new Event('resize'))));   // for the Big picture and Full screen buttons (games/shared/screen.js)
  const f = SIZES[set.size] || 0.5, full = set.size === 'full' || !!document.fullscreenElement;
  stage.style.width = (full ? window.innerWidth : Math.max(520, Math.round(window.innerWidth * f))) + 'px'; stage.style.height = (full ? window.innerHeight : Math.max(300, Math.round(window.innerHeight * f))) + 'px';
  if (!pipeline) return;
  const r = RESOLUTIONS[set.res], dpr = Math.min(window.devicePixelRatio || 1, 2) * scaleDown, fast = set.res === 'fast';
  const a = stage.clientWidth / stage.clientHeight, w = r ? r[0] : Math.round((fast ? window.innerWidth / 3 : stage.clientWidth * (set.res === 'auto' ? auto.k : 1)) * dpr);
  let W = Math.max(320, w), H = Math.max(180, r ? r[1] : Math.round(w / a)); if (watchCap && H > watchCap) { W = Math.round((W * watchCap) / H); H = watchCap; }      // a camera records a fixed number of lines, however big the window is
  pipeline.setResolution(W, H);
}

async function main() {
  layout();
  const { textures, heightMaps, images } = await loadMaps(ASSETS.maps, ['earth_height', 'moon_height', 'mars_height']);
  const stars = new StarCatalog(new Float32Array(b64(ASSETS.stars).buffer), ASSETS.starsMeta), universe = new Universe(ASSETS.galaxies), world = new World({ universe, stars });
  pipeline = new Pipeline(canvas, { quality: QUALITY[set.quality] ? set.quality : 'low' }); layout(); window.addEventListener('resize', layout);
  { const gl = pipeline.renderer.getContext(), x = gl.getExtension('WEBGL_debug_renderer_info'), gpu = String(gl.getParameter(x ? x.UNMASKED_RENDERER_WEBGL : gl.RENDERER)), soft = /swiftshader|llvmpipe|software|basic render/i.test(gpu); window.__gpu = gpu; setGroundSharpness(Q.has('aniso') ? +Q.get('aniso') : soft ? 2 : Math.min(set.quality === 'low' ? 8 : 16, pipeline.renderer.capabilities.getMaxAnisotropy())); setGroundImages({ color: images.ground_color, normal: images.ground_normal }, { size: set.quality === 'low' ? 512 : 1024, anisotropy: Q.has('aniso') ? +Q.get('aniso') : soft ? 1 : Math.min(set.quality === 'low' ? 8 : 16, pipeline.renderer.capabilities.getMaxAnisotropy()) }); }
  const director = new Director({ pipeline, world, textures, heightMaps, crew: new BuildCrew(TERRAIN_WORKER, heightMaps, clamp((navigator.hardwareConcurrency || 4) - 2, 1, 4)) }), env = new Environment(world, director.surfaceFor);
  const craftCat = new CraftCatalog(ASSETS.craft), input = new Input(window); input.attachPointer(canvas);
  const rig = new ViewRig(), ctlState = {}, sight = [...ASSETS.sightings.official, ...ASSETS.sightings.other, ...(ASSETS.sightings.cases || [])], aliens = ASSETS.aliens;
  let fm, hull, members = [], formation = null, figure = null, lost = false, screen = 'title', mission = null, showKeys = true, target = null, camIdx = 0, toastT = 0;
  canvas.addEventListener('webglcontextlost', (e) => { e.preventDefault(); lost = true; msg.textContent = 'The graphics card reset. Reloading…'; });
  canvas.addEventListener('webglcontextrestored', () => location.reload());
  director.setConstellations(set.stars);
  const CAMS = [['normal', 'Eye'], ['ir-white', 'Infrared white-hot'], ['ir-black', 'Infrared black-hot'], ['swir', 'Short-wave infrared'], ['nvg', 'Night vision'], ['film', '16 mm film'], ['handheld', 'Hand-held']];
  function setCam(i) { camIdx = (i + CAMS.length) % CAMS.length; const v = CAMS[camIdx][0], ir = v.startsWith('ir') || v === 'swir'; pipeline.setSensor(v.startsWith('ir') ? 'ir' : v, { polarity: v === 'ir-black' ? 'black' : 'white', reticle: v !== 'normal' && v !== 'film' && v !== 'handheld' }); if (hull) { hull.setThermal(ir ? 'ir' : null); for (const m of members) m.setThermal(ir ? 'ir' : null); } }
  const toast = (t, secs = 4) => { $('toast').textContent = t; $('toast').style.display = 'block'; toastT = secs; };

  // ---------------------------------------------------------------- craft and pilot
  // "Glare or light patch" is not a craft in the workbook: here it is the lamp you move past the lens to recreate it.
  const flyable = (spec) => spec.flightClass !== 'none' ? spec : { ...spec, shape: 'glow-sphere', size: { diameter: 0.15 }, lights: ['white'], flightClass: 'omni', flight: { ...spec.flight, cruise: 2, top: 4, accel: 5, turn: 5, climb: 2, ceiling: 300, hovers: true, turnAround: 3 } };
  function setCraft(id, drive = save.drive) {
    const spec = flyable(craftCat.get(id) || craftCat.list[0]), keep = fm ? { pos: fm.pos.clone(), heading: fm.heading } : null;
    if (hull) { pipeline.scene.remove(hull.object); hull.dispose(); } for (const m of members) { pipeline.scene.remove(m.object); m.dispose(); } members = []; formation = null;
    const pilot = save.pilot ? aliens.find((a) => a.id === save.pilot) : null;
    fm = new FlightModel(spec, { drive, pilot: pilot ? pilot.body.pilot : null }); hull = buildHull(spec); pipeline.scene.add(hull.object);
    if (spec.members) { formation = new Formation(spec.members, { spacing: Math.max(hull.radius * 3, 2), pattern: spec.flightClass === 'flock' ? 'vee' : 'trio' }); for (let i = 1; i < spec.members; i++) { const h = buildHull(spec); pipeline.scene.add(h.object); members.push(h); } }
    if (keep) { fm.place(keep.pos, env, keep.heading); if (formation) formation.reset(fm); }
    setCam(camIdx);
  }
  // sound, dust and spray, the cockpit, and getting out to walk
  const sound = new Sound({ off: 0, quiet: 0.25, normal: 0.6, loud: 1 }[set.sound] ?? 0.6), fx = new FlightEffects(pipeline.scene), EYE = new Vector3(), SEAT = 1.7, gcol = [0.4, 0.35, 0.28]; let cabin = null, foot = null, gcT = 0;
  const cabinStyle = () => (fm.drive === 'origin' || ['field', 'omni', 'disc', 'vectored'].includes(fm.cls) ? 'field' : 'aircraft');
  function setCabin(on) { if (!on) { if (cabin) cabin.group.visible = false; return; } const st = cabinStyle(); if (!cabin || cabin.style !== st) { if (cabin) cabin.dispose(); cabin = new Cockpit(st); cabin.group.scale.setScalar(SEAT); pipeline.scene.add(cabin.group); } cabin.group.visible = true; }
  function toggleFoot() {
    const e = env.sample(fm.pos);
    if (foot) { const d = foot.p.clone().applyQuaternion(e.body.quat).add(e.body.pos).distanceTo(fm.pos); if (d > hull.radius + 9) { toast('Walk back to your craft first: ' + formatDistance(d) + ' away', 2.5); return; } foot = null; rig.setMode('chase'); sound.hit('thud', 0.4); return; }
    if (!figure || !e.body || !(e.clearance < hull.radius * 1.6 + 7) || e.overWater || fm.vs.length() > 4) { toast('To get out: hover or land just above solid ground, then stop', 3); return; }
    const inv = tq2.copy(e.body.quat).invert(), side = new Vector3(1, 0, 0).applyQuaternion(fm.quat); side.addScaledVector(e.up, -side.dot(e.up)).normalize();
    foot = { body: e.body, p: fm.pos.clone().addScaledVector(side, hull.radius * 0.9 + 1.6).sub(e.body.pos).applyQuaternion(inv), craft: fm.pos.clone().sub(e.body.pos).applyQuaternion(inv), craftQ: fm.quat.clone().premultiply(inv), yaw: 0, face: 0, vy: 0, air: false, speed: 0, step: 0, pitch: 0.16, turn: 0, first: true }; const g = e.gravity.length() / 9.81; toast(`On foot · gravity ${g < 0.1 ? g.toFixed(3) : g.toFixed(2)} g · B to get back in`, 4); sound.hit('thud', 0.5);
  }
  const tq2 = new Quaternion(), fp = new Vector3(), fup = new Vector3(), ff = new Vector3(), fr = new Vector3(), fenv = {}, fm4 = new Matrix4(), fc = new Vector3();
  function walk(dt) {      // third-person walking under the gravity of whatever world this is
    const B = world.system && world.system.get(foot.body.def.id); if (!B) { foot = null; return; } foot.body = B; const H = figure.heightM, g = input.gamepad ? input.gamepad() : null;
    fm.pos.copy(foot.craft).applyQuaternion(B.quat).add(B.pos); fm.quat.copy(foot.craftQ).premultiply(B.quat); fm.vs.set(0, 0, 0); if (fm.vel) fm.vel.copy(env.sample(fm.pos).frameVel);
    const K = (c) => (input.keys.has(c) ? 1 : 0); if (input.mouse.down) { foot.yaw -= input.mouse.dx * 0.005; foot.pitch = clamp(foot.pitch + input.mouse.dy * 0.004, -0.35, 1.2); } foot.yaw -= ((K('ArrowRight') - K('ArrowLeft')) + (g ? g.rx : 0)) * dt * 2; foot.pitch = clamp(foot.pitch + ((K('ArrowDown') - K('ArrowUp')) + (g ? g.ry : 0)) * dt * 1.2, -0.35, 1.2);
    const x = clamp(K('KeyD') - K('KeyA') + (g ? g.lx : 0), -1, 1), z = clamp(K('KeyW') - K('KeyS') - (g ? g.ly : 0), -1, 1), m = Math.min(Math.hypot(x, z), 1), run = K('ShiftLeft') || K('ShiftRight') || (g && g.rb) ? 1 : 0;
    fp.copy(foot.p).applyQuaternion(B.quat).add(B.pos); const e = env.sample(fp, fenv); fup.copy(e.up); const G = e.gravity.length(), pace = Math.sqrt(H / 1.75) * (run ? 4.2 : 1.55) * clamp(Math.pow(G / 9.81, 0.25), 0.55, 1.15);
    ff.set(0, 1, 0).applyQuaternion(B.quat); if (Math.abs(ff.dot(fup)) > 0.98) ff.set(1, 0, 0).applyQuaternion(B.quat); ff.addScaledVector(fup, -ff.dot(fup)).normalize().applyAxisAngle(fup, foot.yaw); fr.crossVectors(ff, fup);      // camera forward and right on the ground
    foot.speed += (m * pace - foot.speed) * (1 - Math.exp(-dt * 7)); if (m > 0.1) { const want = Math.atan2(-x, z) + foot.yaw; let d = (want - foot.face + Math.PI * 3) % (Math.PI * 2) - Math.PI; foot.face += d * (1 - Math.exp(-dt * 9)); }
    fc.copy(ff).applyAxisAngle(fup, foot.face - foot.yaw); fp.addScaledVector(fc, foot.speed * dt); const c = env.sample(fp, fenv).altitude; if (!foot.air && input.pressed.has('Space') || (g && g.a && !foot.air)) { foot.vy = Math.sqrt(2 * 9.81 * 0.36 * H) * 0.72; foot.air = true; }
    if (foot.air || c > 0.06 * H) { foot.vy -= G * dt; fp.addScaledVector(fup, foot.vy * dt); const c2 = c + foot.vy * dt; if (c2 <= 0 && foot.vy <= 0) { fp.addScaledVector(fup, -c2); if (foot.air) sound.hit('step', clamp(-foot.vy / 2, 0.4, 1.4)); foot.air = false; foot.vy = 0; } else foot.air = true; } else { fp.addScaledVector(fup, -c); foot.vy = 0; }
    foot.step += foot.speed * dt / (H * 0.36); if (foot.step > 1) { foot.step = 0; if (!foot.air) { sound.hit('step', run ? 0.8 : 0.45); fx.puff(fp, B, director.state.up || fup, gcol, H * 0.12); } }
    if (foot.first) { fc.copy(fm.pos).sub(fp); fc.addScaledVector(fup, -fc.dot(fup)).normalize(); foot.yaw = foot.face = Math.atan2(-fc.dot(fr), fc.dot(ff)); foot.first = false; }
    foot.p.copy(fp).sub(B.pos).applyQuaternion(tq2.copy(B.quat).invert());
    const D = H * 2.5 * rig.zoom, cp = Math.cos(foot.pitch), tgt = fc.copy(fp).addScaledVector(fup, H * 0.78); rig.pos.copy(tgt).addScaledVector(ff, -D * cp).addScaledVector(fr, H * 0.25).addScaledVector(fup, D * Math.sin(foot.pitch)); const cc = env.sample(rig.pos, fenv).altitude; if (cc < H * 0.14) rig.pos.addScaledVector(fup, H * 0.14 - cc);
    tgt.addScaledVector(fr, H * 0.25); rig.quat.setFromRotationMatrix(fm4.lookAt(rig.pos, tgt, fup)); rig.fov = 58;
  }
  function setFigure(id) { if (figure) { pipeline.scene.remove(figure.object); figure.dispose(); figure = null; } const a = aliens.find((x) => x.id === id); if (!a) return; figure = buildAlien(a.body, { id: a.id, faceSeen: !a.filled.includes('eyes'), quality: { low: 0.8, medium: 1, high: 1.15, ultra: 1.3 }[set.quality] || 1 }); figure.data = a; pipeline.scene.add(figure.object); }

  // ---------------------------------------------------------------- places
  function toSol() { if (world.galaxy !== universe.milkyWay || !world.system || !world.system.starRecord.isSol) { world.galaxy = universe.milkyWay; world.anchor.copy(universe.solG); world.enterSystem(world.sol, new Vector3()); } }
  // hour: angle of the sun from noon (+ morning, - afternoon), or { el, side }: the height of the sun above the horizon in degrees, near an equinox
  function atBody(bodyId, lat, lon, alt, heading = 0.6, hour = 0.55, force = false) { const day = set.noon || force;
    toSol(); world.system.update(world.time); const el = hour && hour.el !== undefined ? hour : null; if (el) hour = el.side * 1.6;
    if (day && (bodyId === 'earth' || bodyId === 'mars') && Math.abs(lat) > 12) {      // the time of year with the best light for this side of the Equator
      const t0 = world.time, e = world.system.get(bodyId), mon = bodyId === 'mars' ? 57.25 : 30.44; let best = -9, bt = t0; for (let k = -6; k < 6; k++) { world.time = t0 + k * mon * 86400; world.system.update(world.time); const c = world.system.star.pos.clone().sub(e.pos).normalize(), v = c.dot(new Vector3(0, 1, 0).applyQuaternion(e.quat)) * Math.sign(lat) - Math.abs(k) * 0.004; const q = el ? -Math.abs(v) : Math.min(v, 0.30); if (q > best) { best = q; bt = world.time; } } world.time = bt; world.system.update(world.time); }
    if (el) { const b0 = world.system.get(bodyId), sd = world.system.star.pos.clone().sub(b0.pos).normalize().dot(new Vector3(0, 1, 0).applyQuaternion(b0.quat)), cd = Math.sqrt(1 - sd * sd); hour = el.side * Math.acos(clamp((Math.sin(el.el * DEG) - Math.sin(lat * DEG) * sd) / (Math.cos(lat * DEG) * cd), -1, 1)); }
    if (day) { const b0 = world.system.get(bodyId), rate = (b0.def.rot ? b0.def.rot.Wrate : 360) * DEG / 86400, pole = new Vector3(0, 1, 0).applyQuaternion(b0.quat);
      for (let i = 0; i < 3; i++) { const a = latLonToDir(lat, lon).applyQuaternion(b0.quat), c = world.system.star.pos.clone().sub(b0.pos).normalize(); a.addScaledVector(pole, -a.dot(pole)).normalize(); c.addScaledVector(pole, -c.dot(pole)).normalize();
        world.time += (Math.atan2(new Vector3().crossVectors(a, c).dot(pole), a.dot(c)) - hour) / rate; world.system.update(world.time); } }
    const b = world.system.get(bodyId), d = latLonToDir(lat, lon), surf = director.surfaceFor(b.def), ground = Math.max(surf.height(d.x, d.y, d.z, 1), surf.hasOcean ? surf.seaLevel : -1e9);
    fm.place(b.pos.clone().addScaledVector(d.applyQuaternion(b.quat), b.def.radius + ground + alt), env, heading); if (formation) formation.reset(fm); rig.setMode(rig.mode);
  }
  const HOME = EARTH_SITES[0];                       // the hangar: Mojave Desert
  // the hundred measured places: tell the engine to lay real ground, then start there
  const RAD_OF = { earth: 6.371e6, moon: 1.7374e6, mars: 3.3895e6 }, siteData = (id) => (ASSETS.sites || {})[id];
  const goSite = (s, over = {}) => { const st = { ...siteStart(s, RAD_OF[s.body]), ...over }; if (!over.heading) st.heading -= 0.17;      // the landmark stands beside the craft, not behind it
    let sun = s.sun || 0; { const az = (sun > 0 ? 270 : 90) * DEG, off = Math.abs(((st.heading - az + 3 * Math.PI) % (2 * Math.PI)) - Math.PI); if (off < 0.95 && Math.abs(sun) > 1) sun = -sun; }      // never straight into the sun
    atBody(s.body, st.lat, st.lon, st.alt, st.heading, -(sun / 12) * Math.PI); };
  const nearSites = (body, dir, km) => SITES.filter((s) => s.body === body && siteData(s.id)).map((s) => ({ s, d: Math.acos(clamp(latLonToDir(s.lat, s.lon).dot(dir), -1, 1)) * RAD_OF[body] / 1000 })).filter((q) => q.d < km).sort((a, b) => a.d - b.d);
  const placeOf = (id) => SITES.find((s) => s.id === id), freeAt = (s) => ({ kind: 'free', id: 'free', name: s.name, brief: s.fact, site: s, go: () => goSite(s), drive: save.drive });
  async function flyTo(s, extra = {}) { msg.textContent = 'Laying the ground…'; if (siteData(s.id)) await director.loadPlace(s, siteData(s.id)); msg.textContent = ''; startMission({ ...freeAt(s), craft: save.craft, ...extra }); }
  const DEST = [
    ...EARTH_SITES.filter((s) => !['himalaya', 'hawaii'].includes(s.id)).map((s) => ({ group: 'Earth', label: s.name, go: () => atBody('earth', s.lat, s.lon, s.alt ?? 800, s.heading), body: 'earth' })),
    { group: 'Earth', label: 'Low Earth orbit', go: () => atBody('earth', 30, -60, 400e3), body: 'earth' },
    ...MOON_SITES.filter((s) => s.id !== 'tranquility').map((s) => ({ group: 'Moon', label: s.name, go: () => atBody('moon', s.lat, s.lon, s.alt ?? 1200, s.heading, 1.0), body: 'moon' })),
    ...MARS_SITES.filter((s) => s.id !== 'marineris').map((s) => ({ group: 'Mars', label: s.name, go: () => atBody('mars', s.lat, s.lon, s.alt ?? 2500, s.heading, 0.85), body: 'mars' })),
    ...[['mercury', 6e6], ['venus', 1.4e7], ['jupiter', 2.2e8], ['io', 5e6], ['europa', 4e6], ['ganymede', 6e6], ['saturn', 2.6e8], ['titan', 6e6], ['uranus', 9e7], ['neptune', 9e7], ['pluto', 3e6]].map(([id, alt]) => ({ group: 'Solar system', label: id[0].toUpperCase() + id.slice(1), go: () => atBody(id, 20, 30, alt), body: id })),
    ...[['Rigil Kentaurus', 'Alpha Centauri'], ['Sirius', 'Sirius'], ['Vega', 'Vega'], ['Aldebaran', 'Aldebaran'], ['Alcyone', 'Pleiades (Alcyone)'], ['Antares', 'Antares'], ['Thuban', 'Alpha Draconis (Thuban)'], ['Betelgeuse', 'Betelgeuse (Orion)']].map(([n, l]) => ({ group: 'Stars', label: l, star: stars.find(n) })).filter((d) => d.star != null),
    ...universe.named.filter((g) => g.id !== 'milkyway').map((g) => ({ group: 'Galaxies', label: `${g.name} · ${g.distanceMly < 1 ? (g.distanceMly * 1000).toFixed(0) + ' thousand ly' : g.distanceMly + ' million ly'}`, galaxy: g.id })),
  ];
  // vector from the camera to a navigation target, in metres (universe axes)
  function targetVector(t, camLocal, out) {
    if (t.ring) return out.copy(t.ring).applyQuaternion(t.on.quat).add(t.on.pos).sub(camLocal);
    if (t.body && world.system && world.system.get(t.body)) return out.copy(world.system.get(t.body).pos).sub(camLocal);
    if (t.body) return out.copy(universe.solG).sub(world.anchor).sub(camLocal);              // back toward the Sun
    if (t.star != null) return out.copy(stars.position(t.star)).multiplyScalar(3.0856775814913673e16).add(universe.solG).add(universe.milkyWay.upos).sub(world.galaxy.upos).sub(world.anchor).sub(camLocal);
    const g = universe.galaxy(t.galaxy); return world.toGalaxyPoint(camLocal, g, new Vector3(), out);
  }

  // ---------------------------------------------------------------- missions
  const row = () => fm.spec.sheet?.flight || {}, num = (v) => (typeof v === 'number' ? v : null);
  function testCards(spec) {
    const f = spec.flight || {}, hov = HOVER_CLASSES.has(spec.flightClass), out = [];
    const T = (id, name, brief, init, tick) => out.push({ id, kind: 'test', name, brief, init, tick, drive: 'asBuilt' });
    if (spec.flightClass === 'balloon') T('drift', 'Ride the wind', 'Climb 300 m with ballast (R), then let the wind carry you 500 m from the release point. There is no sideways steering.', (m) => { m.h0 = fm.telemetry.altitudeMSL; }, (m) => { const d = m.rel.length(), up = fm.telemetry.altitudeMSL - m.h0; return { p: Math.min(1, up / 300) * 0.5 + Math.min(1, d / 500) * 0.5, done: up >= 300 && d >= 500 }; });
    else if (spec.flightClass === 'rocket') T('orbit', 'Reach orbit', 'Full throttle (+). Hands off, the guidance flies the turn for you; touch the stick and it is yours. Pass 100 km high at 7 km/s or more.', () => {}, () => ({ p: Math.min(1, fm.telemetry.altitudeMSL / 1e5) * 0.5 + Math.min(1, fm.vs.length() / 7000) * 0.5, done: fm.telemetry.altitudeMSL > 1e5 && fm.vs.length() > 7000 }));
    else {
      if (hov) T('hover', 'Hold a hover', 'Stay within 5 m of where you start for 20 seconds.', (m) => { m.t = 0; }, (m, dt) => { m.t = m.rel.length() < 5 ? m.t + dt : 0; return { p: m.t / 20, done: m.t >= 20 }; });
      else T('level', 'Hold height', 'Hold within 30 m of your starting height for 30 seconds.', (m) => { m.t = 0; m.h0 = fm.telemetry.altitudeMSL; }, (m, dt) => { m.t = Math.abs(fm.telemetry.altitudeMSL - m.h0) < 30 ? m.t + dt : 0; return { p: m.t / 30, done: m.t >= 30 }; });
      if (f.top) T('speed', 'Top speed run', `Reach ${formatSpeed(f.top * 0.97)}. Workbook top speed: ${row()['Top speed (mph)'] ?? Math.round(f.top / MPH)} mph.`, () => {}, () => ({ p: fm.telemetry.airspeed / (f.top * 0.97), done: fm.telemetry.airspeed >= f.top * 0.97 }));
      if (f.turn) T('turn', 'Turn around', `Reverse your heading. Workbook time at cruise: ${num(f.turnAround) ? f.turnAround.toFixed(1) + ' s' : 'not given'}.`, (m) => { m.h = fm.heading; m.sum = 0; }, (m) => { let d = fm.heading - m.h; m.h = fm.heading; m.sum += d; return { p: Math.abs(m.sum) / Math.PI, done: Math.abs(m.sum) >= Math.PI }; });
      if (f.ceiling && f.climb) T('climb', 'Climb', `Climb ${formatDistance(Math.min(f.ceiling * 0.6, 1500))} above your start. Workbook ceiling: ${Math.round(f.ceiling / FT).toLocaleString()} ft.`, (m) => { m.h0 = fm.telemetry.altitudeMSL; m.goal = Math.min(f.ceiling * 0.6, 1500); }, (m) => ({ p: (fm.telemetry.altitudeMSL - m.h0) / m.goal, done: fm.telemetry.altitudeMSL - m.h0 >= m.goal }));
    }
    return out;
  }
  const VOYAGES = [
    { id: 'space', name: 'Leave the air', brief: 'Climb above 100 km.', check: () => fm.telemetry.body === 'Earth' && fm.telemetry.altitudeMSL > 1e5 },
    { id: 'moon', name: 'Reach the Moon', brief: 'Fly to within 5,000 km of the Moon.', check: () => fm.telemetry.body === 'Moon' && fm.telemetry.altitudeMSL < 5e6, target: { body: 'moon' } },
    { id: 'mars', name: 'Reach Mars', brief: 'Fly to within 20,000 km of Mars.', check: () => fm.telemetry.body === 'Mars' && fm.telemetry.altitudeMSL < 2e7, target: { body: 'mars' } },
    { id: 'saturn', name: 'See the rings', brief: 'Fly to within 500,000 km of Saturn.', check: () => fm.telemetry.body === 'Saturn' && fm.telemetry.altitudeMSL < 5e8, target: { body: 'saturn' } },
    { id: 'heliopause', name: 'Leave the solar system', brief: 'Travel more than 150 AU from the Sun.', check: () => world.system && world.system.starRecord.isSol && fm.pos.distanceTo(world.system.origin) > 150 * AU },
    { id: 'star', name: 'Reach another star', brief: 'Arrive at any other star system.', check: () => world.system && !world.system.starRecord.isSol },
    { id: 'galaxy', name: 'Reach another galaxy', brief: 'Cross to any galaxy beyond the Milky Way.', check: () => world.galaxy !== universe.milkyWay },
  ];
  function startMission(m) {
    mission = { ...m, time: 0, done: false, failed: false, progress: null, rel: new Vector3(), s: {}, fromHangar: !m.go && m.kind !== 'sighting' };
    toastT = 0; $('toast').style.display = 'none'; endRun();
    if (m.craft && m.craft !== fm.spec.id) { save.craft = m.craft; setCraft(m.craft, m.drive || save.drive); } else setCraft(save.craft, m.drive || save.drive);
    const above = m.kind === 'sighting' && /(above|over) (the )?cloud/i.test(m.sighting.description || ''); director.cloudMore = above ? 0.55 : m.site ? m.site.clouds ?? -0.14 : 0;      // the account says there was a deck below
    foot = null; if (save.pilot && (!figure || figure.data.id !== save.pilot)) setFigure(save.pilot); target = m.target || null; rig.setMode('chase'); rig.zoom = 1; rig.yaw = 0; rig.pitch = 0.18;
    if (m.kind === 'sighting') { const s = m.sighting, p = s.site.precision;
      if (p === 'orbit') atBody('earth', 0, -30, 400e3); else if (p === 'space') atBody('earth', 0, -30, 1.9e8); else atBody('earth', s.site.lat ?? 28, s.site.lon ?? -45, s.altitudeM ?? (above ? 11200 : 2500));
      setCam(s.sensor === 'ir' && /\b(dark|black)\b/i.test(s.description || '') ? 2 : Math.max(0, ['video', 'ir', 'x', 'swir', 'nvg', 'film', 'handheld'].indexOf(s.sensor))); if (s.sensor === 'ir' || s.sensor === 'swir') rig.setMode('sensor'); else if (s.sensor === 'handheld' || s.sensor === 'film') rig.setMode('ground');
    } else if (m.go) { m.go(); setCam(0); } else { const start = fm.spec.flightClass === 'rocket' ? 1 : HOVER_CLASSES.has(fm.spec.flightClass) || fm.spec.flightClass === 'balloon' ? 30 : 1200; atBody('earth', HOME.lat, HOME.lon, m.drive === 'origin' ? 30 : start); setCam(0); }
    mission.start = fm.pos.clone(); mission.body = env.sample(fm.pos).body; mission.startRel = mission.body ? fm.pos.clone().sub(mission.body.pos).applyQuaternion(mission.body.quat.clone().invert()) : null;
    if (m.init) m.init(mission.s); save.flown[fm.spec.id] = true; persist(); if (m.kind === 'rings') startRun(m.site); show('flight');
  }
  // ring races and the explorer log
  let run = null; const craftBody = new Vector3(), runSpeed = () => (fm.drive === 'origin' ? 200 : Math.min(fm.f.cruise || 40, 200)), endRun = () => { if (run) { run.dispose(); run = null; } };
  function startRun(s) {
    endRun(); const body = world.system.get(s.body), surf = director.surfaceFor(body.def), all = (heightMaps.$places || {})[s.body] || [], fr = all.find((p) => p.id === s.id) || new Place(s, { f: [1e3, 2, 0, 1], w: [2e3, 2, 0, 1] }, { f: new Uint8Array(4), w: new Uint8Array(4) }, RAD_OF[s.body]);
    run = new RingRun(pipeline.scene, s, fr, surf, RAD_OF[s.body], Math.max(hull.radius * 3.2, 26)); const p0 = run.pts[0], p1 = run.pts[1], dir = p1.clone().sub(p0).normalize(), at = p0.clone().addScaledVector(dir, -Math.max(260, run.radius * 7)), up0 = at.clone().normalize(); const g = Math.max(surf.height(up0.x, up0.y, up0.z, 2), surf.hasOcean ? surf.seaLevel : -1e9) + RAD_OF[s.body] + 30 + hull.radius; if (at.length() < g) at.setLength(g);
    fm.place(at.applyQuaternion(body.quat).add(body.pos), env, 0); const e = env.sample(fm.pos), to = p0.clone().applyQuaternion(body.quat).add(body.pos).sub(fm.pos), east = new Vector3(0, 1, 0).applyQuaternion(body.quat).cross(e.up).normalize(), north = new Vector3().crossVectors(e.up, east); fm.place(fm.pos.clone(), env, Math.atan2(to.dot(east), to.dot(north))); if (formation) formation.reset(fm); if (fm.drive === 'origin') fm.speedSetting = clamp(Math.cbrt(170 / Math.max(e.nearestDistance * 0.55, 60)), 0.2, 1); rig.setMode(rig.mode);
  }
  function tickPlaces(dt) {
    const e = env.sample(fm.pos); if (!e.body || !RAD_OF[e.body.def.id]) return; craftBody.copy(fm.pos).sub(e.body.pos).applyQuaternion(tq2.copy(e.body.quat).invert());
    if ((tickPlaces.t = (tickPlaces.t || 0) - dt) < 0) { tickPlaces.t = 0.5; for (const { s, d } of nearSites(e.body.def.id, craftBody.clone().normalize(), 200)) if (!save.places[s.id] && d < Math.max(1.2, s.view[1] * 0.45) && e.altitude < Math.max(3000, s.view[2] * 2.5)) { save.places[s.id] = 1; persist(); const n = SITES.filter((q) => save.places[q.id]).length; toast(`Found: ${s.name} · ${n} of ${SITES.length}\n${s.fact}`, 9); sound.hit('ring'); break; } }
    if (!run) { if (mission && mission.kind === 'rings' && mission.done) target = null; return; }
    const r = run.tick(dt, craftBody), left = run.pts.length - run.i; target = left ? { label: `Ring ${run.i + 1} of ${run.pts.length}`, ring: run.pts[run.i], on: e.body } : null; if (mission) mission.progress = run.i / run.pts.length;
    if (r === 'pass') { sound.hit('ring'); if (run.i === 1) toast('Clock running', 1.2); }
    if (r === 'done') { const t = +run.time.toFixed(1), v = runSpeed(), m = run.medal(t, v), key = `${run.site.id}:${fm.drive === 'origin' ? 'origin' : fm.spec.id}`, old = save.medals[key], rank = { gold: 3, silver: 2, bronze: 1 }; if (!old || t < old.t) save.medals[key] = { t, m: m || (old && old.m) || null }; persist(); sound.hit('done'); const p = run.par(v); toast(`${m ? m[0].toUpperCase() + m.slice(1) + ' medal' : 'Finished'} · ${t} s${old ? ` · best ${Math.min(old.t, t)} s` : ''}\nGold ${p[0].toFixed(0)} s · silver ${p[1].toFixed(0)} s · bronze ${p[2].toFixed(0)} s`, 9); void rank; mission.done = true; mission.progress = 1; endRun(); }
  }
  function tickMission(dt) {
    if (fm.telemetry.event === 'stage') { fm.telemetry.event = null; toast('Stage one away. Second engine lit.', 3); sound.hit('thud'); } if (fm.telemetry.stall && !tickMission.st) toast('STALL: nose down, add speed', 2); tickMission.st = fm.telemetry.stall;
    tickPlaces(dt);
    if (!mission) return;
    mission.time += dt;
    // voyages only count when flown all the way from the hangar
    for (const v of VOYAGES) if (mission.fromHangar && !save.voyages[v.id] && fm.drive === 'origin' && v.check()) { save.voyages[v.id] = Math.round(mission.time); persist(); toast(`Voyage logged: ${v.name}`); }
    if (mission.kind === 'rings' || mission.done) return;
    if (mission.body && mission.startRel) mission.rel.copy(fm.pos).sub(mission.body.pos).applyQuaternion(mission.body.quat.clone().invert()).sub(mission.startRel); mission.s.rel = mission.rel;
    let r = null;
    if (mission.kind === 'test') r = mission.tick(mission.s, dt);
    else if (mission.kind === 'sighting') {                 // recreate the clip: stay in the reported height band near the site for a minute
      const s = mission.sighting, band = s.altitudeM ? Math.abs(fm.telemetry.altitudeMSL - s.altitudeM) < Math.max(s.altitudeM * 0.5, 150) : true, nearSite = mission.rel.length() < 20000;
      mission.s.t = (mission.s.t || 0) + (band && nearSite && !fm.failed ? dt : 0); const need = clamp(s.lengthSeconds || 60, 20, 90); r = { p: mission.s.t / need, done: mission.s.t >= need };
    }
    if (fm.failed && mission.kind !== 'free') { mission.done = true; mission.failed = true; toast(`Test ended: ${fm.failed}. ${row()['If steering fails'] || ''}\nEsc for the menu.`, 8); return; }
    if (r) { mission.progress = clamp(r.p, 0, 1); if (r.done) { mission.done = true; const key = `${fm.spec.id}:${mission.id}`, t = +mission.time.toFixed(1); if (!save.best[key] || t < save.best[key]) save.best[key] = t; persist(); toast(`${mission.name} — passed in ${t} s\nEsc for the menu, or keep flying.`, 8); } }
  }

  // ---------------------------------------------------------------- screens
  let pickPlace = SITES[0].id, placeGroup = '';
  const placeCard = (s) => { const bod = { earth: 'Earth', moon: 'The Moon', mars: 'Mars' }[s.body], ll = `${Math.abs(s.lat).toFixed(3)}° ${s.lat < 0 ? 'S' : 'N'}, ${Math.abs(s.lon).toFixed(3)}° ${s.lon < 0 ? 'W' : 'E'}`, best = Object.entries(save.medals).filter(([k]) => k.startsWith(s.id + ':')).sort((a, b) => a[1].t - b[1].t)[0], hi = (ASSETS.sites || {})[s.id];
    return `<div class="info"><h3>${esc(s.name)}</h3><span class="tag">${bod}</span><span class="tag">${esc(s.region)}</span>${save.places[s.id] ? '<span class="tag">Found</span>' : ''}<p style="margin:5px 0">${esc(s.fact)}</p><dl><dt>Position</dt><dd>${ll}</dd>${hi && hi.top != null ? `<dt>Highest ground near it</dt><dd>${Math.round(hi.top).toLocaleString()} m (${Math.round(hi.top / FT).toLocaleString()} ft)</dd>` : ''}<dt>Ground</dt><dd>${s.body === 'earth' ? 'Measured elevation, about 90 m grid' : s.body === 'moon' ? 'NASA LRO laser altimeter, about 470 m grid' : 'NASA MOLA laser altimeter, about 460 m grid'}</dd>${best ? `<dt>Best ring race</dt><dd>${best[1].t} s${best[1].m ? ' · ' + best[1].m : ''}</dd>` : ''}</dl><p style="margin:6px 0 0;color:var(--dim)">Fly close to the landmark to log it as found. A ring race is a timed course around it.</p></div>`; };
  let craftSet = 'all', craftFind = ''; const caseIdx = new Map(sight.filter((s) => s.case).map((s) => [s.craftId, s])), caseOf = (id) => caseIdx.get(id);
  let pickFam = '', pickQ = '', missionTab = 'tests', sightType = '';
  const showcase = (what) => {             // menus keep the engine running behind them
    if (what === 'title') { atBody('earth', 24, 12, 1.15e7, 0.6, 1.15); const e = world.system.get('earth'), to = e.pos.clone().sub(fm.pos).normalize(), side = new Vector3().crossVectors(to, new Vector3(0, 1, 0)).normalize(); fm.quat.setFromUnitVectors(new Vector3(0, 0, -1), to.addScaledVector(side, -0.40).addScaledVector(new Vector3(0, 1, 0), 0.10).normalize()); rig.setMode('cockpit'); rig.yaw = 0; rig.pitch = 0.18; }
    else { const b = hull.box, up = fm.spec.flightClass === 'rocket' ? hull.spec.size.length / 2 + 2 : what === 'pilot' || b.isEmpty() ? 1.2 : -b.min.y + Math.max(0.3 * (b.max.y - b.min.y), 0.12 * hull.radius) + 0.15; atBody('earth', HOME.lat, HOME.lon, up, 0.6, 0.98); menuYaw = what === 'pilot' ? 0.42 : 0.72; }
  };
  // studio-style camera for the menus: the sun always falls across the subject from one side
  let menuYaw = 0.72, menuT = 0; const mv = new Vector3(), mt = new Vector3(), mq = new Quaternion(), mm = new Matrix4();
  function menuCamera(up, sun, dt) {
    menuT += dt; const pilot = screen === 'pilot' && figure, H = pilot ? figure.heightM : 0, asp = stage.clientWidth / stage.clientHeight, fov = 26, tn = Math.tan((fov * DEG) / 2);
    mv.copy(sun).addScaledVector(up, -sun.dot(up)).normalize().applyAxisAngle(up, menuYaw + Math.sin(menuT * 0.16) * 0.16);
    const e = env.sample(fm.pos), ground = -(e.clearance ?? 0); let dist, lift;
    if (pilot) { mt.copy(fm.pos).addScaledVector(up, ground + H * 0.5); dist = (Math.max(H, figure.spanM ? figure.spanM * 0.62 : 0) * 1.2) / 2 / tn; lift = 0.03; }
    else { const R = fm.spec.flightClass === 'rocket' ? hull.spec.size.length * 0.5 : hull.radius; mt.copy(fm.pos).addScaledVector(up, fm.spec.flightClass === 'rocket' ? 0 : ground * 0.12); dist = (R * 1.12) / tn / Math.min(1, asp * 0.42); const bx = hull.box, wide = bx.isEmpty() ? 1 : (bx.max.y - bx.min.y) / Math.max(bx.max.x - bx.min.x, bx.max.z - bx.min.z, 0.01); lift = wide < 0.3 ? 0.27 : 0.13; }
    rig.pos.copy(mt).addScaledVector(mv, dist).addScaledVector(up, dist * lift); rig.quat.setFromRotationMatrix(mm.lookAt(rig.pos, mt, up)); rig.fov = fov;
  }
  function show(name) {
    if (name !== 'roster' && name !== 'meet' && meet.state.on) meet.close();
    screen = name; input.pressed.clear(); const inFlight = name === 'flight'; ui.className = inFlight ? '' : 'on' + (name === 'title' ? ' title' : ''); hud.className = inFlight ? 'on' : ''; if (inFlight) { ui.innerHTML = ''; canvas.focus(); return; }
    const pilot = aliens.find((a) => a.id === save.pilot), spec = craftCat.get(save.craft) || craftCat.list[0];
    if (name === 'watch') { ui.className = ''; ui.innerHTML = ''; canvas.focus(); return; } if (name === 'theater') { setFigure(null); return theater.list(); }
    if (name === 'meet') { ui.className = ''; ui.innerHTML = ''; canvas.focus(); return; } if (name === 'roster') { setFigure(null); return meet.draw(); }
    if (name === 'title') { setCam(0); setFigure(null); showcase('title'); const v = Object.keys(save.voyages).length, b = Object.keys(save.best).length;
      ui.innerHTML = `<h1>Unidentified<small>Test Flight</small></h1><p>Choose one of 500 reported beings, fly ${craftCat.list.length} craft drawn from released videos and famous reports, watch or recreate ${sight.length} sightings where they happened,${ASSETS.talk ? ' sit down with any of them and ask questions,' : ''} explore 100 real places on Earth, the Moon and Mars, then leave for any galaxy.</p>
        <div class="menu"><button class="primary" data-go="${pilot ? 'craft' : 'pilot'}">${pilot ? 'Continue as ' + esc(pilot.name) : 'Start'}</button><button data-go="theater">Just watch the sightings</button>${ASSETS.talk ? '<button data-go="cells">Meet the aliens</button>' : ''}<button data-go="pilot">Choose pilot</button><button data-go="settings">Settings</button><button data-go="codex">Sources and notes</button></div>
        <p style="font-size:11px;margin-top:12px">${b} tests passed · ${Object.keys(save.places || {}).length} of ${SITES.length} places found · ${v} of ${VOYAGES.length} voyages logged · ${Object.keys(save.flown).length} of ${craftCat.list.length} craft flown</p><p style="font-size:10px;margin:2px 0 0;opacity:.75">Produced by Jack Orville Rose Jr 2026</p>`; return; }
    if (name === 'pilot') { showcase('pilot'); hull.object.visible = false; const fams = [...new Set(aliens.map((a) => a.family))];
      const list = aliens.filter((a) => (!pickFam || a.family === pickFam) && (!pickQ || a.name.toLowerCase().includes(pickQ)));
      const cur = aliens.find((a) => a.id === (ui.dataset.pick || save.pilot)) || list[0]; if (cur && (!figure || figure.data.id !== cur.id)) setFigure(cur.id);
      const i = cur ? cur.info : {}, b = cur ? cur.body : {};
      ui.innerHTML = `<div class="split three"><div class="col"><h2>Choose your pilot · ${list.length}</h2><div class="tools"><select id="fam"><option value="">All families</option>${fams.map((f) => `<option ${f === pickFam ? 'selected' : ''}>${esc(f)}</option>`).join('')}</select><input type="search" id="q" placeholder="Search" value="${esc(pickQ)}"></div>
        <div class="list">${list.map((a) => `<button data-pick="${a.id}" class="${cur && a.id === cur.id ? 'sel' : ''}">${esc(a.name)}<small>${esc(a.family)} · ${(a.body.heightM * 39.37 / 12).toFixed(1)} ft</small></button>`).join('')}</div>
        <div class="foot"><button class="primary" data-choose="${cur ? cur.id : ''}">Fly as this being</button><button data-go="title">Back</button></div></div>
        <div class="mid"></div><div class="col facts">${cur ? `<div class="info"><h3>${esc(cur.name)}</h3><span class="tag">${esc(cur.family)}</span><span class="tag">${esc(i.Height)}</span>${cur.home ? `<span class="tag">Claimed home: ${esc(cur.home.claimed)}</span>` : ''}
          <dl>${[['Features', i['Main features']], ['Wore', [[said(i['Clothing color']) ? i['Clothing color'] : '', said(i.Clothing) ? i.Clothing : ''].filter(Boolean).join(' '), said(i['Helmet or headwear']) ? i['Helmet or headwear'] : ''].filter(Boolean).join(', ')], ['Acted', i['How they act']], ['Moved', i['How they move']], ['Spoke', i['How they speak']], ['Abilities', i['Unusual abilities']], ['Seen', [i.Place, i.Country, i.Date].filter(said).join(', ')], ['Source', i.Source]].filter(([, v]) => said(v)).map(([k, v]) => `<dt>${k}</dt><dd>${esc(v)}</dd>`).join('')}</dl>
          <p style="margin:6px 0 0;color:var(--dim)">${cur.filled.length ? `Not in the account, filled from the usual ${esc(cur.family)} look: <span class="tag w">${cur.filled.map(esc).join('</span><span class="tag w">')}</span>` : 'Every modelled trait comes from the account.'}<br>Pilot limits (assumed, not reported): ${b.pilot.gTolerance} g, ${b.pilot.vision} eyesight.</p></div>` : ''}</div></div>`;
      const sel = ui.querySelector('.sel'); if (sel) sel.scrollIntoView({ block: 'nearest' }); return; }
    if (name === 'craft') { if (!fm || fm.spec.id !== flyable(spec).id) setCraft(spec.id); showcase('craft'); if (pilot && (!figure || figure.data.id !== pilot.id)) setFigure(pilot.id);
      const t = spec.sheet.type, f = spec.sheet.flight, mine = sight.filter((s) => s.craftId === spec.id), n = mine.length, kase = spec.reported ? mine[0] : null, q0 = craftFind.toLowerCase(), L = craftCat.list.filter((c) => (craftSet === 'all' || (craftSet === 'cases') === !!c.reported) && (!q0 || (c.name + ' ' + (c.reported ? caseOf(c.id).where + ' ' + caseOf(c.id).dateSeen : '')).toLowerCase().includes(q0)));
      const facts = kase ? `<h3>${esc(spec.name)}</h3><span class="tag">${esc(kase.dateSeen)}</span><span class="tag">${esc(kase.where)}</span><p style="margin:5px 0">${esc(kase.description)}.</p><dl>${[['Case', kase.title], ['Size', kase.dimensions], ['What it did', kase.capability], ['Seen by', kase.filmedBy], ['Finding', kase.finding], ['Source', kase.source]].filter(([, v]) => said(v)).map(([k, v]) => `<dt>${k}</dt><dd>${esc(v)}</dd>`).join('')}</dl><p style="margin:6px 0 0;color:var(--dim)">The shape follows the report. The report gives no flight figures, so the "as built today" drive borrows them from the closest of the 18 video types (${esc(spec.base)}).</p>`
        : `<h3>${esc(spec.name)}</h3><span class="tag">${n} videos</span><span class="tag">Possible today: ${esc(t['Possible today?'])}</span><span class="tag">${esc(t['Time to build'])}</span>
          <p style="margin:5px 0">${esc(t.Description)}</p><dl>${[['Build', t['Build concept']], ['Hardest problem', t['Hardest problem']], ['Steering', f['How to steer it']], ['Cruise / top', `${esc(f['Cruise speed (mph)'])} / ${esc(f['Top speed (mph)'])} mph`], ['Turn pull', `${esc(f['Sideways pull in turns (g)'])} g`], ['Ceiling', `${esc(typeof f['Ceiling (ft)'] === 'number' ? f['Ceiling (ft)'].toLocaleString() : f['Ceiling (ft)'])} ft`], ['If steering fails', f['If steering fails']], ['Closest real craft', f['Closest real craft']], ['Official finding', t['Official finding']]].filter(([, v]) => said(v) && !/undefined/.test(v)).map(([k, v]) => `<dt>${k}</dt><dd>${k === 'Cruise / top' || k === 'Turn pull' || k === 'Ceiling' ? v : esc(v)}</dd>`).join('')}</dl>
          <p style="margin:6px 0 0;color:var(--dim)">Build and flight figures are the workbook's design estimates, not official findings.</p>`;
      ui.innerHTML = `<div class="split three"><div class="col"><h2>Choose a craft · ${L.length}</h2><div class="tools"><select id="cset">${[['all', `All ${craftCat.list.length} craft`], ['videos', '18 types from the videos'], ['cases', '100 from famous reports']].map(([v, l]) => `<option value="${v}" ${v === craftSet ? 'selected' : ''}>${l}</option>`).join('')}</select><input type="search" id="cfind" placeholder="Search" value="${esc(craftFind)}"></div><div class="list">${L.map((c) => `<button data-craft="${c.id}" class="${c.id === spec.id ? 'sel' : ''}">${esc(c.name)}<small>${save.flown[c.id] ? 'flown · ' : ''}${c.reported ? esc(caseOf(c.id).where + ', ' + caseOf(c.id).year) : sight.filter((s) => s.craftId === c.id).length + ' videos'}</small></button>`).join('') || '<p style="padding:8px;color:var(--dim)">Nothing matches.</p>'}</div>
        <div class="foot"><button class="primary" data-go="mission">Take it out</button>${kase ? `<button data-watch="${kase.id}">Watch the sighting</button>` : ''}<button data-go="pilot">Pilot</button><button data-go="title">Back</button></div></div>
        <div class="mid"></div><div class="col facts"><div class="info">${facts}</div></div></div>`;
      const sel = ui.querySelector('.sel'); if (sel) sel.scrollIntoView({ block: 'nearest' }); return; }
    if (name === 'mission') { const cards = testCards(flyable(spec)), groups = [...new Set(SITES.map((s) => s.group))], ps = SITES.filter((s) => !placeGroup || s.group === placeGroup), cur = placeOf(pickPlace) && ps.some((s) => s.id === pickPlace) ? placeOf(pickPlace) : ps[0], found = SITES.filter((s) => save.places[s.id]).length, medalOf = (s) => { const m = Object.entries(save.medals).filter(([k, v]) => k.startsWith(s.id + ':') && v.m).map(([, v]) => v.m); return ['gold', 'silver', 'bronze'].find((x) => m.includes(x)); }, ss = sight.filter((s) => (sightType === 'all' ? true : s.craftId === spec.id));
      const body = missionTab === 'tests' ? cards.map((c) => `<button data-test="${c.id}">${esc(c.name)}${save.best[spec.id + ':' + c.id] ? ` ✓ ${save.best[spec.id + ':' + c.id]} s` : ''}<small>${esc(c.brief)}</small></button>`).join('') + (said(spec.sheet.type['First test']) ? `<p style="padding:6px 8px;color:var(--dim);font-size:11.5px">Workbook first test: ${esc(spec.sheet.type['First test'])}</p>` : '')
        : missionTab === 'sightings' ? ss.map((s) => `<button data-sight="${s.id}">${s.official ? '●' : s.case ? '◆' : '○'} ${esc(s.title)}${save.best[(s.craftId) + ':' + s.id] ? ' ✓' : ''}<small>${esc(s.where)} · ${esc(s.dateSeen || s.year || 'date not stated')} · ${esc(s.filmedBy)}</small></button>`).join('')
        : missionTab === 'voyages' ? VOYAGES.map((v) => `<button data-voy="${v.id}">${esc(v.name)}${save.voyages[v.id] != null ? ' ✓' : ''}<small>${esc(v.brief)} Origin drive, from the hangar.</small></button>`).join('')
        : missionTab === 'places' ? ps.map((s) => `<button data-place="${s.id}" class="${cur && s.id === cur.id ? 'sel' : ''}">${esc(s.name)}${save.places[s.id] ? ' ✓' : ''}${medalOf(s) ? ` <span class="medal ${medalOf(s)}"></span>` : ''}<small>${esc(s.region)}</small></button>`).join('')
        : DEST.map((d, k) => `<button data-dest="${k}">${esc(d.group)} · ${esc(d.label)}<small>${d.go ? 'Start there' : 'Start at the hangar with this as your navigation target'}</small></button>`).join('');
      ui.innerHTML = `<div class="split three"><div class="col"><h2>${esc(spec.name)}</h2><div class="tools">${[['tests', 'Test cards'], ['sightings', 'Sightings'], ['places', 'Places'], ['voyages', 'Voyages'], ['free', 'More']].map(([k, l]) => `<button data-tab="${k}" class="${k === missionTab ? 'sel' : ''}">${l}</button>`).join('')}</div>
        ${missionTab === 'sightings' ? `<div class="tools"><select id="stype"><option value="">This craft's sightings (${sight.filter((s) => s.craftId === spec.id).length})</option><option value="all" ${sightType === 'all' ? 'selected' : ''}>All ${sight.length} sightings</option></select></div>` : ''}
        ${missionTab === 'places' ? `<div class="tools"><select id="pgroup"><option value="">All ${SITES.length} places · ${found} found</option>${groups.map((g) => `<option ${g === placeGroup ? 'selected' : ''}>${esc(g)}</option>`).join('')}</select></div>` : ''}
        <div class="list">${body || '<p style="padding:8px;color:var(--dim)">None for this craft.</p>'}</div><div class="foot">${missionTab === 'places' && cur ? `<button class="primary" data-fly="${cur.id}">Fly there</button><button data-race="${cur.id}">Ring race</button>` : ''}<button data-go="craft">Back</button></div></div>
        <div class="mid"></div><div class="col facts">${missionTab === 'places' && cur ? placeCard(cur) : ''}<div class="info" ${missionTab === 'places' ? 'style="display:none"' : ''}><h3>${missionTab === 'tests' ? 'Test cards' : missionTab === 'sightings' ? 'Recreate a sighting' : missionTab === 'voyages' ? 'Voyages' : 'Free flight'}</h3><p style="margin:4px 0 0">${missionTab === 'tests' ? 'Flown with the craft as the workbook says it could be built today: its real speed, turn, climb, ceiling, fuel and failure limits.' : missionTab === 'sightings' ? 'Starts where the video was filmed, with the matching craft and the camera that filmed it. Hold the reported height near the site for the length of the clip. ● official release, ○ other footage.' : missionTab === 'voyages' ? 'Flown with the origin drive: no wings, no air needed. The speed range (+ / −) stretches from walking pace to crossing between galaxies.' : 'Go anywhere. Worlds in the solar system can be started from directly; stars and galaxies are set as a navigation target to fly to.'}</p></div></div></div>`; if (missionTab === 'places') { const sel = ui.querySelector('.list .sel'); if (sel) sel.scrollIntoView({ block: 'nearest' }); } return; }
    if (name === 'settings' || name === 'paused') { const opt = (id, cur, items) => `<select id="${id}">${items.map(([v, l]) => `<option value="${v}" ${v === cur ? 'selected' : ''}>${l}</option>`).join('')}</select>`;
      ui.innerHTML = `<div class="sheet"><h2>${name === 'paused' ? 'Paused' : 'Settings'}</h2>${name === 'paused' ? `<div class="menu" style="margin-bottom:10px"><button class="primary" data-go="flight">Resume</button>${mission && mission.kind !== 'free' ? '<button data-act="restart">Restart this test</button>' : ''}<button data-act="home">Return to the hangar on Earth</button><button data-go="mission">Choose another test</button><button data-go="craft">Change craft</button><button data-go="title">Quit to title</button></div>` : ''}
        <div class="row"><label>Window size</label>${opt('s-size', set.size, [['third', '⅓ of the screen'], ['half', '½ of the screen'], ['twothirds', '⅔ of the screen'], ['full', 'Full screen']])}</div>
        <div class="row"><label>Picture detail</label>${opt('s-res', set.res, [['auto', 'Automatic (as sharp as it can stay smooth)'], ['fast', 'Fast (⅓-screen pixels, stretched)'], ['match', 'Sharp (match the window)'], ...Object.keys(RESOLUTIONS).map((k) => [k, k])])}</div>
        <div class="row"><label>Effects</label>${opt('s-quality', set.quality, Object.entries(QUALITY).map(([k, v]) => [k, v.label]))}</div>
        <div class="row"><label>Sound</label>${opt('s-sound', set.sound || 'normal', [['off', 'Off'], ['quiet', 'Quiet'], ['normal', 'Normal'], ['loud', 'Loud']])}</div>
        <div class="row"><label>Constellation lines</label>${opt('s-stars', String(set.stars), [['false', 'Off'], ['true', 'On']])}</div>
        <div class="row"><label>Clock</label>${opt('s-noon', String(set.noon), [['true', 'Daylight wherever you start'], ['false', 'Real time of day']])}</div>
        <div class="row"><label>Drive outside test cards</label>${opt('s-drive', save.drive, [['origin', 'Origin drive (unexplained)'], ['asBuilt', 'As built today (workbook)']])}</div>
        ${name === 'settings' ? '<div class="foot" style="border:0;padding:8px 0 0"><button data-go="title">Back</button><button data-act="wipe">Erase progress</button></div>' : `<p style="color:var(--dim);font-size:11px;margin:8px 0 0">${esc(schemeFor(fm.spec, fm.drive).legend.join(' · '))} · V view · T camera · G drive · K constellations · H hide keys<br>Controller: ${PAD_KEYS}</p>`}</div>`; return; }
    if (name === 'codex') { ui.innerHTML = `<div class="sheet" style="width:min(720px,94%)"><h2>Sources and notes</h2>${ASSETS.notes.map((n) => `<p style="margin:0 0 6px"><b>${esc(n.item)}.</b> ${esc(n.note)}${n.link ? ` <a style="color:var(--acc)" href="${esc(n.link)}" target="_blank" rel="noopener">Open</a>` : ''}</p>`).join('')}
      <p style="margin:0 0 6px"><b>Famous reported cases.</b> The 100 cases and their craft come from official files, newspapers and published studies; each card names its source. The shape follows the words of the report, and a size marked “Modeled” is this game’s own guess. A finding is the best-known conclusion, not a ruling.</p><p style="margin:0 0 6px"><b>Just Watch.</b> These are recreations built from the reports, not real footage. Where the real sighting was not filmed, the caption says so and the camera view is imagined.</p>
      <p style="color:var(--dim)">Maps: NASA Blue Marble and LRO, Solar System Scope (CC BY 4.0; the Milky Way photograph is smoothed with added dust detail). Stars: HYG Database (CC BY-SA 4.0). Constellations: d3-celestial. Engine: three.js. Narrator: Kokoro voice model (Apache 2.0). Produced by Jack Orville Rose Jr.</p><div class="foot" style="border:0;padding:6px 0 0"><button data-go="title">Back</button></div></div>`; }
  }
  ui.addEventListener('click', (e) => {
    const b = e.target.closest('button'); if (!b) return; sound.start(); sound.hit('click'); const d = b.dataset, spec = craftCat.get(save.craft); if (theater.click(d) || meet.click(d)) return; if (d.go === 'cells') { msg.textContent = 'Opening the cell house…'; setTimeout(() => { try { meet.open(); } finally { msg.textContent = ''; } }, 40); return; }
    if (d.watch) { theater.click({ wpick: sight.findIndex((s) => s.id === d.watch) }); return theater.start('one'); }
    if (d.go) { if (d.go === 'flight' && !mission) return show('mission'); if (d.go !== 'pilot') delete ui.dataset.pick; return show(d.go); }
    if (d.pick) { ui.dataset.pick = d.pick; return show('pilot'); }
    if (d.choose) { save.pilot = d.choose; persist(); delete ui.dataset.pick; return show('craft'); }
    if (d.craft) { save.craft = d.craft; persist(); return show('craft'); }
    if (d.tab) { missionTab = d.tab; return show('mission'); }
    if (d.test) { const c = testCards(flyable(spec)).find((x) => x.id === d.test); return startMission({ ...c, craft: spec.id }); }
    if (d.sight) { const s = sight.find((x) => x.id === d.sight); return startMission({ kind: 'sighting', id: s.id, name: s.title, brief: `${s.description} ${said(s.capability) ? s.capability + '.' : ''}`, sighting: s, craft: s.craftId || spec.id, drive: save.drive }); }
    if (d.voy) { const v = VOYAGES.find((x) => x.id === d.voy); return startMission({ kind: 'free', id: v.id, name: v.name, brief: v.brief, target: v.target, drive: 'origin', craft: spec.id }); }
    if (d.place) { pickPlace = d.place; return show('mission'); }
    if (d.fly) return flyTo(placeOf(d.fly), { craft: spec.id });
    if (d.race) return flyTo(placeOf(d.race), { kind: 'rings', id: 'rings', name: placeOf(d.race).name + ': ring race', brief: 'Fly through each ring. The clock starts at the first one.', craft: spec.id });
    if (d.dest) { const t = DEST[+d.dest]; return startMission({ kind: 'free', id: 'free', name: t.label, brief: t.go ? '' : 'Follow the marker. Raise the speed range with + as the distance grows.', go: t.go, target: t.go ? null : t, drive: save.drive, craft: spec.id }); }
    if (d.act === 'restart') return mission.site ? flyTo(mission.site, mission.kind === 'rings' ? { kind: 'rings', id: 'rings', name: mission.name, brief: mission.brief, craft: spec.id } : {}) : startMission(mission);
    if (d.act === 'home') return startMission({ kind: 'free', id: 'free', name: 'Hangar', brief: '', drive: save.drive, craft: spec.id });
    if (d.act === 'wipe') { save.best = {}; save.voyages = {}; save.flown = {}; save.places = {}; save.medals = {}; save.pilot = null; persist(); show('title'); }
  });
  ui.addEventListener('change', (e) => { const t = e.target; if (theater.change(t)) return; if (t.id === 'cset') { craftSet = t.value; return show('craft'); }
    if (t.id === 'fam') { pickFam = t.value; delete ui.dataset.pick; return show('pilot'); } if (t.id === 'stype') { sightType = t.value; return show('mission'); } if (t.id === 'pgroup') { placeGroup = t.value; return show('mission'); }
    if (t.id === 's-sound') { set.sound = t.value; sound.setVolume({ off: 0, quiet: 0.25, normal: 0.6, loud: 1 }[t.value]); theater.volume(sound.volume); } if (t.id === 's-size') set.size = t.value; if (t.id === 's-res') { set.res = t.value; scaleDown = 1; auto = { k: 0.667, top: 1, up: 0, down: 0 }; } if (t.id === 's-stars') { set.stars = t.value === 'true'; director.setConstellations(set.stars); } if (t.id === 's-noon') set.noon = t.value === 'true'; if (t.id === 's-drive') save.drive = t.value;
    if (t.id === 's-quality') { set.quality = t.value; pipeline.setQuality(t.value); director._clear(); director._sys = null; setCam(camIdx); }
    persist(); layout(); });
  ui.addEventListener('input', (e) => { if (theater.type(e.target) || meet.type(e.target)) return; if (e.target.id === 'cfind') { craftFind = e.target.value; const p = e.target.selectionStart; show('craft'); const q = $('cfind'); q.focus(); q.setSelectionRange(p, p); return; } if (e.target.id === 'q') { pickQ = e.target.value.toLowerCase(); delete ui.dataset.pick; const pos = e.target.selectionStart; show('pilot'); const q = $('q'); q.focus(); q.setSelectionRange(pos, pos); } });

  // ---------------------------------------------------------------- just watch
  const theater = createTheater({ ui, stage, canvas, esc, save, persist, sight, plan: ASSETS.watch, voices: ASSETS.voices, world, env, director, rig, scene: () => pipeline.scene, fm: () => fm, hull: () => hull, members: () => members, formation: () => formation, setCraft: (id) => setCraft(id, 'origin'), atBody, setCam, show, showcase, volume: () => sound.volume, wild: () => (save.watch || {}).move !== 'report', footage: () => pipeline.footage,
    stills: ASSETS.stills, warm: (p) => { const q = nearSites('earth', latLonToDir(p.lat, p.lon), 100)[0]; if (q && siteData(q.s.id) && director.fetchPlace) director.fetchPlace(q.s, siteData(q.s.id)); },
    look: (name, o) => { pipeline.footage.use(name, o); director.exposureMul = name ? (o.dark > 0.6 ? 0.8 : o.dark > 0.2 ? 0.8 : 0.58) : 1; director.skyDim = name ? (name.kind === 5 ? 1 : name.kind === 0 && name.night < 0.45 ? 0.16 : 0.025) : 1; if (name) pipeline.setSensor('normal'); const cap = name ? name.cap || 720 : 0; if (cap !== watchCap) { watchCap = cap; layout(); } }, clear: (d) => { if (pipeline.clouds) pipeline.clouds.mat.uniforms.uClear.value = d; }, detail: (on) => pipeline.setCloudDetail(on ? { steps: 110, scale: 0.6 } : null),
    loadNear: async (dir) => { const q = nearSites('earth', dir, 100)[0]; if (q) await director.loadPlace(q.s, siteData(q.s.id)); }, craftName: (id) => (craftCat.get(id) || {}).name || id });

  // ---------------------------------------------------------------- meet the aliens
  const talkHas = new Set(ASSETS.talkVoices ? ASSETS.talkVoices.web || Object.keys(ASSETS.talkVoices.data || {}) : []), meet = createMeet({ aliens, talk: ASSETS.talk, url: (k) => (talkHas.has(k) ? (ASSETS.talkVoices.web ? `talk/${k}.mp3` : 'data:audio/mpeg;base64,' + ASSETS.talkVoices.data[k]) : null), pipeline, input, get pad() { return pad; }, get gp() { return input.gamepad(); }, sound, ui, stage, canvas, esc, save, persist, show, exit: () => { meet.close(); show('title'); }, quality: () => ({ low: 0.85, medium: 1.05, high: 1.2, ultra: 1.35 }[set.quality] || 1) });

  // ---------------------------------------------------------------- start
  setCraft(save.craft); msg.textContent = ''; show('title');
  if (Q.get('auto')) { const [k, v] = Q.get('auto').split(':'); if (k === 'screen') { if (v === 'pilot' || v === 'craft') save.pilot = save.pilot || aliens[0].id; show(v); } else if (k === 'test') { save.pilot = aliens[0].id; startMission({ ...testCards(flyable(craftCat.get(save.craft)))[+v || 0], craft: save.craft }); } else if (k === 'sight') { save.pilot = aliens[0].id; const s = sight[+v]; startMission({ kind: 'sighting', id: s.id, name: s.title, brief: s.description, sighting: s, craft: s.craftId, drive: 'origin' }); } }
  const hold = Q.get('hold') ? Q.get('hold').split(',') : [];

  // ---------------------------------------------------------------- controller (standard layout: Xbox / PlayStation / Switch Pro)
  // Flying: left stick move, right stick turn / climb, triggers speed, RB surge, B brake, Y view, X camera, LB drive, Start menu.
  // Menus: stick or D-pad to move, A choose, B back, LB / RB switch tab, left / right change an option.
  const pad = { prev: [], hit: new Set(), rep: 0, on: false, name: '' };
  function readPad(dt) {
    pad.hit.clear(); const g = (navigator.getGamepads ? [...navigator.getGamepads()] : []).find((x) => x && x.connected !== false);
    if (!g) { if (pad.on) { pad.on = false; toast('Controller disconnected', 2); } return null; }
    if (!pad.on) { pad.on = true; pad.name = g.id || 'Controller'; toast('Controller connected', 2); }
    const down = g.buttons.map((b) => !!(b && (b.pressed || b.value > 0.5)));
    const ax = (i) => (Math.abs(g.axes[i] || 0) > 0.55 ? Math.sign(g.axes[i]) : 0);
    down[12] = down[12] || ax(1) < 0; down[13] = down[13] || ax(1) > 0; down[14] = down[14] || ax(0) < 0; down[15] = down[15] || ax(0) > 0;       // left stick doubles as the D-pad in menus
    down.forEach((d, i) => { if (d && !pad.prev[i]) pad.hit.add(i); });
    // hold a direction to keep moving through long lists
    pad.rep = down[12] || down[13] ? pad.rep + dt : 0; if (pad.rep > 0.45) { pad.rep = 0.37; if (down[12]) pad.hit.add(12); if (down[13]) pad.hit.add(13); }
    pad.prev = down; return g;
  }
  function padMenu(root = ui) {
    if (!pad.hit.size) return;
    const items = [...root.querySelectorAll('button:not(:disabled), select, input[type=search]')]; if (!items.length) return;
    let i = items.indexOf(document.activeElement); const el = items[i], step = (d) => { i = i < 0 ? (ui.querySelector('.primary') ? items.indexOf(ui.querySelector('.primary')) : 0) : clamp(i + d, 0, items.length - 1); items[i].focus(); items[i].scrollIntoView({ block: 'nearest' }); };
    if (pad.hit.has(13)) step(1); else if (pad.hit.has(12)) step(-1);
    const cycle = (sel, d) => { sel.selectedIndex = (sel.selectedIndex + d + sel.options.length) % sel.options.length; const id = sel.id; sel.dispatchEvent(new Event('change', { bubbles: true })); const again = $(id); if (again) again.focus(); };
    if (el && el.tagName === 'SELECT' && (pad.hit.has(14) || pad.hit.has(15) || pad.hit.has(0))) return cycle(el, pad.hit.has(14) ? -1 : 1);
    if (pad.hit.has(0)) { if (i < 0) return step(0); const key = el.dataset.pick ? ['pick', el.dataset.pick] : el.dataset.craft ? ['craft', el.dataset.craft] : el.dataset.tab ? ['tab', el.dataset.tab] : el.dataset.place ? ['place', el.dataset.place] : el.dataset.wpick ? ['wpick', el.dataset.wpick] : null; el.click(); if (key) { const again = ui.querySelector(`[data-${key[0]}="${key[1]}"]`); if (again) again.focus(); } return; }
    if (pad.hit.has(1) || pad.hit.has(8)) { const back = ui.querySelector('[data-go=flight]') || [...ui.querySelectorAll('button')].find((b) => b.textContent === 'Back'); if (back) back.click(); return; }
    if (pad.hit.has(4) || pad.hit.has(5)) { const tabs = [...ui.querySelectorAll('[data-tab]')]; if (tabs.length) { const k = tabs.findIndex((t) => t.classList.contains('sel')); tabs[(k + (pad.hit.has(5) ? 1 : -1) + tabs.length) % tabs.length].click(); } }
    if (pad.hit.has(9) && screen === 'paused') show('flight');
  }
  const PAD_KEYS = 'Left stick move · Right stick turn / climb · Triggers speed · RB surge · B brake · Y view · X camera · LB drive · D-pad up get out · Start menu';

  // ---------------------------------------------------------------- loop
  let last = performance.now(), acc = 0, frames = 0, fps = 0, slow = 0, n = 0; const rel = new Vector3(), cam = new Vector3(), up = new Vector3(), tq = new Quaternion(), tv = new Vector3(), idle = emptyControls(), vdir = new Vector3(0, 0, -1), gp = new Vector3(), genv = {}, zero = new Vector3(); let turn = 0, siteT = 0;
  window.__game = { errors: [], ready: false, get screen() { return screen; }, get mission() { return mission; }, save, pipeline };
  // hooks for the automated smoke test
  window.__game.run = (craft, i = 0) => { save.craft = craft; setCraft(craft); const c = testCards(flyable(craftCat.get(craft))); startMission({ ...c[Math.min(i, c.length - 1)], craft }); return c.length; };
  window.__game.sight = (i) => { const s2 = sight[i]; startMission({ kind: 'sighting', id: s2.id, name: s2.title, brief: s2.description, sighting: s2, craft: s2.craftId, drive: 'origin' }); };
  window.__game.pilotView = (id) => { ui.dataset.pick = id; show('pilot'); }; window.__game.craftView = (id) => { save.craft = id; show('craft'); };
  window.__game.dest = (k) => { const t = DEST[k]; startMission({ kind: 'free', id: 'free', name: t.label, brief: '', go: t.go, target: t.go ? null : t, drive: 'origin', craft: save.craft }); };
  window.__game.site = (id, extra) => flyTo(SITES.find((s) => s.id === id), { drive: 'origin', ...extra }); window.__game.sites = SITES.map((s) => s.id); window.__game.rings = (id, extra) => flyTo(placeOf(id), { kind: 'rings', id: 'rings', name: placeOf(id).name + ': ring race', brief: '', drive: 'origin', ...extra }); window.__game.run2 = () => run; window.__game.destinations = () => DEST.map((d) => d.group + ' · ' + d.label); window.__game.firstOfFamily = () => { const o = {}; for (const a of aliens) if (!(a.family in o)) o[a.family] = a.id; return o; };
  // capture helper: start a free flight already at a galaxy (in play you fly there with the origin drive)
  window.__game.galaxyView = (id, above, out) => { startMission({ kind: 'free', id: 'free', name: universe.galaxy(id).name, brief: '', drive: 'origin', craft: save.craft, go: () => { const g = universe.galaxy(id); world.jumpToGalaxy(g, g.normal.clone().multiplyScalar(g.radius * above).add(new Vector3(1, 0, 0).applyQuaternion(g.orient).multiplyScalar(g.radius * out)), fm.pos); fm.place(new Vector3(), env, 0);
    fm.quat.setFromUnitVectors(new Vector3(0, 0, -1), g.normal.clone().multiplyScalar(-above).add(new Vector3(-out, 0, 0).applyQuaternion(g.orient)).normalize()); } }); };
  window.__game.lookAt = (id) => { const b = world.system && world.system.get(id); if (b) { fm.quat.setFromUnitVectors(new Vector3(0, 0, -1), b.pos.clone().sub(fm.pos).normalize()); rig.setMode('cockpit'); rig.yaw = 0; rig.pitch = 0.18; } };
  window.__game.at = (body, lat, lon, alt, heading = 0.6, hour = 0.55, craft = save.craft) => startMission({ kind: 'free', id: 'free', name: '', brief: '', go: () => atBody(body, lat, lon, alt, heading, hour), drive: 'origin', craft });
  window.__game.theater = theater; window.__game.meet = meet; window.__game.frame = frame; window.__game.craftList = () => craftCat.list; window.__game.foot = toggleFoot; window.__game.fx = fx; window.__game.sound = sound; window.__game.fm = () => fm; window.__game.figure = () => figure; window.__game.rig = rig; window.__game.setCam = setCam; window.__game.keys = (on) => { showKeys = on; };
  window.__game.director = director; window.__game.pad = pad; window.__game.show = show; window.__game.count = { craft: craftCat.list.length, sight: sight.length, aliens: aliens.length };
  // Sharpness adapts to the machine: more pixels while it keeps up, fewer before it stutters, then lighter effects as a last step.
  function adapt() {
    const shot = screen === 'watch' && pipeline.footage.cam; if (shot) fps *= 60 / shot.fps;      // a 30-picture camera at full speed is not a slow computer
    if (Q.get('noscale') || document.hidden) return;
    if (set.res === 'auto') {
      auto.up = fps > 55 ? auto.up + 1 : 0; auto.down = fps < 42 ? auto.down + 1 : 0;
      if (auto.up >= 3 && auto.k < auto.top) { auto.k = Math.min(auto.top, auto.k * 1.16); auto.up = 0; layout(); }
      else if (auto.down >= 2 && auto.k > 0.46) { auto.k = Math.max(0.46, auto.k * 0.85); auto.top = Math.max(auto.k, 0.5); auto.down = 0; layout(); }
      else if (auto.down >= 5 && set.quality !== 'low') { auto.down = 0; set.quality = 'low'; persist(); pipeline.setQuality('low'); director._clear(); director._sys = null; setCam(camIdx); toast('Effects set to Low to keep it smooth. You can change this in Settings.', 4); }
    } else { slow = fps < 22 ? slow + 1 : 0; if (slow >= 4 && scaleDown > 0.5) { scaleDown *= 0.8; slow = 0; layout(); } }
  }
  let greyed = false, greyBase = [1, 0, 1];
  function frame(now) {
    if (!window.__manual) requestAnimationFrame(frame); if (lost || window.__freeze) return;
    let dt = Math.min((now - last) / 1000, 0.1); last = now;
    try {
      readPad(dt); if (meet.state.on) {      // another place altogether: none of the sky is drawn
        const m = meet.menuRoot(); if (screen === 'roster') padMenu(); else if (m) padMenu(m); meet.tick(dt, now / 1000); if (meet.state.on && !window.__norender) pipeline.render(now / 1000); acc += dt; frames++; if (acc >= 1) { fps = frames / acc; acc = 0; frames = 0; if (meet.state.t > 6) adapt(); } if (toastT > 0) { toastT -= dt; if (toastT <= 0) $('toast').style.display = 'none'; } window.__game.ready = ++n > 3; window.__game.info = { fps, geo: pipeline.renderer.info.memory.geometries, tex: pipeline.renderer.info.memory.textures }; input.endFrame(); return; }
      const flying = screen === 'flight'; let watching = screen === 'watch';
      if (watching) { const tm = theater.menu(); if (tm) padMenu(tm); dt = theater.tick(dt, input, pad); watching = screen === 'watch'; if (watching && theater.state.hold) { input.endFrame(); return; } } else if (!flying) padMenu();
      if (flying) {
        if (input.hit('pause') || pad.hit.has(9)) { show('paused'); input.endFrame(); return; }
        if (pad.hit.has(3)) input.pressed.add('KeyV'); if (pad.hit.has(2)) input.pressed.add('KeyT'); if (pad.hit.has(4)) input.pressed.add('KeyG'); if (pad.hit.has(8)) input.pressed.add('KeyK');
        if (input.hit('foot') || pad.hit.has(12)) toggleFoot();
        if (input.hit('view') && !foot) { const k = Object.keys(VIEWS); rig.setMode(k[(k.indexOf(rig.mode) + 1) % k.length]); toast('View: ' + VIEWS[rig.mode], 1.5); }
        if (input.hit('sensor')) { setCam(camIdx + 1); toast('Camera: ' + CAMS[camIdx][1], 1.5); }
        if (input.hit('constellations')) { set.stars = !set.stars; director.setConstellations(set.stars); persist(); }
        if (input.hit('drive') && mission && mission.kind !== 'test') { save.drive = fm.drive === 'origin' ? 'asBuilt' : 'origin'; persist(); setCraft(fm.spec.id === 'glare' ? 'glare' : save.craft, save.drive); toast(save.drive === 'origin' ? 'Origin drive' : 'As built today', 1.5); }
        if (input.keys.has('KeyH') && input.pressed.has('KeyH')) showKeys = !showKeys;
        if (input.mouse.down && !foot) rig.look(input.mouse.dx * 0.005, input.mouse.dy * 0.004);
        if (fm.drive !== 'origin' && input.mouse.wheel) rig.zoomBy(Math.pow(1.15, input.mouse.wheel)); if (input.keys.has('BracketLeft')) rig.zoomBy(1 - dt); if (input.keys.has('BracketRight')) rig.zoomBy(1 + dt);
        if (foot) { world.update(dt, fm.pos); walk(dt); tickMission(dt); } else {
        const ctl = readControls(input, schemeFor(fm.spec, fm.drive), ctlState, dt); for (const h of hold) { const [k, v] = h.split(':'); ctl[k] = +v; }
        world.update(dt, fm.pos); fm.step(dt, ctl, env); if (formation) formation.update(dt, fm, 1); tickMission(dt); }
      } else if (watching) { world.update(dt, fm.pos); theater.step(dt); } else if (screen === 'paused') { /* frozen */ } else { void idle; if (screen === 'pilot' || screen === 'craft') rig.yaw += dt * 0.25; else if (screen === 'title') { tq.setFromAxisAngle(up.set(0, 1, 0), dt * 0.004); fm.quat.premultiply(tq); } }
      const e = env.sample(fm.pos); up.copy(e.body && e.altitude < e.body.def.radius * 2 ? e.up : tv.set(0, 1, 0).applyQuaternion(fm.quat));
      const showFig = figure && (screen === 'pilot' || screen === 'craft');
      const menu3d = screen === 'pilot' || screen === 'craft' || screen === 'mission', title = screen === 'title';
      if (menu3d) menuCamera(up, director.state.sunDir, dt); else if (!foot && !watching) rig.update(dt, fm, hull.radius * 2, up, figure ? figure.data.body.pilot : null, e, e.body && e.altitude < e.body.def.radius * 3 ? e.body : null);
      const inCab = flying && !foot && rig.mode === 'cockpit' && !!figure; if (flying && !foot && rig.mode !== 'sensor' && rig.mode !== 'ground' && fx.shake.lengthSq() > 1e-12) rig.quat.multiply(tq.setFromAxisAngle(tv.set(1, 0, 0), fx.shake.x)).multiply(tq.setFromAxisAngle(tv.set(0, 1, 0), fx.shake.y));
      cam.copy(rig.pos); rel.copy(fm.pos).sub(cam); const fR = hull.radius;
      if (title) { rel.set(fR * 1.15, -fR * 0.35, -fR * 5.2).applyQuaternion(rig.quat); director.setFocus(rel, fR * 1.1); }
      else if (inCab) director.setFocus(tv.set(0, -0.25, 0).applyQuaternion(fm.quat), SEAT * 0.95, 1e9); else if (foot) { fp.copy(foot.p).applyQuaternion(foot.body.quat).add(foot.body.pos).sub(cam); const dd = fp.distanceTo(rel); if (dd + fR < 26) director.setFocus(tv.copy(fp).add(rel).multiplyScalar(0.5), dd * 0.5 + fR + figure.heightM, Math.max((e.clearance ?? 0) * 0.5, 0.01)); else director.setFocus(fp, figure.heightM * 1.6, 0.01); }
      else if (screen === 'pilot' && figure) director.setFocus(mt.clone().sub(cam), figure.heightM * 1.5, 0.01); else director.setFocus(rel, screen === 'craft' && figure ? fR * 1.25 + figure.heightM * 1.3 : fR * 1.15, Math.max((e.clearance ?? 1e9) - fR * 0.3, 0.01));
      const vRel = fm.vs.length(), flow = fm.drive === 'origin' ? clamp((Math.log10(Math.max(vRel, 1)) - 1.6) / 6, 0, 1) : null; if (vRel > 1) vdir.copy(fm.vs).multiplyScalar(1 / vRel);
      director.speed.update(dt, flying && vRel > 2500 && (e.density ?? 0) < 1e-3 && rig.mode !== 'ground' && rig.mode !== 'sensor' ? clamp((Math.log10(vRel) - 3.2) / 7, 0.15, 1) : 0, vdir);
      const S = director.update(dt, cam, rig.quat, title ? 38 : rig.fov); if (run) { const rb = world.system && world.system.get(run.site.body); run.root.visible = flying && !!rb; if (rb) run.update(rb, cam, now / 1000); }
      hull.object.position.copy(rel); turn += dt * 0.22;
      if (title) hull.object.quaternion.copy(rig.quat).multiply(tq.setFromAxisAngle(tv.set(1, 0, 0), 0.30)).multiply(tq.setFromAxisAngle(tv.set(0, 1, 0), turn * 0.6 + 0.8));
      else if (menu3d) { hull.object.quaternion.setFromUnitVectors(tv.set(0, 1, 0), up); if (fm.spec.flightClass === 'rocket') hull.object.quaternion.multiply(tq.setFromAxisAngle(tv.set(1, 0, 0), Math.PI / 2)); else hull.object.quaternion.multiply(tq.setFromAxisAngle(tv.set(0, 1, 0), turn + 0.6)); } else hull.object.quaternion.copy(fm.quat);
      hull.object.visible = screen !== 'pilot' && (title || menu3d || !!foot || rig.mode !== 'cockpit');
      hull.animate(dt, { thrust: flying ? (fm.cls === 'rocket' ? (ctlState.throttle ?? 0) * (fm.fuel > 0 ? 1 : 0) : clamp(vRel / Math.max(fm.f.top || 100, 1), 0.15, 1)) : watching ? (fm.cls === 'rocket' ? 1 : 0.55) : fm.cls === 'rocket' ? 0 : 0.3, spin: true, field: flying && fm.spec.shape !== 'glow-sphere' ? flow : null, dir: tv.copy(vdir).applyQuaternion(tq.copy(fm.quat).invert()) });
      members.forEach((m, i) => { const s = formation.members[i]; m.object.visible = hull.object.visible && !title; m.object.position.copy(s.pos).sub(cam); m.object.quaternion.copy(s.quat); m.animate(dt, { phase: s.phase }); });
      if (figure) {
        figure.object.visible = !!showFig || inCab || !!foot; const wantS = inCab ? SEAT / figure.heightM : 1; if (figure.object.scale.x !== wantS) { figure.object.scale.setScalar(wantS); figure.setHead(!inCab); }
        if (inCab) { setCabin(true); EYE.set(0, -figure.seatEye * SEAT, 0.05 * SEAT).applyQuaternion(fm.quat); cabin.group.position.copy(EYE); cabin.group.quaternion.copy(fm.quat); figure.object.position.copy(EYE); figure.object.quaternion.copy(fm.quat); figure.animate(dt, { sit: 1, hands: cabin.hands });
          const T = fm.telemetry, bd = e.body && e.altitude < e.body.def.radius * 2, ru = tv.copy(up).applyQuaternion(tq.copy(fm.quat).invert()); cabin.update(dt, { speed: formatSpeed(fm.vs.length()), mach: T.mach, alt: isFinite(T.clearance ?? 1 / 0) ? formatDistance(T.clearance) : '—', vs: Math.abs(T.verticalSpeed) < 1e4 ? T.verticalSpeed : 0, g: fm.drive === 'origin' ? 1 : T.g, heading: T.heading, up: bd, pitch: Math.asin(clamp(ru.z * -1, -1, 1)) * -1, roll: Math.atan2(ru.x, ru.y), body: T.body, place: (world.system ? world.system.def.name + ' · ' : '') + world.galaxy.name, target: target ? target.label || (mission && mission.name) : '', dist: target ? formatDistance(targetVector(target, cam, gp).length()) : '', drive: fm.drive === 'origin' ? 'ORIGIN DRIVE' : 'AS BUILT TODAY', range: fm.speedSetting ?? 0, fuel: fm.drive === 'origin' ? null : fm.fuel, time: now / 1000, warn: fm.failed ? 'SYSTEM FAILURE' : bd && T.verticalSpeed < -30 && T.clearance / -T.verticalSpeed < 6 ? 'PULL UP' : '' });
        } else if (cabin && cabin.group.visible) setCabin(false);
        if (foot) { const o = figure.object; o.position.copy(foot.p).applyQuaternion(foot.body.quat).add(foot.body.pos).sub(cam); fc.copy(ff).applyAxisAngle(fup, foot.face - foot.yaw); o.quaternion.setFromRotationMatrix(fm4.lookAt(zero, fc, fup)); figure.animate(dt, { speed: foot.air ? 0.15 : foot.speed / figure.heightM }); }
        if (showFig) {      // stands on the ground, turned toward the camera
          const o = figure.object, rt = tv.set(1, 0, 0).applyQuaternion(rig.quat); figure.animate(dt); if (screen === 'pilot') o.position.copy(rel); else o.position.copy(rel).addScaledVector(rt, -(hull.radius * 0.72 + figure.heightM * 0.55)).addScaledVector(mv, hull.radius * 0.55);
          gp.copy(o.position).add(cam); const ge = env.sample(gp, genv); o.position.addScaledVector(up, -(ge.clearance ?? 1) - 0.012 * figure.heightM);
          o.quaternion.setFromRotationMatrix(mm.lookAt(mv, zero, up)).multiply(tq.setFromAxisAngle(gp.set(0, 1, 0), Math.PI + (screen === 'pilot' ? 0.36 + Math.sin(menuT * 0.32) * 0.55 : 0.5)));
        }
      }
      siteT -= dt; if (!watching && siteT < 0 && e.body && RAD_OF[e.body.def.id] && e.altitude < 2.2e5) { siteT = 1.5; const n = nearSites(e.body.def.id, e.bodyDir, 260)[0]; if (n) director.loadPlace(n.s, siteData(n.s.id)); }
      gcT -= dt; if (gcT < 0 && e.body) { gcT = 0.4; const q = director.groundColor(e.body.def, tv.copy(e.bodyDir)); if (q) for (let i = 0; i < 3; i++) gcol[i] = q[i]; }
      const TT = fm.telemetry, SL = director.state, thr = fm.cls === 'rocket' ? (ctlState.throttle ?? 0) * (fm.fuel > 0 ? 1 : 0) : clamp(vRel / Math.max(fm.f.top || 100, 1), 0.1, 1), prop = fm.spec.shape === 'twin-prop' || fm.spec.shape === 'box-wing';
      fx.update(dt, { e, S: SL, cam, pos: fm.pos, quat: fm.quat, vs: fm.vs, R: hull.radius, T: TT, ground: gcol, sunCol: SL.sunLight || [1, 1, 1], amb: SL.ambLight || [0.1, 0.1, 0.1], thrust: thr, cls: fm.cls, prop, origin: fm.drive === 'origin', pxPerRad: pipeline.pxPerRad, inside: inCab, gLimit: figure ? figure.data.body.pilot.gTolerance : 9, flying: flying && !foot });
      { const u = pipeline.sensor.uniforms, g = flying && camIdx === 0 ? fx.grey : 0; if (g > 0.01 || greyed) { if (!greyed) greyBase = [u.uSat.value, u.uVignette.value, u.uGain.value]; greyed = g > 0.01; u.uSat.value = greyBase[0] * (1 - g * 0.95); u.uVignette.value = Math.max(greyBase[1], g * 1.05); u.uGain.value = greyBase[2] * (1 - g * 0.35); } }
      sound.update(dt, { flying: flying || screen === 'paused' || (watching && theater.state.phase === 'play'), paused: screen === 'paused' || (watching && theater.state.paused), cam: watching && pipeline.footage.cam ? pipeline.footage.cam.mic : '', foot: !!foot || (watching && !['wing', 'rocket', 'multirotor'].includes(fm.cls)), cls: fm.cls, prop, origin: fm.drive === 'origin', thrust: thr, speed: vRel, airspeed: TT.airspeed || 0, density: e.underwater ? 1 : e.body && e.body.def.atmosphere ? (e.density || 0) / 1.225 : 0, mach: TT.mach || 0, q: TT.dynamicPressure || 0, inside: inCab, overWater: !!e.overWater, clearance: e.clearance ?? 1e9, underwater: !!e.underwater, heat: clamp((e.density || 0) * Math.pow(Math.min(TT.airspeed || 0, 12000), 3) / 6e9, 0, 1), landed: !!TT.landed });
      if (!window.__norender) pipeline.render(now / 1000);
      acc += dt; frames++; if (acc >= 1) { fps = frames / acc; acc = 0; frames = 0; if (!watching || (theater.state.phase === 'play' && theater.state.t > 2)) adapt(); }
      if (toastT > 0) { toastT -= dt; if (toastT <= 0) $('toast').style.display = 'none'; }
      if (flying) {
        const T = fm.telemetry, mk = $('mark');
        $('h-tl').textContent = `${formatSpeed(fm.vs.length())}${T.mach > 0.05 && T.mach < 60 ? '  M' + T.mach.toFixed(2) : ''}\nALT ${isFinite(T.clearance ?? 1 / 0) ? formatDistance(T.clearance) : '—'}\nHDG ${T.heading.toFixed(0).padStart(3, '0')}°  VS ${Math.abs(T.verticalSpeed) < 1e4 ? T.verticalSpeed.toFixed(0) + ' m/s' : '—'}\n${fm.drive === 'origin' ? 'RANGE ' + (fm.speedSetting * 100).toFixed(0) + '%  field' : 'G ' + T.g.toFixed(1) + '  FUEL ' + (fm.fuel * 100).toFixed(0) + '%'}${T.underwater ? '\nUNDER WATER' : ''}${fm.failed ? '\nFAILED: ' + fm.failed : ''}`;
        $('h-tr').textContent = `${fm.spec.name}\n${fm.drive === 'origin' ? 'Origin drive' : 'As built today'}\n${T.body || '—'} · ${world.system ? world.system.def.name : 'between stars'}\n${world.galaxy.name}\n${VIEWS[rig.mode]} · ${CAMS[camIdx][1]}\n${fps.toFixed(0)} fps`;
        $('h-obj').innerHTML = mission ? `${esc(mission.name)}${mission.done ? (mission.failed ? ' — ended' : ' — passed') : ''}${mission.brief && (mission.kind !== 'free' || !mission.site || mission.time < 14) ? '\n<span style="color:#cbd5dd">' + esc(mission.brief) + '</span>' : ''}${mission.progress != null && !mission.done ? `<div class="bar"><i style="width:${(mission.progress * 100).toFixed(0)}%"></i></div>` : ''}` : '';
        $('h-bl').textContent = !showKeys ? '' : foot ? 'W/S/A/D walk  ·  Shift run  ·  Space jump  ·  Drag or arrows look  ·  B get back in  ·  Esc menu' : pad.on ? PAD_KEYS : schemeFor(fm.spec, fm.drive).legend.join('  ·  ') + '  ·  V view  ·  B get out  ·  T camera  ·  G drive  ·  K constellations  ·  Esc menu  ·  H hide';
        if (target) { const v = targetVector(target, cam, tv), dist = v.length(); v.applyQuaternion(tq.copy(rig.quat).invert()); const k = pipeline.pxPerRad * (stage.clientHeight / pipeline.height), front = v.z < 0;
          let x = (v.x / Math.max(-v.z, 1e-9 * dist)) * k, y = (-v.y / Math.max(-v.z, 1e-9 * dist)) * k; const hw = stage.clientWidth / 2 - 16, hh = stage.clientHeight / 2 - 16; if (!front) { const s = Math.hypot(v.x, v.y) || 1; x = (v.x / s) * hw * 2; y = (-v.y / s) * hh * 2; }
          const s = Math.max(Math.abs(x) / hw, Math.abs(y) / hh, 1); mk.style.display = 'block'; mk.style.left = (stage.clientWidth / 2 + x / s) + 'px'; mk.style.top = (stage.clientHeight / 2 + y / s) + 'px'; mk.firstChild.textContent = `${target.label || mission.name}  ${formatDistance(dist)}`; } else mk.style.display = 'none';
      }
      window.__game.ready = ++n > 3; window.__game.info = { fps, geo: pipeline.renderer.info.memory.geometries, tex: pipeline.renderer.info.memory.textures, alt: fm.telemetry.clearance, progress: mission ? mission.progress : null, done: mission ? mission.done : null, day: S.day };
    } catch (err) { if (window.__game.errors.length < 5) { window.__game.errors.push(String((err && err.stack) || err)); console.error(err); msg.textContent = 'Something went wrong: ' + err.message + '\nPress Esc for the menu.'; } }
    input.endFrame();
  }
  window.addEventListener('keydown', (e) => { if (e.code === 'Escape' && screen !== 'flight' && screen !== 'watch' && !meet.state.on) { if (screen === 'paused') show('flight'); else if (screen !== 'title') show('title'); } });
  requestAnimationFrame(frame);
}
main().catch((e) => { msg.textContent = 'Could not start: ' + e.message; console.error(e); (window.__game = window.__game || { errors: [] }).errors.push(String(e.stack || e)); });
void LY;
