// Studio page for checking models:  ?aliens=0,2,4&yaw=0.4&head=1   or  ?craft=disc,orb
import { Vector3, Color, PlaneGeometry, Mesh, MeshStandardMaterial, DirectionalLight } from 'three';
import { Pipeline } from '../src/render/pipeline.js';
import { EnvLight } from '../src/render/envlight.js';
import { buildAlien } from '../src/alien/alienkit.js';
import { buildHull } from '../src/craft/hullkit.js';
import ALIENS from '../data/workbook/aliens.json';
import CRAFT from '../data/workbook/craft.json';
const Q = new URLSearchParams(location.search), cv = document.getElementById('v'), W = innerWidth, H = innerHeight;
const pl = new Pipeline(cv, { quality: 'medium', width: W, height: H }), sc = pl.scene, sun = new Vector3(-0.55, 0.62, 0.62).normalize(); pl.scene.background = new Color(0x2a2e34);
const env = new EnvLight(pl.renderer, sc); env.update(1, { up: new Vector3(0, 1, 0), sunDir: sun, sunCol: [1, 0.95, 0.88], zenith: [0.13, 0.24, 0.5], horizon: [0.55, 0.62, 0.7], ground: [0.5, 0.4, 0.28], dip: 0, air: 1 });
const L = new DirectionalLight(0xfff2e2, 5.4); L.position.copy(sun).multiplyScalar(20); L.castShadow = true; L.shadow.mapSize.set(2048, 2048); L.shadow.bias = -0.0006; L.shadow.normalBias = 0.02; sc.add(L);
const floor = new Mesh(new PlaneGeometry(400, 400), new MeshStandardMaterial({ color: 0x8a7656, roughness: 0.95 })); floor.rotation.x = -Math.PI / 2; floor.receiveShadow = true; sc.add(floor);
const cam = pl.camera, yaw = +(Q.get('yaw') ?? 0.35), out = { ms: [], tris: [] };
const objs = [];
if (Q.get('aliens')) { const ids = Q.get('aliens').split(',').map((k) => (/^\d+$/.test(k) ? ALIENS.aliens[+k] : ALIENS.aliens.find((a) => a.family === k))), head = Q.get('head'), norm = Q.get('norm') !== '0'; let x = 0; const gap = head ? 0.36 : 0.62;
  ids.forEach((a, i) => { const t = performance.now(), m = buildAlien(a.body, { id: a.id }); out.ms.push(Math.round(performance.now() - t)); out.tris.push(m.triangles); const k = norm ? 1 / m.heightM : 1; m.object.scale.setScalar(k); x = (i - (ids.length - 1) / 2) * gap; m.object.position.set(x, 0, 0); m.object.rotation.y = Math.PI + yaw; m.object.traverse((o) => { if (o.isPointLight) o.intensity *= 0.3; }); sc.add(m.object); objs.push(m); });
  const s = 2.2, r = gap * ids.length * 0.5; L.shadow.camera.left = -r - 0.6; L.shadow.camera.right = r + 0.6; L.shadow.camera.top = s; L.shadow.camera.bottom = -s; L.shadow.camera.updateProjectionMatrix();
  cam.fov = 20; const need = Math.max((head ? 0.42 : 1.16) / 2 / Math.tan((10 * Math.PI) / 180), (gap * ids.length) / 2 / Math.tan((10 * Math.PI) / 180) / (W / H)); cam.position.set(0, head ? 0.93 : 0.62, need); cam.lookAt(0, head ? 0.89 : 0.52, 0);
} else { const ids = Q.get('craft').split(','); const c = CRAFT.craft.find((k) => k.id === ids[0]); const h = buildHull(c); sc.add(h.object); objs.push({ animate: (d) => h.animate(d, { thrust: 1, spin: false }) }); h.object.position.y = h.radius * (Q.get('lift') ? +Q.get('lift') : 0.9); h.object.rotation.y = yaw; const s = h.radius * 1.4; Object.assign(L.shadow.camera, { left: -s, right: s, top: s, bottom: -s, near: 0.1, far: 60 + s * 8 }); L.position.copy(sun).multiplyScalar(20 + s * 3); L.shadow.camera.updateProjectionMatrix(); out.tris.push(pl.renderer.info.render.triangles);
  cam.fov = 28; const d = h.radius / Math.tan((14 * Math.PI) / 180) * +(Q.get('zoom') ?? 0.8), p = +(Q.get('pitch') ?? 0.22); cam.position.set(0, h.object.position.y + Math.sin(p) * d, Math.cos(p) * d); cam.lookAt(0, h.object.position.y, 0); cam.near = 0.01; }
cam.updateProjectionMatrix(); let n = 0; const T0 = +(Q.get('t') ?? 2), OPT = { speed: +(Q.get('speed') ?? 0), sit: +(Q.get('sit') ?? 0) }; for (let q = 0; q < T0 * 30; q++) for (const o of objs) o.animate(1 / 30, OPT); window.__game = { errors: [], info: out }; const loop = () => { try { for (const o of objs) o.animate(0.016, OPT); pl.render(n / 60); } catch (e) { window.__game.errors.push(String(e.stack)); } if (++n > 3) window.__game.ready = true; if (n < 6) requestAnimationFrame(loop); }; loop();
