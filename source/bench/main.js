// Engine test bench (not the game): loads every engine, lets you jump to any place, fly any workbook craft
// with either drive, switch views and cameras, stand any being next to the craft, and watch memory for leaks.
import { Vector3, Quaternion } from 'three';
import { ASSETS } from './assets.gen.js';
import { AU, LY, KLY, PC, DEG, formatDistance, formatSpeed, clamp } from '../src/core/math.js';
import { latLonToDir, radecToKit } from '../src/universe/orbits.js';
import { EARTH_SITES, MOON_SITES, MARS_SITES } from '../src/universe/solarsystem.js';
import { Universe } from '../src/universe/procgen.js';
import { World, StarCatalog } from '../src/universe/world.js';
import { Pipeline, QUALITY, RESOLUTIONS } from '../src/render/pipeline.js';
import { loadMaps } from '../src/render/assets.js';
import { setGroundImages } from '../src/render/groundtex.js';
import { Director } from '../src/engine/director.js';
import { Environment } from '../src/flight/environment.js';
import { FlightModel, Formation } from '../src/flight/flightmodel.js';
import { ViewRig, VIEWS } from '../src/flight/views.js';
import { Input, schemeFor, readControls } from '../src/input/controls.js';
import { CraftCatalog } from '../src/craft/catalog.js';
import { buildHull, ACCOUNT_CRAFT } from '../src/craft/hullkit.js';
import { buildAlien } from '../src/alien/alienkit.js';

const P = new URLSearchParams(location.search), $ = (id) => document.getElementById(id);
const stage = $('stage'), canvas = $('view'), hud = $('hud'), msg = $('msg');
const b64 = (s) => { const bin = atob(s), u = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i); return u; };

// ---- window size: starts at one third of the screen to keep the graphics load low
// "fast" rendering keeps the pixel count of a one-third window however large the window is shown, so a
// bigger picture costs the graphics card the same.
const SIZES = { third: 1 / 3, half: 1 / 2, twothirds: 2 / 3, full: 1 };
let sizeName = P.get('size') || 'half', resName = P.get('res') || (P.get('size') === 'full' ? 'match' : 'fast');
function layout() {
  const f = SIZES[sizeName] || 1 / 3, w = Math.max(480, Math.round(window.innerWidth * f)), h = Math.max(270, Math.round(window.innerHeight * f));
  stage.style.width = (sizeName === 'full' ? window.innerWidth : w) + 'px'; stage.style.height = (sizeName === 'full' ? window.innerHeight : h) + 'px';
  if (pipeline) { const r = RESOLUTIONS[resName], dpr = Math.min(window.devicePixelRatio || 1, 2) * scaleDown, fast = resName === 'fast'; const rw = r ? r[0] : Math.round((fast ? window.innerWidth / 3 : stage.clientWidth) * dpr), rh = r ? r[1] : Math.round((fast ? window.innerHeight / 3 : stage.clientHeight) * dpr); pipeline.setResolution(Math.max(320, rw), Math.max(180, rh)); }
}
let pipeline = null, scaleDown = 1;

async function main() {
  msg.textContent = 'Loading maps…';
  const { textures, heightMaps, images } = await loadMaps(ASSETS.maps, ['earth_height', 'moon_height']);
  const stars = new StarCatalog(new Float32Array(b64(ASSETS.stars).buffer), ASSETS.starsMeta), universe = new Universe(ASSETS.galaxies), world = new World({ universe, stars });
  pipeline = new Pipeline(canvas, { quality: P.get('q') || 'low' }); layout(); window.addEventListener('resize', layout);
  setGroundImages({ color: images.ground_color, normal: images.ground_normal }, { size: 512, anisotropy: 2 });
  const director = new Director({ pipeline, world, textures, heightMaps }), env = new Environment(world, director.surfaceFor);
  const craftCat = new CraftCatalog(ASSETS.craft), input = new Input(window); input.attachPointer(canvas);
  const rig = new ViewRig(), ctlState = {};
  let fm, hull, members = [], formation = null, alien = null, drive = P.get('drive') || 'origin', paused = false, lost = false;
  canvas.addEventListener('webglcontextlost', (e) => { e.preventDefault(); lost = true; msg.textContent = 'Graphics context was lost. Reloading the view…'; });
  canvas.addEventListener('webglcontextrestored', () => location.reload());

  // ---- craft
  function setCraft(id) {
    const spec = craftCat.get(id) || craftCat.list[0], keep = fm ? { pos: fm.pos.clone(), heading: fm.heading } : null;
    if (hull) { pipeline.scene.remove(hull.object); hull.dispose(); } for (const m of members) { pipeline.scene.remove(m.object); m.dispose(); } members = []; formation = null;
    fm = new FlightModel(spec, { drive }); hull = buildHull(spec); pipeline.scene.add(hull.object);
    if (spec.members) { formation = new Formation(spec.members, { spacing: Math.max(hull.radius * 3, 2), pattern: spec.flightClass === 'flock' ? 'vee' : 'trio' }); for (let i = 1; i < spec.members; i++) { const h = buildHull(spec); pipeline.scene.add(h.object); members.push(h); } }
    if (keep) { fm.place(keep.pos, env, keep.heading); if (formation) formation.reset(fm); }
    $('legend').textContent = schemeFor(spec, drive).legend.join('   ·   '); $('steer').textContent = spec.sheet?.flight?.['How to steer it'] || '';
    applySensor();
  }
  function setAlien(id) {
    if (alien) { pipeline.scene.remove(alien.object); alien.dispose(); alien = null; }
    const a = ASSETS.aliens.find((x) => x.id === id); if (!a) return;
    alien = buildAlien(a.body, { id: a.id }); alien.data = a; pipeline.scene.add(alien.object);
  }
  // ---- places
  const sol = () => { if (world.galaxy !== universe.milkyWay || !world.system || !world.system.starRecord.isSol) { world.galaxy = universe.milkyWay; world.anchor.copy(universe.solG); world.enterSystem(world.sol, new Vector3()); director.update(0, new Vector3(1e9, 0, 0), new Quaternion(), 55); } };
  function atBody(bodyId, lat, lon, alt) {
    sol(); world.system.update(world.time);
    if ($('noon').checked) {            // turn the clock so the Sun stands high over this spot
      const b0 = world.system.get(bodyId), rate = (b0.def.rot ? b0.def.rot.Wrate : 360) * DEG / 86400, pole = new Vector3(0, 1, 0).applyQuaternion(b0.quat);
      for (let i = 0; i < 3; i++) { const site = latLonToDir(lat, lon).applyQuaternion(b0.quat), sun = world.system.star.pos.clone().sub(b0.pos).normalize();
        const a = site.addScaledVector(pole, -site.dot(pole)).normalize(), c = sun.addScaledVector(pole, -sun.dot(pole)).normalize(), ang = Math.atan2(new Vector3().crossVectors(a, c).dot(pole), a.dot(c));
        world.time += (ang - 0.35) / rate; world.system.update(world.time); }
    }
    const b = world.system.get(bodyId), dir = latLonToDir(lat, lon).applyQuaternion(b.quat), surf = director.surfaceFor(b.def), d = latLonToDir(lat, lon);
    const ground = Math.max(surf.height(d.x, d.y, d.z, 1), surf.hasOcean ? surf.seaLevel : -1e9);
    fm.place(b.pos.clone().addScaledVector(dir, b.def.radius + ground + alt), env, 0.6); if (formation) formation.reset(fm); rig.setMode(rig.mode);
  }
  const PLACES = [];
  for (const s of EARTH_SITES) PLACES.push({ id: 'earth-' + s.id, label: 'Earth · ' + s.name, go: () => atBody('earth', s.lat, s.lon, s.id === 'atlantic' || s.id === 'pacific' ? 60 : 1500) });
  PLACES.push({ id: 'earth-orbit', label: 'Earth · low orbit', go: () => atBody('earth', 30, -60, 400e3) }, { id: 'earth-far', label: 'Earth · from 40,000 km', go: () => atBody('earth', 15, -70, 4e7) }, { id: 'earth-dive', label: 'Earth · under the Pacific', go: () => atBody('earth', 5, -150, -40) });
  for (const s of MOON_SITES) PLACES.push({ id: 'moon-' + s.id, label: 'Moon · ' + s.name, go: () => atBody('moon', s.lat, s.lon, 3000) });
  PLACES.push({ id: 'moon-orbit', label: 'Moon · orbit', go: () => atBody('moon', 10, 10, 2.5e6) });
  for (const s of MARS_SITES) PLACES.push({ id: 'mars-' + s.id, label: 'Mars · ' + s.name, go: () => atBody('mars', s.lat, s.lon, 4000) });
  PLACES.push({ id: 'mars-orbit', label: 'Mars · orbit', go: () => atBody('mars', 10, -110, 6e6) });
  for (const [id, alt] of [['mercury', 6e6], ['venus', 1.4e7], ['jupiter', 2.2e8], ['io', 5e6], ['europa', 4e6], ['saturn', 2.6e8], ['titan', 6e6], ['uranus', 9e7], ['neptune', 9e7], ['pluto', 3e6]]) PLACES.push({ id, label: id[0].toUpperCase() + id.slice(1), go: () => atBody(id, 20, 30, alt) });
  const starPlace = (name, label) => PLACES.push({ id: 'star-' + name.toLowerCase().replace(/\W+/g, '-'), label: 'Star · ' + label, go: () => { const i = stars.find(name); if (i == null) return; const rec = world.starRecord(i); world.galaxy = universe.milkyWay; world.anchor.copy(rec.gpos); world.enterSystem(rec, new Vector3());
    const p = world.system.bodies[1]; if (p) { world.system.update(world.time); fm.place(p.pos.clone().add(new Vector3(p.def.radius * 3.2, p.def.radius * 0.6, p.def.radius * 1.2)), env, 0); } else fm.place(new Vector3(2 * AU, 0.2 * AU, 0), env, 0); } });
  starPlace('Rigil Kentaurus', 'Alpha Centauri'); starPlace('Sirius', 'Sirius'); starPlace('Vega', 'Vega'); starPlace('Aldebaran', 'Aldebaran'); starPlace('Alcyone', 'Alcyone (Pleiades)'); starPlace('Antares', 'Antares'); starPlace('Thuban', 'Thuban (Alpha Draconis)');
  PLACES.push({ id: 'interstellar', label: 'Deep space · 60 light-years out', go: () => { world.galaxy = universe.milkyWay; world.anchor.copy(universe.solG).add(radecToKit(100, -20).multiplyScalar(60 * LY)); world.system = null; fm.place(new Vector3(), env, 0); } });
  const galPlace = (gid, label, off) => PLACES.push({ id: 'gal-' + gid, label: 'Galaxy · ' + label, go: () => { const g = universe.galaxy(gid); world.jumpToGalaxy(g, g.normal.clone().multiplyScalar(g.radius * off[0]).add(new Vector3(1, 0, 0).applyQuaternion(g.orient).multiplyScalar(g.radius * off[1])), fm.pos); fm.place(new Vector3(), env, 0); fm.quat.setFromUnitVectors(new Vector3(0, 0, -1), g.normal.clone().multiplyScalar(-off[0]).add(new Vector3(-off[1], 0, 0).applyQuaternion(g.orient)).normalize()); } });
  galPlace('milkyway', 'above the Milky Way', [1.1, 0.5]); galPlace('m31', 'Andromeda', [0.9, 1.3]); galPlace('lmc', 'Large Magellanic Cloud', [1.6, 0.4]); galPlace('m104', 'Sombrero', [0.35, 2.2]); galPlace('m51', 'Whirlpool', [1.5, 0.2]); galPlace('m87', 'Virgo A', [1.2, 1.5]);
  PLACES.push({ id: 'intergalactic', label: 'Between galaxies · Local Group', go: () => { const g = universe.milkyWay; world.jumpToGalaxy(g, universe.galaxy('m31').upos.clone().multiplyScalar(0.5), fm.pos); fm.place(new Vector3(), env, 0); } });
  const sight = [...ASSETS.sightings.official, ...ASSETS.sightings.other];
  const goSighting = (s) => { if (s.site.precision === 'orbit') return atBody('earth', 0, -30, 400e3); if (s.site.precision === 'space') return atBody('earth', 0, -30, 1.9e8); if (s.site.lat == null) return atBody('earth', 28, -45, s.altitudeM ?? 3000);
    atBody('earth', s.site.lat, s.site.lon, s.altitudeM ?? 2500); $('place').value = ''; };

  // ---- UI
  const fill = (el, items) => { el.innerHTML = ''; for (const [v, l] of items) { const o = document.createElement('option'); o.value = v; o.textContent = l; el.appendChild(o); } };
  fill($('place'), PLACES.map((p) => [p.id, p.label])); fill($('sighting'), [['', `Sightings (${sight.length})…`], ...sight.map((s) => [s.id, `${s.official ? '●' : '○'} ${s.title} — ${s.where}`.slice(0, 90)])]);
  fill($('craft'), craftCat.list.map((c) => [c.id, c.name])); fill($('drive'), [['origin', 'Origin drive (unexplained)'], ['asBuilt', 'As built today (workbook)']]);
  fill($('viewsel'), Object.entries(VIEWS)); fill($('sensor'), [['normal', 'Eye'], ['ir-white', 'Infrared white-hot'], ['ir-black', 'Infrared black-hot'], ['swir', 'Short-wave IR'], ['nvg', 'Night vision'], ['film', '16 mm film'], ['handheld', 'Phone / hand-held']]);
  fill($('quality'), Object.entries(QUALITY).map(([k, v]) => [k, v.label])); fill($('size'), [['third', '⅓ screen'], ['half', '½ screen'], ['twothirds', '⅔ screen'], ['full', 'Full screen']]); fill($('res'), [['fast', 'Fast (⅓-screen pixels)'], ['match', 'Match window'], ...Object.keys(RESOLUTIONS).map((k) => [k, k])]);
  const fams = [...new Set(ASSETS.aliens.map((a) => a.family))]; fill($('family'), [['', 'Pilot family…'], ...fams.map((f) => [f, `${f} (${ASSETS.aliens.filter((a) => a.family === f).length})`])]);
  const fillAliens = () => fill($('alien'), [['', 'No pilot shown'], ...ASSETS.aliens.filter((a) => !$('family').value || a.family === $('family').value).map((a) => [a.id, a.name])]); fillAliens();
  $('family').onchange = fillAliens; $('alien').onchange = () => setAlien($('alien').value);
  $('place').onchange = () => { const p = PLACES.find((x) => x.id === $('place').value); if (p) p.go(); canvas.focus(); };
  $('sighting').onchange = () => { const s = sight.find((x) => x.id === $('sighting').value); if (!s) return; if (s.craftId && s.craftId !== fm.spec.id) { $('craft').value = s.craftId; setCraft(s.craftId); } goSighting(s);
    $('sensor').value = { ir: 'ir-white', swir: 'swir', nvg: 'nvg', film: 'film', handheld: 'handheld', video: 'normal' }[s.sensor]; applySensor(); $('steer').textContent = `${s.title} (${s.dateSeen || s.year || 'date not stated'}): ${s.description} Finding: ${s.finding || 'none given'}`; };
  $('craft').onchange = () => setCraft($('craft').value); $('drive').onchange = () => { drive = $('drive').value; setCraft(fm.spec.id); };
  $('viewsel').onchange = () => rig.setMode($('viewsel').value);
  function applySensor() { const v = $('sensor').value || 'normal', ir = v.startsWith('ir') || v === 'swir'; pipeline.setSensor(v.startsWith('ir') ? 'ir' : v, { polarity: v === 'ir-black' ? 'black' : 'white', reticle: v !== 'normal' && v !== 'film' && v !== 'handheld' }); if (hull) { hull.setThermal(ir ? 'ir' : null); for (const m of members) m.setThermal(ir ? 'ir' : null); } }
  $('sensor').onchange = applySensor;
  $('quality').value = pipeline.qualityName; $('quality').onchange = () => { pipeline.setQuality($('quality').value); director._clear(); director._sys = null; applySensor(); };
  $('size').value = sizeName; $('size').onchange = () => { sizeName = $('size').value; layout(); }; $('res').value = resName; $('res').onchange = () => { resName = $('res').value; scaleDown = 1; layout(); };
  $('stars').onchange = () => director.setConstellations($('stars').checked);
  $('noon').checked = P.get('noon') !== '0'; $('noon').onchange = () => $('place').onchange();

  // ---- start
  $('craft').value = P.get('craft') || 'tic-tac'; setCraft($('craft').value); $('drive').value = drive;
  if (P.get('at')) { const [bid, la, lo, al] = P.get('at').split(','); PLACES.push({ id: 'custom', label: 'Custom', go: () => atBody(bid, +la, +lo, +al) }); P.set('place', 'custom'); }
  const startPlace = PLACES.find((p) => p.id === (P.get('place') || 'earth-mojave')) || PLACES[0]; $('place').value = startPlace.id; startPlace.go();
  if (P.get('sighting')) { const s = sight[+P.get('sighting')]; if (s) { $('sighting').value = s.id; $('sighting').onchange(); } }
  if (P.get('view')) { rig.setMode(P.get('view')); $('viewsel').value = P.get('view'); } if (P.get('sensor')) { $('sensor').value = P.get('sensor'); applySensor(); } else applySensor();
  if (P.get('alien')) { const a = ASSETS.aliens[+P.get('alien')]; if (a) { $('alien').value = a.id; setAlien(a.id); } }
  if (P.get('stars')) { $('stars').checked = true; director.setConstellations(true); } if (P.get('zoom')) rig.zoom = +P.get('zoom'); if (P.get('yaw')) rig.yaw = +P.get('yaw'); if (P.get('pitch')) rig.pitch = +P.get('pitch');
  if (P.get('face')) { const b = world.system && world.system.get(P.get('face')); if (b) { fm.quat.setFromUnitVectors(new Vector3(0, 0, -1), b.pos.clone().sub(fm.pos).normalize()); rig.setMode('cockpit'); rig.pitch = 0.18; } }
  if (P.get('look')) { const [ra, dec] = P.get('look').split(',').map(Number); fm.quat.setFromUnitVectors(new Vector3(0, 0, -1), radecToKit(ra, dec)); rig.setMode('cockpit'); }
  $('viewsel').value = rig.mode; msg.textContent = '';

  // ---- loop
  let last = performance.now(), acc = 0, frames = 0, fps = 0, slow = 0, frameNo = 0; const rel = new Vector3(), camPos = new Vector3(), up = new Vector3(), tmpQ = new Quaternion();
  const hold = P.get('hold') ? P.get('hold').split(',') : [];
  window.__bench = { world, director, pipeline, get fm() { return fm; }, rig, PLACES, ready: false, frame: 0, errors: [] };
  function frame(now) {
    requestAnimationFrame(frame);
    if (lost || window.__freeze) return;
    const dt = Math.min((now - last) / 1000, 0.1); last = now;
    try {
      if (input.hit('view')) { const k = Object.keys(VIEWS), i = (k.indexOf(rig.mode) + 1) % k.length; rig.setMode(k[i]); $('viewsel').value = k[i]; }
      if (input.hit('constellations')) { $('stars').checked = !$('stars').checked; director.setConstellations($('stars').checked); }
      if (input.hit('drive')) { drive = drive === 'origin' ? 'asBuilt' : 'origin'; $('drive').value = drive; setCraft(fm.spec.id); }
      if (input.hit('pause')) paused = !paused;
      if (input.mouse.down) rig.look(input.mouse.dx * 0.005, input.mouse.dy * 0.004); if (rig.mode !== 'cockpit' && fm.drive !== 'origin' && input.mouse.wheel) rig.zoomBy(Math.pow(1.15, input.mouse.wheel)); if (input.keys.has('BracketLeft')) rig.zoomBy(1 - dt); if (input.keys.has('BracketRight')) rig.zoomBy(1 + dt);
      const scheme = schemeFor(fm.spec, fm.drive), ctl = readControls(input, scheme, ctlState, dt);
      for (const h of hold) { const [k, v] = h.split(':'); ctl[k] = +v; }
      if (!paused) { world.update(dt, fm.pos); fm.step(dt, ctl, env); if (formation) formation.update(dt, fm, 1); }
      const e = env.sample(fm.pos); up.copy(e.body && e.altitude < e.body.def.radius * 2 ? e.up : new Vector3(0, 1, 0).applyQuaternion(fm.quat));
      rig.update(dt, fm, hull.radius * 2, up, alien ? alien.data.body.pilot : null, e, e.body && e.altitude < e.body.def.radius * 3 ? e.body : null);
      camPos.copy(rig.pos); director.setFocus(rel.copy(fm.pos).sub(camPos), hull.radius * 1.15, Math.max((e.clearance ?? 1e9) - hull.radius * 0.3, 0.01)); const S = director.update(dt, camPos, rig.quat, P.get('fov') ? +P.get('fov') : rig.fov);
      hull.object.position.copy(rel.copy(fm.pos).sub(camPos)); hull.object.quaternion.copy(fm.quat); hull.object.visible = rig.mode !== 'cockpit'; hull.animate(dt, { thrust: fm.cls === 'rocket' ? ctl.throttle * (fm.fuel > 0 ? 1 : 0) : 0, spin: true, field: fm.drive === 'origin' ? clamp((Math.log10(Math.max(fm.vs.length(), 1)) - 1.6) / 6, 0, 1) : null });
      members.forEach((m, i) => { const s = formation.members[i]; m.object.position.copy(s.pos).sub(camPos); m.object.quaternion.copy(s.quat); m.animate(dt, { phase: s.phase }); });
      if (alien) { const o = alien.object; alien.animate(dt); o.position.copy(rel).addScaledVector(new Vector3(1, 0, 0).applyQuaternion(fm.quat), hull.radius + alien.heightM * 0.5).addScaledVector(up, -Math.min(hull.radius * 0.5, e.clearance ?? 1e9)); o.quaternion.copy(tmpQ.setFromUnitVectors(new Vector3(0, 1, 0), up)).multiply(new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), now * 0.0002)); }
      pipeline.render(now / 1000);
      // dynamic resolution: if the machine cannot keep up, drop the internal resolution before anything stutters badly
      acc += dt; frames++; if (acc >= 1) { fps = frames / acc; acc = 0; frames = 0; slow = fps < 22 ? slow + 1 : 0; if (slow >= 4 && scaleDown > 0.5 && !P.get('noscale')) { scaleDown *= 0.8; slow = 0; layout(); } }
      const T = fm.telemetry, info = pipeline.renderer.info, n = S.nearest;
      hud.textContent = `${fm.spec.name} · ${fm.drive === 'origin' ? 'origin drive' : 'as built'}${fm.failed ? ' · FAILED: ' + fm.failed : ''}\n` +
        `${T.body || world.galaxy.name}  alt ${isFinite(T.clearance ?? T.altitude) ? formatDistance(T.clearance ?? T.altitude) : '—'}  speed ${formatSpeed(fm.vs.length())}${T.mach > 0.05 && T.mach < 50 ? '  Mach ' + T.mach.toFixed(2) : ''}  ${fm.drive === 'origin' ? 'range ' + (fm.speedSetting * 100).toFixed(0) + '%' : 'g ' + T.g.toFixed(1) + '  fuel ' + (fm.fuel * 100).toFixed(0) + '%'}${T.underwater ? '  UNDER WATER' : ''}\n` +
        `${fps.toFixed(0)} fps · ${pipeline.width}×${pipeline.height} · patches ${n ? n.patchCount : 0} · GPU objects ${info.memory.geometries} geo / ${info.memory.textures} tex · ${world.system ? world.system.def.name : 'no system'} · ${world.galaxy.name}`;
      window.__bench.frame = ++frameNo; window.__bench.ready = frameNo > 3; window.__bench.info = { geometries: info.memory.geometries, textures: info.memory.textures, fps, patches: n ? n.patchCount : 0, queue: n ? n.queue.length : 0, baking: n ? !!n._bake : false };
    } catch (err) { if (window.__bench.errors.length < 5) { window.__bench.errors.push(String(err && err.stack || err)); console.error(err); msg.textContent = 'Error: ' + err.message; } }
    input.endFrame();
  }
  requestAnimationFrame(frame);
}
main().catch((e) => { msg.textContent = 'Failed to start: ' + e.message; console.error(e); (window.__bench = window.__bench || { errors: [] }).errors.push(String(e.stack || e)); });
void KLY; void PC; void DEG; void clamp; void ACCOUNT_CRAFT;
