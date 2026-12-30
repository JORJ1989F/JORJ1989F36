// Physically based sky: single-scattering Rayleigh + Mie, ray-marched. The same GLSL is used by the
// sky shell (what you see looking up or at a planet's limb) and by terrain/water (haze with distance).
import { BackSide, CustomBlending, OneFactor, OneMinusSrcAlphaFactor, Mesh, ShaderMaterial, SphereGeometry, Vector3 } from 'three';

export const ATMO_UNIFORMS = () => ({
  uPlanetPos: { value: new Vector3() },      // planet centre relative to the camera
  uPlanetR: { value: 1 }, uAtmoR: { value: 1 },
  uCPlanet: { value: 0 }, uCAtmo: { value: 0 },   // |camera-centre|^2 - r^2, computed in double precision on the CPU
  uBetaR: { value: new Vector3() }, uBetaM: { value: 0 }, uHR: { value: 8000 }, uHM: { value: 1200 }, uMieG: { value: 0.76 },
  uMieColor: { value: new Vector3(1, 1, 1) },
  uSunDir: { value: new Vector3(0, 1, 0) }, uSunColor: { value: new Vector3(20, 20, 20) },
  uHasAtmo: { value: 0 },
});

export const ATMO_GLSL = /* glsl */`
uniform vec3 uPlanetPos; uniform float uPlanetR; uniform float uAtmoR; uniform float uCPlanet; uniform float uCAtmo;
uniform vec3 uBetaR; uniform float uBetaM; uniform float uHR; uniform float uHM; uniform float uMieG; uniform vec3 uMieColor;
uniform vec3 uSunDir; uniform vec3 uSunColor; uniform float uHasAtmo;
#ifndef ATMO_VIEW_STEPS
  #define ATMO_VIEW_STEPS 10
#endif
#ifndef ATMO_LIGHT_STEPS
  #define ATMO_LIGHT_STEPS 4
#endif
// Optical depth from point p toward the sun; returns (rayleigh, mie). Shadowed by the planet.
vec2 atmoLightDepth(vec3 p, out float lit) {
  float b = dot(p, uSunDir), pp = dot(p, p);
  float hp = b * b - (pp - uPlanetR * uPlanetR);
  lit = (hp > 0.0 && b < 0.0) ? 0.0 : 1.0;
  float tl = -b + sqrt(max(b * b - (pp - uAtmoR * uAtmoR), 0.0));
  float dl = tl / float(ATMO_LIGHT_STEPS);
  vec2 od = vec2(0.0);
  for (int j = 0; j < ATMO_LIGHT_STEPS; j++) {
    vec3 q = p + uSunDir * ((float(j) + 0.5) * dl);
    float h = max(length(q) - uPlanetR, 0.0);
    od += vec2(exp(-h / uHR), exp(-h / uHM)) * dl;
  }
  return od;
}
// In-scattered light along a view ray starting at the camera; trans = how much of what is behind survives.
vec3 atmoScatter(vec3 rd, float tMax, out vec3 trans) {
  trans = vec3(1.0);
  vec3 ro = -uPlanetPos;
  float b = dot(ro, rd), h = b * b - uCAtmo;
  if (h < 0.0) return vec3(0.0);
  h = sqrt(h);
  float t0 = max(-b - h, 0.0), t1 = min(-b + h, tMax);
  if (t1 <= t0) return vec3(0.0);
  float dt = (t1 - t0) / float(ATMO_VIEW_STEPS);
  float mu = dot(rd, uSunDir), g = uMieG;
  float phR = 0.0596831 * (1.0 + mu * mu);
  float phM = 0.1193662 * ((1.0 - g * g) * (1.0 + mu * mu)) / ((2.0 + g * g) * pow(max(1.0 + g * g - 2.0 * g * mu, 1e-4), 1.5));
  vec3 sumR = vec3(0.0), sumM = vec3(0.0), sumMS = vec3(0.0), Tv = vec3(1.0); vec2 od = vec2(0.0);
  // light that has bounced more than once: a soft, pale fill that keeps the horizon white-blue instead of yellow
  vec3 msTint = mix(uMieColor, uBetaR / max(max(uBetaR.r, uBetaR.g), max(uBetaR.b, 1e-12)), 0.38);
  for (int i = 0; i < ATMO_VIEW_STEPS; i++) {
    vec3 p = ro + rd * (t0 + (float(i) + 0.5) * dt);
    float alt = max(length(p) - uPlanetR, 0.0);
    vec2 d = vec2(exp(-alt / uHR), exp(-alt / uHM)) * dt;
    od += d;
    float lit; vec2 ol = atmoLightDepth(p, lit);
    vec3 att = exp(-(uBetaR * (od.x + ol.x) + uBetaM * 1.1 * (od.y + ol.y))) * lit;
    vec3 stepT = exp(-(uBetaR * d.x + uBetaM * 1.1 * d.y));
    sumMS += Tv * (1.0 - stepT) * smoothstep(-0.16, 0.32, dot(normalize(p), uSunDir)); Tv *= stepT;
    sumR += d.x * att; sumM += d.y * att;
  }
  trans = exp(-(uBetaR * od.x + uBetaM * 1.1 * od.y));
  float outside = smoothstep(0.15, 1.6, (length(ro) - uPlanetR) / max(uAtmoR - uPlanetR, 1.0));      // from space the oceans read deep blue, not pale
  return uSunColor * (sumR * uBetaR * phR * 1.35 + sumM * uBetaM * phM * uMieColor + sumMS * msTint * 0.075 * mix(1.0, 0.35, outside)) * mix(1.0, 0.62, outside);
}
// Sunlight colour arriving at a surface point (reddens toward sunset, zero in the planet's shadow).
vec3 atmoSunlight(vec3 worldPos) {
  if (uHasAtmo < 0.5) return vec3(1.0);
  vec3 p = worldPos - uPlanetPos;
  p = normalize(p) * max(length(p), uPlanetR + 1.0);
  float lit; vec2 ol = atmoLightDepth(p, lit);
  return exp(-(uBetaR * ol.x + uBetaM * 1.1 * ol.y));
}
`;

const SKY_VERT = /* glsl */`
#include <common>
#include <logdepthbuf_pars_vertex>
varying vec3 vWorld;
void main() {
  vec4 wp = modelMatrix * vec4(position, 1.0);
  vWorld = wp.xyz;
  gl_Position = projectionMatrix * viewMatrix * wp;
  #include <logdepthbuf_vertex>
}`;
const SKY_FRAG = /* glsl */`
#include <common>
#include <logdepthbuf_pars_fragment>
varying vec3 vWorld;
${ATMO_GLSL}
void main() {
  #include <logdepthbuf_fragment>
  vec3 rd = normalize(vWorld);
  vec3 ro = -uPlanetPos;
  float b = dot(ro, rd), hp = b * b - uCPlanet, tMax = 1e30;
  if (hp > 0.0) { float t = -b - sqrt(hp); if (t > 0.0) tMax = t; }
  vec3 trans; vec3 col = atmoScatter(rd, tMax, trans);
  float a = 1.0 - dot(trans, vec3(0.3333));
  gl_FragColor = vec4(col, a);
}`;

/** Sky shell for one planet. Call update() every frame with camera-relative data. */
export class AtmosphereShell {
  constructor(atmo, radius, quality = {}) {
    this.atmo = atmo; this.radius = radius; this.top = radius + atmo.top;
    this.uniforms = ATMO_UNIFORMS();
    this.material = new ShaderMaterial({
      uniforms: this.uniforms, vertexShader: SKY_VERT, fragmentShader: SKY_FRAG, side: BackSide, transparent: true, depthWrite: false,
      blending: CustomBlending, blendSrc: OneFactor, blendDst: OneMinusSrcAlphaFactor, blendSrcAlpha: OneFactor, blendDstAlpha: OneMinusSrcAlphaFactor,
      defines: { ATMO_VIEW_STEPS: quality.atmoViewSteps ?? 12, ATMO_LIGHT_STEPS: quality.atmoLightSteps ?? 4 },
    });
    // from inside the air the shell sits at a fixed 1,300 km: ground hides it before it is worked out, the Moon and stars still shine through it
    this.inside = this.material.clone(); this.inside.uniforms = this.uniforms; this.inside.vertexShader = SKY_VERT.replace('#include <logdepthbuf_pars_vertex>', '#include <logdepthbuf_pars_vertex>\nuniform float logDepthBufFC;').replace('#include <logdepthbuf_vertex>', '#include <logdepthbuf_vertex>\n  gl_Position.z = (log2(1.3e6) * logDepthBufFC - 1.0) * gl_Position.w;'); this.inside.fragmentShader = SKY_FRAG.replace('#include <logdepthbuf_fragment>', '');
    const seg = 96;
    this.mesh = new Mesh(new SphereGeometry(this.top / Math.cos(Math.PI / seg), seg, seg / 2), this.material);
    this.mesh.frustumCulled = false; this.mesh.renderOrder = 20;
    setAtmoUniforms(this.uniforms, atmo, radius);
  }
  update(planetRel, sunDir, sunColor, altitude = 1e9) {
    this.mesh.material = altitude < Math.min(this.atmo.top * 0.6, 60e3) && this.radius < 8e6 ? this.inside : this.material;
    // the shell is a child of the planet's root group, which is already placed at planetRel
    updateAtmoUniforms(this.uniforms, planetRel, this.radius, this.top, sunDir, sunColor);
  }
  dispose() { this.mesh.geometry.dispose(); this.material.dispose(); this.inside.dispose(); }
}

export function setAtmoUniforms(u, atmo, radius) {
  u.uHasAtmo.value = atmo ? 1 : 0; u.uPlanetR.value = radius;
  if (!atmo) { u.uAtmoR.value = radius; return; }
  u.uAtmoR.value = radius + atmo.top;
  u.uBetaR.value.fromArray(atmo.betaR); u.uBetaM.value = atmo.betaM; u.uHR.value = atmo.HR; u.uHM.value = atmo.HM; u.uMieG.value = atmo.g ?? 0.76;
  u.uMieColor.value.fromArray(atmo.mieColor || [1, 1, 1]);
}
export function updateAtmoUniforms(u, planetRel, radius, top, sunDir, sunColor) {
  u.uPlanetPos.value.copy(planetRel);
  const d2 = planetRel.lengthSq();
  u.uCPlanet.value = d2 - radius * radius; u.uCAtmo.value = d2 - top * top;
  u.uSunDir.value.copy(sunDir); u.uSunColor.value.copy(sunColor);
}

/**
 * Cheap CPU estimate of sky colours at the observer, used for ambient light, reflections on hulls and
 * water, and exposure. Returns linear RGB arrays plus "day" (0 night .. 1 full day) and air density ratio.
 */
export function estimateSky(atmo, altitude, sunElevationSin, flux = 1) {
  if (!atmo) return { zenith: [0, 0, 0], horizon: [0, 0, 0], day: 0, air: 0, ambient: [0.01, 0.01, 0.012] };
  const air = Math.exp(-Math.max(altitude, 0) / atmo.HR) * (altitude < atmo.top ? 1 : 0);
  const day = Math.min(1, Math.max(0, (sunElevationSin + 0.12) / 0.3));
  const s = atmo.betaR, m = Math.max(s[0], s[1], s[2]) || 1, k = 0.55 * day * air * flux * Math.min(1, m / 2e-5 + 0.25);
  const low = Math.max(0, 1 - Math.abs(sunElevationSin) * 4) * day;                  // sunset warmth
  const zen = [s[0] / m * k, s[1] / m * k, s[2] / m * k];
  const mc = atmo.mieColor || [1, 1, 1], haze = Math.min(1, atmo.betaM / 4e-5);
  const hor = [0, 1, 2].map((i) => (zen[i] * 0.55 + (0.45 + 0.4 * haze) * k * mc[i]) * (i === 0 ? 1 + low * 0.9 : i === 1 ? 1 + low * 0.1 : 1 - low * 0.5));
  return { zenith: zen, horizon: hor, day, air, ambient: [0, 1, 2].map((i) => 0.012 + (zen[i] * 0.6 + hor[i] * 0.4) * 0.55) };
}
