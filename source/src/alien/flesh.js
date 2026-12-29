// Materials for beings: skin with relief, soft light bleeding and wet highlights; cloth; eyes; hair; fur; ghosts.
import { AdditiveBlending, CanvasTexture, Color, DoubleSide, MeshPhysicalMaterial, RepeatWrapping, ShaderMaterial, Vector2, Vector3 } from 'three';
import { noise3, rng } from '../core/math.js';

const cache = new Map(), N = 256;
/** Tiling relief: RG = slope, B = height. kinds: skin, scaly, wrinkled, leathery, chitin, bumpy, cloth, foil, feather. */
export function reliefTexture(kind) {
  if (cache.has(kind)) return cache.get(kind);
  const h = new Float32Array(N * N), r = rng(19), per = (x, y, f, s) => { const a = (x / N) * 6.28318, b = (y / N) * 6.28318, k = f / 6.28318; return noise3(Math.cos(a) * k + s, Math.sin(a) * k, Math.cos(b) * k + 7.1, 3 + s) * 0.6 + noise3(Math.sin(b) * k + 3.3, Math.cos(a) * k + s, Math.sin(a + b) * k * 0.7, 9 + s) * 0.6; };
  const cells = (n, jitter) => { const pts = []; for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) pts.push([(i + 0.5 + (r() - 0.5) * jitter + (j % 2) * 0.5) / n, (j + 0.5 + (r() - 0.5) * jitter) / n]); return (x, y) => { const u = x / N, v = y / N, ci = Math.floor(u * n), cj = Math.floor(v * n); let d1 = 9, d2 = 9; for (let dj = -2; dj <= 2; dj++) for (let di = -2; di <= 2; di++) { const p = pts[((cj + dj + n) % n) * n + ((ci + di + n) % n)]; let dx = Math.abs(p[0] % 1 - u), dy = Math.abs(p[1] - v); dx = Math.min(dx, 1 - dx); dy = Math.min(dy, 1 - dy); const d = Math.hypot(dx, dy) * n; if (d < d1) { d2 = d1; d1 = d; } else if (d < d2) d2 = d; } return [d1, d2]; }; };
  const big = kind === 'scaly' ? cells(12, 0.35) : kind === 'bumpy' ? cells(9, 0.9) : cells(26, 0.9), fine = cells(40, 0.9);
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    let v;
    if (kind === 'scaly') { const [a, b] = big(x, y); v = Math.min(1, (b - a) * 2.6) * 0.8 + (1 - a) * 0.35 + per(x, y, 40, 2) * 0.06; }
    else if (kind === 'wrinkled') v = Math.pow(1 - Math.abs(per(x, y * 2.0, 9, 1)), 3) * -0.75 + Math.pow(1 - Math.abs(per(x, y, 24, 4)), 4) * -0.3 + per(x, y, 60, 2) * 0.1;
    else if (kind === 'leathery') { const [a, b] = big(x, y); v = Math.min(1, (b - a) * 3) * 0.5 + per(x, y, 14, 3) * 0.35; }
    else if (kind === 'chitin') v = per(x, y, 10, 2) * 0.12 + Math.pow(Math.max(0, per(x, y, 34, 5)), 2) * 0.7;
    else if (kind === 'bumpy') { const [a] = big(x, y); v = Math.max(0, 1 - a * 1.7) * 0.9 + per(x, y, 30, 3) * 0.15; }
    else if (kind === 'cloth') v = (Math.sin((x / N) * 6.28318 * 32) * Math.sin((y / N) * 6.28318 * 32)) * 0.16 + per(x, y, 7, 6) * 0.5;
    else if (kind === 'foil') v = Math.abs(per(x, y, 7, 2)) * 1.3 + Math.abs(per(x, y, 17, 5)) * 0.5;
    else if (kind === 'feather') { const s = N / 8, oy = Math.floor(x / s) % 2 ? s / 2 : 0, fx = (x % s) / s - 0.5, fy = ((y + oy) % s) / s; v = Math.max(0, 1 - Math.abs(fx) * 2 - Math.pow(fy, 6)) * 0.8 + Math.sin((Math.abs(fx) * 3 + fy) * 60) * 0.05 + (1 - fy) * 0.25; }
    else { const [a, b] = fine(x, y); v = Math.min(1, (b - a) * 3.2) * 0.42 - Math.max(0, 0.32 - a) * 0.8 + per(x, y, 12, 3) * 0.28; }        // pores and fine lines
    h[y * N + x] = v;
  }
  const c = document.createElement('canvas'); c.width = c.height = N; const g = c.getContext('2d'), im = g.createImageData(N, N); let lo = 9, hi = -9; for (const v of h) { lo = Math.min(lo, v); hi = Math.max(hi, v); }
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) { const i = (y * N + x) * 4, at = (a, b) => h[((b + N) % N) * N + ((a + N) % N)]; im.data[i] = 128 + (at(x + 1, y) - at(x - 1, y)) * 210; im.data[i + 1] = 128 + (at(x, y + 1) - at(x, y - 1)) * 210; im.data[i + 2] = ((h[y * N + x] - lo) / (hi - lo)) * 255; im.data[i + 3] = 255; }
  g.putImageData(im, 0, 0); const t = new CanvasTexture(c); t.wrapS = t.wrapT = RepeatWrapping; t.anisotropy = 4; cache.set(kind, t); return t;
}

export const sharedTime = { value: 0 };
const MOVE = /* glsl */`
attribute vec2 aSurf; uniform float uTime; uniform vec4 uBody; uniform float uHead; varying vec3 vOP; varying vec3 vON; varying vec2 vSurf; varying mat3 vO2V;       // uBody: chest y, neck y, chin y, neck z
vec3 headTurn(vec3 p, float w) { float a = uHead * w, c = cos(a), s = sin(a); return vec3(c * p.x + s * p.z, p.y, -s * p.x + c * p.z); }`;
const MOVE_POS = /* glsl */`
vOP = position; vSurf = aSurf;
#ifdef USE_SKINNING
vO2V = normalMatrix * mat3(bindMatrixInverse * (skinWeight.x * getBoneMatrix(skinIndex.x) + skinWeight.y * getBoneMatrix(skinIndex.y) + skinWeight.z * getBoneMatrix(skinIndex.z) + skinWeight.w * getBoneMatrix(skinIndex.w)) * bindMatrix);
#else
vO2V = normalMatrix;
#endif
{ float w = smoothstep(uBody.y, uBody.z, position.y);
  float br = exp(-pow((position.y - uBody.x) / 0.085, 2.0)) * (0.5 + 0.5 * sin(uTime * 1.5)); transformed += normal * br * 0.0042;
  vec3 q = transformed - vec3(0.0, 0.0, uBody.w); transformed = headTurn(q, w) + vec3(0.0, 0.0, uBody.w); }`;
const TRI = /* glsl */`
varying vec3 vOP; varying vec3 vON; varying vec2 vSurf; varying mat3 vO2V; uniform sampler2D uSkinMap; uniform sampler2D uClothMap; uniform vec4 uTile;       // skin repeats/m, cloth repeats/m, skin depth, cloth depth
vec3 triRelief(sampler2D t, float s, vec3 w) { vec3 p = vOP * s; vec3 a = texture2D(t, p.zy).rgb, b = texture2D(t, p.xz).rgb, c = texture2D(t, p.xy).rgb; a.rg -= 0.5; b.rg -= 0.5; c.rg -= 0.5;
  vec3 g = vec3(0.0, a.g, a.r) * w.x + vec3(b.r, 0.0, b.g) * w.y + vec3(c.r, c.g, 0.0) * w.z; return g; }
float triHeight(sampler2D t, float s, vec3 w) { vec3 p = vOP * s; return texture2D(t, p.zy).b * w.x + texture2D(t, p.xz).b * w.y + texture2D(t, p.xy).b * w.z; }`;

/** Skin + clothing in one material, switched per vertex. opt: { skin kind, cloth kind, rough, wet, metal, clothRough, clothMetal, sss:[r,g,b], tileSkin, tileCloth, depthSkin, depthCloth, glow } */
export function bodyMaterial(opt, uni) {
  const m = new MeshPhysicalMaterial({ color: 0xffffff, vertexColors: true, roughness: opt.rough ?? 0.55, metalness: 0, clearcoat: Math.max(opt.wet ?? 0, 0.01), clearcoatRoughness: 0.22, envMapIntensity: 1 });
  const u = { uSkinMap: { value: reliefTexture(opt.skin || 'skin') }, uClothMap: { value: reliefTexture(opt.cloth || 'cloth') }, uTile: { value: [opt.tileSkin ?? 14, opt.tileCloth ?? 7, opt.depthSkin ?? 1, opt.depthCloth ?? 1] },
    uSSS: { value: new Vector3().fromArray(opt.sss || [0.5, 0.16, 0.1]) }, uMR: { value: [opt.metal ?? 0, opt.clothRough ?? 0.75, opt.clothMetal ?? 0, opt.rough ?? 0.55] }, uGlow: { value: opt.glow || 0 }, uCoat: { value: opt.clothCoat ?? 0 }, uSuitA: { value: opt.suitA || [0, 0, 0, 1] }, uSuitB: { value: opt.suitB || [0, 0, 0, 0] }, uTrim: { value: new Vector3().fromArray(opt.trim || [0, 0, 0]) }, uTime: sharedTime, ...uni };
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, u);
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\n' + MOVE).replace('#include <beginnormal_vertex>', '#include <beginnormal_vertex>\n{ vON = normal; objectNormal = headTurn(objectNormal, smoothstep(uBody.y, uBody.z, position.y)); }').replace('#include <begin_vertex>', '#include <begin_vertex>\n' + MOVE_POS);
    s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\n' + TRI + '\nuniform vec3 uSSS; uniform vec4 uMR; uniform float uGlow; uniform float uCoat; uniform vec4 uSuitA; uniform vec4 uSuitB; uniform vec3 uTrim; float ln(float d, float w) { float f = fwidth(d) * 0.8; return 1.0 - smoothstep(w, w + f + 0.0006, abs(d)); }')
      .replace('#include <color_fragment>', `#include <color_fragment>
        vec3 tw = pow(abs(normalize(vON)), vec3(4.0)); tw /= tw.x + tw.y + tw.z; float cl = smoothstep(0.35, 0.65, vSurf.x);
        float hs = triHeight(uSkinMap, uTile.x, tw), hc = triHeight(uClothMap, uTile.y, tw);
        diffuseColor.rgb *= mix(mix(1.0, 0.62 + 0.62 * hs, min(uTile.z, 1.0)), 0.86 + 0.26 * hc, cl) * mix(0.35, 1.0, vSurf.y);
        float seam = 0.0;
        if (uSuitB.z > 0.5 && cl > 0.5 && vOP.y < uSuitA.x + 0.016 && vOP.y > 0.1) {             // tailoring: side panels, yoke, zip, knee and thigh seams
          float ax = abs(vOP.x), tw2 = uSuitA.w, curve = 0.012 * sin((vOP.y - uSuitA.y) * 16.0), yl = vOP.y - ax * 0.12 - uSuitA.x + 0.0285;
          if (vOP.y > uSuitA.y - 0.012 && ax < uSuitB.x * 0.88) { float side = step(0.045 * tw2, ax + curve), yoke = step(0.0, yl); diffuseColor.rgb = mix(diffuseColor.rgb, uTrim * (0.8 + 0.4 * hc) * mix(0.35, 1.0, vSurf.y), max(side, yoke) * uSuitB.y);
            seam = max(vON.z < 0.0 ? ln(vOP.x, 0.0011) : 0.0, max(ln(ax + curve - 0.045 * tw2, 0.0011) * (1.0 - yoke), ln(yl, 0.0011))); }
          else if (vOP.y < uSuitA.y) seam = max(ln(vOP.y - uSuitA.z - 0.036, 0.0009), ln(vOP.y - uSuitA.z + 0.038, 0.0009));
          diffuseColor.rgb *= 1.0 - 0.72 * seam; }`)
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = mix(clamp(uMR.w + (0.5 - hs) * 0.28, 0.05, 1.0), clamp(uMR.y + (0.5 - hc) * 0.12, 0.05, 1.0), cl);')
      .replace('#include <metalnessmap_fragment>', 'float metalnessFactor = mix(uMR.x, uMR.z, cl);')
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
        { vec3 gr = mix(triRelief(uSkinMap, uTile.x, tw) * uTile.z, triRelief(uClothMap, uTile.y, tw) * uTile.w, cl); normal = normalize(normal - vO2V * gr * 1.15); }`)
      .replace('#include <lights_physical_fragment>', '#include <lights_physical_fragment>\n#ifdef USE_CLEARCOAT\nmaterial.clearcoat = mix(material.clearcoat, uCoat, cl);\n#endif')
      .replace('#include <lights_fragment_end>', `#include <lights_fragment_end>
        #if NUM_DIR_LIGHTS > 0
        { vec3 L = directionalLights[0].direction; float nl = dot(normal, L), wrap = clamp((nl + 0.45) / 1.45, 0.0, 1.0) - clamp(nl, 0.0, 1.0);
          reflectedLight.directDiffuse += diffuseColor.rgb * uSSS * directionalLights[0].color * wrap * 0.3 * (1.0 - cl);
          float rim = pow(1.0 - clamp(dot(normal, geometryViewDir), 0.0, 1.0), 3.0); reflectedLight.directDiffuse += uSSS * directionalLights[0].color * rim * clamp(dot(-geometryViewDir, L), 0.0, 1.0) * 0.12 * (1.0 - cl); }
        #endif
        reflectedLight.indirectSpecular *= mix(0.25, 1.0, vSurf.y); totalEmissiveRadiance += diffuseColor.rgb * uGlow * (0.35 + 0.9 * pow(1.0 - abs(dot(normal, geometryViewDir)), 2.0));`);
  };
  m.customProgramCacheKey = () => 'being-skin'; return m;
}

/** Eyes. style: gloss (one deep colour), human, slit, compound, glow. Forward is -Z in the eye's own space. */
export function eyeMaterial(style, rgb) {
  if (style === 'glow') { const m = new MeshPhysicalMaterial({ color: 0x000000, roughness: 0.2, emissive: new Color().setRGB(...rgb), emissiveIntensity: 5 }); return m; }
  const m = new MeshPhysicalMaterial({ color: new Color().setRGB(...rgb), roughness: style === 'compound' ? 0.22 : 0.06, clearcoat: 1, clearcoatRoughness: 0.03, envMapIntensity: 1.5, iridescence: style === 'compound' ? 0.9 : style === 'gloss' ? 0.18 : 0, iridescenceIOR: 1.7, specularIntensity: 1 });
  m.onBeforeCompile = (s) => {
    s.uniforms.uIris = { value: new Color().setRGB(...rgb) };
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vE;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvE = normalize(position);');
    const body = style === 'gloss' ? 'float up = vE.y * 0.5 + 0.5; diffuseColor.rgb = mix(uIris * 0.35, uIris * 1.0 + vec3(0.015, 0.018, 0.03), up);'
      : style === 'compound' ? 'vec2 q = vec2(atan(vE.x, -vE.z), vE.y * 1.6) * 26.0; q.x += step(1.0, mod(q.y, 2.0)) * 0.5; vec2 f = fract(q) - 0.5; float c = smoothstep(0.5, 0.2, length(f)); diffuseColor.rgb = uIris * (0.35 + 0.9 * c) + vec3(0.01, 0.03, 0.02) * c;'
      : `float a = acos(clamp(-vE.z, -1.0, 1.0)), th = atan(vE.y, vE.x); float R = ${style === 'slit' ? '0.95' : '0.52'}; float fib = 0.75 + 0.25 * sin(th * 46.0 + sin(th * 13.0) * 3.0) * smoothstep(0.1, R, a);
         vec3 iris = uIris * (0.55 + 1.1 * smoothstep(R, 0.2 * R, a)) * fib; iris *= 1.0 - 0.75 * smoothstep(R * 0.82, R, a);
         float pup = ${style === 'slit' ? 'smoothstep(0.02, 0.0, abs(vE.x) - 0.11 * (1.0 - pow(abs(vE.y) / 0.72, 2.0)))' : 'smoothstep(0.235, 0.205, a)'};
         vec3 white = mix(vec3(0.80, 0.76, 0.72), vec3(0.62, 0.36, 0.32), smoothstep(0.7, 1.5, a) * 0.6); diffuseColor.rgb = mix(mix(iris, vec3(0.006), pup), white, smoothstep(R, R + 0.05, a));`;
    s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vE; uniform vec3 uIris;').replace('#include <color_fragment>', '#include <color_fragment>\n' + body);
  };
  m.customProgramCacheKey = () => 'eye-' + style; return m;
}

export function hairMaterial(rgb) {
  const m = new MeshPhysicalMaterial({ color: new Color().setRGB(...rgb), roughness: 0.46, sheen: 0.7, sheenRoughness: 0.4, sheenColor: new Color().setRGB(...rgb.map((v) => Math.min(1, v * 1.5 + 0.05))), side: DoubleSide });
  m.onBeforeCompile = (s) => {
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute vec2 aSurf; varying vec3 vOP; varying float vAO;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvOP = position; vAO = aSurf.y;');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vOP; varying float vAO; float hh(float n) { return fract(sin(n * 91.345) * 47453.5453); } float strand(float a) { float i = floor(a), f = fract(a); return mix(hh(i), hh(i + 1.0), f * f * (3.0 - 2.0 * f)); }')
      .replace('#include <color_fragment>', '#include <color_fragment>\nfloat an = atan(vOP.x, vOP.z + 0.005); float wv = sin(vOP.y * 26.0 + an * 3.0) * 0.5; float st = strand(an * 64.0 + wv) * 0.35 + strand(an * 210.0 + wv * 2.0 + vOP.y * 5.0) * 0.4 + strand(an * 520.0 + wv * 3.0) * 0.25; diffuseColor.rgb *= (0.50 + 0.85 * st) * vec3(1.0, 0.96, 0.88) * mix(0.3, 1.0, vAO);')
      .replace('#include <normal_fragment_maps>', '#include <normal_fragment_maps>\nnormal = normalize(normal + vec3(st - 0.5, 0.0, 0.0) * 0.9);');
  };
  m.customProgramCacheKey = () => 'being-hair'; return m;
}

/** One layer of fur; stack a dozen with rising `layer` (0..1). */
export function furMaterial(layer, length, uni) {
  const m = new MeshPhysicalMaterial({ color: 0xffffff, vertexColors: true, roughness: 0.85, sheen: 0.5, sheenRoughness: 0.5, sheenColor: new Color(0x9a8468) });
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, { uLayer: { value: layer }, uLen: { value: length }, uTime: sharedTime, ...uni });
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nuniform float uLayer; uniform float uLen;\n' + MOVE).replace('#include <beginnormal_vertex>', '#include <beginnormal_vertex>\n{ vON = normal; objectNormal = headTurn(objectNormal, smoothstep(uBody.y, uBody.z, position.y)); }')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\n' + MOVE_POS + '\ntransformed += (normal + vec3(0.0, -1.0, 0.0) * uLayer * uLayer * 0.75) * uLen * uLayer * (1.0 - 0.0 * uTime);');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vOP; varying vec3 vON; varying vec2 vSurf; varying mat3 vO2V; uniform float uLayer; float h3(vec3 p) { p = fract(p * 0.3183099 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); } float vn3(vec3 p) { vec3 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(mix(h3(i), h3(i + vec3(1, 0, 0)), f.x), mix(h3(i + vec3(0, 1, 0)), h3(i + vec3(1, 1, 0)), f.x), f.y), mix(mix(h3(i + vec3(0, 0, 1)), h3(i + vec3(1, 0, 1)), f.x), mix(h3(i + vec3(0, 1, 1)), h3(i + vec3(1, 1, 1)), f.x), f.y), f.z); }')
      .replace('#include <color_fragment>', `#include <color_fragment>
        if (vSurf.x > 0.3) discard;
        { vec3 p = vOP; p.x += (vn3(vOP * 34.0) - 0.5) * 0.012; p.z += (vn3(vOP * 34.0 + 7.0) - 0.5) * 0.012;                 // locks lean together
          vec3 q = p * vec3(760.0, 95.0, 760.0), c = floor(q), g = fract(q) - 0.5; float r = h3(c), lock = vn3(vOP * vec3(75.0, 26.0, 75.0)), patchy = vn3(vOP * 11.0 + 3.0);
          float reach = (0.35 + 0.75 * r) * (0.5 + 0.75 * lock); if (reach < uLayer || length(g.xz) > 0.62 - 0.42 * uLayer) discard;
          float tip = uLayer / max(reach, 0.05); diffuseColor.rgb *= (0.16 + 0.55 * uLayer + 0.55 * tip * uLayer) * (0.72 + 0.5 * r) * (0.68 + 0.6 * patchy) * mix(0.4, 1.0, vSurf.y) * 1.35; diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(1.25, 1.08, 0.85), tip * 0.5); }`);
  };
  m.customProgramCacheKey = () => 'being-fur'; return m;
}

/** Shell of light for glowing or see-through beings. */
export function auraMaterial(rgb, power = 1) {
  return new ShaderMaterial({ transparent: true, depthWrite: false, blending: AdditiveBlending, uniforms: { uC: { value: new Vector3().fromArray(rgb) }, uP: { value: power }, uTime: sharedTime },
    vertexShader: '#include <common>\n#include <skinning_pars_vertex>\n#include <logdepthbuf_pars_vertex>\nvarying vec3 vN; varying vec3 vV; varying vec3 vP; void main(){ vP = position; vec3 transformed = position + normal * 0.012, objectNormal = normal;\n#include <skinbase_vertex>\n#include <skinnormal_vertex>\n#include <skinning_vertex>\n vec4 mv = modelViewMatrix * vec4(transformed, 1.0); vN = normalize(normalMatrix * objectNormal); vV = normalize(-mv.xyz); gl_Position = projectionMatrix * mv;\n#include <logdepthbuf_vertex>\n}',
    fragmentShader: '#include <common>\n#include <logdepthbuf_pars_fragment>\nuniform vec3 uC; uniform float uP; uniform float uTime; varying vec3 vN; varying vec3 vV; varying vec3 vP; void main(){\n#include <logdepthbuf_fragment>\n float f = pow(1.0 - abs(dot(normalize(vN), normalize(vV))), 1.7); float w = 0.75 + 0.25 * sin(vP.y * 34.0 - uTime * 2.4 + sin(vP.x * 21.0) * 2.0); gl_FragColor = vec4(uC * f * w * uP, 1.0); }' });
}
void Vector2;
