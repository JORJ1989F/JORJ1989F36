// Scene director: keeps the rendered scene in step with the world. The camera always sits at the origin and
// everything is positioned relative to it in double precision, so nothing jitters at any scale.
import { BufferAttribute, BufferGeometry, Color, DirectionalLight, DynamicDrawUsage, FogExp2, HemisphereLight, Points, Quaternion, Vector3 } from 'three';
import { AU, PC, clamp, kelvinToRGB } from '../core/math.js';
import { aimClouds, cloudVolume } from '../sky/clouds.js';
import { Planet, StarBody } from '../planet/planet.js';
import { createSurface } from '../planet/surfaces.js';
import { estimateSky } from '../render/atmosphere.js';
import { Scatter } from '../planet/scatter.js';
import { EnvLight } from '../render/envlight.js';
import { EquirectMap } from '../planet/surfaces.js';
import { StarField, SectorStars, GalaxyField, MilkyWayPanorama, SpeedLines, StarGlare, starMaterial } from '../sky/sky.js';
import { SECTOR } from '../universe/procgen.js';

const SPACE_SKY = { zenith: [0, 0, 0], horizon: [0, 0, 0], day: 0, air: 0, ambient: [0.006, 0.006, 0.008] };

export class Director {
  constructor({ pipeline, world, textures = {}, heightMaps = {}, crew = null }) {
    this.crew = crew;
    this.pipeline = pipeline; this.world = world; this.textures = textures; this.heightMaps = heightMaps; this.scene = pipeline.scene;
    this.stars = new StarField(world.stars); this.scene.add(this.stars.group);
    this.sector = new SectorStars(); this.scene.add(this.sector.points);
    this.galaxies = new GalaxyField(world.universe, { particles: pipeline.quality.galaxyParticles, steps: pipeline.quality.galaxySteps ?? 28 }); this.scene.add(this.galaxies.group);
    this.pano = textures.milkyway ? new MilkyWayPanorama(textures.milkyway, world.universe) : null; if (this.pano) this.scene.add(this.pano.mesh);
    this.speed = new SpeedLines(); this.scene.add(this.speed.mesh);
    this.glare = new StarGlare(); this.scene.add(this.glare.mesh);
    const g = new BufferGeometry();
    for (const [n, s] of [['position', 3], ['aMag', 1], ['aColor', 3]]) { const a = new BufferAttribute(new Float32Array(96 * s), s); a.setUsage(DynamicDrawUsage); g.setAttribute(n, a); }
    this.dots = new Points(g, starMaterial()); this.dots.material.uniforms.uMinDist.value = 0; this.dots.material.uniforms.uLimit.value = 12; this.dots.frustumCulled = false; this.dots.renderOrder = -9; this.scene.add(this.dots);
    this.sun = new DirectionalLight(0xffffff, 3); this.scene.add(this.sun); this.scene.add(this.sun.target);
    this.hemi = new HemisphereLight(0x8899bb, 0x222018, 0.4); this.scene.add(this.hemi);
    this.scatter = new Scatter(this.scene, pipeline.quality.scatter ?? 1); this._cb = new Vector3(); this._gc2 = [0, 0, 0];
    this.envLight = new EnvLight(pipeline.renderer, this.scene);
    this.sun.castShadow = true; this.sun.shadow.mapSize.set(1024, 1024); this.sun.shadow.bias = -0.0006; this.sun.shadow.normalBias = 0.02;
    this.focus = { pos: new Vector3(), radius: 0, clearance: Infinity }; this._low = new Map(); this._gc = [0.1, 0.1, 0.1]; this._bd = new Vector3(); this._iq = new Quaternion(); this._sunT = [1, 1, 1];
    this.bodies = new Map(); this.surfaces = new Map(); this._sys = null; this.time = 0;
    this.state = { sky: SPACE_SKY, gain: 1, nearest: null, altitude: Infinity, underwater: false, sunDir: new Vector3(0, 1, 0), flux: 1, day: 0 };
    this._rel = new Vector3(); this._sd = new Vector3(); this._sc = new Vector3(); this._pc = new Vector3(); this._g = new Vector3(); this._u = new Vector3();
  }
  /** Shared ground model for a body (used by both the renderer and the flight engine). */
  surfaceFor = (def) => { let s = this.surfaces.get(def.id); if (!s) { s = createSurface(def, this.heightMaps); this.surfaces.set(def.id, s); } return s; };
  _clear() { this._low.clear(); if (this.crew) this.crew.known.clear(); this.scatter.reset(); for (const b of this.bodies.values()) b.dispose(); this.bodies.clear(); this.surfaces.clear(); }
  setConstellations(on) { this.stars.setConstellations(on); }

  /** What the shadow map should cover this frame: position relative to the camera, size, height above the surface. */
  setFocus(rel, radius, clearance = Infinity) { this.focus.pos.copy(rel); this.focus.radius = radius; this.focus.clearance = clearance; }
  /** Linear ground colour under a body-frame direction (from the real map, or the generator for made-up worlds). */
  groundColor(def, dir, out = this._gc) {
    const surf = this.surfaceFor(def); if (surf.color) return surf.color(dir.x, dir.y, dir.z, 2e4, out);
    let m = this._low.get(def.id);
    if (m === undefined) {
      const img = this.textures[def.surface?.color]?.image; m = null;
      if (img) { const c = document.createElement('canvas'); c.width = 1024; c.height = 512; const g = c.getContext('2d', { willReadFrequently: true }); g.drawImage(img, 0, 0, 1024, 512); m = new EquirectMap(1024, 512, g.getImageData(0, 0, 1024, 512).data, 4); }
      this._low.set(def.id, m);
    }
    for (let i = 0; i < 3; i++) out[i] = m ? Math.pow(m.sample(dir.x, dir.y, dir.z, i) / 255, 2.2) : 0.15;
    return out;
  }
  /** camLocal: camera position in the world's local frame. camQuat: camera orientation. */
  update(dt, camLocal, camQuat, fov) {
    const { world, pipeline } = this, cam = pipeline.camera, S = this.state;
    this.time += dt;
    cam.position.set(0, 0, 0); cam.quaternion.copy(camQuat); if (fov && Math.abs(cam.fov - fov) > 1e-4) { cam.fov = fov; cam.updateProjectionMatrix(); }
    if (world.system !== this._sys) { this._clear(); this._sys = world.system; }
    const sys = world.system, ppr = pipeline.pxPerRad;
    let sky = SPACE_SKY, nearest = null, nearAlt = Infinity, dotN = 0, created = false;
    S.underwater = false; S.flux = sys ? sys.flux(camLocal) : 0;
    const starCol = sys ? kelvinToRGB(sys.star.def.temperature || 5772) : [1, 1, 1];
    const adapt = Math.pow(Math.max(S.flux, 1e-6), 0.9);
    if (sys) {
      const pa = this.dots.geometry.attributes;
      for (const b of sys.bodies) {
        const rel = this._rel.copy(b.pos).sub(camLocal), d = rel.length(), def = b.def, isStar = !b.parent;
        const px = (def.radius / Math.max(d, def.radius)) * ppr;
        let r = this.bodies.get(b.id);
        if (isStar) {
          if (!r) { r = new StarBody(def, this.textures); this.bodies.set(b.id, r); this.scene.add(r.root); }
          r.update(rel, b.quat, this.time);
          this.glare.mesh.visible = true; this.glare.update(rel, def.radius, S.flux, this._sc.fromArray(starCol), 1);
          S.sunDir.copy(rel).normalize();
          continue;
        }
        if (!r && px > 1.4 && !created) { r = new Planet(def, { textures: this.textures, heightMaps: this.heightMaps, quality: pipeline.quality, surface: this.surfaceFor(def), crew: this.crew }); this.bodies.set(b.id, r); this.scene.add(r.root); created = true; }
        else if (r && px < 0.7) { r.dispose(); this.bodies.delete(b.id); r = null; }
        const sunDir = this._sd.copy(sys.star.pos).sub(b.pos); const dStar = sunDir.length(); sunDir.multiplyScalar(1 / dStar);
        const fluxB = sys.star.def.luminosity / Math.pow(dStar / AU, 2);
        if (r) {
          const sunColor = this._sc.fromArray(starCol).multiplyScalar(9 * clamp(fluxB / adapt, 0, 6));
          const alt = d - def.radius, up = this._u.copy(rel).multiplyScalar(-1 / d);
          const bodySky = def.atmosphere && alt < def.atmosphere.top * 1.5 ? estimateSky(def.atmosphere, alt, up.dot(sunDir), clamp(fluxB / adapt, 0, 3)) : SPACE_SKY;
          const a = r.update(rel, b.quat, sunDir, { sunColor, sky: bodySky, time: this.time, cloudMore: this.cloudMore });
          if (a < nearAlt) { nearAlt = a; nearest = r; S.body = b; S.up = (S.up || new Vector3()).copy(up); S.bodySun = (S.bodySun || new Vector3()).copy(sunDir); sky = bodySky; S.underwater = r.underwater; S.upDotSun = up.dot(sunDir); }
        } else if (dotN < 96) {                                   // too small to resolve: a point of reflected light
          const I = 0.3 * fluxB * Math.pow(def.radius / d, 2) * 0.25, m = -26.74 - 2.5 * Math.log10(Math.max(I, 1e-30));
          pa.position.setXYZ(dotN, (rel.x / d) * 10, (rel.y / d) * 10, (rel.z / d) * 10); pa.aMag.setX(dotN, m); pa.aColor.setXYZ(dotN, 1, 0.95, 0.85); dotN++;
        }
      }
      pa.position.needsUpdate = pa.aMag.needsUpdate = pa.aColor.needsUpdate = true;
    } else this.glare.mesh.visible = false;
    this.dots.geometry.setDrawRange(0, dotN);
    // how much of the sky survives daylight / water
    const gain = S.underwater ? 0 : 1 - 0.985 * clamp(sky.day * sky.air * 1.6, 0, 1);
    S.sky = sky; S.gain = gain; S.nearest = nearest; S.altitude = nearAlt; S.day = sky.day;
    const pxs = clamp(pipeline.height / 1080, 0.75, 2.6);
    const inMW = world.galaxy === world.universe.milkyWay;
    this.stars.group.visible = inMW; if (inMW) this.stars.update(world.solPc(camLocal, this._pc), gain, pxs);
    this.dots.material.uniforms.uGain.value = gain; this.dots.material.uniforms.uPx.value = pxs;
    this.sector.update(world.universe, world.galaxy, world.galaxyPos(camLocal, this._g), gain, pxs, SECTOR, 2);
    // inside the Sun's neighbourhood the band is the real photograph; farther out the galaxy model takes over
    const solLy = inMW ? this._pc.length() * 3.2616 : Infinity, photo = this.pano ? clamp(1 - (solLy - 250) / 1200, 0, 1) : 0; if (this.pano) this.pano.update(photo * gain * 0.62);
    this.galaxies.homeFade = 1 - photo; this.galaxies.update(world.universePos(camLocal, this._g), ppr, gain * 0.9, world.galaxy, cam);
    // light for craft and other standard materials
    const shadow = nearest && S.upDotSun < -0.02 && nearAlt < nearest.radius * 0.02 ? 0 : 1;
    const dayLight = sky.air > 0.02 ? clamp(0.15 + sky.day, 0, 1) : 1;
    // sunlight reddens and weakens through the air, as on the ground
    const T = this._sunT, atm = nearest && nearest.def.atmosphere; T[0] = T[1] = T[2] = 1;
    if (atm && nearAlt < atm.top) {
      const el = Math.asin(clamp(S.upDotSun, -1, 1)) * 57.3, am = el > -1.5 ? 1 / (Math.sin(Math.max(el, 0) / 57.3) + 0.15 * Math.pow(Math.max(el, 0) + 3.885, -1.253)) : 60, hh = Math.max(nearest.seaAltitude ?? nearAlt, 0);
      for (let i = 0; i < 3; i++) T[i] = Math.exp(-(atm.betaR[i] * atm.HR * Math.exp(-hh / atm.HR) + atm.betaM * 1.1 * atm.HM * Math.exp(-hh / atm.HM)) * am);
    }
    const F = this.focus, R = Math.max(F.radius, 0.2), up = nearest ? S.up : this._u.set(0, 1, 0), key = clamp(S.flux / adapt, 0, 1.5);
    this.sun.target.position.copy(F.pos); this.sun.position.copy(F.pos).addScaledVector(S.sunDir, R * 6);
    const sc = this.sun.shadow.camera; if (Math.abs(sc.right - R) > R * 0.001) { sc.left = -R; sc.right = R; sc.top = R; sc.bottom = -R; sc.near = R * 0.5; sc.far = R * 12; sc.updateProjectionMatrix(); }
    this.sun.color.setRGB(starCol[0] * T[0], starCol[1] * T[1], starCol[2] * T[2]); this.sun.intensity = sys ? 5.4 * key * shadow * (S.underwater ? 0.35 : 1) : 0;
    this.hemi.color.setRGB(sky.zenith[0] + 0.02, sky.zenith[1] + 0.02, sky.zenith[2] + 0.02); this.hemi.groundColor.setRGB(sky.ambient[0], sky.ambient[1], sky.ambient[2]); this.hemi.intensity = 0.25;
    // the craft's own shadow on the ground or sea
    for (const b of this.bodies.values()) if (b.uniforms && b.uniforms.uShadow) b.uniforms.uShadow.value.x = 0;
    if (nearest && F.radius > 0 && F.clearance < R * 160 && S.upDotSun > 0.05 && shadow && this.sun.shadow.map) {
      const dist = F.clearance / S.upDotSun, texel = (2 * R) / 1024, pen = clamp((dist * 0.0093) / texel, 1.6, 90), us = nearest.uniforms;
      us.uShadowMap.value = this.sun.shadow.map.texture; us.uShadowMatrix.value = this.sun.shadow.matrix; us.uShadow.value.set(0.86 * (1 - clamp((dist / R - 90) / 70, 0, 1)), 1 / 1024, pen);
    }
    // rocks and plants near the ground
    if (nearest && S.body && nearAlt < 900 && !S.underwater) { const d = nearest.def, inv = this._iq.copy(S.body.quat).invert(); this._cb.copy(camLocal).sub(S.body.pos).applyQuaternion(inv); this.scatter.update(S.body, nearest.surface, this._cb, nearest.root.position, S.body.quat, nearAlt, (v) => this.groundColor(d, v, this._gc2), d.id === 'earth' || !!d.surface.life, nearest.settled); } else this.scatter.root.visible = false;
    // surroundings for reflections
    let ground = [0.004, 0.004, 0.005], dip = 0;
    if (nearest && S.body) {
      const rr = nearest.radius / (nearest.radius + Math.max(nearAlt, 0)); dip = -Math.sqrt(Math.max(0, 1 - rr * rr));
      const g = this.groundColor(nearest.def, this._bd.copy(up).applyQuaternion(this._iq.copy(S.body.quat).invert())), lit = Math.max(S.upDotSun, 0) * key * 1.7;
      ground = [0, 1, 2].map((i) => Math.min(g[i], 0.75) * (lit * T[i] + sky.ambient[i] * 1.2) + 0.003);
      if (S.underwater) { const c = nearest.uniforms.uFogColor.value; ground = [c.x * 0.6, c.y * 0.6, c.z * 0.6]; }
    }
    // the light falling on small things here (dust, spray, vapour)
    { const l = 1.7 * key * shadow * dayLight * (sys ? 1 : 0); S.sunLight = [0, 1, 2].map((i) => starCol[i] * T[i] * l); S.ambLight = [0, 1, 2].map((i) => (sky.ambient[i] || 0) * 1.1 + (sky.horizon[i] || 0) * 0.25); }
    // 3D clouds and the shadows they throw
    { const cp = this.pipeline.clouds, vol = cp && !!sys && cloudVolume(this.crew), ok = !!(vol && nearest && S.body && nearest.def.id === 'earth' && !S.underwater && nearest.seaAltitude < 42000); if (cp) cp.enabled = ok;
      if (ok) { const el = Math.max(Math.asin(clamp(S.upDotSun, -1, 1)) * 57.3, 0), am = 1 / (Math.sin(el / 57.3) + 0.15 * Math.pow(el + 3.885, -1.253)), sc = [0, 1, 2].map((i) => starCol[i] * 9 * 0.19 * key * clamp((S.upDotSun + 0.09) / 0.12, 0, 1) * Math.exp(-(atm.betaR[i] * atm.HR * 0.75 + atm.betaM * 1.1 * atm.HM * 0.15) * am));
        const I = aimClouds(cp, vol, { camera: this.pipeline.camera, camQuat: this.pipeline.camera.quaternion, body: S.body, planet: nearest, camLocal, sunDir: S.sunDir, sunCol: sc, zenith: sky.zenith, horizon: sky.horizon, time: this.time, more: this.cloudMore }), u = nearest.uniforms;
        u.uVol.value = I.vol; u.uVolNoise.value = vol; u.uVolBody.value.setFromMatrix4(I.toBody); u.uVolMod.value.fromArray(I.mod); }
      else if (nearest && nearest.uniforms.uVol) nearest.uniforms.uVol.value = [0, 1500, 3700, 0]; }
    const hz = S.underwater && nearest ? nearest.uniforms.uFogColor.value.toArray() : sky.horizon, zn = S.underwater ? hz.map((v) => v * 1.6) : sky.zenith;
    this.envLight.update(dt, { up, sunDir: S.sunDir, sunCol: [0, 1, 2].map((i) => starCol[i] * T[i] * key * shadow * (S.underwater ? 0.1 : 1)), zenith: zn, horizon: hz, ground, dip, air: sky.air });
    if (S.underwater && nearest) { const c = nearest.uniforms.uFogColor.value; if (!this.scene.fog) this.scene.fog = new FogExp2(0, 0.028); this.scene.fog.color.setRGB(c.x, c.y, c.z); } else this.scene.fog = null;
    return S;
  }
}
export { PC, Color };
