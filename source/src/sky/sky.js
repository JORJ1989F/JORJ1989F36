// The sky: real stars in true 3D (so constellations distort correctly as you travel), constellation
// figures, generated stars for the rest of every galaxy, galaxies as particle models, and star glare.
import { AdditiveBlending, BufferAttribute, BufferGeometry, Color, DynamicDrawUsage, Group, LineSegments, Matrix3, Matrix4, Mesh, PlaneGeometry, Points, Quaternion, ShaderMaterial, Vector2, Vector3 } from 'three';
import { detailNoiseTexture } from '../planet/planet.js';
import { KLY, MLY, PC, rng, hash32, colourIndexToRGB, clamp } from '../core/math.js';

const STAR_VERT = /* glsl */`
attribute float aMag; attribute vec3 aColor;
uniform vec3 uCamPc; uniform float uGain; uniform float uPx; uniform float uMinDist; uniform float uLimit;
varying vec3 vColor; varying float vI;
void main() {
  vec3 rel = position - uCamPc; float d = length(rel);
  float m = aMag + 5.0 * log(max(d, 1e-7) / 10.0) / 2.302585;        // apparent magnitude from here
  float disp = pow(10.0, -0.18 * (m - 5.0));                          // compressed brightness, 1 at magnitude 5
  vec4 mv = viewMatrix * vec4(rel / d, 0.0);
  gl_Position = projectionMatrix * vec4(mv.xyz, 1.0); gl_Position.z = gl_Position.w * 0.99999;
  float vis = step(uMinDist, d) * smoothstep(uLimit + 0.6, uLimit - 0.6, m);
  gl_PointSize = clamp((1.35 + 0.55 * disp) * uPx, 1.0, 22.0 * uPx);
  vI = clamp(disp * 0.62, 0.0, 1.0) * (1.0 + disp * 0.18) * uGain * vis; vColor = aColor;
}`;
const STAR_FRAG = /* glsl */`
varying vec3 vColor; varying float vI;
void main() {
  vec2 p = gl_PointCoord - 0.5; float r2 = dot(p, p) * 4.0;
  float a = exp(-r2 * 7.5) * 1.25 + 0.10 * exp(-r2 * 1.5); a *= smoothstep(1.0, 0.6, r2);
  gl_FragColor = vec4(mix(vec3(1.0), vColor, 0.72) * vI * a, 1.0);
}`;
const LINE_VERT = /* glsl */`
uniform vec3 uCamPc;
void main() { vec3 rel = position - uCamPc; vec4 mv = viewMatrix * vec4(normalize(rel), 0.0); gl_Position = projectionMatrix * vec4(mv.xyz, 1.0); gl_Position.z = gl_Position.w * 0.99999; }`;

export function starMaterial() {
  return new ShaderMaterial({ uniforms: { uCamPc: { value: new Vector3() }, uGain: { value: 1 }, uPx: { value: 1 }, uMinDist: { value: 0.002 }, uLimit: { value: 7.5 } },
    vertexShader: STAR_VERT, fragmentShader: STAR_FRAG, blending: AdditiveBlending, transparent: true, depthWrite: false, depthTest: true });
}

/** Real catalogue stars + constellation figures. Positions are parsecs from the Sun. */
export class StarField {
  constructor(catalog) {
    this.catalog = catalog; this.group = new Group();
    const n = catalog.count, pos = new Float32Array(n * 3), mag = new Float32Array(n), col = new Float32Array(n * 3), d = catalog.data, s = catalog.stride;
    for (let i = 0; i < n; i++) { pos.set([d[i * s], d[i * s + 1], d[i * s + 2]], i * 3); mag[i] = d[i * s + 3]; col.set(colourIndexToRGB(d[i * s + 4]), i * 3); }
    const g = new BufferGeometry(); g.setAttribute('position', new BufferAttribute(pos, 3)); g.setAttribute('aMag', new BufferAttribute(mag, 1)); g.setAttribute('aColor', new BufferAttribute(col, 3));
    this.material = starMaterial(); this.points = new Points(g, this.material); this.points.frustumCulled = false; this.points.renderOrder = -10; this.group.add(this.points);
    const seg = []; this.figures = [];
    for (const c of catalog.constellations) {
      const mid = new Vector3(); let k = 0;
      for (const [a, b] of c.lines) { seg.push(d[a * s], d[a * s + 1], d[a * s + 2], d[b * s], d[b * s + 1], d[b * s + 2]); mid.add(catalog.position(a)).add(catalog.position(b)); k += 2; }
      this.figures.push({ id: c.id, name: c.name, centrePc: mid.multiplyScalar(1 / Math.max(k, 1)) });
    }
    const lg = new BufferGeometry(); lg.setAttribute('position', new BufferAttribute(new Float32Array(seg), 3));
    this.lineMat = new ShaderMaterial({ uniforms: { uCamPc: this.material.uniforms.uCamPc, uColor: { value: new Color(0x4f86c6) }, uAlpha: { value: 0.5 } }, vertexShader: LINE_VERT,
      fragmentShader: 'uniform vec3 uColor; uniform float uAlpha; void main(){ gl_FragColor = vec4(uColor * uAlpha, 1.0); }', blending: AdditiveBlending, transparent: true, depthWrite: false });
    this.lines = new LineSegments(lg, this.lineMat); this.lines.frustumCulled = false; this.lines.renderOrder = -11; this.lines.visible = false; this.group.add(this.lines);
  }
  /** camPc: observer position in parsecs from the Sun. gain: 0..1 (daylight dims the sky). */
  update(camPc, gain, pixelScale) { const u = this.material.uniforms; u.uCamPc.value.copy(camPc); u.uGain.value = gain; u.uPx.value = pixelScale; this.lineMat.uniforms.uAlpha.value = 0.5 * Math.min(1, gain * 1.5); }
  setConstellations(on) { this.lines.visible = on; }
  /** Screen-independent label anchors: unit directions to each figure's centre as seen from camPc. */
  figureDirections(camPc) { return this.figures.map((f) => ({ id: f.id, name: f.name, dir: f.centrePc.clone().sub(camPc).normalize(), distancePc: f.centrePc.distanceTo(camPc) })); }
}

/** Generated stars near the observer (any galaxy). Refilled when the observer changes sector. */
export class SectorStars {
  constructor(max = 6000) {
    this.max = max; const g = new BufferGeometry();
    for (const [name, size] of [['position', 3], ['aMag', 1], ['aColor', 3]]) { const a = new BufferAttribute(new Float32Array(max * size), size); a.setUsage(DynamicDrawUsage); g.setAttribute(name, a); }
    g.setDrawRange(0, 0);
    this.material = starMaterial(); this.points = new Points(g, this.material); this.points.frustumCulled = false; this.points.renderOrder = -10;
    this.anchor = new Vector3(); this.key = ''; this.stars = [];
  }
  /** gpos: observer position in the galaxy frame (m). Rebuilds when the sector changes. */
  update(universe, galaxy, gpos, gain, pixelScale, sectorSize, radius = 3) {
    const k = `${galaxy.id}:${Math.floor(gpos.x / sectorSize)},${Math.floor(gpos.y / sectorSize)},${Math.floor(gpos.z / sectorSize)}`;
    if (k !== this.key) {
      this.key = k; this.stars = universe.starsNear(galaxy, gpos, radius).slice(0, this.max);
      this.anchor.set(Math.floor(gpos.x / sectorSize) * sectorSize, Math.floor(gpos.y / sectorSize) * sectorSize, Math.floor(gpos.z / sectorSize) * sectorSize);
      const g = this.points.geometry, p = g.attributes.position.array, m = g.attributes.aMag.array, c = g.attributes.aColor.array;
      this.stars.forEach((s, i) => { p[i * 3] = (s.gpos.x - this.anchor.x) / PC; p[i * 3 + 1] = (s.gpos.y - this.anchor.y) / PC; p[i * 3 + 2] = (s.gpos.z - this.anchor.z) / PC; m[i] = s.absMag; c.set(colourIndexToRGB(s.ci), i * 3); });
      g.attributes.position.needsUpdate = g.attributes.aMag.needsUpdate = g.attributes.aColor.needsUpdate = true; g.setDrawRange(0, this.stars.length);
    }
    const u = this.material.uniforms; u.uCamPc.value.copy(gpos).sub(this.anchor).multiplyScalar(1 / PC); u.uGain.value = gain; u.uPx.value = pixelScale;
  }
}

// ------------------------------------------------------------------ galaxies
const GAL_VERT = /* glsl */`
attribute float aSize; attribute vec3 aColor; attribute float aBright;
uniform float uPxPerRad; uniform float uGain; uniform float uMaxPx;
varying vec3 vColor; varying float vA;
void main() {
  vec4 mv = modelViewMatrix * vec4(position, 1.0); float d = length(mv.xyz);
  gl_Position = projectionMatrix * mv; gl_Position.z = gl_Position.w * 0.99998;
  float sx = length(modelMatrix[0].xyz);
  float truePx = aSize * sx / d * uPxPerRad, px = clamp(truePx, 1.5, uMaxPx);
  gl_PointSize = px;
  float k = truePx / px;                      // smaller than a pixel: keep total light; larger than the cap: it has resolved into single stars, fade it
  vA = aBright * uGain * min(k * k, 1.0) * min(1.0, 1.0 / (k * k * k)); vColor = aColor;
}`;
const GAL_FRAG = /* glsl */`
varying vec3 vColor; varying float vA;
void main() { vec2 p = gl_PointCoord - 0.5; float a = exp(-dot(p, p) * 14.0); gl_FragColor = vec4(vColor * vA * a, 1.0); }`;

/** Particle model of one galaxy in unit-radius local space (disc in XZ, Y = spin axis). */
export function buildGalaxyGeometry(g, count = 40000) {
  const r = rng(g.seed), pos = new Float32Array(count * 3), size = new Float32Array(count), col = new Float32Array(count * 3), bright = new Float32Array(count);
  const tint = g.tint || [0.85, 0.9, 1], warm = [1.0, 0.82, 0.58], blue = [0.62 * tint[0] + 0.2, 0.74 * tint[1] + 0.1, 1.0], pink = [1.0, 0.45, 0.6];
  const clumps = Array.from({ length: 9 }, () => [r.gauss() * 0.35, r.gauss() * 0.12, r.gauss() * 0.35, r.range(0.08, 0.3)]);
  for (let i = 0; i < count; i++) {
    let x, y, z, c = warm, s = r.range(0.0025, 0.009), b = r.range(0.3, 1);
    const u = r();
    if (g.kind === 'elliptical') { const rr = -Math.log(1 - u * 0.985) * 0.17, th = r() * 6.283, ph = Math.acos(2 * r() - 1); x = rr * Math.sin(ph) * Math.cos(th); y = rr * Math.cos(ph) * (g.thickness || 0.6); z = rr * Math.sin(ph) * Math.sin(th); c = warm; }
    else if (g.kind === 'irregular') { const q = clumps[Math.floor(r() * clumps.length)]; x = q[0] + r.gauss() * q[3]; y = q[1] + r.gauss() * q[3] * 0.4; z = q[2] + r.gauss() * q[3]; c = r() < 0.55 ? blue : r() < 0.2 ? pink : warm; }
    else if (u < g.bulge + 0.08) { const rr = -Math.log(1 - r() * 0.98) * g.bulge * 0.42, th = r() * 6.283, ph = Math.acos(2 * r() - 1); x = rr * Math.sin(ph) * Math.cos(th); y = rr * Math.cos(ph) * 0.65; z = rr * Math.sin(ph) * Math.sin(th); c = warm; b *= 1.3; }
    else if (g.bar && u < g.bulge + 0.08 + 0.1) { x = r.gauss() * g.bar * 0.5; z = r.gauss() * g.bar * 0.12; y = r.gauss() * 0.02; c = warm; }
    else if (g.kind === 'ring') { const rr = 0.78 + r.gauss() * 0.06, th = r() * 6.283; x = rr * Math.cos(th); z = rr * Math.sin(th); y = r.gauss() * g.thickness; c = r() < 0.75 ? blue : pink; }
    else {
      const rr = Math.min(-Math.log(1 - r() * 0.97) * 0.27 + (g.bar ? g.bar * 0.5 : 0.04), 1.15);
      let th = r() * 6.283;
      if (g.arms && r() < 0.74) {                              // logarithmic spiral arms, tighter scatter near the core
        const arm = Math.floor(r() * g.arms);
        th = (arm / g.arms) * 6.283 + g.wind * Math.log(1 + rr * 6) + r.gauss() * (0.16 + 0.1 * rr);
        c = r() < 0.07 ? pink : blue; b *= 1.25;
      } else c = r() < 0.5 ? warm : [0.95, 0.9, 0.82];
      x = rr * Math.cos(th); z = rr * Math.sin(th); y = r.gauss() * g.thickness * (g.kind === 'lenticular' ? 1.6 : 1);
    }
    if (r() < 0.06) { s = r.range(0.05, 0.16); b *= 0.1; }      // wide faint glow
    pos.set([x, y, z], i * 3); size[i] = s; col.set(c, i * 3); bright[i] = b * 0.2 * Math.min(1, 40000 / count) ** 0.6;
  }
  const geo = new BufferGeometry();
  geo.setAttribute('position', new BufferAttribute(pos, 3)); geo.setAttribute('aSize', new BufferAttribute(size, 1)); geo.setAttribute('aColor', new BufferAttribute(col, 3)); geo.setAttribute('aBright', new BufferAttribute(bright, 1));
  return geo;
}

export class GalaxyField {
  constructor(universe, { steps = 28, particles = 40000, maxModels = 6, range = 260 * MLY } = {}) {
    this.universe = universe; this.particles = particles; this.maxModels = maxModels; this.range = range; this.group = new Group();
    this.uniforms = { uPxPerRad: { value: 1000 }, uGain: { value: 1 }, uMaxPx: { value: 40 } };
    const mat = () => new ShaderMaterial({ uniforms: this.uniforms, vertexShader: GAL_VERT, fragmentShader: GAL_FRAG, blending: AdditiveBlending, transparent: true, depthWrite: false, depthTest: true });
    this.modelMat = mat(); this.models = new Map(); this.builtAt = null; this.list = [];
    const g = new BufferGeometry();
    for (const [name, size] of [['position', 3], ['aSize', 1], ['aColor', 3], ['aBright', 1]]) { const a = new BufferAttribute(new Float32Array(24000 * size), size); a.setUsage(DynamicDrawUsage); g.setAttribute(name, a); }
    g.setDrawRange(0, 0);
    this.far = new Points(g, mat()); this.far.frustumCulled = false; this.far.renderOrder = -20; this.group.add(this.far);
    this.volume = new GalaxyVolume(detailNoiseTexture(), steps); this.volume.mesh.visible = false; this.group.add(this.volume.mesh);
    this._rel = new Vector3();
  }
  /** upos: observer in the universe frame (m). pxPerRad: screen pixels per radian. gain: sky brightness 0..1. */
  update(upos, pxPerRad, gain, home = null, camera = null) {
    this.uniforms.uPxPerRad.value = pxPerRad; this.uniforms.uGain.value = gain; this.uniforms.uMaxPx.value = Math.max(24, pxPerRad * 0.035);
    if (!this.builtAt || this.builtAt.distanceTo(upos) > 4 * MLY) {
      this.builtAt = upos.clone(); this.list = this.universe.galaxiesNear(upos, this.range).slice(0, 24000);
      const a = this.far.geometry.attributes;
      this.list.forEach((g, i) => { a.position.setXYZ(i, (g.upos.x - upos.x) / KLY, (g.upos.y - upos.y) / KLY, (g.upos.z - upos.z) / KLY); a.aSize.setX(i, g.radius / KLY * 0.9); a.aColor.setXYZ(i, g.tint[0], g.tint[1], g.tint[2]); a.aBright.setX(i, 0.55); });
      a.position.needsUpdate = a.aSize.needsUpdate = a.aColor.needsUpdate = a.aBright.needsUpdate = true; this.far.geometry.setDrawRange(0, this.list.length);
    }
    this.far.position.copy(this.builtAt).sub(upos).multiplyScalar(1 / KLY);
    // promote the galaxies that look largest to full particle models
    const scored = this.list.map((g) => ({ g, d: g.upos.distanceTo(upos) })).map((o) => ({ ...o, ang: o.g.radius / Math.max(o.d, o.g.radius * 0.02) })).filter((o) => o.ang > 0.004).sort((a, b) => b.ang - a.ang).slice(0, this.maxModels);
    // the largest disc galaxy in view is drawn as a volume instead of particles
    const vg = camera && scored.find((o) => GalaxyVolume.supports(o.g) && (o.ang > 0.05 || o.g === home));
    const vGain = vg ? gain * (vg.g === home ? this.homeFade ?? 1 : 1) : 0; this.volume.mesh.visible = vGain > 0.004;      // costly pass: skip it whenever it would add nothing
    if (vg) { this.volume.update(vg.g, this._rel.copy(vg.g.upos).sub(upos), camera, vGain); scored.splice(scored.indexOf(vg), 1); }
    const keep = new Set(scored.map((o) => o.g.id)), a = this.far.geometry.attributes.aBright;
    for (const [id, m] of this.models) if (!keep.has(id)) { this.group.remove(m); m.geometry.dispose(); this.models.delete(id); }
    this.list.forEach((g, i) => { const v = keep.has(g.id) || (vg && vg.g === g) ? 0 : 0.55; if (a.getX(i) !== v) { a.setX(i, v); a.needsUpdate = true; } });
    for (const { g } of scored) {
      let m = this.models.get(g.id);
      if (!m) { m = new Points(buildGalaxyGeometry(g, this.particles), this.modelMat); m.frustumCulled = false; m.renderOrder = -19; m.quaternion.copy(g.orient); m.scale.setScalar(g.radius / KLY); this.models.set(g.id, m); this.group.add(m); }
      m.position.copy(g.upos).sub(upos).multiplyScalar(1 / KLY);
    }
  }
}

// Volumetric view of a disc galaxy: the light along each line of sight is added up through an analytic model of
// bulge, bar, disc, spiral arms, star-forming knots and dust. Samples are concentrated in the thin disc, where the
// structure is, and the bulge is integrated in closed form, so few steps give a sharp picture.
const VOL_FRAG = /* glsl */`
uniform vec3 uCam; uniform mat3 uToLocal; uniform float uGain, uArms, uWind, uBulge, uThick, uBar, uRing, uSeed; uniform vec3 uTint; uniform sampler2D uNoise; varying vec3 vDir;
float n1(vec2 p) { return texture2D(uNoise, p).r; }
float fp;                                                    // width of one pixel on the disc plane, in galaxy radii
vec4 Nz(vec2 p, float k) { return textureLod(uNoise, p, clamp(log2(fp * k * 512.0), 0.0, 9.0)); }
float armPhase(vec2 p, float R, vec2 wp) { return atan(p.y, p.x) * uArms - uWind * uArms * log(1.0 + R * 6.0) + (wp.x * 2.6 + wp.y * 1.2) * smoothstep(0.1, 0.5, R); }
const vec3 OLD = vec3(1.0, 0.80, 0.57), PINK = vec3(1.0, 0.30, 0.42);
// the thick, smooth part: old stars, unresolved arm glow and the dust layer
void sampleDisc(vec3 p, out vec3 light, out float dust) {
  float R = length(p.xz), h = uThick * (0.5 + 0.7 * R); vec2 q = p.xz * 0.9 + uSeed, wp = vec2(n1(q * 0.8), n1(q * 0.8 + 0.5)) - 0.5;
  float ph = armPhase(p.xz, R, wp), c = 0.5 + 0.5 * cos(ph), inner = uArms > 0.5 ? smoothstep(uBar * 0.5 + 0.02, uBar * 0.5 + 0.16, R) : 0.0, f = n1(q * 2.1);
  float edge = smoothstep(1.22, 0.7, R), z = exp(-abs(p.y) / h), disc = exp(-R / 0.27) * edge * z; vec3 young = mix(vec3(0.50, 0.68, 1.0), uTint, 0.3);
  if (uArms > 0.5) light = OLD * disc * (1.7 + 1.1 * pow(c, 2.6) * inner) + mix(OLD, young, smoothstep(0.1, 0.55, R)) * exp(-R / 0.55) * edge * z * (0.55 + 2.0 * pow(c, 2.2) * inner * (0.4 + 1.2 * f));
  else light = OLD * disc * 3.0 * (0.8 + 0.4 * f);
  float rq = (R - 0.78) / 0.075; if (uRing > 0.5) light = young * exp(-rq * rq) * z * (1.2 + 3.0 * smoothstep(0.4, 0.7, f)) + OLD * exp(-R / 0.13) * z * 3.0;
  if (uBar > 0.01) light += OLD * 7.0 * exp(-pow(abs(p.x) / (uBar * 0.52), 3.0)) * exp(-abs(p.z) / (uBar * 0.1)) * exp(-abs(p.y) / (h * 1.5));
  float lane = pow(0.5 + 0.5 * cos(ph + 0.75), 7.0), fil = texture2D(uNoise, q * 3.4).a;
  dust = exp(-abs(p.y) / (h * 0.3)) * exp(-R / 0.45) * smoothstep(0.03, 0.14, R) * edge * (uArms > 0.5 ? (lane * 2.4 + fil * 1.3) * (0.4 + inner) : (uRing > 0.5 ? 0.0 : 2.4 * smoothstep(0.25, 0.4, R) * smoothstep(0.75, 0.5, R) + fil * 0.8));
}
// the thin layer where stars are born, drawn once at full sharpness: star clouds, clusters, glowing nurseries, dust feathers
vec3 thinDisc(vec2 p, out float tau) {
  float R = length(p); tau = 0.0; if (R > 1.24) return vec3(0.0);
  if (uArms < 0.5 && uRing < 0.5) { vec2 k = p * 0.9 + uSeed; float w = (Nz(k * 1.3, 1.2).r - 0.5) * 0.12, d = Nz(k * 4.7, 4.2).r * 0.6 + Nz(k * 15.0, 13.5).a * 0.5; tau = 5.0 * smoothstep(0.40, 0.52, R + w) * smoothstep(0.86, 0.66, R + w) * (0.35 + d); return vec3(0.0); }
  vec2 q = p * 0.9 + uSeed, wp = vec2(Nz(q * 0.8, 0.72).r, Nz(q * 0.8 + 0.5, 0.72).r) - 0.5;
  float na = Nz(q * 2.1, 1.9).r, nb = Nz(q * 5.7 + 0.3, 5.1).r, nc = Nz(q * 15.0 + 0.7, 13.5).r, nd = Nz(q * 41.0 + 0.1, 37.0).r, ne = Nz(q * 9.0 + 0.2, 8.0).a;
  float edge = smoothstep(1.24, 0.62, R + (na - 0.5) * 0.35), lump = exp((na * 0.30 + nb * 0.34 + nc * 0.22 + nd * 0.14 - 0.5) * 8.5);
  vec3 young = mix(vec3(0.46, 0.66, 1.0), uTint, 0.25);
  if (uRing > 0.5) { float rq = (R - 0.78) / 0.06; return exp(-rq * rq) * (young * lump * 0.9 + PINK * smoothstep(0.60, 0.74, nb * 0.6 + nc * 0.4) * 2.0) * 0.12; }
  float ph = armPhase(p, R, wp), c = 0.5 + 0.5 * cos(ph), inner = smoothstep(uBar * 0.5 + 0.02, uBar * 0.5 + 0.18, R), a = ph / 6.2831853, l = log(1.0 + R * 6.0);
  float wide = pow(c, 1.7), crest = pow(c, 7.0), fall = exp(-R / 0.62) * edge * inner;
  float clusters = smoothstep(0.58, 0.76, nd * 0.5 + nc * 0.35 + nb * 0.15) * (0.15 + wide), birth = smoothstep(0.57, 0.70, nc * 0.55 + nb * 0.45) * crest;
  vec3 L = (young * (wide * 0.85 + crest * 1.5 + 0.10) * lump + vec3(0.72, 0.84, 1.0) * clusters * 3.4 + PINK * birth * 5.5) * fall;
  // dust: a dark lane on the inner edge of each arm, and feathers sheared off it
  float lane = pow(0.5 + 0.5 * cos(ph + 0.8 + (nb - 0.5) * 1.6), 7.0), feather = smoothstep(0.45, 0.95, Nz(vec2(a * 2.0 + l * 1.5, l * 3.0) + (na - 0.5) * 0.3, 7.0).a) * smoothstep(0.08, 0.5, c), fine = smoothstep(0.55, 1.0, ne) * 0.5;
  tau = (lane * 1.5 + feather * 0.8 + fine * (0.25 + c * 0.6)) * exp(-R / 0.7) * edge * smoothstep(0.03, 0.15, R) * 1.5;
  return L * 0.11;
}
void main() {
  vec3 rd = normalize(uToLocal * normalize(vDir)), ro = uCam; float H = max(uThick * 6.0, 0.05);
  float b = dot(ro, rd), hq = b * b - dot(ro, ro) + 1.6; vec3 sum = vec3(0.0); float T = 1.0;
  float tb = max(-b, 0.0), a = uBulge * 0.34; vec3 pm = ro + rd * tb;                   // closest approach to the core
  float e = length(pm * vec3(1.0, 1.5, 1.0)), behind = b < 0.0 ? 1.0 : 0.5; vec3 bulge = vec3(1.0, 0.78, 0.52) * (exp(-e / a) * 1.9 + exp(-e / (a * 0.28)) * 5.0 + exp(-e / (a * 3.2)) * 0.16) * behind; bulge = mix(bulge, vec3(1.0, 0.93, 0.82) * dot(bulge, vec3(0.4)), smoothstep(2.0, 7.0, bulge.r) * 0.6);
  float tCore = max(-b, 0.0), Tcore = 1.0; bool done = false;
  // where this ray meets the thin disc
  float sy = abs(rd.y) < 1e-4 ? (rd.y < 0.0 ? -1e-4 : 1e-4) : rd.y, tP = -ro.y / sy; vec2 pp = ro.xz + rd.xz * tP; fp = clamp(length(fwidth(pp)), 1e-6, 0.2);
  float tau = 0.0; vec3 thin = vec3(0.0); if (tP > 0.0 && length(pp) < 1.24) thin = thinDisc(pp, tau) * pow(min(1.0 / abs(sy), 7.0), 0.75); bool crossed = false;
  if (hq > 0.0) {
    hq = sqrt(hq); float t0 = max(-b - hq, 0.0), t1 = -b + hq; if (abs(rd.y) > 1e-4) { float ta = (-H - ro.y) / rd.y, tc = (H - ro.y) / rd.y; t0 = max(t0, min(ta, tc)); t1 = min(t1, max(ta, tc)); } else if (abs(ro.y) > H) t1 = -1.0;
    if (t1 > t0) { const int N = VOL_STEPS; float dt = (t1 - t0) / float(N), jit = fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233))) * 43758.5453);
      for (int i = 0; i < N; i++) { float t = t0 + (float(i) + jit) * dt;
        if (!crossed && t > tP && tP > 0.0) { vec3 x = exp(-vec3(0.75, 1.0, 1.35) * tau); sum += thin * T * mix(vec3(1.0), x, 0.8); T *= mix(1.0, x.g, 0.75); sum *= mix(vec3(1.0), vec3(1.0, x.g / x.r, x.b / x.r), 0.2); crossed = true; }
        if (!done && t > tCore) { Tcore = T; done = true; }
        vec3 l; float d; sampleDisc(ro + rd * t, l, d); vec3 k = exp(-vec3(0.75, 1.0, 1.35) * d * 24.0 * dt); sum += l * dt * T; T *= k.g; sum *= mix(vec3(1.0), vec3(1.0, k.g / max(k.r, 1e-3), k.b / max(k.r, 1e-3)), 0.25); }
      if (!done) Tcore = T; } }
  sum = sum * 1.7 + bulge * mix(1.0, Tcore, 0.8); if (!(sum.r < 1e6)) sum = vec3(0.0);
  sum = sum / (1.0 + dot(sum, vec3(0.333)) * 0.22);
  gl_FragColor = vec4(max(sum, 0.0) * uGain, 1.0);
}`;
export class GalaxyVolume {
  constructor(noiseTex, steps = 28) {
    this.uniforms = { uCam: { value: new Vector3() }, uToLocal: { value: new Matrix3() }, uGain: { value: 1 }, uArms: { value: 2 }, uWind: { value: 3 }, uBulge: { value: 0.15 }, uThick: { value: 0.02 }, uBar: { value: 0 }, uRing: { value: 0 }, uSeed: { value: 0 }, uTint: { value: new Vector3(0.8, 0.9, 1) }, uNoise: { value: noiseTex } };
    this.mesh = new Mesh(new PlaneGeometry(2, 2), new ShaderMaterial({ uniforms: this.uniforms, defines: { VOL_STEPS: steps }, blending: AdditiveBlending, transparent: true, depthWrite: false, depthTest: true,
      vertexShader: 'varying vec3 vDir; void main(){ vec3 d = vec3((position.x + projectionMatrix[2][0]) / projectionMatrix[0][0], (position.y + projectionMatrix[2][1]) / projectionMatrix[1][1], -1.0); vDir = transpose(mat3(viewMatrix)) * d; gl_Position = vec4(position.xy, 0.99999, 1.0); }', fragmentShader: VOL_FRAG }));
    this.mesh.frustumCulled = false; this.mesh.renderOrder = -21; this.galaxy = null; this._q = new Quaternion(); this._m = new Matrix4();
  }
  static supports(g) { return g.kind === 'spiral' || g.kind === 'barred' || g.kind === 'lenticular' || g.kind === 'ring'; }
  /** rel: galaxy centre relative to the camera in metres (universe axes). */
  update(g, rel, camera, gain) {
    const u = this.uniforms; this.galaxy = g;
    this._q.copy(g.orient).invert(); u.uToLocal.value.setFromMatrix4(this._m.makeRotationFromQuaternion(this._q));
    u.uCam.value.copy(rel).multiplyScalar(-1 / g.radius).applyQuaternion(this._q);
    u.uGain.value = gain; u.uArms.value = g.arms || 0; u.uWind.value = g.wind || 0; u.uBulge.value = g.bulge; u.uThick.value = g.thickness; u.uBar.value = g.bar || 0; u.uRing.value = g.kind === 'ring' ? 1 : 0; u.uSeed.value = (g.seed % 997) / 997; u.uTint.value.fromArray(g.tint);
  }
}

/** The real Milky Way as photographed from Earth, wrapped around the sky; fades out as you leave the Sun's neighbourhood. */
export class MilkyWayPanorama {
  constructor(tex, universe) {
    const north = universe.milkyWay.normal.clone(), gc = universe.solG.clone().negate().normalize(), x = gc.clone().addScaledVector(north, -gc.dot(north)).normalize(), y = new Vector3().crossVectors(north, x);          // l = 0 at x, l = 90 at y
    this.uniforms = { uMap: { value: tex }, uX: { value: x }, uY: { value: y }, uZ: { value: north }, uGain: { value: 1 } };
    this.mesh = new Mesh(new PlaneGeometry(2, 2), new ShaderMaterial({ uniforms: this.uniforms, blending: AdditiveBlending, transparent: true, depthWrite: false,
      vertexShader: 'varying vec3 vDir; void main(){ vec3 d = vec3((position.x + projectionMatrix[2][0]) / projectionMatrix[0][0], (position.y + projectionMatrix[2][1]) / projectionMatrix[1][1], -1.0); vDir = transpose(mat3(viewMatrix)) * d; gl_Position = vec4(position.xy, 0.99999, 1.0); }',
      fragmentShader: 'uniform sampler2D uMap; uniform vec3 uX, uY, uZ; uniform float uGain; varying vec3 vDir; void main(){ vec3 d = normalize(vDir); float l = atan(dot(d, uY), dot(d, uX)), b = asin(clamp(dot(d, uZ), -1.0, 1.0)); float u = 0.5 - l * 0.15915494; vec2 uv = vec2(u, 0.5 + b * 0.31830989); vec3 c = textureGrad(uMap, uv, vec2(dFdx(b) * 0.3, 0.0), vec2(0.0, dFdy(b) * 0.3)).rgb; c = pow(c, vec3(1.25)); gl_FragColor = vec4(c * uGain, 1.0); }' }));
    this.mesh.frustumCulled = false; this.mesh.renderOrder = -22;
  }
  update(gain) { this.uniforms.uGain.value = gain; this.mesh.visible = gain > 0.004; }
}

/** Streaks of passing dust and starlight that show speed when nothing nearby does. */
export class SpeedLines {
  constructor(n = 700) {
    const p = new Float32Array(n * 6), e = new Float32Array(n * 2), r = rng(8); for (let i = 0; i < n; i++) { const a = r() * 6.283, q = 0.12 + Math.pow(r(), 0.6), z = r(), x = Math.cos(a) * q, y = Math.sin(a) * q; p.set([x, y, z, x, y, z], i * 6); e.set([0, 1], i * 2); }
    const g = new BufferGeometry(); g.setAttribute('position', new BufferAttribute(p, 3)); g.setAttribute('aEnd', new BufferAttribute(e, 1));
    this.uniforms = { uK: { value: 0 }, uPhase: { value: 0 }, uC: { value: new Vector3(0.65, 0.82, 1) } };
    this.mesh = new LineSegments(g, new ShaderMaterial({ uniforms: this.uniforms, blending: AdditiveBlending, transparent: true, depthWrite: false, depthTest: false,
      vertexShader: 'attribute float aEnd; uniform float uK, uPhase; varying float vA; void main(){ float z = fract(position.z + uPhase); float len = 0.02 + 0.32 * uK; vec3 q = vec3(position.xy * 26.0, (z - 0.5) * 90.0 + aEnd * len * 22.0); vec4 mv = modelViewMatrix * vec4(q, 1.0); gl_Position = projectionMatrix * mv; gl_Position.z = 0.0; vA = (1.0 - aEnd) * smoothstep(0.0, 0.2, z) * smoothstep(1.0, 0.8, z) * uK; }',
      fragmentShader: 'uniform vec3 uC; varying float vA; void main(){ gl_FragColor = vec4(uC * vA * 0.9, 1.0); }' }));
    this.mesh.frustumCulled = false; this.mesh.visible = false; this.mesh.renderOrder = 30; this._q = new Quaternion(); this._z = new Vector3(0, 0, -1);
  }
  /** strength 0..1, dir: unit travel direction */
  update(dt, strength, dir) { this.uniforms.uK.value += (strength - this.uniforms.uK.value) * Math.min(1, dt * 3); const k = this.uniforms.uK.value; this.mesh.visible = k > 0.02; if (!this.mesh.visible) return; this.uniforms.uPhase.value = (this.uniforms.uPhase.value + dt * (0.25 + 2.2 * k)) % 1; this.mesh.quaternion.copy(this._q.setFromUnitVectors(this._z, dir)); }
}

/** Glare around a nearby star, drawn at the star's real position so planets can eclipse it. */
export class StarGlare {
  constructor() {
    this.uniforms = { uCenter: { value: new Vector3() }, uSize: { value: 1 }, uColor: { value: new Vector3(1, 1, 1) }, uPower: { value: 1 } };
    this.mesh = new Mesh(new PlaneGeometry(2, 2), new ShaderMaterial({
      uniforms: this.uniforms, blending: AdditiveBlending, transparent: true, depthWrite: false,
      vertexShader: `#include <common>\n#include <logdepthbuf_pars_vertex>\nuniform vec3 uCenter; uniform float uSize; varying vec2 vP;\nvoid main(){ vP = position.xy; vec4 mv = viewMatrix * vec4(uCenter, 1.0); mv.xy += position.xy * uSize; gl_Position = projectionMatrix * mv;\n#include <logdepthbuf_vertex>\n}`,
      fragmentShader: `#include <common>\n#include <logdepthbuf_pars_fragment>\nuniform vec3 uColor; uniform float uPower; varying vec2 vP;\nvoid main(){\n#include <logdepthbuf_fragment>\n float r = length(vP); float a = exp(-r * r * 60.0) * 6.0 + exp(-r * 9.0) * 0.55 + 0.05 / (r * 14.0 + 0.4) * smoothstep(1.0, 0.5, r);\n float ray = pow(max(1.0 - abs(vP.x * vP.y) * 90.0, 0.0), 3.0) * exp(-r * 4.0) * 0.5;\n gl_FragColor = vec4(uColor * uPower * (a + ray) * smoothstep(1.0, 0.75, r), 1.0); }`,
    }));
    this.mesh.frustumCulled = false; this.mesh.renderOrder = -5;
  }
  /** rel: star relative to camera (m); flux: sunlight relative to Earth's; pxPerRad for sizing. */
  update(rel, radius, flux, color, gain = 1) {
    const d = rel.length(), ang = clamp(0.035 + 0.16 * Math.pow(flux, 0.3), 0.012, 0.5);
    this.uniforms.uCenter.value.copy(rel); this.uniforms.uSize.value = Math.max(d * ang, radius * 3.2);
    this.uniforms.uColor.value.copy(color); this.uniforms.uPower.value = clamp(Math.pow(flux, 0.35), 0.15, 6) * gain;
  }
}
export { hash32, Vector2 };
