// Hull kit: builds a 3D model for every object type in the workbook (and the craft shapes named in the
// alien accounts) from the workbook's own sizes. Models are generated, so they are exact to the stated
// dimensions and need no downloads; hand-made glTF models can replace any of them through loadHullModel().
import {
  AdditiveBlending, Box3, BoxGeometry, BufferAttribute, BufferGeometry, CanvasTexture, CapsuleGeometry, CatmullRomCurve3, Color, ConeGeometry, CylinderGeometry, DoubleSide, ExtrudeGeometry, Group, IcosahedronGeometry,
  LatheGeometry, Mesh, MeshBasicMaterial, MeshPhysicalMaterial, PlaneGeometry, PointLight, RepeatWrapping, RingGeometry, ShaderMaterial, Shape, SphereGeometry, SplineCurve, Sprite, SpriteMaterial, SRGBColorSpace,
  TorusGeometry, TubeGeometry, Vector2, Vector3,
} from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { Sculpt } from '../alien/sculpt.js';
import { reliefTexture } from '../alien/flesh.js';
import { rng, hash32, noise3 } from '../core/math.js';
import { FT } from './catalog.js';

// ------------------------------------------------------------------ materials
const _tex = {};
const canvasTex = (key, w, h, draw, rep = [1, 1], srgb = false) => { if (_tex[key]) return _tex[key]; const c = document.createElement('canvas'); c.width = w; c.height = h; draw(c.getContext('2d'), w, h); const t = new CanvasTexture(c); t.wrapS = t.wrapT = RepeatWrapping; t.repeat.set(...rep); t.anisotropy = 8; if (srgb) t.colorSpace = SRGBColorSpace; return (_tex[key] = t); };
/** Skin panels: height map with seams, rows of fasteners and access hatches; used as bump and roughness. */
function panelMap(key, cols, rows, rep, seed = 5, rivets = true) {
  return canvasTex('panel' + key, 1024, 512, (g, W, H) => {
    const r = rng(seed); g.fillStyle = '#c4c4c4'; g.fillRect(0, 0, W, H);
    for (let y = 0; y < rows; y++) { const y0 = (y / rows) * H, h = H / rows; let x = 0; while (x < W - 4) { const w = Math.min(W - x, (W / cols) * r.pick([0.5, 1, 1, 1.5, 2])), v = 184 + Math.floor(r() * 26); g.fillStyle = `rgb(${v},${v},${v})`; g.fillRect(x, y0, w, h); g.strokeStyle = 'rgba(40,40,40,.95)'; g.lineWidth = 2; g.strokeRect(x, y0, w, h);
      if (rivets) { g.fillStyle = 'rgba(110,110,110,.8)'; for (let k = 8; k < w - 6; k += 12) { g.fillRect(x + k, y0 + 5, 2, 2); g.fillRect(x + k, y0 + h - 7, 2, 2); } } if (r() < 0.12) { g.strokeStyle = 'rgba(60,60,60,.9)'; g.lineWidth = 1.5; const q = Math.min(w, h) * 0.45; g.strokeRect(x + w / 2 - q / 2, y0 + h / 2 - q / 2, q, q); } x += w; } }
    const im = g.getImageData(0, 0, W, H); for (let i = 0; i < im.data.length; i += 4) { const x = (i / 4) % W, y = Math.floor(i / 4 / W), n = noise3(x * 0.02, y * 0.02, 1, 3) * 16 + noise3(x * 0.16, y * 0.012, 5, 7) * 9; for (let k = 0; k < 3; k++) im.data[i + k] = Math.max(0, Math.min(255, im.data[i + k] + n)); } g.putImageData(im, 0, 0);
  }, rep);
}
const smudge = () => canvasTex('smudge', 256, 256, (g, W, H) => { const im = g.createImageData(W, H); for (let i = 0; i < W * H; i++) { const x = (i % W) / W * 6.283, y = Math.floor(i / W) / H * 6.283, n = noise3(Math.cos(x) * 1.6, Math.sin(x) * 1.6 + Math.cos(y) * 1.6, Math.sin(y) * 1.6, 4) * 0.6 + noise3(Math.cos(x) * 5, Math.sin(x) * 5 + Math.cos(y) * 5, Math.sin(y) * 5, 9) * 0.4, v = 200 + n * 90; im.data[i * 4] = im.data[i * 4 + 1] = im.data[i * 4 + 2] = Math.max(60, Math.min(255, v)); im.data[i * 4 + 3] = 255; } g.putImageData(im, 0, 0); }, [2, 1]);
function glowTexture() {
  return canvasTex('glow', 128, 128, (g) => { const gr = g.createRadialGradient(64, 64, 0, 64, 64, 64); gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(0.12, 'rgba(255,255,255,.62)'); gr.addColorStop(0.35, 'rgba(255,255,255,.16)'); gr.addColorStop(0.7, 'rgba(255,255,255,.035)'); gr.addColorStop(1, 'rgba(255,255,255,0)'); g.fillStyle = gr; g.fillRect(0, 0, 128, 128); });
}
// Every hull skin is worked over in the shader, in the craft's own coordinates: sheet metal that is never quite flat, grime that runs back
// with the airflow, dull and shiny patches, hairline scratches, heat tint. This is what stops a surface looking like a computer drew it.
const SKIN_NOISE = `
uniform float uHR, uWear, uWave; varying vec3 vOP; varying vec3 vON;
float skH(vec3 p) { p = fract(p * vec3(0.1031, 0.1030, 0.0973)); p += dot(p, p.yxz + 33.33); return fract((p.x + p.y) * p.z); }
float skN(vec3 x) { vec3 i = floor(x), f = fract(x); f = f * f * (3.0 - 2.0 * f); return mix(mix(mix(skH(i), skH(i + vec3(1, 0, 0)), f.x), mix(skH(i + vec3(0, 1, 0)), skH(i + vec3(1, 1, 0)), f.x), f.y), mix(mix(skH(i + vec3(0, 0, 1)), skH(i + vec3(1, 0, 1)), f.x), mix(skH(i + vec3(0, 1, 1)), skH(i + vec3(1, 1, 1)), f.x), f.y), f.z); }
float skF(vec3 p) { return skN(p) * 0.55 + skN(p * 2.13 + 7.1) * 0.29 + skN(p * 4.37 + 3.7) * 0.16; }
vec3 skP; float skA, skB, skC;`;
const EDGE = (q) => {
  q.uniforms.uHR = q.userR; q.uniforms.uWear = q.userW; q.uniforms.uWave = q.userV;
  q.vertexShader = 'varying vec3 vOP; varying vec3 vON;\n' + q.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\nvOP = position; vON = normal;');
  q.fragmentShader = q.fragmentShader.replace('#include <common>', '#include <common>\n' + SKIN_NOISE)
    .replace('#include <color_fragment>', `#include <color_fragment>
{ skP = vOP / uHR; float far = clamp(fwidth(skP.x) + fwidth(skP.y) + fwidth(skP.z), 0.0, 1.0), near = 1.0 - smoothstep(0.02, 0.09, far); skA = skF(skP * 3.1 + 11.0); skB = skF(vec3(skP.x * 17.0, skP.y * 17.0, skP.z * 1.9)); skC = mix(0.5, skN(skP * vec3(210.0, 210.0, 60.0)), near);
  float under = smoothstep(0.35, -0.75, normalize(vON).y), grime = smoothstep(0.42, 0.78, skA * 0.62 + skB * 0.46 + under * 0.10);
  diffuseColor.rgb *= 1.0 - uWear * (0.34 * grime + 0.10 * (skC - 0.5)); diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(0.92, 0.84, 0.72), uWear * 0.55 * grime); }`)
    .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = clamp(roughnessFactor + uWear * ((skA - 0.46) * 0.42 + max(skB - 0.5, 0.0) * 0.55 + (skC - 0.5) * 0.16), 0.03, 1.0);')
    .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance *= (0.55 + 0.75 * skA + 0.35 * (skB - 0.5)) * mix(0.5, 1.12, abs(dot(normal, normalize(vViewPosition))));')      // light behind a panel is never even
    .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
{ vec3 vd = normalize(vViewPosition); vec3 dX = dFdx(-vViewPosition), dY = dFdy(-vViewPosition); float hh = (skF(skP * 5.3 + 2.0) * 1.0 + skF(vec3(skP.x * 11.0, skP.y * 11.0, skP.z * 6.0)) * 0.34) * uWave * uHR + (skC - 0.5) * 0.0003 * uWear * uHR; float hx = dFdx(hh), hy = dFdy(hh);
  vec3 r1 = cross(dY, normal), r2 = cross(normal, dX); float det = dot(dX, r1); vec3 gr = sign(det) * (hx * r1 + hy * r2); if (abs(det) > 1e-20) normal = normalize(abs(det) * normal - clamp(gr, -0.35 * abs(det), 0.35 * abs(det)));
  float nv = dot(normal, vd); if (nv < 0.16) normal = normalize(normal + vd * (0.16 - nv)); }`);
};      // surfaces seen edge-on keep facing the viewer a little, so outlines do not sparkle black
const P = (o) => { const { wear = 1, wave = 0.010, ...rest } = o, m = new MeshPhysicalMaterial({ envMapIntensity: 1.15, ...rest }), R = { value: 1 }, W = { value: wear }, V = { value: wave }; m.userData.skin = R; m.onBeforeCompile = (q) => { q.userR = R; q.userW = W; q.userV = V; EDGE(q); }; m.customProgramCacheKey = () => 'skin3'; return m; };
export const FINISHES = {
  'white-ceramic': () => P({ wear: 0.55, wave: 0.004, color: 0xc6cac9, roughness: 0.3, roughnessMap: smudge(), clearcoat: 1, clearcoatRoughness: 0.12, sheen: 0.2 }),
  composite: () => P({ color: 0x8b9298, roughness: 0.36, metalness: 0.85, clearcoat: 0.35, bumpMap: panelMap('c', 10, 6, [2, 2]), bumpScale: 1.2, roughnessMap: smudge() }),
  'polished-metal': () => P({ wear: 0.75, wave: 0.0075, color: 0xc9cdd0, roughness: 0.16, metalness: 0.94, roughnessMap: smudge(), clearcoat: 0.25 }),
  'brushed-disc': () => P({ wear: 1.1, wave: 0.009, color: 0xb9bec2, roughness: 0.32, metalness: 0.82, bumpMap: panelMap('d', 24, 5, [1, 1], 9), bumpScale: 1.6, roughnessMap: panelMap('d', 24, 5, [1, 1], 9), clearcoat: 0.2 }),
  'painted-metal': () => P({ color: 0xeef0f1, roughness: 0.34, metalness: 0.15, clearcoat: 0.8, clearcoatRoughness: 0.18, bumpMap: panelMap('p', 14, 5, [4, 1], 12), bumpScale: 0.7 }),
  coated: () => P({ color: 0x4b4640, roughness: 0.38, metalness: 0.8, emissive: new Color(0xff9a50), emissiveIntensity: 0.16, bumpMap: panelMap('k', 8, 6, [1, 1], 3), bumpScale: 0.6 }),
  matte: () => P({ color: 0x3d4145, roughness: 0.78, metalness: 0.2, bumpMap: panelMap('m', 6, 4, [1, 1], 8, false), bumpScale: 0.8 }),
  carbon: () => P({ color: 0x1b1d20, roughness: 0.42, metalness: 0.25, clearcoat: 0.6, bumpMap: canvasTex('weave', 64, 64, (g) => { for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x++) { const v = (x + y) % 2 ? 190 : 120; g.fillStyle = `rgb(${v},${v},${v})`; g.fillRect(x * 8, y * 8, 8, 8); } }, [10, 10]), bumpScale: 0.3 }),
  plastic: () => P({ color: 0x34383c, roughness: 0.5, clearcoat: 0.2 }),
  foil: () => P({ wear: 0.4, wave: 0.004, color: 0xd2d6da, roughness: 0.16, metalness: 1, side: DoubleSide, bumpMap: reliefTexture('foil'), bumpScale: 3 }),
  'red-foil': () => P({ color: 0xa01a14, roughness: 0.2, metalness: 1, side: DoubleSide, clearcoat: 0.6, bumpMap: reliefTexture('foil'), bumpScale: 4 }),
  film: () => P({ wear: 0.7, wave: 0.012, color: 0xe2e5e7, roughness: 0.45, clearcoat: 0.3 }),
  feather: () => P({ wear: 0.4, wave: 0.0, color: 0xffffff, vertexColors: true, roughness: 0.85, sheen: 0.4, side: DoubleSide }),
  'mirror-panels': () => P({ wear: 0.5, wave: 0.006, color: 0xc7ccd2, roughness: 0.045, metalness: 1, bumpMap: panelMap('q', 4, 4, [1, 1], 21, false), bumpScale: 0.7 }),
  'translucent-lit': () => P({ color: 0xffffff, roughness: 0.4, emissive: new Color(0xffb060), emissiveIntensity: 2.2, clearcoat: 0.6 }),
  glass: () => P({ wear: 0.25, wave: 0.001, color: 0x0d1a22, roughness: 0.02, metalness: 0.1, transparent: true, opacity: 0.55, clearcoat: 1, envMapIntensity: 2.4, depthWrite: false }),
  window: () => P({ wear: 0.3, wave: 0.002, color: 0x06090c, roughness: 0.04, metalness: 0.4, clearcoat: 1, envMapIntensity: 2 }),
  dark: () => P({ color: 0x15171a, roughness: 0.5, metalness: 0.7 }), steel: () => P({ color: 0x8d8a86, roughness: 0.3, metalness: 1 }), 'black-metal': () => P({ color: 0x0c0d0f, roughness: 0.34, metalness: 0.75, clearcoat: 0.3, bumpMap: panelMap('b', 7, 7, [1, 1], 31, false), bumpScale: 1 }),
};
const mat = (name) => (FINISHES[name] || FINISHES.composite)();
const emissive = (hex, power = 6) => { const m = new MeshBasicMaterial({ color: new Color(hex).multiplyScalar(power) }); m.userData.hot = true; return m; };
function halo(hex, size, opacity = 0.9) { const s = new Sprite(new SpriteMaterial({ map: glowTexture(), color: hex, blending: AdditiveBlending, depthWrite: false, transparent: true, opacity })); s.scale.setScalar(size); s.userData.halo = true; s.userData.base = opacity; return s; }
const add = (g, mesh, x = 0, y = 0, z = 0) => { mesh.position.set(x, y, z); g.add(mesh); return mesh; };
const addHalo = (g, hex, size, opacity, x = 0, y = 0, z = 0) => add(g, halo(hex, size, opacity), x, y, z);
const lathe = (pts, seg = 96) => {          // profiles may be listed in either direction; outward faces need them bottom to top
  let a = 0; for (let i = 0; i + 1 < pts.length; i++) a += (pts[i][0] + pts[i + 1][0]) * (pts[i + 1][1] - pts[i][1]); if (a < 0) pts = pts.slice().reverse();
  return new LatheGeometry(pts.map(([x, y]) => new Vector2(Math.max(x, 0.00001), y)), seg);
};
/** Smooth curve through profile points for lathes. */
const smooth = (pts, n = 48) => new SplineCurve(pts.map(([x, y]) => new Vector2(x, y))).getPoints(n).map((v) => [Math.max(v.x, 0), v.y]);
const blinker = (g, mesh, period, phase = 0) => { (g.userData.lights || (g.userData.lights = [])).push({ mesh, period, phase }); return mesh; };

/** Wing with a real airfoil section. Root at x = 0, tip at x = span * side; leading edge toward -z. */
function wingGeometry({ span, root, tip, sweep = 0, dihedral = 0, thick = 0.12, side = 1, tipCurl = 0, n = 14 }) {
  const prof = []; const M = 18; for (let i = 0; i <= M * 2; i++) { const top = i <= M, t = top ? i / M : 2 - i / M, x = 0.5 * (1 - Math.cos(Math.PI * t)), y = 5 * thick * (0.2969 * Math.sqrt(x) - 0.126 * x - 0.3516 * x * x + 0.2843 * x ** 3 - 0.1036 * x ** 4) + 0.018 * Math.sin(Math.PI * x); prof.push([x, top ? y : -y * 0.72]); }
  const pos = [], uv = [], idx = [], L = prof.length; for (let s = 0; s <= n; s++) { const t = s / n, c = root + (tip - root) * t, curl = tipCurl * Math.max(0, (t - 0.86) / 0.14) ** 2; prof.forEach(([x, y], k) => { pos.push(side * (span * t - curl * 0.35), y * c + dihedral * t * span + curl, sweep * t + x * c + curl * 0.5); uv.push(t * 2, k / L); }); }
  for (let s = 0; s < n; s++) for (let k = 0; k < L - 1; k++) { const a = s * L + k, b = a + L; if (side > 0) idx.push(a, b, a + 1, b, b + 1, a + 1); else idx.push(a, a + 1, b, b, a + 1, b + 1); }
  const base = n * L; for (let k = 1; k < L - 1; k++) side > 0 ? idx.push(base, base + k + 1, base + k) : idx.push(base, base + k, base + k + 1);
  const g = new BufferGeometry(); g.setAttribute('position', new BufferAttribute(new Float32Array(pos), 3)); g.setAttribute('uv', new BufferAttribute(new Float32Array(uv), 2)); g.setIndex(idx); g.computeVertexNormals(); return g;
}
/** Body of revolution along Z (nose at -z), with an optional upsweep of the tail and an oval section. */
function fuselage(pts, { seg = 48, up = 0, oval = 1 } = {}) { const g = lathe(smooth(pts, 64), seg); g.rotateX(Math.PI / 2); const p = g.attributes.position; let zmax = -9e9, zmin = 9e9; for (let i = 0; i < p.count; i++) { zmax = Math.max(zmax, p.getZ(i)); zmin = Math.min(zmin, p.getZ(i)); } for (let i = 0; i < p.count; i++) { const t = Math.max(0, ((p.getZ(i) - zmin) / (zmax - zmin) - 0.62) / 0.38); p.setY(i, p.getY(i) * oval + up * t * t); } g.computeVertexNormals(); return g; }
/** Hot exhaust or plasma plume: a soft, flickering cone of light along +z. */
function plume(r, L, hex, power = 3) {
  const g = new CylinderGeometry(r, r * 0.25, L, 32, 12, true); g.rotateX(-Math.PI / 2); g.translate(0, 0, L / 2);
  const m = new Mesh(g, new ShaderMaterial({ transparent: true, depthWrite: false, side: DoubleSide, blending: AdditiveBlending, uniforms: { uC: { value: new Color(hex) }, uT: { value: 0 }, uP: { value: power }, uL: { value: L } },
    vertexShader: '#include <common>\n#include <logdepthbuf_pars_vertex>\nvarying float vZ; varying vec3 vN; varying vec3 vV; varying float vA; uniform float uL; void main(){ vZ = position.z / uL; vA = atan(position.y, position.x); vec4 mv = modelViewMatrix * vec4(position, 1.0); vN = normalize(normalMatrix * normal); vV = normalize(-mv.xyz); gl_Position = projectionMatrix * mv;\n#include <logdepthbuf_vertex>\n}',
    fragmentShader: '#include <common>\n#include <logdepthbuf_pars_fragment>\nuniform vec3 uC; uniform float uT, uP; varying float vZ; varying vec3 vN; varying vec3 vV; varying float vA; void main(){\n#include <logdepthbuf_fragment>\n float core = pow(abs(dot(normalize(vN), normalize(vV))), 1.6); float f = 0.8 + 0.2 * sin(vZ * 40.0 - uT * 60.0 + sin(vA * 3.0)); float d = 0.75 + 0.25 * sin(vZ * 26.0); vec3 c = mix(vec3(1.0, 0.95, 0.85), uC, smoothstep(0.0, 0.35, vZ)); gl_FragColor = vec4(c * core * f * d * uP * pow(1.0 - vZ, 1.7), 1.0); }' }));
  m.userData.fx = true; return m;
}

// ------------------------------------------------------------------ shapes (model space: -Z forward, +Y up, metres)
const BUILDERS = {
  sphere(spec, m) {
    const g = new Group(), r = spec.size.diameter / 2, metal = P({ wear: 0.85, wave: 0.006, color: 0xb9bdc0, roughness: 0.2, metalness: 1, roughnessMap: smudge(), clearcoat: 0.15 }); m.dispose();
    const pts = []; for (let i = 0; i <= 120; i++) { const a = -Math.PI / 2 + (i / 120) * Math.PI, dip = Math.exp(-((a / 0.012) ** 2)) * 0.007 + Math.exp(-(((Math.abs(a) - 0.62) / 0.009) ** 2)) * 0.004; pts.push([Math.cos(a) * r * (1 - dip), Math.sin(a) * r * (1 - dip)]); }
    add(g, new Mesh(lathe(pts, 128), metal)); g.userData.spin = 0.15; return g;
  },
  'glow-sphere'(spec, m) {
    const g = new Group(), r = spec.size.diameter / 2, col = { red: 0xff3a1c, orange: 0xff8a30, white: 0xfff2dc, green: 0x40ff70 }[(spec.lights || ['orange'])[0]] || 0xff8a30; m.dispose();
    const core = add(g, new Mesh(new SphereGeometry(r * 0.3, 32, 24), emissive(0xfff6e8, 7)));      // basketball-sized white core (FBI-PR004)
    const shell = add(g, new Mesh(new SphereGeometry(r, 64, 48), new ShaderMaterial({ transparent: true, depthWrite: false, blending: AdditiveBlending, uniforms: { uC: { value: new Color(col) }, uT: { value: 0 } },
      vertexShader: '#include <common>\n#include <logdepthbuf_pars_vertex>\nvarying vec3 vP; varying vec3 vN; varying vec3 vV; void main(){ vP = normalize(position); vec4 mv = modelViewMatrix * vec4(position, 1.0); vN = normalize(normalMatrix * normal); vV = normalize(-mv.xyz); gl_Position = projectionMatrix * mv;\n#include <logdepthbuf_vertex>\n}',
      fragmentShader: '#include <common>\n#include <logdepthbuf_pars_fragment>\nuniform vec3 uC; uniform float uT; varying vec3 vP; varying vec3 vN; varying vec3 vV; float n(vec3 p){ return sin(p.x * 3.1 + sin(p.y * 4.3 + uT)) * sin(p.y * 3.7 + sin(p.z * 3.9 - uT * 0.7)) * sin(p.z * 4.1 + sin(p.x * 3.3 + uT * 0.5)); } void main(){\n#include <logdepthbuf_fragment>\n float c = abs(dot(normalize(vN), normalize(vV))); float fil = pow(1.0 - abs(n(vP * 1.7 + uT * 0.12)), 6.0) * 0.7 + pow(1.0 - abs(n(vP * 3.9 - uT * 0.2)), 9.0) * 0.6; gl_FragColor = vec4(uC * (pow(c, 1.4) * 1.5 + fil * 1.1 + pow(1.0 - c, 3.0) * 0.8), 1.0); }' })));
    addHalo(g, col, r * 7, 0.42); const l = new PointLight(col, 30, r * 120, 2); g.add(l); g.userData.glow = { shell, light: l, core, base: col }; g.userData.fxT = [shell.material.uniforms.uT]; return g;
  },
  capsule(spec, m) {
    const g = new Group(), r = spec.size.diameter / 2, L = spec.size.length, pts = [], n = 90; for (let i = 0; i <= n; i++) { const t = i / n, y = -L / 2 + t * L, e = Math.min(1, Math.min(y + L / 2, L / 2 - y) / (r * 1.06)); pts.push([r * Math.pow(Math.max(0, 1 - Math.pow(1 - e, 2.25)), 0.5), y]); }
    const c = lathe(pts, 128); c.rotateX(Math.PI / 2); add(g, new Mesh(c, m)); g.userData.fieldy = true; return g;
  },
  'diamond-mast'(spec, m) {
    const g = new Group(), b = spec.size.body, mast = spec.size.mast, geo = new SphereGeometry(b / 2, 64, 48), p = geo.attributes.position, v = new Vector3(); for (let i = 0; i < p.count; i++) { v.fromBufferAttribute(p, i); const q = Math.abs(v.x) + Math.abs(v.y) * 1.15 + Math.abs(v.z) * 0.85, k = (b / 2 / Math.max(q, 1e-6)) * 0.72 + 0.28; p.setXYZ(i, v.x * k, v.y * k, v.z * k * 1.25); } geo.computeVertexNormals();
    add(g, new Mesh(geo, m)); const belt = add(g, new Mesh(new TorusGeometry(b * 0.415, b * 0.012, 10, 64), emissive(0xffb870, 5))); belt.rotation.x = Math.PI / 2; belt.scale.set(0.98, 1.22, 1);
    if (mast > 0.1) { add(g, new Mesh(new CylinderGeometry(b * 0.034, b * 0.022, mast, 20), mat('carbon')), 0, -b * 0.36 - mast / 2, 0); add(g, new Mesh(lathe([[b * 0.034, 0], [b * 0.07, b * 0.05], [b * 0.12, b * 0.16]], 24), mat('dark')), 0, -b * 0.5, 0); for (let i = 0; i < 3; i++) { const f = add(g, new Mesh(wingGeometry({ span: b * 0.22, root: b * 0.26, tip: b * 0.14, sweep: b * 0.08, thick: 0.08 }), mat('carbon')), 0, -b * 0.36 - mast * 0.93, 0); f.rotation.set(-Math.PI / 2, 0, (i / 3) * 6.283); } add(g, new Mesh(new SphereGeometry(b * 0.045, 16, 12), emissive(0xffc890, 4)), 0, -b * 0.36 - mast, 0); }
    addHalo(g, 0xffb870, b * 2.4, 0.35); return g;
  },
  disc(spec, m) {
    const g = new Group(), R = spec.size.diameter / 2, H = spec.size.height || R * 0.36, hull = spec.finish === 'polished-metal' ? mat('polished-metal') : mat('brushed-disc'); m.dispose();
    add(g, new Mesh(lathe(smooth([[R * 0.24, H * 0.34], [R * 0.36, H * 0.3], [R * 0.6, H * 0.19], [R * 0.84, H * 0.085], [R * 0.965, H * 0.045], [R * 0.99, H * 0.03]], 60), 160), hull)); add(g, new Mesh(lathe(smooth([[R * 0.99, -H * 0.03], [R * 0.955, -H * 0.05], [R * 0.8, -H * 0.12], [R * 0.56, -H * 0.225], [R * 0.36, -H * 0.27]], 50), 160), hull));
    add(g, new Mesh(lathe([[R * 0.985, H * 0.033], [R * 0.965, H * 0.02], [R * 0.955, 0], [R * 0.965, -H * 0.02], [R * 0.985, -H * 0.033]], 160), mat('dark'))); // light channel around the rim
    const seg = 36, rimM = []; for (let i = 0; i < seg; i++) { const a = (i / seg) * 6.283, l = new Mesh(new BoxGeometry(R * 0.075, H * 0.022, R * 0.012), emissive(i % 6 === 0 ? 0xffffff : 0x7fd6ff, 4)); add(g, l, Math.cos(a) * R * 0.963, 0, Math.sin(a) * R * 0.963).rotation.y = -a + Math.PI / 2; rimM.push(l); } g.userData.chase = rimM;
    add(g, new Mesh(lathe(smooth([[R * 0.24, H * 0.335], [R * 0.262, H * 0.37], [R * 0.258, H * 0.41], [R * 0.24, H * 0.42]], 16), 96), mat('steel')));           // canopy ring
    add(g, new Mesh(lathe(smooth([[R * 0.24, H * 0.41], [R * 0.215, H * 0.53], [R * 0.15, H * 0.63], [R * 0.07, H * 0.675], [0, H * 0.685]], 40), 96), mat('glass'))); const cab = add(g, new Mesh(lathe(smooth([[R * 0.21, H * 0.36], [R * 0.1, H * 0.39], [0, H * 0.4]], 16), 48), P({ color: 0x20262c, roughness: 0.6, emissive: new Color(0x2f7f9a), emissiveIntensity: 0.5 }))); void cab;
    for (let i = 0; i < 6; i++) { const a = (i / 6) * 6.283, pts = smooth([[R * 0.242, H * 0.41], [R * 0.218, H * 0.53], [R * 0.153, H * 0.632], [R * 0.05, H * 0.682]], 12).map(([x, y]) => new Vector3(Math.cos(a) * x, y, Math.sin(a) * x)); add(g, new Mesh(new TubeGeometry(new CatmullRomCurve3(pts), 16, R * 0.0055, 6), mat('steel'))); }
    for (let i = 0; i < 24; i++) { const a = (i / 24) * 6.283 + 0.13; add(g, new Mesh(new RoundedBoxGeometry(R * 0.05, H * 0.02, R * 0.032, 2, H * 0.006), mat('window')), Math.cos(a) * R * 0.43, H * 0.278, Math.sin(a) * R * 0.43).rotation.set(0, -a + Math.PI / 2, 0); }
    // drive: glowing annulus under the belly, with vanes and three pods
    add(g, new Mesh(lathe(smooth([[R * 0.36, -H * 0.27], [R * 0.345, -H * 0.31], [R * 0.31, -H * 0.315], [R * 0.295, -H * 0.285]], 14), 96), mat('steel'))); add(g, new Mesh(new RingGeometry(R * 0.1, R * 0.297, 96), new ShaderMaterial({ side: DoubleSide, uniforms: { uT: { value: 0 } }, vertexShader: '#include <common>\n#include <logdepthbuf_pars_vertex>\nvarying vec2 vP; void main(){ vP = position.xy; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);\n#include <logdepthbuf_vertex>\n}', fragmentShader: `#include <common>\n#include <logdepthbuf_pars_fragment>\nuniform float uT; varying vec2 vP; void main(){\n#include <logdepthbuf_fragment>\n float r = length(vP) / ${(R * 0.297).toFixed(3)}, a = atan(vP.y, vP.x); float v = 0.5 + 0.5 * sin(a * 18.0 + r * 9.0 - uT * 5.0); float k = smoothstep(0.34, 0.5, r) * smoothstep(1.0, 0.86, r); gl_FragColor = vec4(mix(vec3(0.12, 0.45, 0.9), vec3(0.75, 0.95, 1.0), v) * (0.5 + 2.6 * v) * k + vec3(0.01), 1.0); }` })), 0, -H * 0.288, 0).rotation.x = Math.PI / 2; g.userData.fxT = [g.children.at(-1).material.uniforms.uT];
    add(g, new Mesh(lathe(smooth([[R * 0.105, -H * 0.27], [R * 0.095, -H * 0.33], [R * 0.05, -H * 0.36], [0, -H * 0.368]], 16), 48), mat('steel'))); for (let i = 0; i < 3; i++) { const a = (i / 3) * 6.283 + 0.5; const q = add(g, new Mesh(new SphereGeometry(R * 0.085, 40, 20, 0, 6.283, Math.PI / 2, Math.PI / 2), mat('polished-metal')), Math.cos(a) * R * 0.56, -H * 0.2, Math.sin(a) * R * 0.56); q.scale.y = 0.85; }
    addHalo(g, 0x6fc4ff, R * 1.5, 0.4, 0, -H * 0.42, 0); const l = new PointLight(0x7fcfff, R * 5, R * 7, 1.6); l.position.y = -H * 0.7; g.add(l); g.userData.spin = 0.12; return g;
  },
  'quad-drone'(spec, m, n = 4) {
    const g = new Group(), s = spec.size.span; add(g, new Mesh(new RoundedBoxGeometry(s * 0.3, s * 0.12, s * 0.5, 6, s * 0.05), m)); add(g, new Mesh(new RoundedBoxGeometry(s * 0.2, s * 0.05, s * 0.3, 4, s * 0.02), mat('film')), 0, s * 0.06, s * 0.02); add(g, new Mesh(new SphereGeometry(s * 0.052, 24, 16), mat('window')), 0, -s * 0.045, -s * 0.22); const rotors = [], col = { green: 0x30ff60, white: 0xffffff, red: 0xff3030 }[(spec.lights || ['green'])[0]];
    for (let i = 0; i < n; i++) { const a = ((i + 0.5) / n) * Math.PI * 2, x = Math.cos(a) * s * 0.5, z = Math.sin(a) * s * 0.5; const arm = add(g, new Mesh(new CapsuleGeometry(s * 0.02, s * 0.4, 6, 12), m), x / 2, 0, z / 2); arm.rotation.set(0, -a, Math.PI / 2, 'YXZ'); add(g, new Mesh(new CylinderGeometry(s * 0.038, s * 0.034, s * 0.07, 24), mat('dark')), x, s * 0.03, z);
      const rt = add(g, new Group(), x, s * 0.072, z); for (const d of [0, Math.PI]) { const b = new Mesh(wingGeometry({ span: s * 0.2, root: s * 0.026, tip: s * 0.012, thick: 0.1 }), mat('plastic')); b.rotation.y = d; rt.add(b); } rt.add(new Mesh(new CylinderGeometry(s * 0.2, s * 0.2, s * 0.002, 40), new MeshBasicMaterial({ color: 0x30343a, transparent: true, opacity: 0.16, depthWrite: false }))); rotors.push(rt); blinker(g, add(g, new Mesh(new SphereGeometry(s * 0.02, 12, 8), emissive(col, 7)), x, -s * 0.03, z), 1.1); blinker(g, addHalo(g, col, s * 0.7, 0.7, x, -s * 0.03, z), 1.1); }
    g.userData.rotors = rotors; return g;
  },
  'star-arms'(spec, m) {
    const g = new Group(), s = spec.size.span, n = spec.size.arms || 8, hot = emissive(0xffb070, 3.2); add(g, new Mesh(new IcosahedronGeometry(s * 0.085, 4), m)); add(g, new Mesh(new SphereGeometry(s * 0.055, 32, 24), emissive(0xffd9a8, 6)), 0, s * 0.045, 0); add(g, new Mesh(new SphereGeometry(s * 0.055, 32, 24), emissive(0xffd9a8, 6)), 0, -s * 0.045, 0);
    for (let i = 0; i < n; i++) { const a = (i / n) * Math.PI * 2, L = s * (i % 2 ? 0.34 : 0.5), pv = add(g, new Group()); pv.rotation.y = -a; const c = new ConeGeometry(s * 0.03, L, 4); c.rotateZ(-Math.PI / 2); c.scale(1, 0.55, 1); add(pv, new Mesh(c, m), s * 0.05 + L / 2, 0, 0); add(pv, new Mesh(new BoxGeometry(L * 0.72, s * 0.0035, s * 0.004), hot), s * 0.09 + L * 0.36, s * 0.0145, 0).rotation.z = -0.018; }
    const rotors = []; for (let i = 0; i < 4; i++) { const a = ((i + 0.5) / 4) * Math.PI * 2, x = Math.cos(a) * s * 0.27, z = Math.sin(a) * s * 0.27; const d = add(g, new Mesh(new TorusGeometry(s * 0.1, s * 0.013, 14, 48), mat('carbon')), x, 0, z); d.rotation.x = Math.PI / 2; const rt = add(g, new Group(), x, 0, z); for (let k = 0; k < 3; k++) { const b = new Mesh(wingGeometry({ span: s * 0.092, root: s * 0.022, tip: s * 0.014, thick: 0.1 }), mat('plastic')); b.rotation.y = (k / 3) * 6.283; rt.add(b); } rotors.push(rt); }
    addHalo(g, 0xffc890, s * 0.95, 0.5); g.userData.rotors = rotors; return g;
  },
  'box-wing'(spec, m) {
    const g = new Group(), w = spec.size.span, c = spec.size.chord || w * 0.55; add(g, new Mesh(new RoundedBoxGeometry(w, w * 0.085, c, 4, w * 0.012), m)); add(g, new Mesh(new RoundedBoxGeometry(w * 0.2, w * 0.085, c * 0.62, 5, w * 0.03), mat('dark')), 0, w * 0.075, c * 0.1); add(g, new Mesh(new RoundedBoxGeometry(w * 0.15, w * 0.045, c * 0.05, 3, w * 0.01), emissive(0x050505, 1)), 0, w * 0.08, -c * 0.21);
    for (const d of [-1, 1]) for (let k = 0; k < 2; k++) add(g, new Mesh(new RoundedBoxGeometry(w * 0.19, w * 0.012, c * 0.13, 2, w * 0.004), mat('plastic')), d * w * (0.17 + k * 0.21), w * 0.04, c * 0.42); add(g, new Mesh(new CylinderGeometry(w * 0.036, w * 0.042, c * 0.1, 24), emissive(0xff8a40, 2.4)), 0, w * 0.078, c * 0.42).rotation.x = Math.PI / 2; const j = plume(w * 0.036, c * 0.9, 0xff8a50, 1.2); add(g, j, 0, w * 0.078, c * 0.47); g.userData.jets = [j]; return g;
  },
  balloon(spec, m) {
    const g = new Group(), r = spec.size.diameter / 2, geo = new SphereGeometry(r, 128, 96), p = geo.attributes.position, v = new Vector3(); m.dispose();
    for (let i = 0; i < p.count; i++) { v.fromBufferAttribute(p, i); const n = v.clone().normalize(), th = Math.atan2(n.z, n.x), low = Math.max(0, (0.18 - n.y) / 1.18), gore = Math.cos(th * 8) * 0.018 * (1 - low), sag = 1 - 0.42 * Math.pow(low, 0.85), cre = low * (Math.pow(Math.abs(Math.sin(th * 5 + noise3(n.x * 3, n.y * 3, n.z * 3, 4) * 3)), 0.6) * 0.16 - 0.09) + noise3(n.x * 4, n.y * 6, n.z * 4, 3) * 0.05 * (0.3 + low); v.multiplyScalar(sag * (1 + gore + cre)); v.y *= 1.1; p.setXYZ(i, v.x, v.y, v.z); }
    geo.computeVertexNormals(); add(g, new Mesh(geo, mat(spec.finish === 'foil' ? 'red-foil' : spec.finish))); add(g, new Mesh(lathe(smooth([[r * 0.05, 0], [r * 0.07, r * 0.1], [r * 0.16, r * 0.26]], 12), 32), mat('red-foil')), 0, -r * 1.02, 0); add(g, new Mesh(new CylinderGeometry(0.006, 0.006, r * 0.5, 6), mat('film')), 0, -r * 1.26, 0); add(g, new Mesh(new RoundedBoxGeometry(0.14, 0.09, 0.2, 3, 0.02), mat('plastic')), 0, -r * 1.52, 0); blinker(g, add(g, new Mesh(new SphereGeometry(0.02, 10, 8), emissive(0xff3020, 8)), 0, -r * 1.52 + 0.05, 0.07), 1.6); return g;
  },
  bird(spec, m) {
    const g = new Group(), s = spec.size.span, t = new Sculpt(), back = [0.17, 0.165, 0.16], pale = [0.62, 0.59, 0.54]; m.color.set(0xffffff);
    t.def.k = 0.05; t.ell([0, 0, 0.02], [0.085, 0.078, 0.2], { col: back }); t.ell([0, -0.025, -0.02], [0.076, 0.065, 0.17], { col: pale }); t.chain([[0, 0.012, -0.12, 0.062], [0, 0.05, -0.25, 0.04], [0, 0.066, -0.33, 0.038]], { col: back }); t.ell([0, 0.068, -0.345], [0.036, 0.036, 0.052], { col: back, k: 0.02 }); t.cone([0, 0.06, -0.385], [0, 0.048, -0.465], 0.016, 0.004, { col: [0.06, 0.055, 0.05], k: 0.008 }); t.ell([0, 0.01, 0.24], [0.05, 0.022, 0.11], { col: back });
    const geo = t.mesh({ lo: [-1, -1, -1], hi: [1, 1, 1], cell: 0.011 }); geo.scale(s, s, s); add(g, new Mesh(geo, m)); for (const d of [-1, 1]) add(g, new Mesh(new SphereGeometry(s * 0.0075, 10, 8), mat('window')), d * s * 0.03, s * 0.078, -s * 0.362);
    const feather = (span, w0, w1, tipN, side) => { const P0 = [], C = [], I = [], nx = 30, nz = 10; for (let i = 0; i <= nx; i++) for (let k = 0; k <= nz; k++) { const u = i / nx, q = k / nz, w = (w0 + (w1 - w0) * u) * (tipN ? Math.pow(1 - Math.pow(u, 5), 0.6) : 1), slot = q > 0.45 ? Math.abs(Math.sin(u * (tipN || 9) * Math.PI)) : 1, z = -w * 0.32 + w * q * (0.82 + 0.18 * slot) + u * u * span * (tipN ? 0.28 : 0.06); P0.push(side * span * u * (q > 0.45 && tipN && u > 0.75 ? 0.93 + 0.07 * slot : 1), Math.sin(q * 2.6) * w * 0.09, z); const b = (0.85 + 0.25 * Math.sin(u * (tipN || 9) * Math.PI * 2)) * (q > 0.6 ? 0.55 : 1); C.push(back[0] * b, back[1] * b, back[2] * b); } for (let i = 0; i < nx; i++) for (let k = 0; k < nz; k++) { const o = i * (nz + 1) + k; side > 0 ? I.push(o, o + 1, o + nz + 1, o + 1, o + nz + 2, o + nz + 1) : I.push(o, o + nz + 1, o + 1, o + 1, o + nz + 1, o + nz + 2); } const b = new BufferGeometry(); b.setAttribute('position', new BufferAttribute(new Float32Array(P0), 3)); b.setAttribute('color', new BufferAttribute(new Float32Array(C), 3)); b.setIndex(I); b.computeVertexNormals(); return b; };
    const wings = []; for (const d of [-1, 1]) { const a = add(g, new Group(), d * s * 0.05, s * 0.03, -s * 0.06), b = new Group(); a.add(new Mesh(feather(s * 0.21, s * 0.2, s * 0.17, 0, d), m)); b.position.set(d * s * 0.208, 0, s * 0.002); b.add(new Mesh(feather(s * 0.26, s * 0.17, s * 0.1, 7, d), m)); a.add(b); a.userData = { side: d, tip: b }; wings.push(a); }
    const tail = feather(s * 0.085, s * 0.17, s * 0.15, 0, 1), tl = feather(s * 0.085, s * 0.17, s * 0.15, 0, -1); add(g, new Mesh(tail, m), 0, s * 0.012, s * 0.33); add(g, new Mesh(tl, m), 0, s * 0.012, s * 0.33); g.userData.wings = wings; return g;
  },
  jet(spec, m) {
    const g = new Group(), L = spec.size.length, W = spec.size.span, r = L * 0.052; add(g, new Mesh(fuselage([[0, -L * 0.5], [r * 0.42, -L * 0.478], [r * 0.78, -L * 0.43], [r, -L * 0.34], [r, 0], [r, L * 0.16], [r * 0.72, L * 0.34], [r * 0.3, L * 0.46], [r * 0.1, L * 0.5]], { up: r * 0.75 }), m));
    add(g, new Mesh(wingGeometry({ span: W * 0.5, root: L * 0.2, tip: L * 0.055, sweep: L * 0.2, dihedral: 0.06, thick: 0.115, tipCurl: L * 0.045 }), m), 0, -r * 0.55, -L * 0.1); add(g, new Mesh(wingGeometry({ span: W * 0.5, root: L * 0.2, tip: L * 0.055, sweep: L * 0.2, dihedral: 0.06, thick: 0.115, side: -1, tipCurl: L * 0.045 }), m), 0, -r * 0.55, -L * 0.1);
    for (const d of [-1, 1]) add(g, new Mesh(wingGeometry({ span: W * 0.17, root: L * 0.085, tip: L * 0.04, sweep: L * 0.07, thick: 0.09, side: d }), m), 0, L * 0.175, L * 0.41); const fin = wingGeometry({ span: L * 0.145, root: L * 0.17, tip: L * 0.09, sweep: L * 0.14, thick: 0.1 }); fin.rotateZ(Math.PI / 2); add(g, new Mesh(fin, m), 0, r * 0.95, L * 0.28); g.userData.jets = [];
    const nac = lathe(smooth([[r * 0.4, -L * 0.068], [r * 0.47, -L * 0.072], [r * 0.52, -L * 0.05], [r * 0.5, L * 0.01], [r * 0.34, L * 0.062]], 30), 40); nac.rotateX(Math.PI / 2); for (const d of [-1, 1]) { const x = d * r * 1.75, y = r * 0.42, z = L * 0.24; add(g, new Mesh(nac, m), x, y, z); add(g, new Mesh(new RingGeometry(r * 0.1, r * 0.42, 40, 1), mat('dark')), x, y, z - L * 0.05).rotation.y = Math.PI; const sp = new ConeGeometry(r * 0.12, r * 0.26, 24); sp.rotateX(-Math.PI / 2); add(g, new Mesh(sp, mat('steel')), x, y, z - L * 0.054); const ex = new CylinderGeometry(r * 0.3, r * 0.33, L * 0.012, 32, 1, true); ex.rotateX(Math.PI / 2); add(g, new Mesh(ex, mat('steel')), x, y, z + L * 0.062); add(g, new Mesh(new RingGeometry(0, r * 0.3, 32), emissive(0xff7a30, 1.6)), x, y, z + L * 0.058); const p = plume(r * 0.28, L * 0.1, 0xff9a60, 0.5); add(g, p, x, y, z + L * 0.064); g.userData.jets.push(p); add(g, new Mesh(new RoundedBoxGeometry(r * 0.9, r * 0.12, L * 0.06, 3, r * 0.05), m), d * r * 1.2, y - r * 0.05, z); }
    const ws = add(g, new Mesh(new SphereGeometry(r * 0.62, 32, 16, 0, 6.283, 0, 1.0), mat('window')), 0, r * 0.18, -L * 0.42); ws.rotation.x = -0.62; ws.scale.set(1.12, 1, 1.15); for (const d of [-1, 1]) for (let i = 0; i < 9; i++) { const w = add(g, new Mesh(new RoundedBoxGeometry(r * 0.03, r * 0.24, r * 0.17, 3, r * 0.05), mat('window')), d * r * 0.965, r * 0.3, -L * 0.29 + i * L * 0.044); w.rotation.z = d * 0.3; }
    const tipY = -r * 0.55 + W * 0.5 * 0.06; blinker(g, add(g, new Mesh(new SphereGeometry(L * 0.0035, 10, 8), emissive(0xff2020, 9)), -W * 0.485, tipY, L * 0.12), 0); add(g, new Mesh(new SphereGeometry(L * 0.0035, 10, 8), emissive(0x20ff50, 9)), W * 0.485, tipY, L * 0.12); blinker(g, addHalo(g, 0xff4030, L * 0.06, 0.8, 0, r * 1.1, 0), 1.3); blinker(g, add(g, new Mesh(new SphereGeometry(L * 0.004, 10, 8), emissive(0xff3020, 10)), 0, r * 1.04, 0), 1.3); addHalo(g, 0xff3030, L * 0.03, 0.6, -W * 0.485, tipY, L * 0.12); addHalo(g, 0x30ff60, L * 0.03, 0.6, W * 0.485, tipY, L * 0.12); return g;
  },
  'twin-prop'(spec, m) {
    const g = new Group(), L = spec.size.length, W = spec.size.span, r = L * 0.07; m.color.set(0xf2b705); const red = P({ color: 0xb3201a, roughness: 0.36, clearcoat: 0.8 }); add(g, new Mesh(fuselage([[0, -L * 0.5], [r * 0.55, -L * 0.465], [r * 0.95, -L * 0.36], [r, -L * 0.2], [r, L * 0.06], [r * 0.62, L * 0.26], [r * 0.26, L * 0.44], [r * 0.12, L * 0.5]], { up: r * 1.1, oval: 1.12 }), m)); const keel = new ConeGeometry(r * 0.9, L * 0.5, 4); keel.rotateX(-Math.PI / 2); keel.scale(1, 0.55, 1); add(g, new Mesh(keel, red), 0, -r * 0.72, -L * 0.14);
    for (const d of [-1, 1]) { add(g, new Mesh(wingGeometry({ span: W * 0.5, root: L * 0.17, tip: L * 0.13, sweep: L * 0.01, thick: 0.15, side: d }), m), 0, r * 1.12, -L * 0.13); add(g, new Mesh(wingGeometry({ span: W * 0.17, root: L * 0.12, tip: L * 0.09, sweep: L * 0.02, thick: 0.1, side: d }), m), 0, L * 0.2, L * 0.4); add(g, new Mesh(new CapsuleGeometry(r * 0.18, L * 0.1, 8, 20), red), d * W * 0.42, r * 0.5, -L * 0.05).rotation.x = Math.PI / 2; add(g, new Mesh(new CylinderGeometry(r * 0.05, r * 0.05, r * 0.7, 8), mat('steel')), d * W * 0.42, r * 0.85, -L * 0.05); }
    const fin = wingGeometry({ span: L * 0.24, root: L * 0.19, tip: L * 0.13, sweep: L * 0.08, thick: 0.11 }); fin.rotateZ(Math.PI / 2); add(g, new Mesh(fin, red), 0, r * 0.7, L * 0.28); const rotors = []; g.userData.jets = [];
    for (const d of [-1, 1]) { const x = d * W * 0.17, y = r * 1.2, z = -L * 0.13; const n = lathe(smooth([[0, -L * 0.115], [r * 0.2, -L * 0.1], [r * 0.42, -L * 0.075], [r * 0.46, 0], [r * 0.38, L * 0.1], [r * 0.1, L * 0.16]], 30), 32); n.rotateX(Math.PI / 2); add(g, new Mesh(n, m), x, y, z); const rt = add(g, new Group(), x, y, z - L * 0.1); rt.userData.axis = 'z'; const sp = new ConeGeometry(r * 0.2, r * 0.5, 24); sp.rotateX(-Math.PI / 2); rt.add(new Mesh(sp, mat('steel'))); for (let k = 0; k < 4; k++) { const b = wingGeometry({ span: r * 1.65, root: r * 0.2, tip: r * 0.16, thick: 0.1 }); b.rotateX(0.7); const bm = new Mesh(b, mat('plastic')); bm.rotation.z = (k / 4) * 6.283; rt.add(bm); } rt.add(new Mesh(new RingGeometry(r * 0.2, r * 1.66, 48), new MeshBasicMaterial({ color: 0x50555c, transparent: true, opacity: 0.14, side: DoubleSide, depthWrite: false }))); rotors.push(rt); }
    const ws = add(g, new Mesh(new SphereGeometry(r * 0.72, 32, 16, 0, 6.283, 0, 1.05), mat('window')), 0, r * 0.42, -L * 0.37); ws.rotation.x = -0.45; addHalo(g, 0xff3030, L * 0.03, 0.6, -W * 0.5, r * 1.12, -L * 0.06); addHalo(g, 0x30ff60, L * 0.03, 0.6, W * 0.5, r * 1.12, -L * 0.06); g.userData.rotors = rotors; g.userData.plume = { at: new Vector3(0, -r * 0.8, L * 0.12) }; return g;
  },
  'jet-drone'(spec, m) {
    const g = new Group(), L = spec.size.length, W = spec.size.span, r = L * 0.062; add(g, new Mesh(fuselage([[0, -L * 0.5], [r * 0.4, -L * 0.42], [r * 0.85, -L * 0.28], [r, -L * 0.08], [r, L * 0.2], [r * 0.8, L * 0.4], [r * 0.66, L * 0.5]]), m)); for (const d of [-1, 1]) { add(g, new Mesh(wingGeometry({ span: W * 0.5, root: L * 0.24, tip: L * 0.09, sweep: L * 0.2, thick: 0.07, side: d }), m), 0, -r * 0.2, -L * 0.06); const t = wingGeometry({ span: W * 0.22, root: L * 0.15, tip: L * 0.07, sweep: L * 0.1, thick: 0.07, side: d }); t.rotateZ(d * 0.8); add(g, new Mesh(t, P({ color: 0xd8531c, roughness: 0.4, clearcoat: 0.6 })), 0, r * 0.4, L * 0.32); }
    add(g, new Mesh(new RoundedBoxGeometry(r * 1.0, r * 0.7, L * 0.22, 5, r * 0.3), m), 0, -r * 1.05, L * 0.05); add(g, new Mesh(new RoundedBoxGeometry(r * 0.8, r * 0.46, L * 0.01, 3, r * 0.15), emissive(0x030303, 1)), 0, -r * 1.08, -L * 0.062); add(g, new Mesh(new RingGeometry(0, r * 0.6, 32), emissive(0xff7a30, 3)), 0, 0, L * 0.492); const p = plume(r * 0.55, L * 0.55, 0xff8040, 2); add(g, p, 0, 0, L * 0.5); g.userData.jets = [p]; return g;
  },
  'small-drone'(spec, m) {
    const g = new Group(), W = spec.size.span, L = W * 0.62, r = L * 0.055; add(g, new Mesh(fuselage([[0, -L * 0.42], [r * 0.8, -L * 0.36], [r * 1.15, -L * 0.2], [r, 0], [r * 0.5, L * 0.12], [r * 0.32, L * 0.3], [r * 0.25, L * 0.42]]), m)); for (const d of [-1, 1]) { add(g, new Mesh(wingGeometry({ span: W * 0.5, root: L * 0.17, tip: L * 0.09, sweep: L * 0.04, dihedral: 0.05, thick: 0.12, side: d, tipCurl: L * 0.03 }), m), 0, r * 0.7, -L * 0.14); const t = wingGeometry({ span: W * 0.14, root: L * 0.1, tip: L * 0.06, sweep: L * 0.05, thick: 0.09, side: d }); t.rotateZ(d * 0.65); add(g, new Mesh(t, m), 0, 0, L * 0.33); }
    add(g, new Mesh(new SphereGeometry(r * 0.6, 24, 16), mat('window')), 0, -r * 0.8, -L * 0.26); const rt = add(g, new Group(), 0, 0, L * 0.44); rt.userData.axis = 'z'; for (let k = 0; k < 2; k++) { const b = wingGeometry({ span: r * 2.4, root: r * 0.5, tip: r * 0.3, thick: 0.1 }); b.rotateX(0.7); const bm = new Mesh(b, mat('plastic')); bm.rotation.z = k * Math.PI; rt.add(bm); } g.userData.rotors = [rt]; blinker(g, addHalo(g, 0xffffff, W * 0.12, 0.7, 0, r * 1.3, 0), 1.4); return g;
  },
  rocket(spec, m) {
    const g = new Group(), L = spec.size.length, r = spec.size.diameter / 2, inner = new Group(); g.add(inner); inner.rotation.x = -Math.PI / 2; const k = mat('dark'), steel = mat('steel');
    add(inner, new Mesh(lathe([[r, -L * 0.4], [r, L * 0.18]], 96), m)); add(inner, new Mesh(lathe([[r * 1.004, L * 0.18], [r * 1.004, L * 0.225]], 96), k)); add(inner, new Mesh(lathe([[r, L * 0.225], [r, L * 0.33]], 96), m)); add(inner, new Mesh(lathe(smooth([[r, L * 0.33], [r * 1.36, L * 0.345], [r * 1.38, L * 0.4], [r * 1.2, L * 0.45], [r * 0.7, L * 0.488], [0, L * 0.5]], 50), 96), m)); add(inner, new Mesh(lathe([[r * 1.01, -L * 0.4], [r * 1.05, -L * 0.45]], 96), k)); for (const y of [-0.28, -0.12, 0.05]) add(inner, new Mesh(new TorusGeometry(r * 1.002, r * 0.012, 8, 96), k), 0, L * y, 0).rotation.x = Math.PI / 2;
    const bell = lathe(smooth([[r * 0.07, 0], [r * 0.11, -r * 0.14], [r * 0.2, -r * 0.4]], 14), 32); for (let i = 0; i < 9; i++) { const a = (i / 8) * 6.283, q = i === 8 ? 0 : r * 0.7; const b = add(inner, new Mesh(bell, steel), Math.cos(a) * q, -L * 0.45, Math.sin(a) * q); b.material.side = DoubleSide; add(inner, new Mesh(new SphereGeometry(r * 0.075, 12, 8), emissive(0xffd090, 1.2)), Math.cos(a) * q, -L * 0.45 - r * 0.1, Math.sin(a) * q); }
    for (let i = 0; i < 4; i++) { const a = (i / 4) * 6.283 + 0.785, f = add(inner, new Group(), Math.cos(a) * r * 1.4, L * 0.2, Math.sin(a) * r * 1.4); f.rotation.y = -a; for (let q = 0; q <= 4; q++) { add(f, new Mesh(new BoxGeometry(r * 0.75, r * 0.03, r * 0.012), k), 0, 0, (q / 4 - 0.5) * r * 0.8); add(f, new Mesh(new BoxGeometry(r * 0.012, r * 0.03, r * 0.8), k), (q / 4 - 0.5) * r * 0.75, 0, 0); } const leg = add(inner, new Mesh(new RoundedBoxGeometry(r * 0.34, L * 0.16, r * 0.1, 3, r * 0.04), k), Math.cos(a + 0.785) * r * 1.02, -L * 0.34, Math.sin(a + 0.785) * r * 1.02); leg.rotation.y = -a - 0.785 + Math.PI / 2; }
    const fl = plume(r * 0.95, L * 0.6, 0xff9a40, 5); add(g, fl, 0, 0, L * 0.452); g.userData.flame = fl; g.userData.plume = { at: new Vector3(0, 0, L * 0.45), spiral: true }; return g;
  },
  cube(spec, m) {
    const g = new Group(), e = spec.size.edge; add(g, new Mesh(new RoundedBoxGeometry(e, e, e, 4, e * 0.018), m)); const edge = emissive(0xeaf6ff, 3.4), t = e * 0.009; for (const [ax, ay] of [[1, 0], [0, 1], [0, 0]]) for (const a of [-1, 1]) for (const b of [-1, 1]) { const geo = new BoxGeometry(ax ? e * 0.95 : t, ay ? e * 0.95 : t, !ax && !ay ? e * 0.95 : t); add(g, new Mesh(geo, edge), ax ? 0 : a * e * 0.497, ay ? 0 : (ax ? a : b) * e * 0.497, !ax && !ay ? 0 : b * e * 0.497); }
    for (const y of [-1, 1]) { add(g, new Mesh(new RingGeometry(e * 0.2, e * 0.215, 64), edge), 0, y * e * 0.5015, 0).rotation.x = -y * Math.PI / 2; } addHalo(g, 0xcfe8ff, e * 2.6, 0.16); g.userData.spin = 0.12; return g;
  },
  jellyfish(spec, m) {
    const g = new Group(), d = spec.size.diameter, t = new Sculpt(), r = rng(31); t.def.k = 0.1; for (let i = 0; i < 9; i++) { const a = r() * 6.283, q = 0.16 * Math.sqrt(r()); t.ell([Math.cos(a) * q, 0.1 + r() * 0.22, Math.sin(a) * q], [r.range(0.16, 0.27), r.range(0.13, 0.2), r.range(0.16, 0.27)], { rot: [r.gauss() * 0.3, r() * 3, r.gauss() * 0.3] }); } for (let i = 0; i < 5; i++) { const a = r() * 6.283; t.cone([Math.cos(a) * 0.12, 0, Math.sin(a) * 0.12], [Math.cos(a) * 0.17, -0.12 - r() * 0.1, Math.sin(a) * 0.17], 0.06, 0.02); }
    const geo = t.mesh({ lo: [-1, -1, -1], hi: [1, 1, 1], cell: 0.013, finish: (v) => { const q = Math.abs(noise3(v.x * 7, v.y * 7, v.z * 7, 3)), w = Math.abs(noise3(v.x * 17, v.y * 13, v.z * 17, 9)); v.push = -0.03 * Math.pow(1 - q, 5) - 0.011 * Math.pow(1 - w, 6); } }); geo.computeVertexNormals(); geo.scale(d, d, d); const uvs = new Float32Array(geo.attributes.position.count * 2); for (let i = 0; i < uvs.length / 2; i++) { uvs[i * 2] = Math.atan2(geo.attributes.position.getZ(i), geo.attributes.position.getX(i)) / 3.14; uvs[i * 2 + 1] = geo.attributes.position.getY(i) / d * 2; } geo.setAttribute('uv', new BufferAttribute(uvs, 2)); m.color.set(0x8f959b); add(g, new Mesh(geo, m));
    for (let i = 0; i < 16; i++) { const L = spec.size.tendrils * r.range(0.45, 1.1), a = r() * 6.283, q = d * 0.24 * Math.sqrt(r()), n = 10, w = d * r.range(0.012, 0.034), Pn = [], I = [], tw = r.gauss() * 0.9, bx = r.gauss() * 0.05, bz = r.gauss() * 0.05; for (let k = 0; k <= n; k++) { const u = k / n, an = tw * u + a, ww = w * (1 - 0.65 * u); for (const e of [-1, 1]) Pn.push(Math.cos(an) * ww * e + bx * L * u * u, -L * u, Math.sin(an) * ww * e + bz * L * u * u); } for (let k = 0; k < n; k++) I.push(k * 2, k * 2 + 1, k * 2 + 2, k * 2 + 1, k * 2 + 3, k * 2 + 2); const b = new BufferGeometry(); b.setAttribute('position', new BufferAttribute(new Float32Array(Pn), 3)); b.setAttribute('uv', new BufferAttribute(new Float32Array(Pn.length / 3 * 2), 2)); b.setIndex(I); b.computeVertexNormals(); add(g, new Mesh(b, P({ color: 0x6b6f74, roughness: 0.3, metalness: 0.8, side: DoubleSide })), Math.cos(a) * q, d * 0.02, Math.sin(a) * q); }
    return g;
  },
  none() { const g = new Group(); g.userData.notACraft = true; return g; },
  // ---- craft shapes named in the alien accounts
  egg(spec, m) {
    const g = new Group(), r = (spec.size.diameter || 5) / 2, pr = (t) => Math.sin(t) * r * (1 - 0.18 * Math.cos(t)); add(g, new Mesh(lathe(Array.from({ length: 80 }, (_, i) => { const t = (i / 79) * Math.PI, y = -Math.cos(t) * r * 1.35; return [pr(t) * (1 - 0.006 * Math.exp(-(((y - r * 0.2) / (r * 0.012)) ** 2))), y]; }), 128), m)); add(g, new Mesh(new TorusGeometry(r * 0.985, r * 0.012, 10, 96), emissive(0x9fe0ff, 3)), 0, r * 0.2, 0).rotation.x = Math.PI / 2;
    const door = add(g, new Mesh(new RoundedBoxGeometry(r * 0.5, r * 0.85, r * 0.02, 4, r * 0.01), mat('dark')), 0, -r * 0.25, -r * 1.02); door.rotation.x = 0.05; for (let i = 0; i < 4; i++) { const a = (i / 4) * 6.283 + 0.785, leg = add(g, new Mesh(new CylinderGeometry(r * 0.025, r * 0.03, r * 0.95, 12), mat('steel')), Math.cos(a) * r * 0.7, -r * 1.45, Math.sin(a) * r * 0.7); leg.rotation.set(Math.sin(a) * -0.3, 0, Math.cos(a) * 0.3); add(g, new Mesh(new CylinderGeometry(r * 0.1, r * 0.12, r * 0.04, 24), mat('steel')), Math.cos(a) * r * 0.84, -r * 1.9, Math.sin(a) * r * 0.84); } return g;
  },
  dome(spec, m) {
    const g = new Group(), r = (spec.size.diameter || 6) / 2; add(g, new Mesh(lathe(smooth([[0, r * 0.95], [r * 0.25, r * 0.9], [r * 0.5, r * 0.68], [r * 0.6, r * 0.34], [r * 0.68, r * 0.12], [r * 0.9, r * 0.03], [r, 0], [r * 0.95, -r * 0.05], [r * 0.6, -r * 0.13], [0, -r * 0.16]], 90), 128), m)); for (let i = 0; i < 12; i++) { const a = (i / 12) * 6.283; const w = add(g, new Mesh(new SphereGeometry(r * 0.07, 20, 14), emissive(0xffd68a, 2.4)), Math.cos(a) * r * 0.585, r * 0.38, Math.sin(a) * r * 0.585); w.scale.set(0.5, 1, 1); w.rotation.y = -a; } add(g, new Mesh(new TorusGeometry(r * 0.66, r * 0.015, 10, 96), emissive(0xffb050, 3.4)), 0, r * 0.15, 0).rotation.x = Math.PI / 2; for (let i = 0; i < 3; i++) { const a = (i / 3) * 6.283; add(g, new Mesh(new SphereGeometry(r * 0.16, 32, 20), mat('polished-metal')), Math.cos(a) * r * 0.5, -r * 0.16, Math.sin(a) * r * 0.5); } addHalo(g, 0xffc070, r * 2.6, 0.22); g.userData.spin = 0.1; return g;
  },
  'black-triangle'(spec, m) {
    const g = new Group(), s = spec.size.span || 30, sh = new Shape(), pt = (i, k) => { const a = -Math.PI / 2 + (i / 3) * 6.283; return [Math.cos(a) * s * k, Math.sin(a) * s * k]; }; m.dispose(); for (let i = 0; i < 3; i++) { const [x, y] = pt(i, 0.58); (i ? sh.lineTo : sh.moveTo).call(sh, x, y); } const bl = mat('black-metal'), t = new Mesh(new ExtrudeGeometry(sh, { depth: s * 0.03, bevelEnabled: true, bevelSize: s * 0.045, bevelThickness: s * 0.022, bevelSegments: 5 }), bl); t.rotation.x = Math.PI / 2; add(g, t, 0, s * 0.015, 0);
    for (let i = 0; i < 3; i++) { const [x, z] = pt(i, 0.45); add(g, new Mesh(new TorusGeometry(s * 0.052, s * 0.008, 12, 48), mat('steel')), x, -s * 0.037, z).rotation.x = Math.PI / 2; add(g, new Mesh(new SphereGeometry(s * 0.045, 24, 16), emissive(0xfff4e0, 5)), x, -s * 0.022, z).scale.y = 0.55; addHalo(g, 0xfff0d8, s * 0.42, 0.6, x, -s * 0.05, z); } add(g, new Mesh(new SphereGeometry(s * 0.055, 32, 20), emissive(0xff4a28, 4)), 0, -s * 0.024, 0).scale.y = 0.5; blinker(g, addHalo(g, 0xff4028, s * 0.45, 0.6, 0, -s * 0.05, 0), 0); return g;
  },
};
BUILDERS.box = BUILDERS.cube;

/** Plasma sheath that forms around a hull while the origin drive works: faint at rest, streaming and bright at speed. */
export function buildField(box, hex = 0x8fd8ff) {
  const c = box.getCenter(new Vector3()), h = box.getSize(new Vector3()).multiplyScalar(0.5), k = Math.max(h.x, h.y, h.z) * 0.12, g = new SphereGeometry(1, 64, 40);
  const u = { uC: { value: new Color(hex) }, uT: { value: 0 }, uV: { value: 0 }, uDir: { value: new Vector3(0, 0, -1) } }, m = new Mesh(g, new ShaderMaterial({ transparent: true, depthWrite: false, blending: AdditiveBlending, uniforms: u,
    vertexShader: '#include <common>\n#include <logdepthbuf_pars_vertex>\nuniform float uV; uniform vec3 uDir; varying vec3 vP; varying vec3 vN; varying vec3 vV; varying float vA; void main(){ vP = position; float back = max(-dot(normalize(position), uDir), 0.0); vA = dot(normalize(position), uDir); vec3 q = position * (1.0 + 0.05 * uV) - uDir * back * back * uV * 1.6; vec4 mv = modelViewMatrix * vec4(q, 1.0); vN = normalize(normalMatrix * normal); vV = normalize(-mv.xyz); gl_Position = projectionMatrix * mv;\n#include <logdepthbuf_vertex>\n}',
    fragmentShader: '#include <common>\n#include <logdepthbuf_pars_fragment>\nuniform vec3 uC; uniform float uT, uV; varying vec3 vP; varying vec3 vN; varying vec3 vV; varying float vA; float n(vec3 p){ return sin(p.x * 5.1 + sin(p.y * 4.3)) * sin(p.y * 6.7 + sin(p.z * 3.9)) * sin(p.z * 4.1 + sin(p.x * 5.3)); } void main(){\n#include <logdepthbuf_fragment>\n float cs = abs(dot(normalize(vN), normalize(vV))), f = pow(1.0 - cs, 1.8) * smoothstep(0.0, 0.42, cs) * 1.7; vec3 q = vP * 2.2; q.z -= uT * (0.6 + uV * 6.0); float w = pow(1.0 - abs(n(q)), 7.0); float front = pow(max(vA, 0.0), 3.0) * uV; vec3 c = uC * (f * (0.04 + 0.7 * uV) + w * f * (0.05 + 1.1 * uV) + front * 0.5) + vec3(1.0, 0.85, 0.7) * front * front * 0.6; gl_FragColor = vec4(c, 1.0); }' }));
  m.scale.set(h.x + k, h.y + k, h.z + k); m.position.copy(c); m.renderOrder = 7; m.userData.fx = true; m.userData.field = u; return m;
}

/** Shapes named in the "Craft shape" column of the Alien breeds tab -> hull spec. Sizes are this kit's assumptions (accounts rarely give one). */
export const ACCOUNT_CRAFT = {
  'Disc': { shape: 'disc', size: { diameter: 30 * FT, height: 8 * FT }, finish: 'polished-metal' }, 'Sphere': { shape: 'sphere', size: { diameter: 20 * FT }, finish: 'polished-metal' },
  'Egg or oval': { shape: 'egg', size: { diameter: 12 * FT }, finish: 'white-ceramic' }, 'Dome, cone or top': { shape: 'dome', size: { diameter: 25 * FT }, finish: 'polished-metal' },
  'Cigar or cylinder': { shape: 'capsule', size: { length: 60 * FT, diameter: 12 * FT }, finish: 'polished-metal' }, 'Triangle': { shape: 'black-triangle', size: { span: 80 * FT }, finish: 'dark' },
  'Box or diamond': { shape: 'diamond-mast', size: { body: 15 * FT, mast: 0.01 }, finish: 'polished-metal' }, 'Scout ship': { shape: 'dome', size: { diameter: 35 * FT }, finish: 'polished-metal' },
};

/**
 * Build the model for a craft spec ({ shape, size, finish, lights ... }). Returns
 * { object, radius, animate(dt, state), setThermal(mode), dispose() }.
 */
export function buildHull(spec) {
  const build = BUILDERS[spec.shape] || BUILDERS.sphere, material = mat(spec.finish), body = build(spec, material), object = new Group(); object.name = spec.id || spec.shape; object.add(body);
  object.updateWorldMatrix(true, true);
  const box = new Box3(); body.traverse((o) => { if (o.isMesh && !o.userData.fx) { o.geometry.computeBoundingBox(); box.union(o.geometry.boundingBox.clone().applyMatrix4(o.matrixWorld)); const m = o.material; if (!m.transparent && !m.isMeshBasicMaterial && !m.isShaderMaterial) { o.castShadow = true; o.receiveShadow = true; } } });
  const radius = box.isEmpty() ? 0.5 : Math.max(box.max.length(), box.min.length()); body.traverse((o) => { if (o.isMesh && o.material && o.material.userData.skin) o.material.userData.skin.value = Math.max(radius, 0.05); }); const solid = ['glow-sphere', 'none', 'spot'].includes(spec.shape) || box.isEmpty();
  if (solid) { const pm = new MeshBasicMaterial({ colorWrite: false, transparent: true, depthWrite: true }), p = new Mesh(new SphereGeometry(radius * 0.8, 20, 14), pm); p.renderOrder = 60; p.userData.fx = true; object.add(p); }      // a light has a place in space too: clouds behind it must not be drawn over it
  const field = box.isEmpty() || spec.shape === 'none' ? null : buildField(box, spec.fieldColor || 0x8fd8ff); if (field) { field.visible = false; object.add(field); }
  const originals = new Map(); let t = 0, flow = 0, thermal = false;
  return {
    object, body, radius, spec, box,
    /** state: { thrust 0..1, spin, phase, field: 0..1 strength of the origin drive (null = off), dir: travel direction in craft axes } */
    animate(dt, state = {}) {
      t += dt; const u = body.userData;
      if (u.rotors) for (const r of u.rotors) r.rotation[r.userData.axis || 'y'] += dt * 37;
      if (u.wings) for (const w of u.wings) { const a = t * 7.5 + (state.phase || 0); w.rotation.z = w.userData.side * Math.sin(a) * 0.5; w.userData.tip.rotation.z = w.userData.side * Math.sin(a - 0.9) * 0.55; }
      if (u.spin && state.spin !== false) body.rotation.y += dt * u.spin;
      if (u.lights) for (const l of u.lights) l.mesh.visible = !l.period || (t + l.phase) % l.period < l.period * 0.35;
      if (u.chase) u.chase.forEach((m, i) => { const k = (i / u.chase.length + t * 0.35) % 0.3333; m.material.color.setHex(i % 6 === 0 ? 0xffffff : 0x7fd6ff).multiplyScalar(1.2 + 7 * Math.max(0, 1 - k * 9)); });
      if (u.fxT) for (const q of u.fxT) q.value = t;
      if (u.jets) for (const j of u.jets) { j.material.uniforms.uT.value = t; j.scale.z = 0.7 + 0.6 * (state.thrust ?? 0.6); }
      if (u.flame) { u.flame.visible = (state.thrust ?? 0) > 0.02; u.flame.material.uniforms.uT.value = t; u.flame.scale.set(1, 1, 0.7 + (state.thrust ?? 0) * 0.5); }
      if (u.glow) { const p = 0.85 + 0.15 * Math.sin(t * 2.1) * Math.sin(t * 0.7); u.glow.core.scale.setScalar(p); if (state.color != null) { u.glow.shell.material.uniforms.uC.value.set(state.color); u.glow.light.color.set(state.color); } }
      if (field) { field.visible = state.field != null && !thermal; if (field.visible) { const f = field.userData.field; flow += (state.field - flow) * Math.min(1, dt * 3); f.uV.value = flow; f.uT.value = t; if (state.dir) f.uDir.value.lerp(state.dir, Math.min(1, dt * 5)).normalize(); } }
    },
    /** Infrared looks from the workbook: 'cold' objects read dark, engines and heated hubs read bright. mode: null | 'ir'. */
    setThermal(mode) {
      thermal = !!mode;
      body.traverse((o) => {
        if (!o.isMesh || o.userData.halo || o.userData.fx) return;
        if (mode && !originals.has(o)) originals.set(o, o.material);
        if (!mode) { if (originals.has(o)) o.material = originals.get(o); return; }
        const src = originals.get(o), hot = src.isMeshBasicMaterial || src.isShaderMaterial || (src.emissive && src.emissiveIntensity > 1 && src.emissive.getHex() !== 0);
        const level = spec.sensorLook === 'cold' ? 0.02 : hot ? 3.5 : spec.sensorLook === 'hot-dot' || spec.sensorLook === 'pulse' ? 1.8 : 1.3;      // warm bodies read brighter than sea or sky
        o.material = new MeshBasicMaterial({ color: new Color(level, level, level), side: src.side });
      });
      object.traverse((o) => { if (o.userData.halo) o.visible = !mode || spec.sensorLook !== 'cold'; });
    },
    dispose() { for (const m of originals.values()) m.dispose(); object.traverse((o) => { if (o.isMesh || o.isSprite) { if (o.isMesh) o.geometry.dispose(); if (o.material.dispose) o.material.dispose(); } }); object.removeFromParent(); },
  };
}
export const HULL_SHAPES = Object.keys(BUILDERS);

/** Swap in a hand-made model: pass a GLTFLoader instance and a URL. Scales it to `lengthM` along its longest side. */
export async function loadHullModel(loader, url, lengthM) {
  const gltf = await loader.loadAsync(url), object = gltf.scene;
  const box = new Box3().setFromObject(object), size = box.getSize(new Vector3()), k = lengthM / Math.max(size.x, size.y, size.z);
  object.scale.setScalar(k); return { object, radius: (lengthM / 2) * 1.1, animate() {}, setThermal() {}, dispose() { object.removeFromParent(); } };
}
export { hash32, PlaneGeometry };

/** The parts other shape files build with, and the way they add their shapes. */
export const KIT = { add, addHalo, lathe, smooth, P, emissive, halo, blinker, wingGeometry, fuselage, plume, mat, glowTexture };
export const addShape = (name, fn) => { BUILDERS[name] = fn; };
