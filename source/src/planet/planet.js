// Planet renderer: a cube-sphere quadtree that refines under the camera from whole-planet view down to
// metre-scale ground, with ocean surface, haze, night lights and clouds. Works for any body definition.
import {
  BufferAttribute, BufferGeometry, CanvasTexture, Data3DTexture, DataArrayTexture, DataTexture, Matrix3, DoubleSide, Group, LinearFilter, LinearMipmapLinearFilter, Mesh, RGBAFormat, RepeatWrapping,
  Matrix4, ShaderMaterial, Sphere, SRGBColorSpace, Vector3, Vector4, Quaternion, RingGeometry, SphereGeometry, AdditiveBlending, FrontSide,
} from 'three';
import { clamp, noise3, hash32 } from '../core/math.js';
import { createSurface, bakeColorMap, HANGAR } from './surfaces.js';
import { FACES, buildPatchArrays, patchDir, patchIndex } from './patchbuild.js';
import { CLOUD_GLSL } from '../sky/clouds.js';
import { GROUND_GLSL, groundArrays } from '../render/groundtex.js';
import { ATMO_GLSL, ATMO_UNIFORMS, AtmosphereShell, setAtmoUniforms, updateAtmoUniforms } from '../render/atmosphere.js';


/** Tiling noise used for ground, wave, cloud and galaxy detail: R = height, G/B = slope, A = ridged second field. */
let _noiseTex = null, _blankArr = null, _blankVol = null;
let _blank = null; const blankTex = () => _blank || (_blank = Object.assign(new DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1, RGBAFormat), { needsUpdate: true }));
const blankVolume = () => _blankVol || (_blankVol = Object.assign(new Data3DTexture(new Uint8Array([0, 0, 0, 0]), 1, 1, 1), { needsUpdate: true }));
const blankArray = () => _blankArr || (_blankArr = Object.assign(new DataArrayTexture(new Uint8Array([128, 128, 128, 255]), 1, 1, 1), { needsUpdate: true }));
export function detailNoiseTexture() {
  if (_noiseTex) return _noiseTex;
  const N = 512, d = new Uint8Array(N * N * 4), v = new Float32Array(N * N), w = new Float32Array(N * N), G = new Float32Array(1024); let sd = 12345; for (let i = 0; i < 1024; i++) { sd = (sd * 16807) % 2147483647; G[i] = (sd / 2147483647) * 6.283185; }
  const pn = (x, y, P, s) => { const X = Math.floor(x), Y = Math.floor(y), fx = x - X, fy = y - Y, g = (i, j) => { const a = G[((((X + i) % P) + P) % P * 57 + (((Y + j) % P) + P) % P * 131 + s * 17) & 1023]; return Math.cos(a) * (fx - i) + Math.sin(a) * (fy - j); }, u = fx * fx * fx * (fx * (fx * 6 - 15) + 10), t = fy * fy * fy * (fy * (fy * 6 - 15) + 10), a = g(0, 0) + (g(1, 0) - g(0, 0)) * u, b = g(0, 1) + (g(1, 1) - g(0, 1)) * u; return a + (b - a) * t; };
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    let a = 0.62, s = 0, r = 0, ra = 0.55, prev = 1; for (let o = 0, P = 5; o < 6; o++, P *= 2) { const n = pn((x / N) * P, (y / N) * P, P, o); s += a * n; a *= 0.52; const q = 1 - Math.abs(pn((x / N) * P + 0.37 * P, (y / N) * P, P, o + 11)) * 1.9; r += q * q * ra * prev; prev = Math.max(0, Math.min(1, q)); ra *= 0.5; }
    v[y * N + x] = s; w[y * N + x] = r;
  }
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const i = y * N + x, dx = v[y * N + ((x + 1) % N)] - v[y * N + ((x + N - 1) % N)], dy = v[((y + 1) % N) * N + x] - v[((y + N - 1) % N) * N + x];
    d[i * 4] = clamp(128 + v[i] * 230, 0, 255); d[i * 4 + 1] = clamp(128 + dx * 1500, 0, 255); d[i * 4 + 2] = clamp(128 + dy * 1500, 0, 255); d[i * 4 + 3] = clamp((w[i] - 0.18) * 300, 0, 255);
  }
  const t = new DataTexture(d, N, N, RGBAFormat);
  t.wrapS = t.wrapT = RepeatWrapping; t.magFilter = LinearFilter; t.minFilter = LinearMipmapLinearFilter; t.generateMipmaps = true; t.anisotropy = _aniso; t.needsUpdate = true;
  return (_noiseTex = t);
}
let _aniso = 2;
/** Ground sharpness at shallow angles: cheap on a graphics card, costly in software rendering. */
export function setGroundSharpness(n) { _aniso = n; if (_noiseTex) { _noiseTex.anisotropy = n; _noiseTex.needsUpdate = true; } }

const COMMON_VERT = /* glsl */`
#include <common>
#include <logdepthbuf_pars_vertex>
attribute vec3 aN2; attribute float aMo; uniform float uSplit; attribute vec3 aDir; attribute vec2 aDetail; attribute float aHeight; attribute vec3 aFine;
varying vec3 vWorld; varying vec3 vN; varying vec3 vDir; varying vec2 vDetail; varying float vHeight; varying vec3 vFine;
void main() {
  vec4 wp = modelMatrix * vec4(position, 1.0); float ed = length(aN2), mt = ed > 0.0 ? smoothstep(1.0 + 1.22 / uSplit, 2.0 - 0.43 / uSplit, length(wp.xyz) / (ed * uSplit)) : 0.0; if (mt > 0.0) wp.xyz += mat3(modelMatrix) * aDir * (aMo * mt);
  vWorld = wp.xyz; vN = normalize(mat3(modelMatrix) * (ed > 0.0 ? mix(normal, aN2 / ed, mt) : normal)); vDir = aDir; vDetail = aDetail; vHeight = aHeight + (ed > 0.0 ? aMo * mt : 0.0); vFine = aFine;
  gl_Position = projectionMatrix * viewMatrix * wp;
  #include <logdepthbuf_vertex>
}`;
const COMMON_FRAG = /* glsl */`
#include <common>
#include <logdepthbuf_pars_fragment>
varying vec3 vWorld; varying vec3 vN; varying vec3 vDir; varying vec2 vDetail; varying float vHeight; varying vec3 vFine;
uniform sampler2D uColorMap; uniform sampler2D uNightMap; uniform sampler2D uCloudMap; uniform sampler2D uNoise;
uniform float uHasNight; uniform float uHasClouds; uniform float uCloudShift; uniform vec3 uAmbient; uniform vec3 uFogColor; uniform float uFogDensity;
uniform vec3 uSkyZenith; uniform vec3 uSkyHorizon; uniform float uTime; uniform float uSeaLevel; uniform vec3 uWaterColor; uniform float uUnderwater;
uniform mat3 uPl; uniform vec4 uPlR; uniform sampler2D uShF, uShW;
// how open the sky is, whether the sun gets past the mountains, how far inside the place this is; the last value also needs its position
vec3 placeLight(vec3 d, out vec2 q) {
  q = vec2(1e9); if (uPlR.w < 0.5) return vec3(1.0, 1.0, 0.0); vec3 p = uPl * d; if (p.z < 0.5) return vec3(1.0, 1.0, 0.0); q = p.xy / p.z * uPlR.z; float m = max(abs(q.x), abs(q.y)), w = 1.0 - smoothstep(0.90, 0.985, m / uPlR.y); if (w <= 0.0) return vec3(1.0, 1.0, 0.0);
  vec2 s = texture2D(uShW, q / uPlR.y * 0.5 + 0.5).rg; float f = 1.0 - smoothstep(0.88, 0.98, m / uPlR.x); if (f > 0.0) s = mix(s, texture2D(uShF, q / uPlR.x * 0.5 + 0.5).rg, f); return vec3(mix(vec2(1.0), s, w), 1.0 - smoothstep(0.62, 0.97, m / uPlR.y));
}
uniform mat3 uVolBody; uniform vec3 uVolMod;
${CLOUD_GLSL}
float volShadow(vec3 w, vec3 dirN, float h, float up, vec3 sun) {
  if (uVol.x < 0.01 || h > uVol.y || up < 0.02) return 1.0; float s = (mix(uVol.y, uVol.z, 0.22) - h) / max(up, 0.16); vec3 p = uVolMod + uVolBody * (w + sun * s); p.x += uTime * 6.0; float c = volCover(dirN, p, uCloudMap, uCloudShift), d = volShape(p, mix(uVol.y, uVol.z, 0.22), c, false);
  return mix(1.0, 0.16 + 0.84 * exp(-d * 5.0), uVol.x * (1.0 - smoothstep(4e4, 1.2e5, length(w))));
}
uniform float uEmissive; uniform float uGas; uniform float uSnow; uniform vec3 uTint;
${ATMO_GLSL}
const float SUN_SURF = 0.19;        // sunlit white ground lands just under paper-white after tone mapping
uniform sampler2D uShadowMap; uniform mat4 uShadowMatrix; uniform vec3 uShadow;      // x: strength, y: texel size, z: softness in texels
float unpackDepth(vec4 v) { return dot(v, vec4(255.0 / 256.0 / (256.0 * 256.0 * 256.0), 255.0 / 256.0 / (256.0 * 256.0), 255.0 / 256.0 / 256.0, 255.0 / 256.0)); }
float castShadow(vec3 wp) {
  if (uShadow.x < 0.01) return 1.0;
  vec4 sc = uShadowMatrix * vec4(wp, 1.0); vec3 c = sc.xyz / sc.w;
  if (c.x < 0.02 || c.x > 0.98 || c.y < 0.02 || c.y > 0.98) return 1.0;
  float z = min(c.z, 0.9995), s = 0.0, st = uShadow.y * uShadow.z, a = fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233))) * 43758.5453) * 6.283;
  for (int i = 0; i < 12; i++) { float k = float(i), r = sqrt((k + 0.5) / 12.0) * st, t = k * 2.39996 + a; s += step(z - 0.002, unpackDepth(texture2D(uShadowMap, c.xy + r * vec2(cos(t), sin(t))))); }
  return 1.0 - uShadow.x * (1.0 - s / 12.0);
}
vec2 planetUv(vec3 d) {
  float u = atan(-d.z, d.x) * 0.15915494 + 0.5, v = asin(clamp(d.y, -1.0, 1.0)) * 0.31830989 + 0.5;
  float ub = fract(u + 0.5) - 0.5;                       // same place, but continuous across the date line
  return vec2(fwidth(u) > 0.25 ? ub : u, v);
}
vec3 detail(float scale) { return texture2D(uNoise, vDetail / scale).rgb - 0.5; }
vec3 applyAir(vec3 col, vec3 rd, float dist) {
  if (uHasAtmo > 0.5 && uUnderwater < 0.5) {
    // far away the mesh is a coarse polygon under the true sphere; measure the air path to the ideal sphere there
    float b = dot(-uPlanetPos, rd), h = b * b - uCPlanet, tS = h > 0.0 ? -b - sqrt(h) : dist;
    float air = mix(dist, tS > 0.0 ? tS : dist, smoothstep(3e4, 3e5, dist));
    vec3 tr; vec3 ins = atmoScatter(rd, air, tr); col = col * tr + ins;
  }
  return mix(col, uFogColor, 1.0 - exp(-dist * uFogDensity));
}`;

const TERRAIN_FRAG = /* glsl */`${COMMON_FRAG}
uniform vec4 uLake; uniform float uDry; uniform vec3 uPSoil, uPRock, uPVeg; uniform vec4 uPv, uPx, uStrata[8]; uniform vec3 uRingN; uniform vec4 uRing; uniform sampler2D uRingMap;
vec2 gDx, gDy; uniform float uTree, uClear; uniform vec4 uLow; uniform vec3 uTone;
vec2 hash2(vec2 p) { vec3 q = fract(vec3(p.xyx) * vec3(0.1031, 0.1030, 0.0973)); q += dot(q, q.yzx + 33.33); return fract((q.xx + q.yz) * q.zy); }
// treetops seen from the air: a packed field of rounded crowns. xy: tilt of the crown, z: height, w: tone of this tree
vec4 canopy(vec2 p) {
  vec2 i = floor(p), f = p - i; vec4 r = vec4(0.0, 0.0, 0.0, 0.5);
  for (int a = -1; a <= 1; a++) for (int b = -1; b <= 1; b++) { vec2 g = vec2(float(a), float(b)), o = hash2(mod(i + g, 32.0) + 3.7), h = hash2(mod(i + g, 32.0) + 71.3), d = (f - g - o * 0.85 - 0.07) / (0.42 + 0.34 * h.x); float q = dot(d, d), z = sqrt(max(1.0 - q, 0.0)) * (0.55 + 0.45 * h.y); if (z > r.z) r = vec4(d, z, h.x); }
  return r;
}
${GROUND_GLSL}
// the turns and sizes are chosen so every pattern repeats exactly in the 16,384 m frame the squares share: no seams
vec4 tap(float scale, vec2 cs, float w) { if (w < 0.01) return vec4(0.0); float c = cs.x, s = cs.y; mat2 m = mat2(c, s, -s, c); vec4 n = textureGrad(uNoise, m * vDetail / scale, m * gDx / scale, m * gDy / scale); n.rgb -= 0.5; n.gb = mat2(c, -s, s, c) * n.gb; return n * w; }
void main() {
  #include <logdepthbuf_fragment>
  float dist = length(vWorld); vec3 rd = vWorld / dist;
  vec3 up = normalize(vWorld - uPlanetPos), dirN = normalize(vDir);
  vec2 uv = planetUv(dirN);
  vec3 albedo = texture2D(uColorMap, uv).rgb * uTint; float g = 1.0 - uGas;
  if (uDry > 0.5 && vHeight > 0.3) albedo = mix(albedo, vec3(0.13, 0.135, 0.07), smoothstep(1.25, 1.9, albedo.b / max(albedo.r, 0.004)) * smoothstep(0.35, 0.12, albedo.r));      // small islands the photo shows as sea
  // detail at six scales, from pebbles to mountainsides; each fades out before it would shimmer
  float w0 = 1.0 - smoothstep(6.0, 30.0, dist), w1 = 1.0 - smoothstep(30.0, 190.0, dist), w2 = 1.0 - smoothstep(240.0, 1700.0, dist), w3 = 1.0 - smoothstep(2.2e3, 1.5e4, dist), w4 = 1.0 - smoothstep(2e4, 1.4e5, dist), w5 = 1.0 - smoothstep(1.5e5, 9e5, dist);
  gDx = dFdx(vFine.xy); gDy = dFdy(vFine.xy); w0 *= g; w1 *= g; w2 *= g; w3 *= g; w4 *= g; w5 *= g;
  vec4 d0 = tap(3276.8 / 1928.0, vec2(0.8, 0.6), w0), d1 = tap(3276.8 / 364.0, vec2(-0.6, 0.8), w1), d2 = tap(3276.8 / 46.0, vec2(0.6, 0.8), w2), d3 = tap(655.36, vec2(-0.8, 0.6), w3), d4 = tap(5461.3333, vec2(0.0, 1.0), w4), d5 = tap(16384.0, vec2(1.0, 0.0), w5);
  vec3 N = normalize(vN), east = normalize(cross(vec3(0.0, 1.0, 0.0), up) + vec3(1e-4, 0.0, 0.0)), north = cross(up, east);
  float geoSlope = 1.0 - clamp(dot(N, up), 0.0, 1.0), steep = mix(1.0, smoothstep(0.004, 0.09, geoSlope), g * uDry);      // plains stay smooth, slopes break up
  vec2 pq; vec3 pl = placeLight(dirN, pq); float pk = clamp(pl.z + (d4.r + d5.r) * 0.25 * step(0.001, pl.z) * step(pl.z, 0.999), 0.0, 1.0);
  float wood = 0.0; if (pk > 0.0 && uPx.z > 0.5) {      // the real colours of this place: soil, rock (in layers), plants up to the tree line
    float rk = smoothstep(0.035, 0.17, geoSlope + d3.r * 0.045 + d2.r * 0.035 + d1.r * 0.02); vec3 rc = uPRock; float hh = vHeight + d4.r * 34.0 + d3.r * 15.0;
    if (uPx.w > 0.5) for (int i = 0; i < 8; i++) { if (float(i) >= uPx.w) break; rc = mix(rc, uStrata[i].yzw, smoothstep(-8.0, 8.0, hh - uStrata[i].x)); }
    vec3 sc = mix(uPSoil, rc, uPx.w > 0.5 ? 0.45 : 0.0); if (uPv.w > 0.5) { float r = length(pq) / 1000.0 + d4.r * 0.9 + d5.r * 0.6; float b = smoothstep(-0.15, 0.75, sin(r * 1.02 + 0.4) + 0.35 * sin(r * 2.7)) * smoothstep(23.0, 17.0, r); sc = mix(sc, uPRock * 0.85, b); }
    vec3 cc = mix(sc, rc, rk) * (1.0 + 0.55 * d3.r + 0.4 * d4.r + 0.3 * d2.r); float lowland = smoothstep(uLow.w + 3.0, uLow.w - 3.0, vHeight + d3.r * 5.0); cc = mix(cc, uLow.rgb * (0.75 + 0.7 * hash2(floor(pq / vec2(140.0, 260.0))).x) * (1.0 + 0.5 * d2.r), lowland);
    float vg = uPv.x * smoothstep(uPv.y + 130.0, uPv.y - 170.0, vHeight + d3.r * 260.0 + d4.r * 160.0) * (1.0 - smoothstep(0.20, 0.42, geoSlope + d2.r * 0.10)); float vp = smoothstep(1.02 - vg * 1.35, 1.24 - vg * 1.15, 0.5 + d3.r * 0.8 + d4.r * 0.7 + d2.r * 0.5);
    cc = mix(cc, uPVeg * (1.0 + 0.9 * d2.r + 0.8 * d3.r + 0.5 * d4.r), vp); cc = mix(vec3(dot(cc, vec3(0.3, 0.59, 0.11))), cc, 0.86); albedo = mix(albedo, max(cc, 0.004) * 0.84, pk * 0.94); wood = vp * uTree * pk * smoothstep(uPv.y + 60.0, uPv.y - 60.0, vHeight + d3.r * 220.0);
  }
  albedo *= mix(vec3(1.0), uTone, pl.z);
  if (uPx.x > 0.0) albedo = mix(albedo, vec3(0.70, 0.75, 0.80), smoothstep(uPx.x * 1.02, uPx.x * 0.93, length(pq) + (d4.r + d3.r) * uPx.x * 0.12));
  float green = clamp((albedo.g - max(albedo.r, albedo.b) * 0.96) * 14.0, 0.0, 1.0) * uDry, bright = dot(albedo, vec3(0.333)), sandy = clamp((albedo.r - albedo.b) * 6.0, 0.0, 1.0) * (1.0 - green) * smoothstep(0.12, 0.35, bright);
  // stone shows through on slopes and in broken patches
  float patches = smoothstep(0.55, 0.95, d3.a * 0.8 + d2.a * 0.3 + d4.a * 0.3) * 0.32, rock = clamp(smoothstep(0.10, 0.34, geoSlope + d3.r * 0.10 + d2.r * 0.06) + patches * (1.0 - sandy * 0.7), 0.0, 1.0) * g * w4;
  vec2 bump = d0.gb * mix(0.9, 1.25, rock) + d1.gb * mix(0.7, 1.35, rock) * mix(0.55, 1.0, steep) + (d2.gb * mix(0.5, 1.4, rock) + d3.gb * mix(0.45, 1.25, rock) + d4.gb * mix(0.4, 1.0, rock)) * mix(0.22, 1.0, steep) + d5.gb * 0.6 * mix(0.4, 1.0, steep);
  float rip = 0.0; if (sandy > 0.05) { vec2 rp = vDetail + d2.rg * 26.0; float a1 = rp.x * 0.82 + rp.y * 0.57; rip = sin(a1 * 6.283 / 0.42 + d1.r * 7.0) * w0 * 0.10 + sin(a1 * 6.283 / 27.0 + d2.r * 9.0) * w2 * 0.03; bump += vec2(0.82, 0.57) * rip * sandy * (1.0 - rock) * 1.4; }
  N = normalize(N + (east * bump.x + north * bump.y) * 1.25 * g);
  float strata = texture2D(uNoise, vec2(vHeight / 460.0 + d3.r * 0.35, 0.37)).r + texture2D(uNoise, vec2(vHeight / 61.0 + d2.r * 0.4, 0.71)).a * 0.35 * w3;
  vec3 stone = mix(vec3(bright), albedo, 0.55) * mix(0.86, 0.42 + 0.62 * strata, steep) * mix(vec3(1.0), vec3(1.10, 0.98, 0.86), 0.5);
  float lake = 0.0; if (uLake.w > 0.5) { float ld = length(dirN - uLake.xyz) * uLake.w; lake = smoothstep(3300.0, 2300.0, ld + d3.r * 1100.0 + d2.r * 260.0); rock *= 1.0 - lake; }
  // photographed materials: which one covers this spot, from slope, height, colour and moisture
  float photo = 0.0;
  if (uPhoto * g > 0.5 && dist < 2.6e4) {
    float nearF = 1.0 - smoothstep(120.0, 900.0, dist), farF = 1.0 - smoothstep(5e3, 2.6e4, dist); photo = max(farF, nearF);
    float edge = d1.r * 0.05 + d2.r * 0.08 + d3.r * 0.05, cliff = smoothstep(0.17, 0.33, geoSlope + edge), left = 1.0;
    float icy = max(smoothstep(0.50, 0.72, bright) * (1.0 - clamp((albedo.r - albedo.b) * 5.0, 0.0, 1.0)) * (1.0 - uSnow) * uHasAtmo, uSnow * smoothstep(-500.0, 700.0, vHeight + (d3.r * 1500.0 + d2.r * 420.0 + d4.r * 900.0) * (1.0 - 0.78 * pk) - mix(5500.0 - 5500.0 * smoothstep(0.42, 0.95, abs(dirN.y)), uPv.z, uPx.z > 0.5 ? pk : 0.0)) * (1.0 - smoothstep(0.16, 0.36, geoSlope + d2.a * 0.10 + d3.a * 0.08)));
    lay(6.0, icy, 10.0, 0.8, nearF, farF); left *= 1.0 - icy;
    float wC = cliff * left; left -= wC;
    if (wC > 0.012) {                                                      // cliffs are projected from the side, so the strata stay level
      float ax = abs(dot(N, normalize(cross(up, abs(up.y) < 0.99 ? vec3(0.0, 1.0, 0.0) : vec3(1.0, 0.0, 0.0))))); vec2 q0 = vec2(vFine.x + vFine.y, vFine.z), q1 = vec2(vFine.y - vFine.x, vFine.z); vec2 hx = vec2(dFdx(vFine.z), dFdy(vFine.z));
      float k = smoothstep(0.35, 0.65, ax); vec2 q = k > 0.5 ? q0 : q1, qx = k > 0.5 ? vec2(gDx.x + gDx.y, hx.x) : vec2(gDx.y - gDx.x, hx.x), qy = k > 0.5 ? vec2(gDy.x + gDy.y, hx.y) : vec2(gDy.y - gDy.x, hx.y);
      if (uHasAtmo > 0.5) layAt(5.0, wC, q, qx, qy, 4.0, false, 1.3, nearF, farF); else layAt(4.0, wC, q, qx, qy, 7.0, false, 1.2, nearF, farF);
    }
    float wR = clamp(rock * 1.15 + smoothstep(0.06, 0.17, geoSlope + edge) * 0.8 - lake, 0.0, 1.0) * left; left -= wR; lay(4.0, wR, 11.0, 1.15, nearF, farF);
    float lakeW = lake * left; left -= lakeW; lay(0.0, lakeW, 15.0, 0.55, nearF, farF);
    float wG = green * left, dryG = smoothstep(-0.1, 0.25, d2.r + d3.r * 0.6); left -= wG; lay(2.0, wG * (1.0 - dryG * 0.75), 16.0, 0.9, nearF, farF); lay(3.0, wG * dryG * 0.75, 4.0, 1.0, nearF, farF);
    float clay = uHasAtmo * smoothstep(0.05, 0.35, d3.r + d2.r * 0.5) * 0.7 * left; left -= clay; lay(0.0, clay, 13.0, 1.0, nearF, farF); lay(1.0, left, 22.0, uHasAtmo > 0.5 ? 0.8 : 1.15, nearF, farF);
    gCol /= max(gW, 1e-3); gN /= max(gW, 1e-3); gH /= max(gW, 1e-3);
    bump = mix(bump, bump - d0.gb * 0.95 - d1.gb * 0.9, photo); d0.r *= 1.0 - photo * 0.8; d1.r *= 1.0 - photo * 0.6;
  }
  float micro = 1.0 + g * (d0.r * 0.9 + d1.r * 0.6 + (d2.r * 0.5 + d3.r * 0.42 + d4.r * 0.42) * mix(0.45, 1.0, steep) + d5.r * 0.38);
  if (lake > 0.0) {                                                       // pale, sun-cracked clay
    vec4 k0 = texture2D(uNoise, vDetail / 5.1), k1 = texture2D(uNoise, vDetail / 1.63 + 0.37); float cr = smoothstep(0.80, 1.0, k0.a) * w1 + smoothstep(0.78, 1.0, k1.a) * w0 * 0.7;
    albedo = mix(albedo, vec3(0.50, 0.405, 0.30) * (1.0 + d2.r * 0.16 + d3.r * 0.22 + d1.r * 0.10) * (1.0 - 0.42 * clamp(cr, 0.0, 1.0)), lake * 0.92); micro = mix(micro, 1.0 + d0.r * 0.35 + d1.r * 0.12, lake); sandy *= 1.0 - lake; bump = mix(bump, d0.gb * 0.5 + d1.gb * 0.12 + d2.gb * 0.06 + (k0.gb - 0.5) * cr * 0.6 * w1, lake); N = normalize(mix(normalize(vN), up, 0.8 * lake)); N = normalize(N + (east * bump.x + north * bump.y) * 1.1); green *= 1.0 - lake; }
  vec3 veg = mix(albedo * vec3(0.72, 0.86, 0.5), albedo * vec3(1.15, 1.1, 0.8), smoothstep(-0.25, 0.3, d1.r + d2.r + d3.r));
  albedo = mix(albedo, veg, green * w3 * 0.75); albedo = mix(albedo, stone, rock * 0.85) * max(micro, 0.15);
  albedo *= mix(vec3(1.0), gCol, photo); albedo *= 1.0 - g * 0.5 * (1.0 - photo * 0.85) * (1.0 - lake * 0.8) * smoothstep(0.02, -0.35, d0.r + d1.r * mix(0.45, 0.8, steep) + d2.r * 0.5 * steep);                 // hollows hold shade
  float snowLine = mix(5500.0 - 5500.0 * smoothstep(0.42, 0.95, abs(dirN.y)), uPv.z, uPx.z > 0.5 ? pk : 0.0);                  // lower toward the poles
  float snow = uSnow * smoothstep(snowLine - 500.0 * (1.0 - 0.7 * pk), snowLine + 700.0 * (1.0 - 0.6 * pk), vHeight + (d3.r * 1500.0 + d2.r * 420.0 + d4.r * 900.0) * (1.0 - 0.78 * pk)) * (1.0 - smoothstep(0.16, 0.36, geoSlope + d2.a * 0.10 + d3.a * 0.08));
  albedo = mix(albedo, vec3(0.86, 0.89, 0.94) * (0.94 + d1.r * 0.2 + d2.r * 0.2), snow * w5);
  if (uPx.z < 0.5 && uDry > 0.5) wood = green * smoothstep(0.075, 0.03, bright) * 0.9;      // elsewhere on Earth, dark green in the photo is forest
  if (uClear > 0.0) wood *= smoothstep(uClear * 0.75, uClear * 1.1, length(pq) + d2.r * uClear * 0.3);
  wood *= smoothstep(300.0, 620.0, dist) * (1.0 - snow * 0.75); if (wood > 0.02 && dist < 9e3) {
    float cl = smoothstep(0.30, 0.55, wood + d2.r * 0.5 + d3.r * 0.4), fp = max(length(gDx), length(gDy)) / 8.0, sharp = 1.0 - smoothstep(0.35, 1.1, fp); vec4 cp = canopy(vFine.xy / 8.0); vec3 qa = dFdx(vWorld), qb = dFdy(vWorld), T = qa * gDy.y - qb * gDx.y, B = qb * gDx.x - qa * gDy.x; float det = gDx.x * gDy.y - gDx.y * gDy.x; T = normalize(T * sign(det) + 1e-9); B = normalize(B * sign(det) + 1e-9);
    albedo = mix(albedo, albedo * mix(0.72, (0.22 + 0.95 * smoothstep(0.1, 0.85, cp.z)) * (0.72 + 0.6 * cp.w), sharp), cl); N = normalize(N + (T * cp.x + B * cp.y) * 0.95 * sharp * cl * step(0.01, cp.z)); photo *= 1.0 - cl;
  } else if (wood > 0.02) albedo *= mix(1.0, 0.72, smoothstep(0.30, 0.55, wood + d2.r * 0.5 + d3.r * 0.4));
  if (photo > 0.0) {                                                    // tilt the surface by the photographed relief, in the texture's own directions
    vec3 qa = dFdx(vWorld), qb = dFdy(vWorld), T = qa * gDy.y - qb * gDx.y, B = qb * gDx.x - qa * gDy.x; float det = gDx.x * gDy.y - gDx.y * gDy.x; T = normalize(T * sign(det) + 1e-9); B = normalize(B * sign(det) + 1e-9);
    N = normalize(N + (T * gN.x + B * gN.y) * 1.05 * photo); albedo *= mix(1.0, 0.55 + 0.9 * clamp(gH, 0.0, 1.0), photo * 0.55);
  }
  // seabed darkens and blues with depth when seen through water
  float depth = max(uSeaLevel - vHeight, 0.0) * (1.0 - pk * uPx.y);
  if (uSeaLevel > -1e8) albedo = mix(albedo, uWaterColor * 2.0, clamp(depth / 60.0, 0.0, 0.92) * step(0.01, depth));
  vec3 sunT = atmoSunlight(vWorld);
  float sunUp = dot(up, uSunDir), ndl = max(dot(N, uSunDir), 0.0) * smoothstep(-0.06, 0.06, sunUp);
  if (uHasAtmo < 0.5) { float nv = max(dot(N, -rd), 0.05); ndl = ndl * mix(1.0, 1.25 / (ndl + nv + 0.25), 0.55) * (1.0 + 0.9 * pow(max(dot(-rd, uSunDir), 0.0), 24.0)); }        // airless dust scatters back toward the Sun
  float cloud = 0.0;
  if (uHasClouds > 0.5) { vec3 cs = normalize(dirN + vec3(0.0)); cloud = texture2D(uCloudMap, uv + vec2(uCloudShift, 0.0)).r; ndl *= 1.0 - 0.62 * smoothstep(0.25, 0.8, cloud); }
  if (uRing.w > 0.5) { vec3 pr = vWorld - uPlanetPos; float dn = dot(uSunDir, uRingN), tr = -dot(pr, uRingN) / (abs(dn) < 1e-4 ? 1e-4 : dn); if (tr > 0.0) { float rr = length(pr + uSunDir * tr); if (rr > uRing.x && rr < uRing.y) ndl *= 1.0 - 0.85 * texture2D(uRingMap, vec2((rr - uRing.x) / (uRing.y - uRing.x), 0.5)).a; } }
  ndl *= castShadow(vWorld) * volShadow(vWorld, dirN, vHeight, sunUp, uSunDir) * pl.y;
  float ao = 1.0 - 0.45 * g * smoothstep(0.05, -0.3, d1.r + d2.r * 0.7);
  vec3 col = albedo * (ndl * uSunColor * SUN_SURF * sunT + uAmbient * ao * pl.x * (1.0 + 0.12 * (1.0 - pl.y)));
  if (uHasNight > 0.5) { vec3 nl = texture2D(uNightMap, uv).rgb; float lit = smoothstep(0.10, 0.5, nl.r); col += (vec3(1.0, 0.72, 0.38) * lit * 1.9 + nl * nl * 0.7) * smoothstep(0.06, -0.12, sunUp) * (1.0 - 0.75 * cloud) * mix(0.05, 1.0, smoothstep(2500.0, 30000.0, dist)); }
  if (uEmissive > 0.5) { float hot = smoothstep(0.55, 0.9, albedo.r) * smoothstep(0.5, 0.15, albedo.b); col += vec3(1.6, 0.42, 0.06) * hot * (1.0 + 2.0 * d2.a); }
  col = applyAir(col, rd, dist);
  gl_FragColor = vec4(col, 1.0);
}`;

const WATER_FRAG = /* glsl */`${COMMON_FRAG}
void main() {
  #include <logdepthbuf_fragment>
  float dist = length(vWorld); vec3 rd = vWorld / dist;
  vec3 up = normalize(vWorld - uPlanetPos);
  vec3 east = normalize(cross(vec3(0.0, 1.0, 0.0), up) + vec3(1e-4, 0.0, 0.0)), north = cross(up, east);
  // three wave trains drifting in different directions
  vec2 p = vDetail; float t = uTime;
  float f0 = 1.0 - smoothstep(12.0, 90.0, dist), f1 = 1.0 - smoothstep(60.0, 900.0, dist), f2 = 1.0 - smoothstep(500.0, 9000.0, dist), f3 = 1.0 - smoothstep(6e3, 9e4, dist);
  vec4 s0 = texture2D(uNoise, p / 4.99970 + vec2(t * 0.09, t * 0.05)), s1 = texture2D(uNoise, mat2(0.8, 0.6, -0.6, 0.8) * p / 13.0031746 + vec2(-t * 0.05, t * 0.035)), s2 = texture2D(uNoise, p / 38.0139211 + vec2(t * 0.026, t * 0.011)), s3 = texture2D(uNoise, mat2(0.6, -0.8, 0.8, 0.6) * p / 121.362963 + vec2(-t * 0.010, t * 0.013)), s4 = texture2D(uNoise, p / 712.347826 + vec2(t * 0.003, -t * 0.002)), s5 = texture2D(uNoise, p / 5461.33333 + 0.2);
  float breeze = 0.55 + 0.9 * smoothstep(0.35, 0.65, s5.r);                                                             // calm patches and rougher ones
  vec2 w = ((s0.gb - 0.5) * 0.55 * f0 + (s1.gb - 0.5) * 0.75 * f1 + (s2.gb - 0.5) * 0.72 * f2 + (s3.gb - 0.5) * 0.40 * f2 + (s4.gb - 0.5) * 0.16 * f3) * breeze;
  vec3 N = normalize(up + (east * w.x + north * w.y) * 0.8);
  float crest = s2.r * 0.5 + s3.r * 0.35 + s1.r * 0.3 * f1, foam = smoothstep(0.83, 0.95, crest * (0.84 + 0.20 * breeze)) * smoothstep(0.40, 0.78, s0.a * 0.6 + s1.a * 0.5) * (1.0 - smoothstep(260.0, 2400.0, dist));
  vec3 V = -rd;
  if (uUnderwater > 0.5) {                                   // looking up at the surface from below
    float c = max(dot(-N, V), 0.0), win = smoothstep(0.62, 0.72, c);      // Snell's window
    vec3 col = mix(uWaterColor * 0.6, uSkyZenith * 1.4 + uSunColor * 0.02, win);
    col = mix(col, uFogColor, 1.0 - exp(-dist * uFogDensity));
    gl_FragColor = vec4(col, 1.0); return;
  }
  float nv = max(dot(N, V), 0.0), fres = 0.02 + 0.98 * pow(1.0 - nv, 5.0);
  vec3 R = reflect(rd, N); R = normalize(R + up * max(-dot(R, up), 0.0) * 1.2);
  vec3 sky = mix(uSkyHorizon, uSkyZenith, pow(clamp(dot(R, up), 0.0, 1.0), 0.5));
  vec3 sunT = atmoSunlight(vWorld);
  float sunUp = dot(up, uSunDir), day = smoothstep(-0.06, 0.06, sunUp);
  float rough = mix(0.005, 0.045, smoothstep(6e2, 2e5, dist));               // far water averages into a wider glitter path
  float rs = max(dot(R, uSunDir), 0.0), glint = pow(rs, 1.0 / rough) * (0.25 / rough) * 0.006;
  vec3 base = texture2D(uColorMap, planetUv(normalize(vDir))).rgb;
  float shade = castShadow(vWorld) * volShadow(vWorld, normalize(vDir), 0.0, sunUp, uSunDir); { vec2 pq; vec3 pl = placeLight(normalize(vDir), pq); shade *= pl.y; sky *= mix(0.45, 1.0, pl.x); }
  vec3 body = mix(uWaterColor, base, 0.35) * (max(dot(up, uSunDir), 0.0) * shade * uSunColor * SUN_SURF * sunT + uAmbient * 1.3);
  body *= 1.0 + 0.9 * smoothstep(0.0, 0.5, dot(w, w) * 3.0) * f1 * max(dot(normalize(east * w.x + north * w.y + 1e-5), -rd), 0.0) * day; body = mix(vec3(dot(body, vec3(0.3, 0.59, 0.11))), body, 0.74) * 0.86;      // light comes through the thin face of a wave turned toward you
  vec3 col = body * (1.0 - fres) + sky * fres + uSunColor * sunT * glint * day * shade * 2.2;
  if (uHasClouds > 0.5) col *= 1.0 - 0.4 * smoothstep(0.25, 0.8, texture2D(uCloudMap, planetUv(normalize(vDir)) + vec2(uCloudShift, 0.0)).r);
  col = mix(col, vec3(0.82, 0.86, 0.88) * (max(dot(up, uSunDir), 0.0) * shade * uSunColor * SUN_SURF * sunT + uAmbient), foam * 0.75);
  col = applyAir(col, rd, dist);
  gl_FragColor = vec4(col, mix(0.82, 1.0, smoothstep(40.0, 300.0, dist)));
}`;

const CLOUD_FRAG = /* glsl */`${COMMON_FRAG}
uniform float uCloudFade, uCloudMore; varying vec3 vBodySun;
float cloudAt(vec2 uv, float near) {
  vec2 q = uv * vec2(2.0, 1.0); float c = min(texture2D(uCloudMap, uv).r + uCloudMore, 1.0);
  float n0 = texture2D(uNoise, q * 23.0).r, n1 = texture2D(uNoise, q * 97.0 + 0.3).a, n2 = texture2D(uNoise, q * 410.0 + 0.1).r, n3 = texture2D(uNoise, q * 1900.0).a;
  float n = n0 * 0.38 + n1 * 0.27 + mix(0.5, n2, near) * 0.20 + mix(0.5, n3, near) * 0.15;
  float sheet = smoothstep(0.10, 0.98, c * 1.06 + (n - 0.47) * (0.45 + 0.75 * c));                                     // weather systems with soft, torn edges
  float puffs = smoothstep(0.50, 0.70, n2 * 0.6 + n3 * 0.4 + (n0 - 0.5) * 0.35 + c * 0.18) * smoothstep(0.02, 0.16, c + (n1 - 0.45) * 0.3) * near;      // fields of small fair-weather clouds
  float low = max(sheet, puffs * 0.75);
  if (uVol.x > 0.01) {      // high ice cloud: soft patches that fray into fibres, lying two ways, with wide clear gaps between
    vec2 wp = (texture2D(uNoise, q * 130.0).gb - 0.5) * 0.00010 + (texture2D(uNoise, q * 17.0).gb - 0.5) * 0.0045, k = q + wp, k2 = vec2(k.x * 0.80 - k.y * 0.60, k.x * 0.60 + k.y * 0.80);
    float fa = texture2D(uNoise, k * vec2(170.0, 1250.0)).r * 0.66 + texture2D(uNoise, k * vec2(420.0, 2900.0) + 0.37).a * 0.34, fb = texture2D(uNoise, k2 * vec2(190.0, 1100.0) + 0.21).a * 0.66 + texture2D(uNoise, k2 * vec2(460.0, 2600.0) + 0.5).r * 0.34;
    float way = smoothstep(0.42, 0.58, texture2D(uNoise, q * 9.0 + 0.7).b), fib = mix(fa, fb, way), big = texture2D(uNoise, q * 47.0 + 0.6).r, mid = texture2D(uNoise, k * 260.0 + 0.13).r, fine = texture2D(uNoise, k * 1500.0).a;
    float body = big * 0.58 + mid * 0.30 + (c - 0.3) * 0.22, ice = smoothstep(0.42, 0.74, body + (fib - 0.5) * 0.20) * (0.22 + 0.78 * smoothstep(0.26, 0.76, fib * 0.85 + fine * 0.15)) * smoothstep(0.36, 0.54, body + 0.06);
    low = mix(low, ice * 0.21, uVol.x); }
  return low;
}
void main() {
  #include <logdepthbuf_fragment>
  float dist = length(vWorld); vec3 rd = vWorld / dist, up = normalize(vWorld - uPlanetPos), dirN = normalize(vDir);
  vec2 uv = planetUv(dirN) + vec2(uCloudShift, 0.0); float near = 1.0 - smoothstep(3e5, 2.5e6, dist);
  float d = cloudAt(uv, near); if (d < 0.004) discard;
  // step toward the Sun through the deck: thick, sunward cloud shades what lies behind it
  vec3 e = normalize(vec3(dirN.z, 0.0, -dirN.x) + 1e-5), nn = cross(dirN, e); vec2 sd = vec2(dot(vBodySun, e), dot(vBodySun, nn)) * vec2(-0.159 / max(length(dirN.xz), 0.2), 0.318);
  float sh = 0.0, st = mix(0.0016, 0.00032, near); for (int i = 1; i <= 3; i++) sh += cloudAt(uv - sd * st * float(i * i), near) / float(i);
  float sunUp = dot(up, uSunDir), beer = exp(-sh * 1.15) * 0.85 + 0.15, below = step(0.0, dot(rd, up));
  vec3 sunT = atmoSunlight(vWorld); float mu = max(dot(rd, uSunDir), 0.0);
  float body = mix(beer * (0.72 + 0.5 * (1.0 - d)), mix(1.0, 0.34, d) * (0.6 + 0.4 * beer), below);                     // undersides are grey where the cloud is thick
  vec3 col = vec3(0.98) * (smoothstep(-0.12, 0.25, sunUp) * uSunColor * SUN_SURF * 1.12 * sunT * body + uAmbient * (1.0 + 0.5 * (1.0 - d)));
  col += uSunColor * SUN_SURF * sunT * (pow(mu, 18.0) * 1.6 + pow(mu, 220.0) * 6.0) * (1.0 - d) * d * 3.0 * below;                                             // silver lining
  col = applyAir(col, rd, dist);
  gl_FragColor = vec4(col, min(d * 1.12, 1.0) * uCloudFade);
}`;
const CLOUD_VERT = COMMON_VERT.replace('varying vec3 vWorld;', 'varying vec3 vBodySun; uniform vec3 uSunDir; varying vec3 vWorld;').replace('vDir = aDir;', 'vDir = aDir; vBodySun = transpose(mat3(modelMatrix)) * uSunDir;');

const RING_FRAG = /* glsl */`
#include <common>
#include <logdepthbuf_pars_fragment>
uniform sampler2D uMap; uniform vec3 uSunDir, uPlanetPos, uN, uSunColor; uniform float uR, uInner, uOuter; varying vec3 vWorld;
void main() {
  #include <logdepthbuf_fragment>
  vec3 p = vWorld - uPlanetPos; float r = length(p), t = (r - uInner) / (uOuter - uInner); if (t < 0.0 || t > 1.0) discard;
  vec4 c = texture2D(uMap, vec2(t, 0.5)); float fine = 0.88 + 0.12 * sin(t * 900.0) * smoothstep(0.004, 0.0, fwidth(t));
  float b = dot(p, uSunDir), d2 = dot(p, p) - b * b, sh = b < 0.0 ? smoothstep(uR * 0.985, uR * 1.012, sqrt(max(d2, 0.0))) : 1.0;       // the planet's shadow across the rings
  vec3 V = normalize(-vWorld); float same = step(0.0, dot(V, uN) * dot(uSunDir, uN)), fwd = pow(max(dot(-V, uSunDir), 0.0), 6.0);
  vec3 col = c.rgb * fine * uSunColor * 0.19 * (mix(0.32, 1.0, same) + fwd * 1.4 * (1.0 - c.a)) * (sh * 0.985 + 0.015);
  gl_FragColor = vec4(col, c.a);
}`;

// Ground farther off than a few of its own grid squares can set its depth at the corners instead of at every pixel. The graphics card then
// skips hills hidden behind other hills before colouring them, which saves a great deal of work.
const early = (v) => v.replace('#include <logdepthbuf_pars_vertex>', '#include <logdepthbuf_pars_vertex>\nuniform float logDepthBufFC;').replace('#include <logdepthbuf_vertex>', '#include <logdepthbuf_vertex>\n  gl_Position.z = (log2(max(1e-6, 1.0 + gl_Position.w)) * logDepthBufFC - 1.0) * gl_Position.w;'), late = (f) => f.replace('#include <logdepthbuf_fragment>', '');

class Patch {
  constructor(planet, face, level, x, y) {
    this.planet = planet; this.face = face; this.level = level; this.x = x; this.y = y;
    this.children = null; this.mesh = null; this.water = null; this.ready = false; this.queued = false; this.lastUsed = 0;
    const s = 2 / (1 << level); this.u0 = -1 + x * s; this.v0 = -1 + y * s; this.size = s;
    this.centreDir = planet._dir(face, this.u0 + s / 2, this.v0 + s / 2, new Vector3());
    this.edge = (Math.PI / 2) * planet.radius / (1 << level);
    this.centre = this.centreDir.clone().multiplyScalar(planet.radius);
  }
  request() {
    const P = this.planet; return { face: this.face, u0: this.u0, v0: this.v0, size: this.size, N: P.res, R: P.radius, edge: this.edge, sea: P.surface.hasOcean ? P.surface.seaLevel : null, odd: !!(P.surface.hasOcean && P.surface.places && P.surface.places.length && P.surface.oddWater(this.centreDir.toArray(), (this.edge * 0.75) / P.radius)), centreDir: this.centreDir.toArray() };
  }
  build() { const q = this.request(); this.finish(buildPatchArrays(q, this.planet.surface.height, q.odd ? this.planet.surface.waterAt : null)); }
  finish(a) {
    const P = this.planet; this.hmin = a.hmin; this.hmax = a.hmax; this.centre.fromArray(a.c);
    const at = (arr, n) => new BufferAttribute(arr, n), dr = at(a.dr, 3), det = at(a.det, 2), fine = at(a.fine, 3), mk = (pp, nn, hh, extra, nn2) => {
      const g = new BufferGeometry(); g.setAttribute('position', at(pp, 3)); g.setAttribute('normal', nn); if (nn2) { g.setAttribute('aN2', nn2); g.setAttribute('aMo', at(a.mo, 1)); } g.setAttribute('aDir', dr); g.setAttribute('aDetail', det); g.setAttribute('aFine', fine); g.setAttribute('aHeight', at(hh, 1)); g.setIndex(P.index);
      g.boundingSphere = new Sphere(new Vector3(), this.edge * 0.75 + (a.hmax - a.hmin) + a.drop + extra); return g; };
    this.mesh = new Mesh(mk(a.p, at(a.n, 3), a.hh, 0, at(a.n2, 3)), P.terrainMat); this.mesh.position.copy(this.centre); this.mesh.visible = false; P.group.add(this.mesh);
    if (a.wp) { const sea = P.surface.seaLevel; this.water = new Mesh(mk(a.wp, dr, a.wh, Math.abs(sea - a.cH) + a.hmax - a.hmin + 60), P.waterMat); this.water.position.copy(this.centre); this.water.visible = false; this.water.renderOrder = 5; P.group.add(this.water); }
    this.ready = true;
  }
  show(v) { if (this.mesh) this.mesh.visible = v; if (this.water) this.water.visible = v; }
  dispose() {
    if (this.children) { for (const ch of this.children) ch.dispose(); this.children = null; }
    for (const m of [this.mesh, this.water]) if (m) { this.planet.group.remove(m); m.geometry.index = null; m.geometry.dispose(); }      // the triangle list is shared: leave it alone
    this.mesh = this.water = null; this.ready = false;
  }
}

/**
 * One renderable body. textures: { name: THREE.Texture } for real colour maps; heightMaps: { name: EquirectMap }.
 * Call update() every frame with the body's position relative to the camera and its orientation.
 */
export class Planet {
  constructor(def, { textures = {}, heightMaps = {}, quality = {}, surface = null, crew = null } = {}) {
    this.crew = crew; this.inflight = 0; this.arrived = [];
    this.def = def; this.radius = def.radius; this.quality = quality;
    this.res = quality.patchRes ?? 32; this.splitFactor = quality.splitFactor ?? 2.3; this.buildBudgetMs = quality.buildBudgetMs ?? 6;
    this.surface = surface || createSurface(def, heightMaps);
    this.group = new Group(); this.group.name = def.id;
    this.root = new Group(); this.root.add(this.group);                       // root carries extras that are not rotated with the ground
    const s = def.surface || {};
    this.isGas = s.type === 'gas'; this.isStar = s.type === 'star';
    const cell1 = (Math.PI / 2) * this.radius / this.res;
    this.maxLevel = this.surface.flat ? 6 : clamp(Math.ceil(Math.log2(cell1 / (quality.minCell ?? 1.5))), 2, 19);
    // colour map: a real texture, or one baked from the surface generator
    this.colorTex = textures[s.color] || null; this._bake = null;
    if (!this.colorTex) {
      if (this.surface.color) {
        const w = quality.bakeWidth ?? 1024, h = w / 2; this._pix = new Uint8ClampedArray(w * h * 4);
        for (let i = 0; i < this._pix.length; i += 4) { this._pix[i] = 110; this._pix[i + 1] = 105; this._pix[i + 2] = 100; this._pix[i + 3] = 255; }
        this.colorTex = new DataTexture(this._pix, w, h, RGBAFormat); this.colorTex.colorSpace = SRGBColorSpace;
        this.colorTex.magFilter = LinearFilter; this.colorTex.minFilter = LinearMipmapLinearFilter; this.colorTex.generateMipmaps = true; this.colorTex.wrapS = RepeatWrapping; this.colorTex.needsUpdate = true;
        this._bake = bakeColorMap(this.surface, w, h, this._pix, 6, true); this.baked = 0;
      } else { const c = document.createElement('canvas'); c.width = c.height = 4; const g = c.getContext('2d'); g.fillStyle = '#8a8580'; g.fillRect(0, 0, 4, 4); this.colorTex = new CanvasTexture(c); this.colorTex.colorSpace = SRGBColorSpace; }
    }
    const u = this.uniforms = {
      ...ATMO_UNIFORMS(), uColorMap: { value: this.colorTex }, uNightMap: { value: textures[s.night] || this.colorTex }, uCloudMap: { value: textures[s.clouds] || this.colorTex }, uNoise: { value: detailNoiseTexture() }, uGC: { value: groundArrays() ? groundArrays().color : blankArray() }, uGN: { value: groundArrays() ? groundArrays().normal : blankArray() }, uPhoto: { value: groundArrays() && quality.photoGround !== false ? 1 : 0 },
      uHasNight: { value: textures[s.night] ? 1 : 0 }, uHasClouds: { value: textures[s.clouds] ? 1 : 0 }, uCloudShift: { value: 0 }, uPl: { value: new Matrix3() }, uPlR: { value: [0, 0, 1, 0] }, uShF: { value: blankTex() }, uShW: { value: blankTex() }, uPSoil: { value: new Vector3() }, uPRock: { value: new Vector3() }, uPVeg: { value: new Vector3() }, uPv: { value: [0, 0, 0, 0] }, uPx: { value: [0, 0, 0, 0] }, uSplit: { value: this.splitFactor }, uTree: { value: 0 }, uClear: { value: 0 }, uLow: { value: [0, 0, 0, -3e4] }, uTone: { value: new Vector3(1, 1, 1) }, uStrata: { value: Array.from({ length: 8 }, () => new Vector4()) }, uVol: { value: [0, 1500, 3700, 0] }, uVolNoise: { value: blankVolume() }, uVolBody: { value: new Matrix3() }, uVolMod: { value: new Vector3() }, uAmbient: { value: new Vector3(0.02, 0.02, 0.025) },
      uFogColor: { value: new Vector3() }, uFogDensity: { value: 0 }, uSkyZenith: { value: new Vector3() }, uSkyHorizon: { value: new Vector3() }, uTime: { value: 0 },
      uSeaLevel: { value: this.surface.hasOcean ? this.surface.seaLevel : -1e9 }, uShadowMap: { value: null }, uShadowMatrix: { value: new Matrix4() }, uShadow: { value: new Vector3() }, uWaterColor: { value: new Vector3().fromArray(this.surface.waterColor || [0.01, 0.06, 0.13]) }, uUnderwater: { value: 0 },
      uEmissive: { value: this.surface.emissive ? 1 : 0 }, uGas: { value: this.isGas ? 1 : 0 }, uSnow: { value: s.type === 'earth' ? 1 : 0 }, uTint: { value: new Vector3().fromArray(s.tint || [1, 1, 1]) }, uCloudFade: { value: 1 }, uCloudMore: { value: 0 }, uLake: { value: s.type === 'earth' ? new Vector4(...HANGAR, this.radius) : new Vector4(0, 0, 0, 0) }, uDry: { value: s.type === 'earth' || this.surface.hasOcean ? 1 : 0 }, uRingN: { value: new Vector3(0, 1, 0) }, uRing: { value: [0, 0, 0, 0] }, uRingMap: { value: null },
    };
    setAtmoUniforms(u, def.atmosphere, this.radius);
    const defines = { ATMO_VIEW_STEPS: quality.groundAtmoSteps ?? 6, ATMO_LIGHT_STEPS: quality.groundLightSteps ?? 3 };
    this.terrainMat = new ShaderMaterial({ uniforms: u, vertexShader: COMMON_VERT, fragmentShader: TERRAIN_FRAG, defines, side: DoubleSide });
    this.waterMat = new ShaderMaterial({ uniforms: u, vertexShader: COMMON_VERT, fragmentShader: WATER_FRAG, defines, transparent: true, side: DoubleSide });
    this.terrainFar = new ShaderMaterial({ uniforms: u, vertexShader: early(COMMON_VERT), fragmentShader: late(TERRAIN_FRAG), defines, side: DoubleSide });
    this.waterFar = new ShaderMaterial({ uniforms: u, vertexShader: early(COMMON_VERT), fragmentShader: late(WATER_FRAG), defines, transparent: true, side: DoubleSide });
    this.index = new BufferAttribute(patchIndex(this.res), 1);
    this.roots = FACES.map((_, f) => new Patch(this, f, 0, 0, 0));
    this.queue = []; this.frame = 0; this.patchCount = 0;
    this.atmo = def.atmosphere ? new AtmosphereShell(def.atmosphere, this.radius, quality) : null;
    if (this.atmo) this.root.add(this.atmo.mesh);
    if (textures[s.clouds]) {                                                  // cloud deck as a thin shell
      this.cloudAlt = 9000;
      this.cloudMat = new ShaderMaterial({ uniforms: u, vertexShader: CLOUD_VERT, fragmentShader: CLOUD_FRAG, defines, transparent: true, depthWrite: false, side: DoubleSide });
      const g = new SphereGeometry(this.radius + this.cloudAlt, 192, 96); const pa = g.attributes.position, dirA = new Float32Array(pa.count * 3);
      for (let i = 0; i < pa.count; i++) { const v = new Vector3().fromBufferAttribute(pa, i).normalize(); dirA.set([v.x, v.y, v.z], i * 3); }
      g.setAttribute('aDir', new BufferAttribute(dirA, 3)); g.setAttribute('aDetail', new BufferAttribute(new Float32Array(pa.count * 2), 2)); g.setAttribute('aHeight', new BufferAttribute(new Float32Array(pa.count), 1)); g.setAttribute('aFine', new BufferAttribute(new Float32Array(pa.count * 3), 3));
      this.clouds = new Mesh(g, this.cloudMat); this.clouds.renderOrder = 10; this.clouds.frustumCulled = false; this.group.add(this.clouds);
    }
    if (def.rings) this._makeRings(def.rings, textures);
    this._cam = new Vector3(); this._q = new Quaternion(); this._v = new Vector3();
    this.altitude = Infinity; this.groundHeight = 0;
  }
  _dir(face, u, v, out) { patchDir(face, u, v, this._dd || (this._dd = [0, 0, 0])); return out.fromArray(this._dd); }
  _makeRings(r, textures) {
    const g = new RingGeometry(r.inner, r.outer, 256, 1); const uv = g.attributes.uv, p = g.attributes.position;
    for (let i = 0; i < p.count; i++) { const rad = Math.hypot(p.getX(i), p.getY(i)); uv.setXY(i, (rad - r.inner) / (r.outer - r.inner), 0.5); }
    let map = textures[r.map]; this._ownRingMap = !map;
    if (!map) {                                                // generated ring bands
      const c = document.createElement('canvas'); c.width = 1024; c.height = 4; const x = c.getContext('2d'), col = r.color || [0.8, 0.75, 0.65];
      for (let i = 0; i < 1024; i++) { const a = clamp((0.55 + 0.45 * noise3(i * 0.035, 1.3, 2.1, r.seed || 7) + 0.3 * noise3(i * 0.21, 5.1, 0.3, 3)) * (r.opacity ?? 0.8), 0, 1) * (noise3(i * 0.012, 9.9, 1.1, 5) < -0.28 ? 0.1 : 1);
        x.fillStyle = `rgba(${col.map((q) => Math.round(q * 255)).join(',')},${a.toFixed(3)})`; x.fillRect(i, 0, 1, 4); }
      map = new CanvasTexture(c); map.colorSpace = SRGBColorSpace;
    }
    const u = this.uniforms; u.uRing.value = [r.inner, r.outer, 0, 1]; u.uRingMap.value = map;
    this.rings = new Mesh(g, new ShaderMaterial({ transparent: true, side: DoubleSide, depthWrite: false, uniforms: { uMap: { value: map }, uSunDir: u.uSunDir, uPlanetPos: u.uPlanetPos, uN: u.uRingN, uSunColor: u.uSunColor, uR: { value: this.radius }, uInner: { value: r.inner }, uOuter: { value: r.outer } },
      vertexShader: '#include <common>\n#include <logdepthbuf_pars_vertex>\nvarying vec3 vWorld; void main(){ vec4 wp = modelMatrix * vec4(position, 1.0); vWorld = wp.xyz; gl_Position = projectionMatrix * viewMatrix * wp;\n#include <logdepthbuf_vertex>\n}', fragmentShader: RING_FRAG }));
    this.rings.material.map = map; this.rings.rotation.x = -Math.PI / 2; this.rings.renderOrder = 6;
    this.group.add(this.rings);
  }
  /** Ground height (metres above the reference sphere) under a body-frame direction, at full detail. */
  heightAt(dir) { return this.surface.height(dir.x, dir.y, dir.z, 0.5); }
  /**
   * rel: body centre relative to the camera (universe axes). quat: body orientation. sunDir: unit vector to the star.
   * env: { sunColor: Vector3, sky: estimateSky() result, time } . Returns altitude above ground (and sea).
   */
  update(rel, quat, sunDir, env) {
    this.frame++; this.now = performance.now();
    this.root.position.copy(rel); this.group.quaternion.copy(quat); this.uniforms.uRingN.value.set(0, 1, 0).applyQuaternion(quat);
    const cam = this._cam.copy(rel).negate().applyQuaternion(this._q.copy(quat).invert());      // camera in body frame
    const dist = cam.length(), dirC = this._v.copy(cam).multiplyScalar(1 / dist);
    const near = dist < this.radius * 1.6;
    this.groundHeight = near ? this.heightAt(dirC) : 0;
    this.altitude = dist - this.radius - this.groundHeight;
    let sea = this.surface.hasOcean ? this.surface.seaLevel : -Infinity; if (this.surface.waterAt && near && this.surface.places.length) { const w = this.surface.waterAt(dirC.x, dirC.y, dirC.z); sea = w > -1e8 ? w : -Infinity; }
    this.seaAltitude = dist - this.radius; this.waterAlt = dist - this.radius - sea; this.underwater = this.surface.hasOcean && this.waterAlt < 0;
    const u = this.uniforms;
    updateAtmoUniforms(u, rel, this.radius, this.radius + (this.def.atmosphere ? this.def.atmosphere.top : 0), sunDir, env.sunColor);
    u.uTime.value = env.time % 10000; u.uUnderwater.value = this.underwater ? 1 : 0;
    const sky = env.sky;
    u.uAmbient.value.fromArray(sky.ambient); u.uSkyZenith.value.fromArray(sky.zenith); u.uSkyHorizon.value.fromArray(sky.horizon);
    if (this.underwater) { const k = clamp(1 + this.waterAlt / 250, 0.05, 1) * (0.25 + 0.75 * sky.day); u.uFogColor.value.fromArray(this.surface.waterColor).multiplyScalar(3.5 * k); u.uFogDensity.value = 0.028; }
    else if (this.isGas && this.altitude < 0) { u.uFogColor.value.fromArray(sky.horizon); u.uFogDensity.value = 2e-5; }
    else u.uFogDensity.value = 0;
    if (this.atmo) { this.atmo.update(rel, sunDir, env.sunColor, dist - this.radius); this.atmo.mesh.visible = !this.underwater; }
    if (this.clouds) {
      u.uCloudShift.value = (env.time * 4e-6) % 1;
      u.uCloudMore.value = env.cloudMore || 0; u.uCloudFade.value = clamp(Math.abs(this.seaAltitude - this.cloudAlt) / 2500, 0, 1);       // dissolve while flying through the deck
      this.clouds.visible = !this.underwater;
    }
    if (this._bake) {                                             // spread colour-map baking across frames
      const t0 = performance.now(); let st;
      do { st = this._bake.next(); } while (!st.done && performance.now() - t0 < 5);
      this.baked = st.done ? 1 : st.value; this.colorTex.needsUpdate = true;
      if (st.done || this.baked >= 1) this._bake = null;
    }
    // level of detail
    const horizon = Math.acos(clamp(this.radius / Math.max(dist, this.radius + 1), -1, 1)) + Math.acos(clamp(this.radius / (this.radius + Math.max(this.surface.maxHeight, 1)), -1, 1));
    this.patchCount = 0; this._rough = false;
    for (const r of this.roots) this._select(r, cam, dirC, dist, horizon); this.footReady = !this._rough;      // the ground right under the camera is as fine as it gets
    const t0 = performance.now();
    this.queue.sort((a, b) => a._d - b._d);
    this.quiet = this.queue.length || this.inflight || this.arrived.length ? 0 : (this.quiet || 0) + 1; this.settled = this.quiet > 2;      // nothing left to refine for a few frames running
    while (this.arrived.length && performance.now() - t0 < this.buildBudgetMs) { const [p, a] = this.arrived.shift(); p.pending = false; if (p.alive !== false && !p.ready) p.finish(a); }
    const threads = this.crew && this.crew.ok;
    if (threads) while (this.queue.length && this.crew.room > 0) { const p = this.queue.shift(); p.queued = false; if (p.ready || p.pending || p.alive === false) continue; p.pending = true; p.stale = false; this.inflight++; const ep = p.epoch || 0; this.crew.run(this.def, p.request(), (a) => { this.inflight--; if ((p.epoch || 0) !== ep) return; if (a && !this.gone) this.arrived.push([p, a]); else p.pending = false; }); }
    else while (this.queue.length && performance.now() - t0 < this.buildBudgetMs) { const p = this.queue.shift(); p.queued = false; if (!p.ready && p.alive !== false) p.build(); }
    for (const p of this.queue) p.queued = false; this.queue.length = 0;
    return this.altitude;
  }
  _select(p, cam, dirC, dist, horizon) {
    p.lastUsed = this.now;
    const ang = Math.acos(clamp(p.centreDir.dot(dirC), -1, 1)), half = (p.size * Math.PI / 4) * 0.75;
    const beyond = ang - half > horizon + 0.02;
    const d = Math.max(p.ready ? cam.distanceTo(p.centre) - p.edge * 0.5 : Math.max(dist - this.radius, 0) + ang * this.radius - p.edge * 0.5, 1);
    p._d = d;
    const split = !beyond && p.level < this.maxLevel && d < p.edge * this.splitFactor;
    if (split) {
      if (!p.children) p.children = [0, 1, 2, 3].map((k) => new Patch(this, p.face, p.level + 1, p.x * 2 + (k & 1), p.y * 2 + (k >> 1)));
      let all = true;
      for (const c of p.children) if (!c.ready) { all = false; if (!c.queued && !c.pending) { c.queued = true; c._d = d; this.queue.push(c); } }
      if (all) { p.show(false); for (const c of p.children) this._select(c, cam, dirC, dist, horizon); return; } if (ang < half * 1.2) this._rough = true;
    } else if (p.children && this.now - Math.max(...p.children.map((c) => c.lastUsed)) > 2500) {   /* unused for 2.5 s by the clock, so slow machines free memory just as fast */ for (const c of p.children) { c.alive = false; c.dispose(); } p.children = null; }
    if (p.children) this._hide(p.children);
    if (!p.ready) { if (ang < half * 1.2) this._rough = true; if (!p.queued && !p.pending) { p.queued = true; this.queue.push(p); } return; }
    p.show(!beyond); if (!beyond) { this.patchCount++; const far = d > Math.max((p.edge / this.res) * 16, 90); p.mesh.material = far ? this.terrainFar : this.terrainMat; if (p.water) { p.water.material = far ? this.waterFar : this.waterMat; if (d > 310 && !this.underwater && this.surface.hasOcean && p.hmax < this.surface.seaLevel - 20) p.mesh.visible = false; } }      // the sea floor under far, opaque water is never seen
  }
  _hide(list) { for (const c of list) { c.show(false); if (c.children) this._hide(c.children); } }
  /** The ground around a direction has changed: rebuild every square within `ang` radians of it. */
  refresh(dir, ang) {
    const walk = (p) => { const near = Math.acos(clamp(p.centreDir.dot(dir), -1, 1)) < ang + (p.edge * 0.75) / this.radius; if (!near) return; if (p.children) { for (const c of p.children) walk(c); if (p.level > 1 && p.children.some((c) => c.stale)) { for (const c of p.children) { c.alive = false; c.dispose(); } p.children = null; } } if (p.mesh || p.pending) { p.stale = true; if (p.level > 1 || true) { const kids = p.children; p.children = null; p.dispose(); p.children = kids; p.pending = false; p.epoch = (p.epoch || 0) + 1; } } };
    for (const r of this.roots) walk(r); this.arrived = this.arrived.filter(([p]) => !p.stale); this.quiet = 0;
  }
  dispose() {
    this.gone = true; this.arrived.length = 0; for (const r of this.roots) r.dispose();
    this.terrainMat.dispose(); this.waterMat.dispose(); this.terrainFar.dispose(); this.waterFar.dispose(); if (this.atmo) this.atmo.dispose();
    if (this.clouds) { this.clouds.geometry.dispose(); this.cloudMat.dispose(); }
    if (this.rings) { this.rings.geometry.dispose(); if (this._ownRingMap) this.rings.material.map.dispose(); this.rings.material.dispose(); }
    if (this._pix) this.colorTex.dispose(); this._bake = null; this.queue.length = 0;
    this.root.removeFromParent();
  }
}

/** The star itself: a glowing sphere plus a glare sprite sized by apparent brightness. */
export class StarBody {
  constructor(def, textures = {}) {
    this.def = def; this.root = new Group();
    const [r, g, b] = kelvin(def.temperature || 5772);
    this.color = new Vector3(r, g, b);
    const mat = new ShaderMaterial({
      uniforms: { uMap: { value: textures[def.surface?.color] || null }, uHasMap: { value: textures[def.surface?.color] ? 1 : 0 }, uColor: { value: this.color }, uTime: { value: 0 }, uNoise: { value: detailNoiseTexture() } },
      vertexShader: `#include <common>\n#include <logdepthbuf_pars_vertex>\nvarying vec2 vUv; varying vec3 vN; varying vec3 vV;\nvoid main(){ vUv=uv; vec4 wp=modelMatrix*vec4(position,1.0); vN=normalize(mat3(modelMatrix)*normal); vV=normalize(-wp.xyz); gl_Position=projectionMatrix*viewMatrix*wp;\n#include <logdepthbuf_vertex>\n}`,
      fragmentShader: `#include <common>\n#include <logdepthbuf_pars_fragment>\nuniform sampler2D uMap; uniform sampler2D uNoise; uniform float uHasMap; uniform vec3 uColor; uniform float uTime; varying vec2 vUv; varying vec3 vN; varying vec3 vV;\nvoid main(){\n#include <logdepthbuf_fragment>\n float g = texture2D(uNoise, vUv*vec2(24.0,12.0)+uTime*0.002).r*0.6 + texture2D(uNoise, vUv*vec2(90.0,45.0)-uTime*0.004).a*0.4;\n vec3 c = uHasMap>0.5 ? texture2D(uMap,vUv).rgb*1.6 : uColor*(0.7+0.6*g);\n float limb = pow(max(dot(normalize(vN),normalize(vV)),0.0),0.45);\n gl_FragColor = vec4(c*uColor*limb*30.0,1.0); }`,
    });
    this.mesh = new Mesh(new SphereGeometry(def.radius, 96, 48), mat); this.root.add(this.mesh);
  }
  update(rel, quat, time) { this.root.position.copy(rel); this.mesh.quaternion.copy(quat); this.mesh.material.uniforms.uTime.value = time % 10000; }
  dispose() { this.mesh.geometry.dispose(); this.mesh.material.dispose(); this.root.removeFromParent(); }
}
function kelvin(k) {
  const t = clamp(k, 1000, 40000) / 100; let r, g, b;
  if (t <= 66) { r = 255; g = 99.47 * Math.log(t) - 161.12; b = t <= 19 ? 0 : 138.52 * Math.log(t - 10) - 305.04; } else { r = 329.7 * Math.pow(t - 60, -0.1332); g = 288.12 * Math.pow(t - 60, -0.0755); b = 255; }
  return [clamp(r, 0, 255) / 255, clamp(g, 0, 255) / 255, clamp(b, 0, 255) / 255];
}
export { hash32, AdditiveBlending, FrontSide };
