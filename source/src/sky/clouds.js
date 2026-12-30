// Real 3D clouds: the picture marches rays through a layer of the sky and works out how sunlight soaks into it.
// Drawn at reduced size after the scene, using its depth, then blended back in. Flying through them just works.
import { Data3DTexture, HalfFloatType, LinearFilter, LinearMipmapLinearFilter, Matrix3, Matrix4, NoBlending, Quaternion, RepeatWrapping, RGBAFormat, ShaderMaterial, Vector2, Vector3, WebGLRenderTarget } from 'three';
import { FullScreenQuad, Pass } from 'three/examples/jsm/postprocessing/Pass.js';
import { cloudNoise } from './cloudnoise.js';
import { clamp, smoothstep } from '../core/math.js';

export const CLOUD_PERIOD = 32768;      // metres after which the noise repeats exactly
/** Density of the cumulus layer. p: body-fixed metres (repeating), d: direction from the planet centre, h: height in metres. */
export const CLOUD_GLSL = /* glsl */`
uniform highp sampler3D uVolNoise; uniform vec4 uVol;      // x on/off, y base height, z top height, w extra cover
float volCover(vec3 d, vec3 p, sampler2D weather, float shift) {
  vec2 uv = vec2(atan(-d.z, d.x) * 0.15915494 + 0.5 + shift, 0.5 + asin(clamp(d.y, -1.0, 1.0)) * 0.31830989);
  float w = textureLod(weather, uv, 1.0).r, n = textureLod(uVolNoise, p / 32768.0, 0.0).a;
  return clamp(0.20 + w * 0.62 + (n - 0.5) * 1.5 + uVol.w, 0.0, 0.96);
}
float volShape(vec3 p, float h, float cover, bool fine) {
  float r = (h - uVol.y) / (uVol.z - uVol.y); if (r <= 0.0 || r >= 1.0 || cover < 0.02) return 0.0;
  vec4 a = textureLod(uVolNoise, p / 8192.0, 0.0); float s = a.r * 0.72 + textureLod(uVolNoise, p / 2731.0 + 0.3, 0.0).r * 0.28;
  float top = mix(0.35, 1.0, cover), prof = smoothstep(0.0, 0.07, r) * (1.0 - smoothstep(top * 0.45, top, r));
  float t = 1.0 - cover * 0.86, v = (s * (0.35 + 0.65 * prof) - t * 0.72) / 0.30; v = clamp(v * prof, 0.0, 1.0); if (v <= 0.0) return 0.0;
  if (fine) { vec4 e = textureLod(uVolNoise, p / 1024.0, 0.0), g = textureLod(uVolNoise, p / 256.0, 0.0); float k = e.g * 0.62 + g.b * 0.38; k = mix(k, 1.0 - k, smoothstep(0.35, 0.05, r)); v = clamp((v - (1.0 - k) * 0.52) / (1.0 - (1.0 - k) * 0.52), 0.0, 1.0); }
  return v * mix(0.55, 1.35, r);
}`;

const FRAG = /* glsl */`
uniform sampler2D tDepth, uWeather; uniform float uFarLog, uH, uR, uShift, uTime, uFade, uMaxDist, uSpin, uFrame, uClear; uniform vec2 uTan, uPix; uniform mat3 uCam, uToBody; uniform vec3 uMod, uDirC, uUp, uSun, uSunCol, uZen, uHor; varying vec2 vUv;
${CLOUD_GLSL}
float hg(float mu, float g) { return (1.0 - g * g) / (12.566 * pow(max(1.0 + g * g - 2.0 * g * mu, 1e-4), 1.5)); }
vec2 roots(float mu, float dh) { float a = (1.0 - mu * mu) / (2.0 * uR); float D = mu * mu - 4.0 * a * dh; if (D < 0.0) return vec2(-1.0); float q = -0.5 * (mu + (mu < 0.0 ? -1.0 : 1.0) * sqrt(D)); float x = a < 1e-12 ? 1e12 : q / a, y = abs(q) < 1e-9 ? 1e12 : dh / q; return vec2(min(x, y), max(x, y)); }
float firstPos(vec2 r) { return r.x > 0.0 ? r.x : r.y > 0.0 ? r.y : 1e12; }
void main() {
  vec2 ndc = vUv * 2.0 - 1.0; vec3 v = vec3(ndc * uTan, -1.0); float len = length(v); vec3 rd = normalize(uCam * v), rb = uToBody * rd;
  float dz = texture2D(tDepth, vUv).r, scene = dz >= 1.0 ? 1e12 : (exp2(dz * uFarLog) - 1.0) * len, mu = dot(rd, uUp), t0, t1;
  float rb0 = firstPos(roots(mu, uH - uVol.y)), rt0 = firstPos(roots(mu, uH - uVol.z));
  if (uH < uVol.y) { t0 = rb0; t1 = rt0; if (mu < 0.0 && t0 < 1e11 && t0 > uMaxDist) t0 = 1e12; }
  else if (uH < uVol.z) { t0 = 0.0; t1 = min(rb0, rt0); }
  else { t0 = rt0; t1 = min(rb0, max(roots(mu, uH - uVol.z).y, 0.0)); }
  t1 = min(min(t1, scene), uMaxDist); vec3 sum = vec3(0.0); float T = 1.0, first = -1.0;
  t0 = max(t0, uClear);      // watching something: no cloud drifts between the lens and it
  if (t0 < t1) {
    float gk = uSpin > 0.5 ? 0.42 : 1.0, jit = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))) + uSpin * fract(uFrame * 0.61803)), t = t0, cosS = dot(rd, uSun), sunUp = dot(uSun, uUp); vec3 sb = uToBody * uSun;
    float ph0 = mix(hg(cosS, 0.72), hg(cosS, -0.22), 0.42) * 12.566, ph1 = mix(hg(cosS, 0.36), hg(cosS, -0.1), 0.45) * 12.566;
    float a2 = (1.0 - mu * mu) / (2.0 * uR), st = 0.0; t += (45.0 + t0 * 0.018 * gk) * 1.7 * jit; float gap = 1.0;      // the first step is anywhere inside a whole empty stride, so distant clouds never show slices
    for (int i = 0; i < CLOUD_STEPS; i++) {
      if (t > t1 || T < 0.02) break; st = 45.0 + ((t - t0 * 0.55) * 0.036 + t0 * 0.004) * gk;
      float h = uH + mu * t + a2 * t * t; vec3 p = uMod + rb * t, d = normalize(uDirC * uR + rb * t); p.x += uTime * 6.0; float cov = volCover(d, p, uWeather, uShift);
      float den = volShape(p, h, cov, t < 24000.0);
      if (den > 0.004 && gap > 0.5 && t - t0 > st * 1.7) { t -= st * (0.55 + 0.9 * jit); gap = 0.0; continue; }      // back up and enter the cloud gently
      if (den > 0.004) {
        if (first < 0.0) first = t;
        float od = 0.0, ls = 55.0, lt = 0.0; for (int k = 0; k < LIGHT_STEPS; k++) { lt += ls; vec3 q = p + sb * lt; od += volShape(q, h + sunUp * lt, cov, k < 1) * ls; ls *= 1.9; }
        float ext = 0.045 * den, tau = od * 0.045, r = clamp((h - uVol.y) / (uVol.z - uVol.y), 0.0, 1.0);
        float sunL = exp(-tau) * ph0 + 0.55 * exp(-tau * 0.35) * ph1 + 0.32 * exp(-tau * 0.10); sunL *= mix(1.0, 1.0 - exp(-tau * 2.0 - den * 3.0), 0.35 * clamp(1.0 - cosS, 0.0, 1.0));
        vec3 amb = mix(uHor * 0.55 + uZen * 0.25, uZen * 0.75 + uHor * 0.45, r) * (0.40 + 0.60 * r) * (1.0 - 0.30 * smoothstep(0.25, 0.9, den) * (1.0 - r));
        vec3 L = uSunCol * sunL * 0.64 + amb; float air = 1.0 - exp(-t / 52000.0); L = mix(L, uHor * 1.02, air);
        float a = 1.0 - exp(-ext * st); sum += L * a * T; T *= 1.0 - a; t += st;
      } else { if (gap < -5.0) gap = 1.0; else if (gap < 0.5) gap -= 1.0; t += st * (gap > 0.5 ? 1.7 : 1.0); }
    }
    float far = smoothstep(uMaxDist, uMaxDist * 0.55, first < 0.0 ? 0.0 : first); sum *= far; T = mix(1.0, T, far);
  }
  gl_FragColor = vec4(sum * uFade, mix(1.0, T, uFade));
}`;
const MIX = /* glsl */`
uniform sampler2D tDiffuse, tCloud, tDepth; uniform vec2 uPix; uniform float uFarLog; varying vec2 vUv;
void main() {      // blend at full size; clouds from the far side of an edge are not allowed to bleed over it
  float d0 = texture2D(tDepth, vUv).r, ws = 0.0; vec4 c = vec4(0.0);
  vec2 q = vUv / uPix, b = floor(q) + 0.5; for (int i = 0; i < 9; i++) { vec2 p = b + vec2(float(i % 3) - 1.0, float(i / 3) - 1.0), a = max(1.5 - abs(q - p), 0.0); p *= uPix; float d = texture2D(tDepth, p).r, w = a.x * a.y * exp(-abs(d - d0) * 220.0); c += texture2D(tCloud, p) * w; ws += w; }      // whole low-size pixels only, each judged by the depth it was made with
  if (ws < 0.02) { c += vec4(0.0, 0.0, 0.0, 1.0) * 0.02; ws += 0.02; } c /= ws; vec4 s = texture2D(tDiffuse, vUv); gl_FragColor = vec4(s.rgb * c.a + c.rgb, s.a);
}`;
const VERT = 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }';

export class CloudPass extends Pass {
  constructor(quality, far) {
    super(); this.scale = quality.cloudScale || 0.5; this.enabled = false; this.needsSwap = true;
    this.rt = new WebGLRenderTarget(4, 4, { type: HalfFloatType, format: RGBAFormat, depthBuffer: false }); this.rt.texture.minFilter = this.rt.texture.magFilter = LinearFilter;
    const v3 = () => ({ value: new Vector3() }), fl = Math.log2(far + 1);
    this.mat = new ShaderMaterial({ vertexShader: VERT, fragmentShader: FRAG, blending: NoBlending, depthTest: false, depthWrite: false, defines: { CLOUD_STEPS: quality.cloudSteps || 48, LIGHT_STEPS: quality.cloudLight || 5 }, uniforms: { tDepth: { value: null }, uWeather: { value: null }, uFarLog: { value: fl }, uH: { value: 0 }, uR: { value: 1 }, uShift: { value: 0 }, uTime: { value: 0 }, uFade: { value: 1 }, uMaxDist: { value: 80000 }, uClear: { value: 0 }, uSpin: { value: 0 }, uFrame: { value: 0 }, uTan: { value: new Vector2() }, uPix: { value: new Vector2() }, uCam: { value: new Matrix3() }, uToBody: { value: new Matrix3() }, uMod: v3(), uDirC: v3(), uUp: v3(), uSun: v3(), uSunCol: v3(), uZen: v3(), uHor: v3(), uVolNoise: { value: null }, uVol: { value: [0, 1500, 3700, 0] } } });
    this.mix = new ShaderMaterial({ vertexShader: VERT, fragmentShader: MIX, blending: NoBlending, depthTest: false, depthWrite: false, uniforms: { tDiffuse: { value: null }, tCloud: { value: this.rt.texture }, tDepth: { value: null }, uPix: { value: new Vector2() }, uFarLog: { value: fl } } });
    this.quad = new FullScreenQuad(this.mat); this.quad2 = new FullScreenQuad(this.mix);
  }
  setSize(w, h) { this.rt.setSize(Math.max(2, Math.round(w * this.scale)), Math.max(2, Math.round(h * this.scale))); this.mix.uniforms.uPix.value.set(1 / this.rt.width, 1 / this.rt.height); }
  render(renderer, writeBuffer, readBuffer) {
    this.mat.uniforms.tDepth.value = this.mix.uniforms.tDepth.value = readBuffer.depthTexture; this.mix.uniforms.tDiffuse.value = readBuffer.texture;
    this.mat.uniforms.uFrame.value = (this.mat.uniforms.uFrame.value + 1) % 1000; renderer.setRenderTarget(this.rt); this.quad.render(renderer); renderer.setRenderTarget(this.renderToScreen ? null : writeBuffer); this.quad2.render(renderer);
  }
  dispose() { this.rt.dispose(); this.mat.dispose(); this.mix.dispose(); this.quad.dispose(); this.quad2.dispose(); }
}

let _noise = null, _asked = false;
/** The shared noise volume; made in the background the first time it is wanted. */
export function cloudVolume(crew) {
  if (_noise || _asked) return _noise; _asked = true;
  const make = (d) => { const n = 64, t = new Data3DTexture(d || cloudNoise(n), n, n, n); t.format = RGBAFormat; t.wrapS = t.wrapT = t.wrapR = RepeatWrapping; t.magFilter = LinearFilter; t.minFilter = LinearFilter; t.unpackAlignment = 1; t.needsUpdate = true; _noise = t; };
  if (crew && crew.ok) crew.noise(64, make); else make(null); return _noise;
}
const mod = (a, m) => ((a % m) + m) % m, _q = new Quaternion(), _m = new Matrix4(), _c = new Vector3();
/** Everything the clouds need to know about where you are. body: { pos, quat }, r: Planet. Returns the values terrain needs for cloud shadows. */
export function aimClouds(pass, vol, { camera, body, planet, camLocal, sunDir, sunCol, zenith, horizon, time, more, camQuat }) {
  const alt = planet.seaAltitude, fade = 1 - smoothstep(22000, 42000, alt); _q.copy(body.quat).invert(); _m.makeRotationFromQuaternion(_q); _c.copy(camLocal).sub(body.pos).applyQuaternion(_q);
  const out = { on: fade, toBody: _m, mod: [mod(_c.x, CLOUD_PERIOD), mod(_c.y, CLOUD_PERIOD), mod(_c.z, CLOUD_PERIOD)], vol: [fade, 1500, 3700, more || 0] };
  if (pass) { const u = pass.mat.uniforms, t = Math.tan((camera.fov * Math.PI) / 360); u.uTan.value.set(t * camera.aspect, t); u.uCam.value.setFromMatrix4(_mm.makeRotationFromQuaternion(camQuat)); u.uToBody.value.setFromMatrix4(_m); u.uMod.value.fromArray(out.mod); u.uDirC.value.copy(_c).normalize(); u.uUp.value.copy(u.uDirC.value).applyQuaternion(body.quat);
    u.uH.value = alt; u.uR.value = planet.radius; u.uSun.value.copy(sunDir); u.uSunCol.value.fromArray(sunCol); u.uZen.value.fromArray(zenith); u.uHor.value.fromArray(horizon); u.uTime.value = time % 5461; u.uFade.value = fade; u.uVolNoise.value = vol; u.uVol.value = out.vol; u.uWeather.value = planet.uniforms.uCloudMap.value; u.uShift.value = planet.uniforms.uCloudShift.value; u.uMaxDist.value = clamp(40000 + alt * 6, 40000, 160000); }
  return out;
}
const _mm = new Matrix4();
export { Vector2 };
