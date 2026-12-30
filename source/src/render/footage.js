// Footage: turns the clean picture into what a real camera would have recorded. One pass, seven kinds of camera.
// Everything a camera gets wrong is in here on purpose: smeared motion, hunting focus, tape noise, film scratches, sensor lines.
import { Vector2, Vector3, Vector4 } from 'three';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';

/** kind: number in the shader; fps: pictures a second; asp: shape of the recorded frame (0 = fills the window); lines: how fine the recording is */
export const CAMERAS = {
  phone: { kind: 0, fps: 30, asp: 0, lines: 620, grain: 1, soft: 1.15 },
  tape: { kind: 1, fps: 30, asp: 4 / 3, lines: 400, grain: 1, soft: 1.5 },
  film: { kind: 2, fps: 24, asp: 4 / 3, lines: 520, grain: 1, soft: 1.35 },
  'film-bw': { kind: 3, fps: 24, asp: 4 / 3, lines: 440, grain: 0.8, soft: 1.35 },
  ir: { kind: 4, fps: 30, asp: 4 / 3, lines: 480, grain: 1, soft: 1.45 },
  nvg: { kind: 5, fps: 30, asp: 4 / 3, lines: 520, grain: 1, soft: 1.5 },
  swir: { kind: 6, fps: 30, asp: 4 / 3, lines: 500, grain: 0.9, soft: 1.35 },
};

const SHADER = {
  uniforms: { tDiffuse: { value: null }, uRes: { value: new Vector2(1280, 720) }, uKind: { value: 0 }, uTime: { value: 0 }, uFrame: { value: 0 }, uSeed: { value: 0 }, uGrain: { value: 1 }, uSoft: { value: 1.2 }, uFocus: { value: 0 }, uLines: { value: 600 }, uAsp: { value: 0 }, uPol: { value: 1 }, uDark: { value: 0 }, uHaze: { value: 0.15 },
    uPan: { value: new Vector2() }, uObj: { value: new Vector4(0.5, 0.5, 0.05, 0) }, uObjV: { value: new Vector2() }, uLock: { value: new Vector4(0.5, 0.5, 0.05, 0) }, uGlitch: { value: 0 } },
  vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }',
  fragmentShader: /* glsl */`
    uniform sampler2D tDiffuse; uniform vec2 uRes, uPan, uObjV; uniform vec4 uObj, uLock; uniform float uKind, uTime, uFrame, uSeed, uGrain, uSoft, uFocus, uLines, uAsp, uPol, uDark, uHaze, uGlitch; varying vec2 vUv;
    float h1(float p) { p = fract(p * 0.1031); p *= p + 33.33; p *= p + p; return fract(p); }
    float h2(vec2 p) { vec3 q = fract(vec3(p.xyx) * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
    float vn(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(h2(i), h2(i + vec2(1.0, 0.0)), f.x), mix(h2(i + vec2(0.0, 1.0)), h2(i + vec2(1.0, 1.0)), f.x), f.y); }
    float luma(vec3 c) { return dot(c, vec3(0.299, 0.587, 0.114)); }
    vec2 mv = vec2(0.0);
    vec3 T(vec2 p) { return texture2D(tDiffuse, clamp(p, 0.0005, 0.9995)).rgb; }
    vec3 M(vec2 p) { return (T(p - mv * 0.36) + T(p - mv * 0.12) + T(p + mv * 0.12) + T(p + mv * 0.36)) * 0.25; }      // the same smear for the soft layers
    // organic grain: clumps of several sizes, new for every picture
    float grain(vec2 px, float size) { float s = mod(uFrame, 977.0); vec2 o = vec2(h1(s + 1.7), h1(s + 9.1)) * 512.0; float a = h2(floor(px / size) + floor(o)), b = vn(px / (size * 1.9) + o.yx), c = vn(px / (size * 4.3) + o * 1.3); return (a - 0.5) * 0.62 + (b - 0.5) * 0.9 + (c - 0.5) * 0.45; }
    void main() {
      float ar = uRes.x / uRes.y, asp = uAsp > 0.0 ? uAsp : ar, frame = uFrame; vec2 uv = vUv;
      vec2 g = vec2((uv.x - 0.5) * ar / asp + 0.5, uv.y);                       // 0..1 across the recorded frame
      float line = floor(g.y * uLines), pxs = uLines / uRes.y; vec2 px = vec2(uv.x * ar, uv.y) * uLines;      // recorded pixels
      bool film = uKind > 1.5 && uKind < 3.5, tape = uKind > 0.5 && uKind < 1.5, ir = uKind > 3.5 && uKind < 4.5 || uKind > 5.5, nv = uKind > 4.5 && uKind < 5.5;
      vec2 off = vec2(0.0);
      if (film) { off = (vec2(vn(vec2(frame * 0.31, 3.0)), vn(vec2(frame * 0.37, 9.0))) - 0.5) * vec2(0.0036, 0.0052) + (vec2(h1(frame + 3.0), h1(frame + 5.0)) - 0.5) * 0.0011; }
      if (tape) { float w = (vn(vec2(line * 0.035, frame * 0.9)) - 0.5) * 0.0016 + (h2(vec2(line, frame)) - 0.5) * 0.0009; float foot = smoothstep(0.030, 0.004, g.y); w += foot * (0.03 + 0.05 * vn(vec2(line * 0.4, frame))); float band = fract(uSeed * 0.37 + uTime * 0.043), k = exp(-pow((g.y - band) * 26.0, 2.0)) * step(0.72, h1(floor(uTime * 0.7) + uSeed)); w += k * (h2(vec2(line, frame * 1.7)) - 0.35) * 0.035; off.x += w + (mod(line, 2.0) - 0.5) * uPan.x * 0.55; }
      if (ir) off.x += (h2(vec2(line, frame)) - 0.5) * (0.0004 + uGlitch * 0.05 * step(0.6, vn(vec2(line * 0.06, frame))));
      if (uKind < 0.5) off += vec2(uPan.x, uPan.y * 0.4) * (g.y - 0.5) * 0.55;             // rolling shutter leans the picture while the phone swings
      uv += off;
      // smear: the whole picture along the swing of the camera, the object along its own flight
      vec2 rel = (uv - uObj.xy) * vec2(ar, 1.0), ov = uObjV * vec2(ar, 1.0); float vv = dot(ov, ov), tt = vv > 1e-9 ? clamp(dot(rel, ov) / vv, -0.5, 0.5) : 0.0, dist = length(rel - ov * tt), om = smoothstep(uObj.z * 1.7 + 0.004, uObj.z * 1.05, dist);
      vec2 vel = mix(uPan, uObjV, om); mv = vel; float rad = (uSoft * (0.75 + 0.25 / max(pxs, 0.35)) + uFocus * 22.0) / uRes.y; float jit = h2(gl_FragCoord.xy + frame * 1.37);
      vec3 col = vec3(0.0); vec3 lo = vec3(0.0); for (int i = 0; i < 14; i++) { float f = (float(i) + jit) / 14.0, a = float(i) * 2.39996 + jit * 6.2832; vec2 d = vec2(cos(a) / ar, sin(a)) * sqrt(f) * rad; col += T(uv + vel * (f - 0.5) + d); } col /= 14.0;
      // air between the camera and the object lifts its darks toward the sky behind it
      if (om > 0.0 && uObj.z < 0.3) { vec3 ring = vec3(0.0); float q = uObj.z * 2.1 + 0.01; for (int i = 0; i < 6; i++) { float a = float(i) * 1.0472; ring += T(uObj.xy + vec2(cos(a) / ar, sin(a)) * q); } ring /= 6.0; vec3 lit = max(col, 0.0); col = mix(col, ring, uHaze * om * (1.0 - smoothstep(0.55, 1.2, luma(lit) - luma(ring)))); float dl = luma(col) - luma(ring); col = max(ring + (col - ring) * (1.0 + 1.3 * exp(-abs(dl) * 7.0) * om), 0.0); }      // the eye and the lab both pull a faint thing out of the sky
      float em0 = 0.0; if (uKind < 1.5) { for (int i = 0; i < 8; i++) { float a = float(i) * 2.39996; em0 += min(luma(T(0.5 + vec2(cos(a) / ar, sin(a)) * (0.10 + 0.045 * float(i)))), 1.0); } em0 /= 8.0; col *= clamp(0.60 / max(em0, 0.02), 0.75, uDark > 0.6 ? 1.25 : 1.75); }
      float l = luma(col), n = grain(px, 1.0), n2 = grain(px.yx + 311.0, 1.35);
      float edge = 1.0;
      if (uKind < 0.5) {                                                       // phone: over-sharpened, smeared by its own noise filter, squeezed into blocks
        vec2 e = 1.35 / uRes; vec3 b = (T(uv + vec2(e.x, 0.0) * 1.6) + T(uv - vec2(e.x, 0.0) * 1.6) + T(uv + vec2(0.0, e.y) * 1.6) + T(uv - vec2(0.0, e.y) * 1.6)) * 0.25; col += clamp(col - b, -0.09, 0.09) * 0.55 * (1.0 - min(uFocus * 3.0 + length(vel) * 60.0, 1.0));
        float still = 1.0 - min(length(uPan) * 30.0, 1.0), bs = mix(0.0, 1.0, 1.0); vec2 cell = vec2(16.0) * uRes.y / 720.0; vec2 bc = (floor(uv * uRes / cell) + 0.5) * cell / uRes; vec3 blk = (M(bc) + M(bc + 3.0 / uRes) + M(bc - 3.0 / uRes)) / 3.0; float df = abs(luma(blk) - l);
        col = mix(blk + (h2(floor(uv * uRes / cell) + floor(frame / 8.0)) - 0.5) * 0.010, col, clamp(smoothstep(0.004, 0.030, df) + 0.42 - (1.0 - still) * 0.35, 0.0, 1.0)); l = luma(col);
        float a = (0.050 + 0.055 * pow(1.0 - clamp(l, 0.0, 1.0), 2.0) + 0.10 * uDark) * uGrain; col += n * a; col += (vec3(vn(px / 5.0 + frame * 3.1), vn(px / 5.0 + 71.0 + frame * 2.3), vn(px / 5.0 + 143.0 + frame * 4.7)) - 0.5) * (0.018 + 0.075 * uDark) * uGrain;
        col = (col - 0.5) * 1.06 + 0.5; col *= 1.0 - 0.20 * smoothstep(0.45, 1.05, length((vUv - 0.5) * vec2(ar, 1.0)));
      } else if (tape) {                                                       // home video tape: color smears sideways and lags behind the outline
        vec3 c = vec3(0.0); for (int i = 0; i < 6; i++) c += M(uv + vec2((float(i) - 1.0) * 0.0038, 0.0008)); c /= 6.0; float cy = luma(c), y = l, yr = luma(M(uv - vec2(0.0034, 0.0))); y += (y - yr) * 0.55; vec3 chroma = (c - cy) * 1.28; col = vec3(y) + chroma * vec3(1.06, 1.0, 1.05);
        float s = h2(vec2(floor(px.x * 0.45), line) + floor(vec2(h1(frame) * 700.0, h1(frame + 4.0) * 300.0))) - 0.5; col += (s * (0.10 + 0.13 * uDark) + n * 0.06) * uGrain; col += (vec3(vn(px * vec2(0.09, 0.4) + frame * 5.0), vn(px * vec2(0.09, 0.4) + 50.0 + frame * 3.0), vn(px * vec2(0.09, 0.4) + 90.0 - frame * 4.0)) - 0.5) * (0.05 + 0.09 * uDark) * uGrain;
        col += (mod(line + frame, 2.0) - 0.5) * 0.022; float dl = h2(vec2(line, floor(frame))); if (dl > 0.9972) { float x0 = h1(line + frame * 3.0), w = 0.02 + 0.16 * h1(line * 7.0 + frame); col += smoothstep(0.0, 0.006, g.x - x0) * smoothstep(w, 0.0, g.x - x0) * 0.75; }
        col += smoothstep(0.026, 0.0, g.y) * (h2(vec2(floor(px.x * 0.3), line + frame)) - 0.35) * 0.8; col = col * 0.90 + 0.045; col = min(col, vec3(0.97, 0.96, 0.94)); col *= 1.0 - 0.22 * smoothstep(0.4, 0.9, length((g - 0.5) * vec2(asp, 1.0)));
      } else if (film) {                                                       // 8 mm and 16 mm: grain, gate, dust, scratches, a lamp that is never steady
        bool bw = uKind > 2.5; float em = 0.0; for (int i = 0; i < 8; i++) { float a = float(i) * 2.39996; em += min(luma(T(0.5 + vec2(cos(a) / ar, sin(a)) * (0.10 + 0.045 * float(i)))), 1.0); } em = em / 8.0; col *= clamp((bw ? 0.50 : 0.56) / max(em, 0.02), bw ? 0.42 : 0.62, bw ? 3.2 : 2.2); l = luma(col); vec3 c = bw ? vec3(l) : mix(vec3(l), col, 0.66); c = c * c * (3.0 - 2.0 * min(c, 1.0)) * 0.55 + c * 0.45; if (bw) c = (c - 0.5) * 1.22 + 0.48; else { c = c * vec3(1.10, 0.99, 0.80) + vec3(0.030, 0.012, 0.040) * (1.0 - l); }
        float fl = 0.93 + 0.10 * h1(frame * 1.3 + 2.0) + 0.05 * sin(uTime * 2.1); c *= fl; float mid = 0.35 + 2.4 * clamp(l, 0.0, 1.0) * (1.0 - clamp(l, 0.0, 1.0)); float gr = (n * 0.75 + n2 * 0.55) * (0.155 + 0.05 * uDark) * mid * uGrain; c += bw ? vec3(gr) : vec3(gr) + vec3(n2, n, -n2) * 0.018;
        for (int i = 0; i < 2; i++) { float id = floor(uTime * (0.6 + float(i) * 0.5)) + float(i) * 37.0 + uSeed, on = step(0.55, h1(id)); float x = h1(id * 3.1) + 0.004 * sin(uTime * 3.0 + g.y * 2.0 + id); c += on * smoothstep(0.0014, 0.0004, abs(g.x - x)) * (h1(id * 5.0) > 0.45 ? 0.20 : -0.22) * (0.4 + 0.6 * vn(vec2(g.y * 9.0, frame))); }
        for (int i = 0; i < 5; i++) { float id = frame * 5.0 + float(i) * 13.0 + uSeed; if (h1(id) < 0.62) continue; vec2 q = (g - vec2(h1(id + 1.0), h1(id + 2.0))) * vec2(asp, 1.0); float a = h1(id + 3.0) * 6.28; q = mat2(cos(a), -sin(a), sin(a), cos(a)) * q; q.x *= 0.25 + h1(id + 5.0) * 0.75; float r = 0.0018 + 0.0065 * pow(h1(id + 4.0), 4.0); c += smoothstep(r, r * 0.35, length(q) + (vn(q * 900.0) - 0.5) * r * 0.8) * (h1(id + 6.0) > 0.5 ? 0.45 : -0.5); }
        { float id = floor(uTime * 0.35) + uSeed * 1.7; if (h1(id) > 0.6) { vec2 q = (g - vec2(0.2 + 0.6 * h1(id + 1.0), 0.93)) * vec2(asp, 1.0); float bend = q.x + 0.05 * sin(q.y * 21.0 + id) + (h1(frame) - 0.5) * 0.002; c -= smoothstep(0.0022, 0.0008, abs(bend)) * smoothstep(-0.13, -0.08, q.y) * 0.5; } }      // a hair in the gate
        vec2 b = abs(g - 0.5) * vec2(asp, 1.0) - (vec2(asp, 1.0) * 0.5 - 0.055); float gate = length(max(b, 0.0)) + min(max(b.x, b.y), 0.0) - 0.030 + (vn(vec2(g.x * 70.0, g.y * 70.0) + uSeed) - 0.5) * 0.0035; edge = smoothstep(0.006, -0.004, gate); c *= 1.0 - 0.50 * smoothstep(0.32, 0.86, length((g - 0.5) * vec2(asp, 1.0))); col = max(c, 0.0) + (bw ? 0.02 : 0.018);
      } else {
        // what the sensor sees: brightness only, stretched to whatever contrast there is
        float m = 0.0, v = 0.0; for (int i = 0; i < 10; i++) { float a = float(i) * 2.0944 + 0.4; vec2 o = vec2(cos(a) / ar, sin(a)) * (0.15 + 0.034 * float(i)); float s = min(luma(T(0.5 + o)), 1.0); m += s; v += s * s; } m /= 10.0; v = sqrt(max(v / 10.0 - m * m, 0.0));
        float wide = 0.0; for (int i = 0; i < 6; i++) { float a = float(i) * 1.0472 + 0.5; wide += luma(M(uv + vec2(cos(a) / ar, sin(a)) * 0.020)); } wide /= 6.0;
        if (nv) {
          float gl = max(l - m, 0.0), y = clamp(0.18 + (l - m) * clamp(0.16 / max(v, 0.01), 1.0, 7.0), 0.0, 1.4), bl = 0.0; for (int i = 0; i < 8; i++) { float a = float(i) * 0.7854, r = 0.012 + 0.010 * mod(float(i), 3.0); bl += max(luma(T(uv + vec2(cos(a) / ar, sin(a)) * r)) - 0.55, 0.0); } y += bl * 0.22;
          float sp = pow(h2(floor(px) + floor(vec2(h1(frame) * 900.0, h1(frame + 2.0) * 500.0))), 26.0); y += n * 0.30 * uGrain + sp * 0.55 * uGrain + (vn(px * 0.5 + frame * 7.0) - 0.5) * 0.12; y *= 0.96 + 0.04 * h1(frame); float rr = length((g - 0.5) * vec2(asp, 1.0)); y *= 1.0 - smoothstep(0.30, 0.52, rr) * 0.55; edge = smoothstep(0.515, 0.485, rr); col = vec3(0.16, 1.0, 0.33) * y + vec3(0.55, 0.35, 0.45) * max(y - 0.85, 0.0); gl *= 1.0;
        } else {
          float y = 0.46 + (l - m) * clamp(0.12 / max(v, 0.012), 1.0, 5.5); y += (l - wide) * 1.45; y = clamp(y, 0.02, 1.08); if (uPol < 0.0) y = 1.0 - y; y = y * 0.80 + 0.08;
          float r = length((g - 0.5) * vec2(asp, 1.0)); y += exp(-r * r * 7.0) * 0.055 - 0.02;      // warm middle of the lens
          float colm = h1(floor(px.x) + 13.0) - 0.5, rowf = h2(vec2(line, frame)) - 0.5; y += colm * 0.030 + rowf * 0.022 + (vn(vec2(px.x * 0.05, 7.0)) - 0.5) * 0.03; y += (n * 0.17 + n2 * 0.06) * uGrain * (uKind > 5.5 ? 0.8 : 1.0); if (h2(floor(px) + uSeed) > 0.99975) y = 0.95;      // stuck pixels
          y += uGlitch * (h2(vec2(floor(line / 6.0), frame)) - 0.5) * 0.5; y = (floor(y * 96.0) + 0.5) / 96.0; col = vec3(y) * vec3(0.985, 1.0, 1.005); col *= 1.0 - 0.22 * smoothstep(0.42, 0.88, r);
          vec2 p = (vUv - 0.5) * vec2(ar, 1.0), a = abs(p); float t1 = 1.3 / uRes.y, t = 0.0; t += smoothstep(t1, t1 * 0.4, a.y) * step(0.018, a.x) * step(a.x, 0.075) + smoothstep(t1, t1 * 0.4, a.x) * step(0.018, a.y) * step(a.y, 0.075);
          vec2 k = abs((vUv - uLock.xy) * vec2(ar, 1.0)) - uLock.z; float bx = max(k.x, k.y), arm = step(-uLock.z * 0.55, min(k.x, k.y)); t += uLock.w * smoothstep(t1 * 1.4, t1 * 0.5, abs(bx)) * arm; col = mix(col, vec3(0.97), clamp(t, 0.0, 1.0) * 0.80);
        }
      }
      if (uAsp > 0.0) edge *= smoothstep(-0.0005, 0.0008, g.x) * smoothstep(-0.0005, 0.0008, 1.0 - g.x);
      gl_FragColor = vec4(clamp(col, 0.0, 1.0) * edge, 1.0);
    }`,
};

export class Footage {
  constructor() { this.pass = new ShaderPass(SHADER); this.pass.enabled = false; this.name = null; this.cam = null; void Vector3; }
  /** name: key of CAMERAS, or null for the clean picture */
  use(name, { seed = 0, pol = 1, dark = 0, haze = 0.15 } = {}) {
    this.name = name; this.cam = name ? CAMERAS[name] : null; this.pass.enabled = !!name; if (!name) return; const u = this.pass.uniforms, c = this.cam;
    u.uKind.value = c.kind; u.uAsp.value = c.asp; u.uLines.value = c.lines; u.uGrain.value = c.grain; u.uSoft.value = c.soft; u.uSeed.value = (seed % 97) + 1; u.uPol.value = pol; u.uDark.value = dark; u.uHaze.value = haze; u.uFocus.value = 0; u.uGlitch.value = 0; u.uPan.value.set(0, 0); u.uObjV.value.set(0, 0); u.uLock.value.set(0.5, 0.5, 0.05, 0);
  }
  tick(frame) { const u = this.pass.uniforms; u.uFrame.value = frame % 100000; u.uTime.value = this.cam ? (frame % 100000) / this.cam.fps : 0; }
}
