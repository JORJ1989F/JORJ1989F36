// Footage: turns the clean picture into what a real camera would have recorded. One pass, seven kinds of camera.
// Everything a camera gets wrong is in here on purpose: smeared motion, hunting focus, tape noise, film scratches, sensor lines.
import { Vector2, Vector3, Vector4 } from 'three';
import { clamp } from '../core/math.js';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';

import { PLAIN } from './cameras.js';

const SHADER = {
  uniforms: { tDiffuse: { value: null }, uRes: { value: new Vector2(1280, 720) }, uKind: { value: 0 }, uTime: { value: 0 }, uFrame: { value: 0 }, uSeed: { value: 0 }, uGrain: { value: 1 }, uSoft: { value: 1.2 }, uFocus: { value: 0 }, uLines: { value: 600 }, uAsp: { value: 0 }, uPol: { value: 1 }, uDark: { value: 0 }, uHaze: { value: 0.15 },
    uPan: { value: new Vector2() }, uObj: { value: new Vector4(0.5, 0.5, 0.05, 0) }, uObjV: { value: new Vector2() }, uLock: { value: new Vector4(0.5, 0.5, 0.05, 0) }, uGlitch: { value: 0 }, uSunP: { value: new Vector4(0.5, 0.5, 0, 0) },
    uA: { value: new Vector4(1, 1, 0.55, 0.5) }, uB: { value: new Vector4() }, uC: { value: new Vector4() }, uD: { value: new Vector4(1, 1, 1, 0.2) }, uE: { value: new Vector4(0, 0, 0, 0) }, uAE: { value: 1 }, uT: { value: new Vector4(1, 1, 1, 0) } },
  vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }',
  fragmentShader: /* glsl */`
    uniform sampler2D tDiffuse; uniform vec2 uRes, uPan, uObjV; uniform vec4 uObj, uLock, uSunP; uniform float uAE, uKind, uTime, uFrame, uSeed, uGrain, uSoft, uFocus, uLines, uAsp, uPol, uDark, uHaze, uGlitch; varying vec2 vUv;
    uniform vec4 uA, uB, uC, uD, uE, uT;      // A: color, contrast, sharpening, blocks  B: bulge, color fringes, background blur, bright streaks  C: comb lines, gray levels, no color, halo  D: noise, color noise, wide range, dark corners  E: rolling, big pixels, seam, flat Log  T: tint, lifted black
    #define uJello uE.x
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
      if (tape) { float w = (vn(vec2(line * 0.035, frame * 0.9)) - 0.5) * 0.0016 + (h2(vec2(line, frame)) - 0.5) * 0.0009; float foot = smoothstep(0.030, 0.004, g.y); w += foot * (0.03 + 0.05 * vn(vec2(line * 0.4, frame))); float band = fract(uSeed * 0.37 + uTime * 0.043), k = exp(-pow((g.y - band) * 26.0, 2.0)) * step(0.72, h1(floor(uTime * 0.7) + uSeed)); w += k * (h2(vec2(line, frame * 1.7)) - 0.35) * 0.035; off.x += w + (mod(line, 2.0) - 0.5) * uPan.x * 0.55; off.x = off.x * uE.w; }
      if (ir) off.x += (h2(vec2(line, frame)) - 0.5) * (0.0004 + uGlitch * 0.05 * step(0.6, vn(vec2(line * 0.06, frame))));
      if (uAsp > ar) { g = vec2(uv.x, (uv.y - 0.5) * uAsp / ar + 0.5); }
      if (uB.x > 0.0 && uKind < 1.5) { float bk = uB.x * 0.42; vec2 c = (uv - 0.5) * vec2(ar, 1.0) * 2.0; float r2 = dot(c, c), m2 = ar * ar + 1.0; uv = 0.5 + (uv - 0.5) * (1.0 + bk * r2) / (1.0 + bk * m2); }
      if (uKind < 0.5) off += vec2(uPan.x, uPan.y * 0.4) * (g.y - 0.5) * uJello;             // rolling shutter leans the picture while the phone swings
      uv += off; if (uE.y > 0.0) { vec2 q = vec2(uLines * ar, uLines); uv = mix(uv, (floor(uv * q) + 0.5) / q, uE.y); }      // few enough pixels to count
      // smear: the whole picture along the swing of the camera, the object along its own flight
      vec2 rel = (uv - uObj.xy) * vec2(ar, 1.0), ov = uObjV * vec2(ar, 1.0); float vv = dot(ov, ov), tt = vv > 1e-9 ? clamp(dot(rel, ov) / vv, -0.5, 0.5) : 0.0, dist = length(rel - ov * tt), om = smoothstep(uObj.z * 1.7 + 0.004, uObj.z * 1.05, dist);
      vec2 vel = mix(uPan, uObjV, om); mv = vel; if (uC.x > 0.0) uv += vel * (mod(line, 2.0) - 0.5) * uC.x * 0.9; float rad = (uSoft * (0.75 + 0.25 / max(pxs, 0.35)) + uFocus * 22.0 + uB.z * (1.0 - om) * 15.0 * uRes.y / 720.0 * smoothstep(0.0, 0.10, dist - uObj.z)) / uRes.y; float jit = h2(gl_FragCoord.xy + frame * 1.37);
      vec3 col = vec3(0.0), co = vec3(0.0); for (int i = 0; i < 18; i++) { float f = (float(i) + jit) / 18.0, a = float(i) * 2.39996 + jit * 6.2832; vec2 d = vec2(cos(a) / ar, sin(a)) * sqrt(f) * rad; col += T(uv + uPan * (f - 0.5) + d); if (om > 0.0) co += T(uv + uObjV * (f - 0.5) + d); }
      if (om > 0.0) { float k = om * smoothstep(0.006, 0.035, abs(luma(co) - luma(col)) / 18.0 / max(luma(col) / 18.0, 0.05)); col = mix(col, co, k); vel = mix(uPan, uObjV, k); mv = vel; }      // only where the object really passed; the sky beside it keeps its own smear
      col /= 18.0; if (uB.y > 0.0) { vec2 c = (uv - 0.5) * dot(uv - 0.5, uv - 0.5) * 0.016 * uB.y; col.r = mix(col.r, M(uv + c).r, 0.8); col.b = mix(col.b, M(uv - c).b, 0.8); }
      if (uB.w > 0.0) { float k = 0.0; for (int i = 1; i <= 12; i++) k += min(max(luma(T(vec2(uv.x, float(i) / 13.0))) - 1.1, 0.0), 1.5); col += vec3(0.80, 0.78, 1.0) * k * 0.16 * uB.w; }      // a bright light smears down the whole chip
      if (uKind < 3.5 && uSunP.z > 0.0) {      // the Sun in or near the picture: a veil over everything, a glow round it and ghosts on the far side of the middle
        vec2 sp = uSunP.xy; float vis = uSunP.w > 0.5 ? 0.4 : smoothstep(1.0, 2.2, (luma(T(sp)) + luma(T(sp + vec2(0.004, 0.0))) + luma(T(sp - vec2(0.004, 0.0))) + luma(T(sp + vec2(0.0, 0.006))) + luma(T(sp - vec2(0.0, 0.006)))) * 0.2);
        if (vis > 0.0) { vec2 sd = (uv - sp) * vec2(ar, 1.0); vec3 fl = vec3(1.0, 0.94, 0.84) * (0.13 / (1.0 + dot(sd, sd) * 36.0) + 0.022); vec2 ax = vec2(0.5) - sp;
          if (uSunP.w < 0.5) for (int i = 0; i < 3; i++) { float fi = float(i), R = 0.03 + 0.028 * fi, gd = length((uv - (sp + ax * (1.55 + fi * 0.5))) * vec2(ar, 1.0)); fl += (i == 1 ? vec3(0.35, 0.9, 0.55) : i == 0 ? vec3(0.9, 0.6, 0.35) : vec3(0.5, 0.6, 1.0)) * smoothstep(R, R * 0.7, gd) * 0.03; }
          col += fl * vis * uSunP.z; } }
      if (uC.w > 0.0) { float k = 0.0; for (int i = 0; i < 10; i++) { float a = float(i) * 2.39996; k += min(max(luma(T(uv + vec2(cos(a) / ar, sin(a)) * (0.006 + 0.0032 * float(i)))) - 0.85, 0.0), 1.5); } col += vec3(1.0, 0.36, 0.16) * k * 0.05 * uC.w; }
      // air between the camera and the object lifts its darks toward the sky behind it
      if (om > 0.0 && uObj.z < 0.3) { vec3 ring = vec3(0.0); float q = uObj.z * 2.1 + 0.01; for (int i = 0; i < 6; i++) { float a = float(i) * 1.0472; ring += T(uObj.xy + vec2(cos(a) / ar, sin(a)) * q); } ring /= 6.0; vec3 lit = max(col, 0.0); float dl0 = abs(luma(col) - luma(ring)) / max(luma(ring), 0.05), ob = smoothstep(0.018, 0.07, dl0); col = mix(col, ring, uHaze * om * ob * (1.0 - smoothstep(0.55, 1.2, luma(lit) - luma(ring)))); float dl = luma(col) - luma(ring); col = max(ring + (col - ring) * (1.0 + 1.7 * exp(-abs(dl) * 6.0) * om * ob), 0.0); }      // the eye and the lab both pull a faint thing out of the sky
      float em0 = 0.0; if (uKind < 1.5) { for (int i = 0; i < 8; i++) { float a = float(i) * 2.39996; em0 += min(luma(T(0.5 + vec2(cos(a) / ar, sin(a)) * (0.10 + 0.045 * float(i)))), 1.0); } em0 /= 8.0; col *= clamp(0.54 / max(em0, 0.02), 0.66, uDark > 0.6 ? 1.8 : 1.14); }
      { float gx = max(col.g - max(col.r, col.b), 0.0); col.g -= gx * 0.30; col.r += gx * 0.34; }      // grass on video is never emerald
      if (uKind < 1.5 && uDark > 0.5) { float q = luma(col); col = mix(vec3(q), col, 0.42 + 0.58 * smoothstep(0.35, 0.85, q)); }      // little color survives the dark
      if (uKind < 1.5) { float q = luma(col); col *= 1.0 + 0.45 * pow(1.0 - clamp(q * 1.6, 0.0, 1.0), 2.0) * (1.0 - 0.8 * uDark); }
      if (uKind > 3.5) col = min(col, vec3(1.0)); else col *= uAE; if (uKind > 3.5) {} else if (uKind < 1.5) col = col / (1.0 + max(col - 0.80, 0.0) * 0.55); float l = luma(col), n = grain(px, 1.0), n2 = grain(px.yx + 311.0, 1.35);
      float edge = 1.0;
      if (uKind < 0.5) {                                                       // digital: sharpened, cleaned by a noise filter, squeezed into blocks, and colored to taste
        vec2 e = vec2(1.35 * uRes.y / 720.0 * mix(1.0, 1.6, uE.y)) / uRes; vec3 b = (T(uv + vec2(e.x, 0.0) * 1.6) + T(uv - vec2(e.x, 0.0) * 1.6) + T(uv + vec2(0.0, e.y) * 1.6) + T(uv - vec2(0.0, e.y) * 1.6)) * 0.25; col += clamp(col - b, -0.09 - 0.06 * uA.z, 0.09 + 0.06 * uA.z) * uA.z * (1.0 - min(uFocus * 3.0 + length(vel) * 60.0, 1.0)); l = luma(col);
        if (uA.w > 0.0) { float still = 1.0 - min(length(uPan) * 30.0, 1.0); vec2 cell = vec2(clamp(16.0 * uRes.y / uLines, 4.0, 40.0)); vec2 bc = (floor(uv * uRes / cell) + 0.5) * cell / uRes; vec3 blk = (M(bc) + M(bc + 3.0 / uRes) + M(bc - 3.0 / uRes)) / 3.0; float df = abs(luma(blk) - l), bs = min(uA.w, 1.6);
          col = mix(col, mix(blk + (h2(floor(uv * uRes / cell) + floor(frame / 8.0)) - 0.5) * 0.020 * bs, col, clamp(smoothstep(0.004 * bs, 0.034 * bs, df) + 0.42 - (1.0 - still) * 0.35, 0.0, 1.0)), min(bs, 1.0)); l = luma(col); }
        if (uD.z > 0.0) { float sh = pow(1.0 - clamp(l, 0.0, 1.0), 3.0); col *= 1.0 + 0.55 * uD.z * sh; vec3 hi = col / (1.0 + max(col - 0.62, 0.0) * 0.9); col = mix(col, hi, min(uD.z, 1.0)); l = luma(col); }      // lifts the shadows and holds the sky
        float dk = pow(1.0 - clamp(l, 0.0, 1.0), 2.0), a = (0.026 + 0.042 * dk + 0.10 * uDark) * uGrain * uD.x; col += n * a; col += (vec3(vn(px / 5.0 + frame * 3.1), vn(px / 5.0 + 71.0 + frame * 2.3), vn(px / 5.0 + 143.0 + frame * 4.7)) - 0.5) * (0.014 + 0.07 * uDark) * uGrain * uD.y;
        float gy = luma(col); vec3 gd = (mix(vec3(gy), col, uA.x) - 0.5) * uA.y * 1.05 + 0.5; gd = gd * uT.rgb + uT.a * (1.0 - gd); 
        if (uE.w > 0.0) { vec3 flat1 = mix(vec3(gy), col, 0.50) * 0.52 + 0.225; float w = smoothstep(-0.02, 0.02, uE.w * 1.1 - 0.05 - g.x); gd = mix(gd * vec3(1.03, 1.0, 0.95) - (0.5 - gd) * 0.06 + vec3(-0.012, 0.0, 0.018) * (1.0 - gy), flat1, w); if (uE.w < 0.999) gd += vec3(0.35) * smoothstep(0.0025, 0.0, abs(uE.w * 1.1 - 0.05 - g.x)); }      // flat Log first; then the grade wipes across
        col = gd; if (uC.z > 0.0) col = vec3(luma(col)); if (uC.y > 1.5) { float dth = (h2(floor(px) + floor(frame)) - 0.5) * 0.7; col = floor(clamp(col, 0.0, 1.0) * (uC.y - 1.0) + 0.5 + dth) / (uC.y - 1.0); }
        if (uC.x > 0.0) col += (mod(line + frame, 2.0) - 0.5) * 0.012 * uC.x; if (uE.z > 0.0) { float sx = abs(g.x - 0.5 - 0.004 * sin(g.y * 9.0)); col *= 1.0 - 0.10 * smoothstep(0.05, 0.0, sx); col = mix(col, col * vec3(1.05, 1.0, 0.94), step(0.5, g.x) * 0.8); }      // where two lenses meet
        col *= 1.0 - uD.w * smoothstep(0.40, 1.05, length((g - 0.5) * vec2(min(asp, 1.9), 1.0)));
      } else if (tape) {                                                       // home video tape: color smears sideways and lags behind the outline
        vec3 c = vec3(0.0); for (int i = 0; i < 6; i++) c += M(uv + vec2((float(i) - 1.0) * 0.0038 * uE.x, 0.0008)); c /= 6.0; float cy = luma(c), y = l, yr = luma(M(uv - vec2(0.0034, 0.0))); y += (y - yr) * 0.55; vec3 chroma = (c - cy) * 1.28 * uA.x; c = vec3(cy); col = vec3(y) + chroma * vec3(1.06, 1.0, 1.05);
        float s = h2(vec2(floor(px.x * 0.45), line) + floor(vec2(h1(frame) * 700.0, h1(frame + 4.0) * 300.0))) - 0.5; col += (s * (0.10 + 0.13 * uDark) + n * 0.06) * uGrain; col += (vec3(vn(px * vec2(0.09, 0.4) + frame * 5.0), vn(px * vec2(0.09, 0.4) + 50.0 + frame * 3.0), vn(px * vec2(0.09, 0.4) + 90.0 - frame * 4.0)) - 0.5) * (0.05 + 0.09 * uDark) * uGrain;
        col += (mod(line + frame, 2.0) - 0.5) * 0.022; float dl = h2(vec2(line, floor(frame))); if (dl > 1.0 - 0.0028 * uE.w) { float x0 = h1(line + frame * 3.0), w = 0.02 + 0.16 * h1(line * 7.0 + frame); col += smoothstep(0.0, 0.006, g.x - x0) * smoothstep(w, 0.0, g.x - x0) * 0.75; }
        col += smoothstep(0.026, 0.0, g.y) * (h2(vec2(floor(px.x * 0.3), line + frame)) - 0.35) * 0.8; col = (col - 0.5) * uA.y + 0.5; col *= uT.rgb; col = col * 0.90 + 0.045; col = min(col, vec3(0.97, 0.96, 0.94)); col *= 1.0 - 0.22 * smoothstep(0.4, 0.9, length((g - 0.5) * vec2(asp, 1.0)));
      } else if (film) {                                                       // 8 mm and 16 mm: grain, gate, dust, scratches, a lamp that is never steady
        bool bw = uKind > 2.5; float em = 0.0; for (int i = 0; i < 8; i++) { float a = float(i) * 2.39996; em += min(luma(T(0.5 + vec2(cos(a) / ar, sin(a)) * (0.10 + 0.045 * float(i)))), 1.0); } em = em / 8.0; col *= clamp((bw ? 0.50 : 0.56) / max(em, 0.02), bw ? 0.42 : 0.62, bw ? 3.2 : 2.2); col = col / (1.0 + max(col - 0.62, 0.0) * 0.95); l = luma(col); vec3 c = bw ? vec3(l) : mix(vec3(l), col, 0.66); c = c * c * (3.0 - 2.0 * min(c, 1.0)) * 0.55 + c * 0.45; if (bw) c = (c - 0.5) * 1.22 + 0.48; else { c = c * vec3(1.10, 0.99, 0.80) + vec3(0.030, 0.012, 0.040) * (1.0 - l); }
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
      if (uAsp > ar) edge *= smoothstep(-0.0005, 0.0008, g.y) * smoothstep(-0.0005, 0.0008, 1.0 - g.y); else if (uAsp > 0.0) edge *= smoothstep(-0.0005, 0.0008, g.x) * smoothstep(-0.0005, 0.0008, 1.0 - g.x);
      gl_FragColor = vec4(clamp(col, 0.0, 1.0) * edge, 1.0);
    }`,
};

export class Footage {
  constructor() { this.pass = new ShaderPass(SHADER); this.pass.enabled = false; this.name = null; this.cam = null; this.t0 = 0; void Vector3; }
  /** cam: an entry of cameras.js, the name of a plain kind (phone, tape, film ...), or null for the clean picture */
  use(cam, { seed = 0, pol = 1, dark = 0, haze = 0.15 } = {}) {
    const c = typeof cam === 'string' ? PLAIN[cam] : cam; this.cam = c || null; this.name = c ? c.id : null; this.pass.enabled = !!c; if (!c) return; const u = this.pass.uniforms, tape = c.kind === 1;
    u.uKind.value = c.kind; u.uAsp.value = c.asp; u.uLines.value = c.lines; u.uGrain.value = c.grain; u.uSoft.value = c.soft; u.uSeed.value = (seed % 97) + 1; u.uPol.value = pol; u.uDark.value = clamp(dark * c.night, 0, 1.4); u.uHaze.value = haze; u.uAE.value = 1; u.uFocus.value = 0; u.uGlitch.value = 0; u.uPan.value.set(0, 0); u.uObjV.value.set(0, 0); u.uLock.value.set(0.5, 0.5, 0.05, 0);
    u.uA.value.set(c.sat, c.con, c.sharp, c.block); u.uB.value.set(c.barrel, c.ca, c.dof, c.streak); u.uC.value.set(c.inter, c.levels, c.mono, c.halo); u.uD.value.set(c.noise, c.chroma, c.hdr, c.vig); u.uE.value.set(tape ? c.bleed : c.jello, c.pix, c.seam, tape ? c.track : c.log); u.uT.value.set(c.tint[0], c.tint[1], c.tint[2], c.lift); this.t0 = -1;
  }
  /** how far past its real glass the zoom has gone: 1 = not at all, less = stretched pixels */
  digital(k) { const c = this.cam, u = this.pass.uniforms; if (!c || c.kind !== 0) return; const q = clamp(k, 0.12, 1); u.uLines.value = Math.round(c.lines * q / 4) * 4; u.uSoft.value = c.soft * (1 + (1 - q) * 0.9) * clamp(1080 / Math.max(c.lines * q, 1080), 0.75, 1); u.uA.value.z = c.sharp * (1 + (1 - q) * 0.8); u.uD.value.x = c.noise * (1 + (1 - q) * 0.7); }
  tick(frame) { const u = this.pass.uniforms, c = this.cam; u.uFrame.value = frame % 100000; u.uTime.value = c ? (frame % 100000) / c.fps : 0; if (c && c.log) { if (this.t0 < 0) this.t0 = frame; u.uE.value.w = clamp(1 - ((frame - this.t0) / c.fps - 2.6) / 1.1, 0, 1); } }
}
