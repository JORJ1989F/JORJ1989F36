// Being model kit: sculpts a complete figure for any being from the body parameters derived in traits.js.
// Reported traits (height, head, eyes, limbs, fingers, skin, clothing, headwear, extras, glow) drive the sculpture;
// anything the account leaves out uses the family's usual look, as listed in the being's `filled` record.
import {
  BufferAttribute, BufferGeometry, CanvasTexture, CatmullRomCurve3, Color, DoubleSide, Group, Mesh, MeshBasicMaterial, MeshPhysicalMaterial, MeshStandardMaterial, PointLight, SphereGeometry, TorusGeometry, TubeGeometry, CylinderGeometry, Vector3,
} from 'three';
import { fbm3, noise3, rng, hash32, clamp, lerp, smoothstep } from '../core/math.js';
import { Rig } from './rig.js';
import { Sculpt, CARVE, PAINT, PAINT_CLOTH } from './sculpt.js';
import { bodyMaterial, eyeMaterial, hairMaterial, furMaterial, auraMaterial, reliefTexture, sharedTime } from './flesh.js';

const mixc = (a, b, t) => a.map((v, i) => v + (b[i] - v) * t), mul = (c, k) => c.map((v) => Math.min(1, v * k));
const lum = (c) => c[0] * 0.3 + c[1] * 0.59 + c[2] * 0.11;

const FACE = { 'Gray': 'gray', 'Insect-like': 'mantis', 'Reptile-like': 'reptile', 'Frog- or fish-like': 'frog', 'Hairy': 'ape', 'Animal-like': 'beast', 'Robot-like': 'robot', 'Unusual body': 'gray', 'Winged': 'gargoyle', 'Small being': 'goblin', 'Tiny being': 'goblin' };

/** body: from deriveBody(). quality: 0.6 coarse .. 1.3 fine. Returns { object, heightM, eyeHeightM, animate(dt), setLook(yaw), dispose() }; feet at y = 0, facing -Z. */
export function buildAlien(src, { quality = 1, id = '', faceSeen = false } = {}) {
  // colour words were stored as screen colours; lighting needs linear light
  const lin = (c) => (c ? c.map((v) => Math.pow(v, 2.2)) : c), body = { ...src, headwear: src.headwear === 'helmet' && faceSeen && src.eyeShape !== 'hidden' ? 'bubble' : src.headwear, skinColour: lin(src.skinColour), clothingColour: lin(src.clothingColour), hairColour: lin(src.hairColour), eyeColour: lin(src.eyeColour), boots: lin(src.boots), headwearColour: lin(src.headwearColour) };
  if (!body.clothing && ['human', 'goblin'].includes(FACE[body.family] || 'human') && !body.glow && body.skinTexture !== 'fur' && body.family !== 'Hooded or shadowy') {      // no clothing reported: a plain fitted suit (always listed as filled in)
    const pick = rng(hash32('suit', id || body.heightM)); body.clothing = 'suit'; body.clothingTight = true; body.clothingColour = pick.pick([[0.05, 0.06, 0.085], [0.13, 0.14, 0.16], [0.035, 0.05, 0.09], [0.3, 0.31, 0.33], [0.09, 0.075, 0.06], [0.04, 0.065, 0.06]]); body.clothingShiny = false;
  }
  const R = rng(hash32('being', id || JSON.stringify(body.skinColour) + body.heightM + body.family)), face = FACE[body.family] || 'human', robot = face === 'robot', mantis = face === 'mantis';
  // keep reported colours recognisable but never flat black or paper white, so form still reads
  let skin = body.skinColour.slice(); skin = mixc(skin, [lum(skin), lum(skin), lum(skin) * 0.94], ['Human-like', 'Nordic', 'Gray'].includes(body.family) ? 0.05 : 0.3); const L0 = lum(skin); if (L0 < 0.02) skin = mixc(skin, [0.03, 0.028, 0.03], 0.8); if (L0 > 0.7) skin = mul(skin, 0.82);
  const suited = body.clothing === 'suit' || body.clothing === 'clothes' || body.clothing === 'armour', robe = body.clothing === 'robe', armour = body.clothing === 'armour', hiddenFace = body.eyeShape === 'hidden' || body.headwear === 'helmet';
  const cloth = body.clothing ? (() => { const c = body.clothingColour || [0.5, 0.52, 0.56]; return lum(c) < 0.012 ? [0.016, 0.0165, 0.019] : lum(c) > 0.75 ? mul(c, 0.86) : c; })() : null, trim = cloth ? (lum(cloth) > 0.12 ? mul(cloth, 0.22) : mixc(cloth, [0.2, 0.21, 0.23], 0.4)) : null;

  // ---------------------------------------------------------------- proportions, in units of standing height
  const headH = clamp(0.133 * body.headScale * (mantis ? 0.95 : 1), 0.1, 0.27), neckL = body.family === 'Gray' ? 0.045 : mantis ? 0.075 : face === 'ape' || face === 'frog' ? 0.012 : 0.034;
  const g = body.girth * (0.86 + 0.14 * body.shoulders), noLegs = !body.legCount;
  const shY = 1 - headH * 0.97 - neckL - 0.018, legK = clamp(0.632 * Math.pow(body.legLength, 0.6), 0.5, 0.72), hipY = shY * legK, kneeY = hipY * 0.535, ankY = 0.042, hc = [0, 1 - headH * 0.5, -0.004 - (mantis ? 0.02 : 0) - (face === 'ape' ? 0.035 : 0)];
  const shW = (mantis ? 0.068 : 0.103) * body.shoulders * lerp(0.76, 1.08, clamp((g - 0.6) / 0.7, 0, 1)), hipW = 0.048 * lerp(0.82, 1.1, clamp((g - 0.6) / 0.7, 0, 1)), limb = lerp(0.6, 1.2, clamp((g - 0.6) / 0.75, 0, 1));
  const muscle = clamp((g - 0.85) * 2.2, 0, 1) * (suited ? 0.6 : 1), bodyCol = suited ? cloth : skin, bc = suited ? 1 : 0, s = new Sculpt(); s.def.col = bodyCol; s.def.cloth = bc; s.def.k = robot ? 0.004 : 0.024;
  const S = (o = {}) => ({ col: bodyCol, cloth: bc, ...o }), SK = (o = {}) => ({ col: skin, cloth: 0, ...o });

  // ---------------------------------------------------------------- torso
  const rib = shY - 0.095, tw = shW / 0.103;
  if (robot) {
    s.box([0, shY - 0.075, 0], [shW * 0.86, 0.066, 0.043 * g], 0.018, S({ rot: [0.06, 0, 0] })); s.box([0, shY - 0.185, 0.002], [shW * 0.5, 0.05, 0.032 * g], 0.012, S({ col: mul(bodyCol, 0.5) })); s.box([0, hipY + 0.015, 0], [hipW * 1.2, 0.03, 0.036 * g], 0.014, S());
    s.box([0, shY - 0.07, -0.056 * g], [shW * 0.42, 0.034, 0.006], 0.006, S({ col: mul(bodyCol, 0.55) })); for (let i = 0; i < 4; i++) s.box([0, shY - 0.15 - i * 0.022, -0.034 * g], [shW * 0.44, 0.0045, 0.008], 0.003, S({ col: mul(bodyCol, 0.3) }));
  } else if (mantis) {
    s.chain([[0, shY + 0.01, 0, 0.026], [0, shY - 0.05, -0.006, 0.04], [0, shY - 0.13, 0.004, 0.034], [0, hipY + 0.05, 0.012, 0.03], [0, hipY, 0.02, 0.04]], S({ k: 0.012 })); s.ell([0, hipY - 0.02, 0.085], [0.045, 0.05, 0.1], S({ rot: [-0.5, 0, 0], k: 0.03 })); s.ell([0, hipY - 0.075, 0.16], [0.034, 0.045, 0.085], S({ rot: [-0.8, 0, 0], k: 0.03 }));
    for (let i = 0; i < 7; i++) s.cone([-0.02, shY - 0.03 - i * 0.026, -0.036], [0.02, shY - 0.03 - i * 0.026, -0.036], 0.0055, 0.0055, S({ k: 0.006, col: mul(bodyCol, 1.15) }));
  } else {
    s.ell([0, rib, 0.004], [0.079 * tw, 0.104, 0.054 * lerp(0.82, 1.2, clamp(g - 0.4, 0, 1))], S({ k: 0.03 }));
    s.ell([0, lerp(hipY, rib, 0.42), -0.002], [0.06 * tw * lerp(0.86, 1.12, clamp(g - 0.4, 0, 1)), 0.085, 0.043 * lerp(0.8, 1.35, clamp(g - 0.4, 0, 1))], S({ k: 0.045 }));
    s.ell([0, hipY + 0.022, 0.004], [hipW * 1.52, 0.055, 0.05 * lerp(0.85, 1.12, clamp(g - 0.4, 0, 1))], S({ k: 0.04 }));
    s.both((d) => {
      s.cone([d * 0.012, shY + neckL * 0.7 + 0.012, 0.01], [d * shW * 0.86, shY - 0.004, 0.008], 0.018 * limb, 0.024 * limb, S({ k: 0.03 }));      // trapezius to shoulder
      s.cone([d * 0.012, shY - 0.012, -0.034], [d * shW * 0.88, shY + 0.004, -0.008], 0.0058, 0.0062, S({ k: 0.012 }));                                // collar bone
      if (muscle > 0.05 || !suited) s.ell([d * 0.036 * tw, shY - 0.062, -0.036], [0.038 * tw, 0.03, 0.02 + 0.012 * muscle], S({ k: 0.026, rot: [0.15, d * -0.3, d * 0.12] }));
      s.ell([d * 0.032, hipY - 0.006, 0.036], [0.036, 0.04, 0.032 * limb], S({ k: 0.03 }));
      if (!suited && g < 0.85) for (let i = 0; i < 4; i++) s.cone([d * 0.014, rib + 0.01 - i * 0.021, -0.045], [d * 0.062 * tw, rib - 0.004 - i * 0.021, -0.018], 0.004, 0.004, S({ k: 0.011 }));      // ribs on thin beings
      if (muscle > 0.4) for (let i = 0; i < 3; i++) s.ell([d * 0.017, lerp(hipY, rib, 0.62) - i * 0.034, -0.043], [0.017, 0.016, 0.01], S({ k: 0.012 }));
    });
    if (face === 'reptile' || face === 'gargoyle' || (!suited && g < 0.85)) for (let i = 0; i < 9; i++) s.ell([0, lerp(shY + 0.01, hipY + 0.02, i / 8), 0.05 - Math.abs(i - 3) * 0.003], [0.006, 0.0085, 0.008], S({ k: 0.012 }));                // spine
  }
  if (body.extras?.includes('hump')) s.ell([0, shY - 0.035, 0.055], [0.06, 0.06, 0.045], S({ k: 0.04 }));

  // ---------------------------------------------------------------- neck
  const nTop = [0, hc[1] - headH * 0.26, hc[2] + 0.012], nr = (body.family === 'Gray' ? 0.019 : mantis ? 0.014 : 0.03) * lerp(0.8, 1.15, clamp(g - 0.4, 0, 1)) * (face === 'ape' || face === 'frog' ? 1.7 : 1);
  s.cone([0, shY - 0.01, 0.008], nTop, nr * 1.12, nr, robot ? S({ col: mul(bodyCol, 0.35) }) : SK({ k: robot ? 0.004 : 0.02 }));
  if (!robot && !mantis && face !== 'ape' && face !== 'frog') s.both((d) => s.cone([d * 0.01, shY - 0.004, -0.03], [d * nr * 0.95, nTop[1] + 0.004, nTop[2] + 0.004], 0.006, 0.0075, SK({ k: 0.012 })));
  if (suited && !robot) s.field([-0.06, shY - 0.005, -0.06], [0.06, shY + 0.035, 0.06], (() => { const y0 = shY + 0.012, r0 = nr * 1.28; return (x, y, z) => Math.hypot(Math.hypot(x, z - 0.008) - r0, y - y0) - 0.0085; })(), { col: trim, cloth: 1, k: 0.0015 });      // collar ring

  // ---------------------------------------------------------------- arms and hands
  const hands = [], armJ = [], legJ = [], arms = body.armLength > 0 ? body.armCount : 0;
  for (let a = 0; a < arms; a++) {
    const d = a % 2 ? 1 : -1, row = a >> 1, sh = [d * (shW - 0.003), shY - 0.018 - row * 0.1, 0.004], up = 0.158 * body.armLength, lo = 0.132 * body.armLength, at = (body.armThin ? 0.72 : 1) * limb, sp = 0.17 + row * 0.22 + (d > 0 ? 0.02 : 0), fw = mantis ? 1.0 : 0.16;
    const el = [sh[0] + d * Math.sin(sp) * up, sh[1] - Math.cos(sp) * up, sh[2] + 0.012], wr = mantis ? [el[0] - d * lo * 0.12, el[1] + lo * 0.28, el[2] - lo * 0.95] : [el[0] + d * Math.sin(sp * 0.45) * lo, el[1] - Math.cos(fw + 0.12) * lo, el[2] - Math.sin(fw + (d > 0 ? 0.16 : 0.05)) * lo];
    s.tag = 1 + a; armJ.push({ sh, el, wr, tag: s.tag, d });
    if (robot) { const jc = mul(bodyCol, 0.35); s.ell(sh, 0.027 * at, S({ col: jc })); s.cone(sh, el, 0.017 * at, 0.015 * at, S()); s.ell(el, 0.02 * at, S({ col: jc })); s.cone(el, wr, 0.02 * at, 0.017 * at, S()); s.box([lerp(sh[0], el[0], 0.12), sh[1] + 0.004, 0.002], [0.026 * at, 0.016, 0.026 * at], 0.008, S()); }
    else {
      s.ell([sh[0] - d * 0.004, sh[1] - 0.006, sh[2]], [0.0265 * at, 0.031 * at, 0.0265 * at], S({ k: 0.034 })); s.cone(sh, el, 0.0225 * at, 0.0165 * at, S({ k: 0.02 })); s.ell([lerp(sh[0], el[0], 0.5), lerp(sh[1], el[1], 0.5), lerp(sh[2], el[2], 0.5) - 0.007 * at], [0.018 * at, 0.05 * body.armLength, 0.017 * at], S({ k: 0.018 }));
      s.cone(el, wr, 0.0175 * at, 0.0108 * at, S({ k: 0.016 })); s.ell([lerp(el[0], wr[0], 0.28), lerp(el[1], wr[1], 0.28), lerp(el[2], wr[2], 0.28)], [0.0185 * at, 0.042 * body.armLength, 0.0175 * at], S({ k: 0.018 })); s.ell([el[0], el[1], el[2] + 0.009 * at], 0.0095 * at, S({ k: 0.012 }));
      if (mantis) for (let i = 1; i < 6; i++) { const t = i / 6; s.cone([lerp(el[0], wr[0], t), lerp(el[1], wr[1], t) - 0.008, lerp(el[2], wr[2], t)], [lerp(el[0], wr[0], t), lerp(el[1], wr[1], t) - 0.03, lerp(el[2], wr[2], t) - 0.006], 0.004, 0.0012, S({ k: 0.004, col: mul(bodyCol, 0.6) })); }
    }
    // hand: palm, jointed fingers with a relaxed curl, thumb
    const hs = 0.0165 * body.handScale * (body.armThin ? 0.85 : 1) * lerp(0.85, 1.1, clamp(g - 0.4, 0, 1)), glove = body.gloves || (suited && hiddenFace), hcol = glove ? trim || [0.1, 0.1, 0.12] : robot ? mul(bodyCol, 0.6) : skin, HO = { col: hcol, cloth: glove || robot ? 1 : 0, k: 0.0075 };
    const dir = (() => { const v = [wr[0] - el[0], wr[1] - el[1], wr[2] - el[2]], l = Math.hypot(...v); return v.map((q) => q / l); })(), pc = wr.map((v, i) => v + dir[i] * hs * 1.35), nf = Math.max(body.fingers || 0, 0), fwd = [0, 0, -1];
    s.ell(pc, [hs * 0.52, hs * 1.12, hs * 0.92], { ...HO, k: 0.012, rot: [mantis ? 1.4 : -fw, 0, 0] });
    const nFing = nf >= 3 ? nf - 1 : nf, fl = hs * (body.longFingers ? 3.5 : face === 'gray' ? 3.0 : 2.35) * (nf <= 3 ? 1.1 : 1), fr = hs * (nf <= 3 ? 0.27 : 0.205) * (face === 'gray' ? 0.85 : 1) * (glove ? 1.25 : 1), tips = [];
    for (let f = 0; f < nFing; f++) {
      const t = nFing === 1 ? 0 : f / (nFing - 1) - 0.5, l = fl * (1 - Math.abs(t) * 0.24), curl = 0.18 + 0.12 * (f / Math.max(nFing, 1)) + (d > 0 ? 0.06 : 0); let p = [pc[0] + dir[0] * hs * 0.8, pc[1] + dir[1] * hs * 0.8, pc[2] + dir[2] * hs * 0.8 + t * hs * 1.5], v = [dir[0], dir[1], dir[2] + t * 0.34]; const pts = [[...p, fr * 1.12]];
      for (let j = 0; j < 3; j++) { const sl = l * [0.42, 0.32, 0.26][j]; p = [p[0] + v[0] * sl, p[1] + v[1] * sl, p[2] + v[2] * sl]; pts.push([...p, fr * [1, 0.88, 0.7][j]]); v = [v[0] - d * curl * 0.75, v[1], v[2]]; const vl = Math.hypot(...v); v = v.map((q) => q / vl); }
      if (body.claws || face === 'reptile' || face === 'gargoyle') { const e = pts.at(-1); s.cone([e[0], e[1], e[2]], [e[0] + v[0] * fr * 4.5, e[1] + v[1] * fr * 4.5, e[2] + v[2] * fr * 4.5], fr * 0.72, fr * 0.1, { col: [0.05, 0.045, 0.04], cloth: 0, k: 0.002 }); }
      s.chain(pts, { ...HO, k: robot ? 0.001 : 0.0042 }); tips.push(pts); if (!robot && !glove) for (let j = 1; j < 3; j++) s.ell(pts[j].slice(0, 3), fr * 1.08, { ...HO, k: 0.004 });
      if (face === 'frog') s.ell(pts.at(-1).slice(0, 3), fr * 1.7, { ...HO, k: 0.003 });
    }
    if (nf >= 3) { const b = [pc[0] - d * hs * 0.15, pc[1] - dir[1] * hs * 0.35, pc[2] - hs * 0.75], m1 = [b[0] - d * hs * 0.35 + dir[0] * hs, b[1] + dir[1] * hs * 0.85, b[2] - hs * 0.55], m2 = [m1[0] - d * hs * 0.3, m1[1] + dir[1] * hs * 0.75, m1[2] - hs * 0.12]; s.chain([[...b, fr * 1.5], [...m1, fr * 1.1], [...m2, fr * 0.8]], HO); }
    if (body.webbed) for (let f = 0; f + 1 < tips.length; f++) for (let j = 0; j < 2; j++) { const A = tips[f][j], B = tips[f + 1][j], m = [0, 1, 2].map((i) => (A[i] + B[i] + tips[f][j + 1][i] + tips[f + 1][j + 1][i]) / 4); s.cone(A.slice(0, 3), m, fr * 0.35, fr * 0.3, { ...HO, k: 0.007 }); s.cone(B.slice(0, 3), m, fr * 0.35, fr * 0.3, { ...HO, k: 0.007 }); }
    if (suited && !robot) s.cone([lerp(el[0], wr[0], 0.9), lerp(el[1], wr[1], 0.9), lerp(el[2], wr[2], 0.9)], wr, 0.0128 * at + 0.002, 0.0125 * at + 0.002, { col: trim, cloth: 1, k: 0.003 });
    const all = [pc, wr, ...tips.flat().map((q) => q.slice(0, 3))], pd = hs * 1.5; hands.push({ lo: [0, 1, 2].map((i) => Math.min(...all.map((q) => q[i])) - pd), hi: [0, 1, 2].map((i) => Math.max(...all.map((q) => q[i])) + pd) }); void fwd;
  }

  s.tag = 0;
  // ---------------------------------------------------------------- legs and feet
  const nl = robe ? Math.min(body.legCount, 2) : body.legCount;
  for (let l = 0; l < nl; l++) {
    const d = nl === 1 ? 0 : l % 2 ? 1 : -1, row = nl > 2 ? (l >> 1) - (Math.ceil(nl / 2) - 1) / 2 : 0, lt = (body.legThin ? 0.72 : body.legThick ? 1.32 : 1) * limb * (mantis ? 0.62 : 1), hp = [d * hipW * 0.96, hipY + 0.004, 0.004 + row * 0.05], kn = [d * (hipW * 1.12 + (d > 0 ? 0.006 : 0)), kneeY, -0.012 + row * 0.12 - (mantis ? 0.05 : 0)], an = [d * (hipW * 1.16 + (d > 0 ? 0.01 : 0)), ankY + 0.012, 0.018 + row * 0.16];
    s.tag = 21 + l; legJ.push({ hp, kn, an, tag: s.tag, d });
    if (robot) { const jc = mul(bodyCol, 0.35); s.ell(hp, 0.031 * lt, S({ col: jc })); s.cone(hp, kn, 0.026 * lt, 0.021 * lt, S()); s.ell(kn, 0.026 * lt, S({ col: jc })); s.cone(kn, an, 0.024 * lt, 0.022 * lt, S()); s.box([an[0], 0.02, an[2] - 0.03], [0.026 * lt, 0.014, 0.055], 0.008, S({ col: mul(bodyCol, 0.7) })); continue; }
    s.cone(hp, kn, 0.0385 * lt, 0.0235 * lt, S({ k: 0.026 })); s.ell([lerp(hp[0], kn[0], 0.36), lerp(hp[1], kn[1], 0.36), lerp(hp[2], kn[2], 0.36) - 0.01], [0.034 * lt, 0.085, 0.034 * lt], S({ k: 0.026 })); s.ell([kn[0], kn[1] + 0.002, kn[2] - 0.013 * lt], [0.0155 * lt, 0.019, 0.013 * lt], S({ k: 0.014 }));
    const booted = body.boots || suited, bcx = body.boots ? (lum(body.boots) < 0.02 ? [0.035, 0.035, 0.038] : body.boots) : trim;
    s.cone(kn, an, 0.0235 * lt, 0.0135 * lt, S({ k: 0.018 })); s.ell([lerp(kn[0], an[0], 0.27), lerp(kn[1], an[1], 0.27), lerp(kn[2], an[2], 0.27) + 0.011 * lt], [0.0225 * lt, 0.06, 0.0215 * lt], S({ k: 0.022 }));
    const FO = booted ? { col: bcx, cloth: 1, k: 0.012 } : SK({ k: 0.012 }), toe = d * 0.012;
    if (booted) { s.cone([an[0], an[1] + 0.06, an[2] - 0.002], an, 0.0205 * lt + 0.003, 0.0165 * lt + 0.004, { ...FO, k: 0.004 }); s.ell([an[0], 0.024, an[2] + 0.006], [0.0185 * lt + 0.004, 0.024, 0.026], FO); s.ell([an[0] + toe * 0.7, 0.019, an[2] - 0.045], [0.0205 * lt + 0.004, 0.0185, 0.042], FO); s.box([an[0] + toe * 0.4, 0.005, an[2] - 0.026], [0.0155 * lt + 0.003, 0.0035, 0.058], 0.004, { col: mul(bcx, 0.3), cloth: 1, k: 0.004 }); }
    else { s.ell([an[0], 0.02, an[2] + 0.008], [0.0155 * lt, 0.02, 0.02], FO); s.cone([an[0], 0.026, an[2] - 0.006], [an[0] + toe, 0.0125, an[2] - 0.062], 0.0165 * lt, 0.0125 * lt, FO); const nt = face === 'gray' ? 4 : ['reptile', 'gargoyle', 'frog', 'mantis'].includes(face) ? 3 : 5, big = nt === 3 ? 1.5 : 1;
      for (let t = 0; t < nt; t++) { const u = t / (nt - 1) - 0.5, tx = an[0] + toe + u * 0.034 * lt * big, tl = 0.017 * big * (1 - Math.abs(u + d * 0.3) * 0.5); s.cone([tx, 0.0105, an[2] - 0.064], [tx + u * 0.012 * big, 0.0072, an[2] - 0.068 - tl], 0.0078, 0.0064, { ...FO, k: 0.007 }); if (nt === 3 && face !== 'frog') s.cone([tx + u * 0.012, 0.0072, an[2] - 0.066 - tl], [tx + u * 0.016, 0.0045, an[2] - 0.084 - tl], 0.0062, 0.0022, { col: [0.05, 0.045, 0.04], cloth: 0, k: 0.001 }); } }
  }
  s.tag = 0; const ex = new Set(body.extras || []);
  if (ex.has('tail')) s.chain([[0, hipY + 0.01, 0.04, 0.032], [0, hipY - 0.06, 0.11, 0.027], [0.01, hipY * 0.45, 0.19, 0.019], [0.03, hipY * 0.2, 0.28, 0.011], [0.06, hipY * 0.16, 0.36, 0.004]], SK({ k: 0.022 }));
  if (ex.has('tentacles')) for (let i = 0; i < 7; i++) { const a = (i / 7) * 6.283 + 0.2, q = (r, y) => [Math.cos(a) * r, y, Math.sin(a) * r]; s.chain([[...q(0.03, hipY), 0.022], [...q(0.075, hipY * 0.62), 0.017], [...q(0.1 + 0.02 * Math.sin(i * 2), hipY * 0.3), 0.011], [...q(0.16, 0.02), 0.006], [...q(0.21, 0.014), 0.003]], SK({ k: 0.016 })); }
  if (noLegs && !robe && !ex.has('tentacles')) s.chain([[0, hipY, 0, 0.055 * limb], [0, hipY * 0.55, 0.012, 0.034 * limb], [0.008, hipY * 0.22, 0.03, 0.014], [0, 0.03, 0.05, 0.003]], S({ k: 0.03 }));
  if (robe) {      // hanging cloth: folds deepen toward the hem
    const top = shY + 0.006, w0 = shW * 0.98, ph = R() * 6; s.field([-0.24, 0, -0.2], [0.24, top + 0.02, 0.22], (x, y, z) => { const t = clamp((top - y) / top, 0, 1.05), th = Math.atan2(z, x), fold = Math.sin(th * 9 + ph + Math.sin(y * 9) * 0.5) * 0.6 + Math.sin(th * 17 + ph * 2 + y * 6) * 0.4, rx = lerp(w0, 0.135, Math.pow(t, 0.75)) * (1 + 0.09 * t * fold), rz = lerp(0.058, 0.125, Math.pow(t, 0.8)) * (1 + 0.1 * t * fold); const k = Math.hypot(x / rx, (z - 0.006) / rz); return Math.max((k - 1) * Math.min(rx, rz) * 0.72, 0.008 - y, y - top); }, { col: cloth, cloth: 1, k: 0.02 });
    for (let a = 0; a < Math.min(arms, 2); a++) { const d = a % 2 ? 1 : -1, sp = 0.17, u = 0.158 * body.armLength, l = 0.132 * body.armLength, e = [d * (shW + Math.sin(sp) * u), shY - 0.012 - u, 0.016], w = [e[0] + d * 0.012, e[1] - l * 0.86, e[2] - 0.025]; s.cone([d * shW * 0.94, shY - 0.006, 0.004], e, 0.031, 0.034, { col: cloth, cloth: 1, k: 0.022 }); s.cone(e, w, 0.034, 0.046, { col: cloth, cloth: 1, k: 0.014 }); s.ell([w[0], w[1] - 0.045, w[2] - 0.004], [0.036, 0.022, 0.036], { col: mul(cloth, 0.2), op: CARVE, k: 0.004 }); }
  }
  // suit dressing: belt, chest plate, pack
  if (body.belt || (suited && hiddenFace)) { const y = hipY + 0.052; s.field([-0.12, y - 0.012, -0.1], [0.12, y + 0.012, 0.1], (x, yy, z) => { const k = Math.hypot(x / (0.062 * tw * lerp(0.95, 1.12, clamp(g - 0.4, 0, 1))), z / (0.05 * lerp(0.85, 1.3, clamp(g - 0.4, 0, 1)))); return Math.max(Math.abs((k - 1) * 0.05) - 0.0065, Math.abs(yy - y) - 0.0085); }, { col: trim || [0.06, 0.06, 0.065], cloth: 1, k: 0.003 }); s.box([0, y, -0.055 * lerp(0.85, 1.25, clamp(g - 0.4, 0, 1))], [0.012, 0.009, 0.004], 0.003, { col: [0.7, 0.66, 0.5], cloth: 1, k: 0.001 }); }
  if (body.pack || (suited && hiddenFace)) { s.box([0, shY - 0.085, 0.082], [0.045, 0.062, 0.018], 0.012, { col: trim || [0.2, 0.2, 0.22], cloth: 1, k: 0.004 }); s.box([0, shY - 0.09, -0.06 * lerp(0.9, 1.2, clamp(g - 0.4, 0, 1))], [0.026, 0.018, 0.006], 0.005, { col: trim || [0.2, 0.2, 0.22], cloth: 1, k: 0.003 }); }
  if (armour) s.both((d) => { s.ell([d * (shW + 0.006), shY + 0.002, 0.002], [0.036, 0.022, 0.036], { col: trim, cloth: 1, k: 0.003 }); s.box([d * 0.036, shY - 0.062, -0.052], [0.028, 0.028, 0.004], 0.007, { col: mul(cloth, 1.12), cloth: 1, k: 0.003 }); });

  // ---------------------------------------------------------------- head and face. h(x,y,z): head space, chin -0.5 .. crown 0.5, forward -z
  if (hiddenFace) { body.nose = 'none'; body.mouth = 'none'; }
  const hh = headH, wide = { round: 1.12, long: 0.88, pear: 1.02, square: 1.1, cone: 0.92 }[body.headShape] || 1, tall = { long: 1.06, cone: 1.08 }[body.headShape] || 1, h = (x, y, z) => [hc[0] + x * hh * wide, hc[1] + y * hh, hc[2] + z * hh], hr = (...r) => r.map((v, i) => v * hh * (i === 0 ? wide : i === 1 ? tall : 1));
  const HK = (k, o = {}) => SK({ k: k * hh, ...o }), eyes = [], es = body.eyeScale, dark = mul(skin, 0.45), nz = hh;
  const lipc = mixc(skin, [0.34, 0.07, 0.06], face === 'human' ? 0.4 : 0.16);
  const almond = (x, y, z, sx, sy, sz, rx, ry, rz) => {      // socket, lids and the eye that fills it
    const c = h(x, y, z), r = hr(sx, sy, sz); s.ell(c, r.map((v) => v * 1.17), HK(0.05, { rot: [rx, ry, rz], col: mixc(skin, dark, 0.35) })); s.ell(c, r.map((v, i) => v * (i === 2 ? 1.6 : 1.02)), HK(0.012, { rot: [rx, ry, rz], op: CARVE, col: dark })); eyes.push({ c, r, rot: [rx, ry, rz], style: body.eyeGlow ? 'glow' : 'gloss' });
  };
  const round = (x, y, z, r, open = 0.4) => {                 // eyeball under proper lids
    const c = h(x, y, z), q = r * hh, tilt = clamp(x * 0.5, -0.12, 0.12), yaw = Math.atan2(x, 0.75) * 0.55; s.ell(c, q * 1.15, HK(0.03, { col: mixc(skin, dark, 0.18) })); const f = [c[0] - Math.sin(-yaw) * q * 0.95, c[1], c[2] - Math.cos(yaw) * q * 0.95]; s.ell(f, [q * 0.98, q * open, q * 0.95], HK(0.01, { op: CARVE, rot: [0, -yaw, tilt * 1.6], col: mixc(skin, [0.35, 0.12, 0.1], 0.35), mix: 0.8 })); eyes.push({ c, r: [q, q, q], rot: [0, -yaw * 0.35, 0], style: body.eyeGlow ? 'glow' : body.eyeShape === 'slit' ? 'slit' : lum(body.eyeColour) < 0.02 && es > 1.2 ? 'gloss' : 'human' });
  };
  const n = body.eyeCount || 2, place = (fn) => { if (n === 1) fn(0); else { fn(-1); fn(1); if (n > 2) fn(0); } };
  if (robot) {
    s.box(h(0, 0.02, 0), hr(0.25, 0.3, 0.27), 0.1 * hh, S({ k: 0.003 })); s.box(h(0, 0.06, -0.33), hr(0.24, 0.085, 0.05), 0.03 * hh, S({ col: [0.02, 0.02, 0.025], k: 0.001 })); s.box(h(0, -0.27, -0.33), hr(0.13, 0.05, 0.03), 0.02 * hh, S({ col: mul(bodyCol, 0.4), k: 0.001 })); s.both((d) => { s.cone(h(d * 0.33, 0.04, 0), h(d * 0.42, 0.04, 0), 0.1 * hh, 0.085 * hh, S({ col: mul(bodyCol, 0.45), k: 0.001 })); });
    if (!hiddenFace && es > 0) place((d) => eyes.push({ c: h(d * 0.13, 0.065, -0.375), r: hr(0.05 * es, 0.05 * es, 0.03), rot: [0, 0, 0], style: 'glow' }));
  } else if (face === 'gray') {
    s.ell(h(0, 0.13, 0.05), hr(0.385, 0.37, 0.43), HK(0.1)); s.cone(h(0, 0.0, -0.1), h(0, -0.33, -0.17), 0.27 * hh, 0.1 * hh, HK(0.13)); s.ell(h(0, -0.41, -0.2), hr(0.075, 0.07, 0.075), HK(0.09)); s.ell(h(0, -0.16, 0.12), hr(0.2, 0.2, 0.22), HK(0.12));
    s.both((d) => { s.ell(h(d * 0.15, -0.21, -0.2), hr(0.06, 0.06, 0.07), HK(0.12)); s.ell(h(d * 0.24, 0.16, -0.22), hr(0.1, 0.07, 0.08), HK(0.09)); });
    if (es > 0 && !hiddenFace) place((d) => (d ? almond(d * 0.182, -0.035, -0.285, 0.082 * Math.pow(es, 0.85), 0.052 * Math.pow(es, 0.8), 0.052 * Math.pow(es, 0.6), 0.12, d * -0.52, d * 0.4) : almond(0, 0.12, -0.36, 0.06 * es, 0.06 * es, 0.05 * es, 0, 0, 0)));
    s.cone(h(0, -0.08, -0.37), h(0, -0.2, -0.345), 0.028 * nz, 0.034 * nz, HK(0.045)); if (body.nose !== 'none') s.both((d) => s.ell(h(d * 0.021, -0.215, -0.372), hr(0.011, 0.02, 0.022), HK(0.012, { op: CARVE, col: dark })));
    if (body.mouth !== 'none') { s.ell(h(0, -0.318, -0.262), hr(0.095, 0.034, 0.04), HK(0.045)); s.chain([[...h(-0.072, -0.314, -0.27), 0.0065 * hh], [...h(0, -0.32, -0.308), 0.0075 * hh], [...h(0.072, -0.314, -0.27), 0.0065 * hh]], HK(0.012, { op: CARVE, col: mixc(dark, [0.3, 0.12, 0.12], 0.4) })); }
    s.both((d) => s.ell(h(d * 0.355, -0.06, 0.06), hr(0.02, 0.03, 0.02), HK(0.02, { op: CARVE, col: dark })));
  } else if (mantis) {
    s.ell(h(0, 0.16, 0.0), hr(0.3, 0.2, 0.2), HK(0.08)); s.cone(h(0, 0.08, -0.04), h(0, -0.36, -0.16), 0.2 * hh, 0.055 * hh, HK(0.1)); s.both((d) => { s.chain([[...h(d * 0.05, -0.34, -0.17), 0.034 * hh], [...h(d * 0.085, -0.44, -0.21), 0.026 * hh], [...h(d * 0.03, -0.5, -0.24), 0.01 * hh]], HK(0.02, { col: mul(skin, 0.55) })); s.ell(h(d * 0.06, 0.02, -0.2), hr(0.05, 0.12, 0.04), HK(0.05)); if (!hiddenFace) { const c = h(d * 0.27, 0.14, -0.1), r = hr(0.15 * Math.min(es, 2) / 1.7, 0.21 * Math.min(es, 2) / 1.7, 0.16 * Math.min(es, 2) / 1.7); s.ell(c, r.map((v) => v * 1.06), HK(0.03, { rot: [0.1, 0, d * -0.32], col: dark })); eyes.push({ c: [c[0] + d * 0.024 * hh, c[1] + 0.006 * hh, c[2] - 0.022 * hh], r: r.map((v) => v * 1.04), rot: [0.1, 0, d * -0.32], style: body.eyeGlow ? 'glow' : 'compound' }); } });
    if (!ex.has('antennae')) ex.add('antennae');
  } else if (face === 'frog') {
    s.ell(h(0, 0.02, 0.0), hr(0.47, 0.32, 0.42), HK(0.1)); s.ell(h(0, -0.14, -0.14), hr(0.42, 0.2, 0.34), HK(0.1)); s.ell(h(0, -0.34, -0.02), hr(0.33, 0.17, 0.27), HK(0.12, { col: mixc(skin, [0.55, 0.52, 0.28], 0.5) }));
    if (es > 0 && !hiddenFace) place((d) => { const c = h(d * 0.27, 0.27, -0.16), q = 0.105 * Math.pow(es, 0.6) * hh; s.ell(c, q * 1.2, HK(0.07)); s.ell([c[0] + d * q * 0.28, c[1] + q * 0.1, c[2] - q * 0.8], [q * 0.95, q * 0.72, q * 0.9], HK(0.012, { op: CARVE, col: dark })); eyes.push({ c, r: [q, q, q], rot: [0, d * -0.38, 0], style: body.eyeGlow ? 'glow' : 'slit' }); });
    s.chain([[...h(-0.4, -0.13, -0.1), 0.012 * hh], [...h(-0.27, -0.2, -0.38), 0.012 * hh], [...h(0, -0.19, -0.475), 0.012 * hh], [...h(0.27, -0.2, -0.38), 0.012 * hh], [...h(0.4, -0.13, -0.1), 0.012 * hh]], HK(0.02, { op: CARVE, col: dark })); s.both((d) => s.ell(h(d * 0.07, 0.0, -0.42), hr(0.018, 0.014, 0.03), HK(0.015, { op: CARVE, col: dark })));
  } else if (face === 'reptile' || face === 'beast' || face === 'gargoyle') {
    const mz = face === 'gargoyle' ? 0.4 : 1; s.ell(h(0, 0.12, 0.07), hr(0.31, 0.33, 0.4), HK(0.09)); s.ell(h(0, -0.1, -0.08), hr(0.27, 0.28, 0.27), HK(0.1)); s.cone(h(0, -0.07, -0.2), h(0, -0.15, -0.3 - 0.24 * mz), 0.2 * hh, 0.115 * hh, HK(0.09)); s.ell(h(0, -0.17, -0.34 - 0.18 * mz), hr(0.13, 0.085, 0.1), HK(0.06)); s.cone(h(0, -0.24, -0.1), h(0, -0.31, -0.28 - 0.18 * mz), 0.15 * hh, 0.07 * hh, HK(0.07, { col: mixc(skin, [0.5, 0.45, 0.26], 0.3) }));
    s.both((d) => { s.cone(h(d * 0.07, 0.115, -0.34), h(d * 0.25, 0.15, -0.21), 0.05 * hh, 0.055 * hh, HK(0.05)); s.ell(h(d * 0.23, -0.16, -0.08), hr(0.085, 0.13, 0.13), HK(0.08)); s.ell(h(d * 0.045, -0.115, -0.4 - 0.24 * mz), hr(0.02, 0.014, 0.025), HK(0.014, { op: CARVE, col: dark })); s.ell(h(d * 0.18, -0.03, -0.28), hr(0.07, 0.05, 0.06), HK(0.05)); });
    if (es > 0 && !hiddenFace) place((d) => (d ? round(d * 0.158, 0.035, -0.285, 0.068 * Math.pow(es, 0.7), 0.6) : round(0, 0.2, -0.3, 0.06 * es, 0.6)));
    if (body.mouth !== 'none') s.chain([[...h(-0.2, -0.17, -0.16), 0.009 * hh], [...h(-0.115, -0.225, -0.36 - 0.14 * mz), 0.01 * hh], [...h(0, -0.225, -0.42 - 0.24 * mz), 0.01 * hh], [...h(0.115, -0.225, -0.36 - 0.14 * mz), 0.01 * hh], [...h(0.2, -0.17, -0.16), 0.009 * hh]], HK(0.016, { op: CARVE, col: dark }));
    if (face === 'reptile') for (let i = 0; i < 11; i++) { const t = i / 10, a = 0.75 - t * 2.55, c = h(0, 0.12 + Math.sin(a) * 0.33, 0.07 - Math.cos(a) * 0.4), o = h(0, 0.12 + Math.sin(a) * (0.41 + 0.05 * Math.sin(t * 3.14)), 0.07 - Math.cos(a) * 0.5 + 0.03); s.cone(c, o, 0.034 * hh, 0.006 * hh, HK(0.018, { col: mul(skin, 0.6) })); }
    if (face === 'reptile') s.both((d) => { for (let i = 0; i < 4; i++) s.cone(h(d * (0.2 + i * 0.03), 0.2 - i * 0.09, 0.08 + i * 0.05), h(d * (0.27 + i * 0.045), 0.23 - i * 0.1, 0.17 + i * 0.06), 0.03 * hh, 0.007 * hh, HK(0.02, { col: mul(skin, 0.65) })); });
  } else if (face === 'ape') {
    s.ell(h(0, 0.1, 0.06), hr(0.33, 0.34, 0.4), HK(0.09)); s.ell(h(0, 0.36, 0.08), hr(0.09, 0.13, 0.25), HK(0.09)); s.ell(h(0, -0.14, -0.13), hr(0.29, 0.28, 0.29), HK(0.09)); const fc = mixc(skin, [0.075, 0.05, 0.04], 0.6), FC = (k, o = {}) => HK(k, { col: fc, ...o });
    s.ell(h(0, -0.2, -0.31), hr(0.2, 0.17, 0.17), FC(0.08)); s.both((d) => { s.cone(h(d * 0.02, 0.1, -0.37), h(d * 0.23, 0.1, -0.25), 0.052 * hh, 0.05 * hh, FC(0.05)); s.ell(h(d * 0.045, -0.1, -0.44), hr(0.045, 0.035, 0.04), FC(0.03)); s.ell(h(d * 0.036, -0.115, -0.475), hr(0.018, 0.016, 0.03), FC(0.012, { op: CARVE, col: mul(fc, 0.35) })); s.ell(h(d * 0.19, -0.05, -0.27), hr(0.08, 0.06, 0.08), FC(0.05)); });
    if (es > 0 && !hiddenFace) place((d) => round(d * 0.135, 0.02, -0.3, 0.06 * Math.pow(es, 0.7), 0.5)); s.chain([[...h(-0.12, -0.265, -0.41), 0.009 * hh], [...h(0, -0.25, -0.485), 0.01 * hh], [...h(0.12, -0.265, -0.41), 0.009 * hh]], FC(0.014, { op: CARVE, col: mul(fc, 0.3) }));
  } else {                                                     // human and goblin builds share one anatomy
    const gob = face === 'goblin', E = clamp(Math.pow(es || 1, gob ? 0.8 : 0.6), 0.7, 1.9), giant = body.family === 'Giant' ? 1 : 0, jw = gob ? 0.86 : 1 + giant * 0.12;
    s.ell(h(0, 0.14, 0.055), hr(0.325 + (gob ? 0.03 : 0), 0.35, 0.4), HK(0.09)); s.ell(h(0, -0.09, -0.095), hr(0.272 * jw, 0.34, 0.285), HK(0.1)); s.ell(h(0, 0.19, -0.2), hr(0.24, 0.17, 0.17), HK(0.08));
    s.both((d) => { s.cone(h(d * 0.215 * jw, -0.17, 0.0), h(d * 0.05, -0.415, -0.27), 0.068 * hh, 0.06 * hh, HK(0.08)); s.ell(h(d * 0.185, -0.07, -0.275), hr(0.075, 0.05, 0.07), HK(0.06)); s.cone(h(d * 0.045, 0.098, -0.378), h(d * 0.215, 0.1, -0.285), (0.026 + giant * 0.012) * hh, 0.024 * hh, HK(0.045)); s.ell(h(d * 0.14, 0.012, -0.42), hr(0.085 * E, 0.05 * E, 0.05), HK(0.05, { op: CARVE, col: mixc(skin, dark, 0.3), mix: 0.5 })); });
    s.ell(h(0, -0.415, -0.3), hr(0.075, 0.06, 0.06), HK(0.06));
    if (body.nose !== 'none') { const ln = body.nose === 'long' ? 1.6 : body.nose === 'flat' || body.nose === 'small' || gob ? 0.62 : 1; if (body.nose !== 'holes') { s.cone(h(0, 0.06, -0.378), h(0, -0.115, -0.4 - 0.062 * ln), 0.026 * hh, 0.033 * hh, HK(0.034)); s.ell(h(0, -0.132, -0.412 - 0.05 * ln), hr(0.038, 0.034, 0.036), HK(0.026)); s.both((d) => s.ell(h(d * 0.043, -0.142, -0.4 - 0.022 * ln), hr(0.027, 0.024, 0.032), HK(0.018))); } s.both((d) => s.ell(h(d * 0.022, -0.163, -0.412 - 0.03 * ln), hr(0.013, 0.011, 0.02), HK(0.01, { op: CARVE, col: mul(skin, 0.25) }))); }
    if (body.mouth !== 'none') { const mw = body.mouth === 'wide' ? 0.15 : body.mouth === 'small' ? 0.075 : 0.112, th = body.mouth === 'slit' ? 0.4 : 0.85; s.ell(h(0, -0.265, -0.325), hr(0.135, 0.085, 0.055), HK(0.07)); s.both((d) => { s.cone(h(d * 0.02, -0.25, -0.388), h(d * mw, -0.268, -0.335), 0.015 * hh * th, 0.007 * hh * th, HK(0.013, { col: lipc })); s.cone(h(0, -0.29, -0.384), h(d * mw * 0.8, -0.275, -0.34), 0.0155 * hh * th, 0.007 * hh * th, HK(0.016, { col: lipc })); s.cone(h(0, -0.2695, -0.41), h(d * mw * 1.03, -0.268, -0.35), 0.0045 * hh, 0.0035 * hh, HK(0.007, { op: CARVE, col: mul(lipc, 0.3) })); }); }
    if (es > 0 && !hiddenFace) { if (body.eyeShape === 'almond' && es > 1.25) place((d) => (d ? almond(d * 0.15, 0.0, -0.31, 0.085 * E, 0.045 * E, 0.05 * E, 0.05, d * -0.42, d * 0.3) : almond(0, 0.17, -0.35, 0.05 * E, 0.05 * E, 0.04 * E, 0, 0, 0))); else place((d) => (d ? round(d * 0.145, 0.004, -0.312, 0.06 * E, gob ? 0.62 : 0.34) : round(0, 0.2, -0.32, 0.055 * E, 0.6))); }
    if (body.ears !== 'none' && body.ears !== 'holes') s.both((d) => { const big = body.ears === 'large' ? 1.6 : body.ears === 'pointed' ? 1.25 : body.ears === 'small' ? 0.75 : 1; s.ell(h(d * 0.325, -0.01, 0.05), hr(0.022, 0.095 * big, 0.055 * big), HK(0.02, { rot: [0.2, d * 0.35, 0] })); if (body.ears === 'pointed' || (gob && body.ears === 'large')) s.cone(h(d * 0.33, 0.03, 0.06), h(d * (0.4 + 0.12 * big), 0.2 * big + 0.03, 0.16), 0.045 * hh, 0.007 * hh, HK(0.03)); s.ell(h(d * 0.352, -0.005, 0.035), hr(0.016, 0.058 * big, 0.03 * big), HK(0.012, { op: CARVE, rot: [0.2, d * 0.35, 0], col: mul(skin, 0.6) })); });
  }
  if (['gargoyle', 'beast', 'ape', 'frog'].includes(face) && (body.ears === 'pointed' || body.ears === 'large' || face === 'beast')) s.both((d) => { s.cone(h(d * 0.26, 0.24, 0.08), h(d * 0.42, 0.56, 0.12), 0.075 * hh, 0.01 * hh, HK(0.05)); s.cone(h(d * 0.29, 0.28, 0.02), h(d * 0.4, 0.48, 0.08), 0.034 * hh, 0.008 * hh, HK(0.012, { op: CARVE, col: mixc(skin, [0.4, 0.2, 0.18], 0.4) })); });
  if (ex.has('horns')) s.both((d) => s.chain([[...h(d * 0.18, 0.34, -0.12), 0.06 * hh], [...h(d * 0.3, 0.52, -0.08), 0.042 * hh], [...h(d * 0.36, 0.7, 0.02), 0.022 * hh], [...h(d * 0.33, 0.82, 0.1), 0.004 * hh]], { col: [0.3, 0.26, 0.2], cloth: 0, k: 0.02 * hh }));
  if (ex.has('fangs')) s.both((d) => s.cone(h(d * 0.06, -0.26, -0.4), h(d * 0.058, -0.36, -0.42), 0.016 * hh, 0.002 * hh, { col: [0.86, 0.83, 0.74], cloth: 0, k: 0.003 * hh }));
  if (ex.has('antennae')) s.both((d) => s.chain([[...h(d * 0.08, 0.36, -0.16), 0.016 * hh], [...h(d * 0.17, 0.62, -0.3), 0.011 * hh], [...h(d * 0.3, 0.8, -0.38), 0.009 * hh], [...h(d * 0.46, 0.84, -0.34), mantis ? 0.006 * hh : 0.026 * hh]], HK(0.012, { col: mul(skin, 0.7) })));
  const hood = body.headwear === 'hood' || (robe && face === 'human' && !hiddenFace && body.family === 'Hooded or shadowy');
  if (hood) { const hcCol = cloth || [0.05, 0.05, 0.055]; s.ell(h(0, 0.03, 0.05), hr(0.5, 0.6, 0.55), { col: hcCol, cloth: 1, k: 0.03 * hh }); s.cone(h(0, 0.25, 0.05), h(0, 0.45, 0.42), 0.3 * hh, 0.12 * hh, { col: hcCol, cloth: 1, k: 0.12 * hh }); s.cone(h(0, -0.3, 0.04), [0, shY + 0.004, 0.012], 0.42 * hh, shW * 0.72, { col: hcCol, cloth: 1, k: 0.05 }); s.ell(h(0, -0.02, -0.42), hr(0.335, 0.47, 0.46), { op: CARVE, col: [0.004, 0.004, 0.005], cloth: 1, k: 0.04 * hh }); }

  // ---------------------------------------------------------------- paint and surface motion
  const seed = Math.floor(R() * 1000), chestY = shY - 0.07, joints = [[shY - 0.03, 0.04], [kneeY, 0.045], [hipY + 0.01, 0.045], [shY - 0.16 * body.armLength - 0.012, 0.045], [ankY + 0.03, 0.03]], fk = suited && !armour ? (body.clothingTight ? 0.45 : 1) : 0;
  const suitCut = R() < 0.65 ? 1 : 0, hands2 = suited && !body.gloves && !hiddenFace, belly = mixc(skin, [0.6, 0.55, 0.4], 0.3), kind = body.skinTexture;
  const finish = (v) => {
    if (v.cloth > 0.5) {
      if (fk || robe) {                                         // creases gather around the joints and run across the limb
        let w = 0; for (const [y, r] of joints) w = Math.max(w, Math.exp(-(((v.y - y) / r) ** 2))); w = (0.25 + 0.75 * w) * (robe ? 0.4 : fk) * (v.ao > 0.2 ? 1 : 0.4);
        const f = (x, y, z) => { const q = noise3(x * 13, y * 38, z * 13, seed) * 0.7 + noise3(x * 30 + 5, y * 62, z * 30, seed + 3) * 0.35; return (1 - Math.abs(q) * 2.2) * 0.0042; }, e = 0.0035, c = f(v.x, v.y, v.z), gx = (f(v.x + e, v.y, v.z) - c) / e, gy = (f(v.x, v.y + e, v.z) - c) / e, gz = (f(v.x, v.y, v.z + e) - c) / e, dn = gx * v.nx + gy * v.ny + gz * v.nz;
        v.push = c * w; v.nx -= (gx - dn * v.nx) * w; v.ny -= (gy - dn * v.ny) * w; v.nz -= (gz - dn * v.nz) * w; const l = Math.hypot(v.nx, v.ny, v.nz); v.nx /= l; v.ny /= l; v.nz /= l; const k = 1 + c * w * 55; v.r *= k; v.g *= k; v.b *= k;
      }
      if (robot) { const n1 = fbm3(v.x * 16, v.y * 16, v.z * 16, 3, seed); const k = 0.92 + n1 * 0.35; v.r *= k; v.g *= k; v.b *= k; }
      return;
    }
    if (bare) { const fx = (v.x - hc[0]) / hh, fy = (v.y - hc[1]) / hh, fz = (v.z - hc[2]) / hh; if ((fz < -0.2 && fy < 0.13 && fy > -0.45 && Math.abs(fx) < 0.25 - Math.max(0, fy) * 0.4) || hands.some((b) => v.x > b.lo[0] && v.x < b.hi[0] && v.y < b.hi[1] - 0.03 && v.y > b.lo[1] && v.z > b.lo[2] && v.z < b.hi[2])) v.cloth = 0.33; }
    const n1 = fbm3(v.x * 9 + 3, v.y * 9, v.z * 9, 4, seed), n2 = noise3(v.x * 46, v.y * 46, v.z * 46, seed + 5); let k = 1 + n1 * 0.34 + n2 * 0.07; const front = clamp(-v.nz, 0, 1);
    if (kind === 'scaly' || kind === 'slimy' || face === 'frog') { const b2 = Math.exp(-((v.x / 0.045) ** 2)) * front * (v.y < shY ? 1 : 0) * 0.65; v.r = lerp(v.r, belly[0], b2); v.g = lerp(v.g, belly[1], b2); v.b = lerp(v.b, belly[2], b2); const sp = smoothstep(0.12, 0.3, fbm3(v.x * 24, v.y * 24, v.z * 24, 3, seed + 9)) * (1 - front * 0.7); k *= 1 - 0.5 * sp; k *= 1 - 0.22 * smoothstep(0.35, 0.75, Math.sin(v.y * 60 + n1 * 8) * 0.5 + 0.5) * (1 - front) * (kind === 'scaly' ? 1 : 0); }
    else { const red = (n2 * 0.5 + n1) * 0.05; v.r *= 1 + red; v.b *= 1 - red * 0.6; const ext = v.y > hc[1] ? 0.03 : 0; v.r *= 1 + ext; if (face === 'gray') { const dk = smoothstep(0.02, 0.32, fbm3(v.x * 15, v.y * 15, v.z * 15, 3, seed + 2)) * 0.22; v.r *= 1 - dk; v.g *= 1 - dk * 1.05; v.b *= 1 - dk * 0.8; } }
    v.r = clamp(v.r * k, 0, 1); v.g = clamp(v.g * k, 0, 1); v.b = clamp(v.b * k, 0, 1);
  };
  if (body.emblem && cloth) s.ell([0.034, shY - 0.055, -0.06], [0.013, 0.013, 0.02], { op: PAINT_CLOTH, col: [0.85, 0.62, 0.18], cloth: 1, k: 0.004 });
  void hands2; void PAINT; const bare = face === 'ape' || face === 'beast';

  // ---------------------------------------------------------------- mesh it: fine head and hands, coarser body
  const q = 1 / quality, headBox = { lo: [-0.32, hc[1] - headH * 0.62, -0.4], hi: [0.32, 1.35, 0.4] }, cb = 0.0062 * q, ch = clamp(headH * 0.0138, 0.0015, 0.0034) * q, cH = 0.00235 * q, geos = [];
  geos.push(s.mesh({ lo: [-0.6, -0.02, -0.5], hi: [0.6, headBox.lo[1] + 0.02, 0.6], cell: cb, skip: hands, finish }));
  geos.push(s.mesh({ ...headBox, cell: ch, finish })); for (const b of hands) geos.push(s.mesh({ ...b, cell: cH, finish }));

  // ---------------------------------------------------------------- assemble
  const object = new Group(), H = body.heightM, uni = { uBody: { value: [chestY, shY + neckL * 0.4, hc[1] - headH * 0.34, hc[2] + 0.02] }, uHead: { value: 0 } }, disposables = [];
  const wet = { slimy: 0.9, scaly: 0.35, chitin: 0.85, metallic: 0.3, smooth: 0.12 }[kind] ?? 0.05, isGlow = body.glow === 'body', ghost = body.glow === 'shadow' || kind === 'translucent';
  const relief = { scaly: 'scaly', wrinkled: 'wrinkled', leathery: 'leathery', chitin: 'chitin', slimy: 'bumpy', feathered: 'feather', fur: 'leathery', metallic: 'chitin' }[kind] || 'skin', px = 1 / H;
  const material = bodyMaterial({
    skin: relief, cloth: robot ? 'chitin' : body.clothingShiny ? 'foil' : 'cloth', rough: { slimy: 0.22, scaly: 0.42, chitin: 0.3, metallic: 0.28, leathery: 0.7, wrinkled: 0.66, fur: 0.85 }[kind] ?? 0.52, wet, metal: kind === 'metallic' ? 0.95 : 0,
    clothRough: robot ? 0.3 : armour ? 0.32 : body.clothingShiny ? 0.24 : 0.74, clothMetal: robot ? 0.92 : armour ? 0.7 : body.clothingShiny ? 0.88 : 0, tileSkin: ({ scaly: 9.5, wrinkled: 7, slimy: 7, feathered: 7, leathery: 10 }[kind] || 13) * clamp(px * 1.6, 0.8, 1.6), tileCloth: robot ? 5 : body.clothingShiny ? 4 : 16,
    depthSkin: { scaly: 1.35, wrinkled: 1.2, leathery: 1, slimy: 0.6, metallic: 0.15, feathered: 1.2 }[kind] ?? 0.62, depthCloth: robot ? 0.08 : armour ? 0.2 : body.clothingShiny ? 0.34 : 0.7, sss: kind === 'metallic' || robot ? [0, 0, 0] : lum(skin) < 0.1 ? [0.16, 0.08, 0.06] : ['reptile', 'frog', 'mantis'].includes(face) ? [0.22, 0.34, 0.1] : [0.62, 0.2, 0.13], glow: isGlow ? 0.24 : 0, clothCoat: robot ? 0.25 : armour ? 0.4 : 0, trim, suitA: [shY, hipY, kneeY, tw], suitB: [shW, suitCut, fk && !robot ? 1 : 0, 0],
  }, uni);
  if (ghost) { material.transparent = true; material.opacity = body.glow === 'shadow' ? 0.5 : 0.62; }
  const parts = new Group(); object.add(parts);
  const rig = new Rig(parts, { shY, hipY, neckY: shY + 0.004, chinY: hc[1] - headH * 0.34, headPivot: [0, hc[1] - headH * 0.30, hc[2] + 0.02], arms: armJ, legs: legJ }, { robe: robe || noLegs, fold: mantis, quick: mantis || face === 'goblin', lean: face === 'ape' ? -0.16 : face === 'gargoyle' ? -0.07 : face === 'reptile' ? -0.06 : face === 'gray' ? -0.025 : 0, wide: ['reptile', 'ape', 'gargoyle'].includes(face) ? 0.018 : robot ? 0.012 : 0, tilt: face === 'gray' ? 0.09 : 0.03, calm: robot ? 0.35 : face === 'gray' ? 0.85 : 1, breath: face === 'ape' || face === 'reptile' ? 1.1 : 1.45, arms: face === 'ape' ? [0.12, 0.06, 0.4] : robot ? [0.02, 0.0, 0.2] : face === 'reptile' || face === 'gargoyle' ? [0.1, 0.03, 0.46] : face === 'gray' ? [0.05, -0.05, 0.26] : [0.05, -0.04, 0.28] });
  const headGroup = new Group(); headGroup.position.set(0, 0, uni.uBody.value[3]); rig.hang(headGroup, 'head'); const inHead = (o, p) => { o.position.set(p[0], p[1], p[2] - uni.uBody.value[3]); headGroup.add(o); return o; };
  for (const ge of geos) { rig.weigh(ge, s.prims); const m = rig.mesh(ge, material); m.castShadow = !ghost && !isGlow; m.receiveShadow = !isGlow; parts.add(m); }
  if (kind === 'fur' || body.hair === 'body') { const layers = Math.round(18 * quality), len = 0.026; for (let i = 1; i <= layers; i++) { const fm = furMaterial(i / layers, len, uni); disposables.push(fm); for (const ge of geos) { const m = rig.mesh(ge, fm); m.renderOrder = 1; parts.add(m); } } }
  if (isGlow || ghost) { const am = auraMaterial(isGlow ? mixc(skin, [1, 1, 1], 0.2) : [0.5, 0.65, 0.9], isGlow ? 0.55 : 0.5); disposables.push(am); for (const ge of geos) { const m = rig.mesh(ge, am); m.renderOrder = 3; parts.add(m); } }
  // eyes
  const eg = new SphereGeometry(1, 40, 28), lids = []; let lidGeo = null, lidMat = null; disposables.push(eg); const mats = {};
  for (const e of eyes) { const m = mats[e.style] || (mats[e.style] = eyeMaterial(e.style, e.style === 'glow' && lum(body.eyeColour) < 0.05 ? [1, 0.25, 0.1] : e.style === 'gloss' && lum(body.eyeColour) < 0.03 ? [0.012, 0.012, 0.016] : body.eyeColour)); const o = new Mesh(eg, m); o.scale.set(...e.r); o.rotation.set(e.rot[0], e.rot[1], e.rot[2], 'ZYX'); inHead(o, e.c);
    if (['gloss', 'human', 'slit'].includes(e.style) && !robot && !mantis && !isGlow && !ghost) {      // an eyelid that rests above the eye and closes over it
      const g2 = new Group(), l = new Mesh(lidGeo || (lidGeo = new SphereGeometry(1, 32, 14, 0, Math.PI * 2, 0, Math.PI / 2)), lidMat || (lidMat = new MeshPhysicalMaterial({ color: new Color().setRGB(...mul(skin, 0.82)), roughness: 0.5, side: DoubleSide, bumpMap: reliefTexture(relief), bumpScale: 0.6 }))); g2.scale.set(e.r[0] * 1.035, e.r[1] * 1.035, e.r[2] * 1.035); g2.rotation.copy(o.rotation); l.castShadow = false; g2.add(l); inHead(g2, e.c); lids.push([l, e.style === 'gloss' ? 1.25 : 0.86]); l.rotation.x = lids.at(-1)[1]; } }
  if (lidGeo) disposables.push(lidGeo, lidMat);
  disposables.push(...Object.values(mats));
  // hair: a sculpted mass with strand shading
  if (body.hair && !['none', 'body'].includes(body.hair) && !body.bald && !hiddenFace && !hood && !['cap', 'hood', 'helmet', 'mask'].includes(body.headwear) && (face === 'human' || face === 'goblin')) {
    const t = new Sculpt(); t.def.k = 0.05 * hh; t.ell(h(0, 0.175, 0.07), hr(0.385, 0.385, 0.455)); if (body.hair === 'long') { t.chain([[...h(0, 0.05, 0.3), 0.27 * hh], [...h(0, -0.35, 0.34), 0.25 * hh], [...h(0, -0.8, 0.36), 0.2 * hh], [...h(0, -1.05, 0.36), 0.08 * hh]], { k: 0.1 * hh }); [-1, 1].forEach((d) => t.chain([[...h(d * 0.32, 0.12, -0.02), 0.1 * hh], [...h(d * 0.36, -0.2, 0.04), 0.095 * hh], [...h(d * 0.37, -0.62, 0.0), 0.075 * hh], [...h(d * 0.35, -0.88, -0.04), 0.02 * hh]], { k: 0.07 * hh })); } else [-1, 1].forEach((d) => t.ell(h(d * 0.31, -0.02, 0.0), hr(0.05, 0.13, 0.08)));
    t.ell(h(0, -0.13, -0.42), hr(0.285, 0.43, 0.35), { op: CARVE, k: 0.05 * hh }); if (body.hair === 'beard') { t.ell(h(0, -0.42, -0.27), hr(0.2, 0.22, 0.14), { k: 0.06 * hh }); t.ell(h(0, -0.27, -0.42), hr(0.1, 0.045, 0.06), { op: CARVE, k: 0.02 * hh }); }
    const st = (v) => { const a = Math.atan2(v.x, v.z + 0.004), n = noise3(v.x * 34, v.y * 9, v.z * 34, 3), f = 0.5 + 0.5 * noise3(a * 5.5 + n * 0.8, v.y * 5, 1.5, 6), g0 = 0.5 + 0.5 * noise3(a * 17 + n, v.y * 7, 4.5, 8); v.push = ((f - 0.5) * 0.05 + (g0 - 0.5) * 0.014) * hh; const kk = 0.62 + f * 0.4 + g0 * 0.25; v.r = v.g = v.b = kk; }; const geo = t.mesh({ lo: [-0.4, 0.3, -0.4], hi: [0.4, 1.3, 0.4], cell: ch * 1.35, finish: st }), hm = hairMaterial(body.hairColour), mh = new Mesh(geo, hm); mh.castShadow = true; mh.receiveShadow = true; geo.translate(0, 0, -uni.uBody.value[3]); headGroup.add(mh); disposables.push(geo, hm);
  }
  // headwear
  const HM = (o) => { const m = new MeshPhysicalMaterial(o); disposables.push(m); return m; }, HG = (ge) => { disposables.push(ge); return ge; }, hwc = body.headwearColour || cloth || [0.6, 0.62, 0.65];
  if (body.headwear === 'helmet' || (body.eyeShape === 'hidden' && !body.headwear)) {
    const t = new Sculpt(); t.def.k = 0.03 * hh; t.def.col = lum(hwc) < 0.03 ? [0.05, 0.05, 0.055] : hwc; t.def.cloth = 1; const dk = [0.05, 0.05, 0.06]; t.ell(h(0, 0.04, 0.03), hr(0.5, 0.56, 0.55)); t.field([-0.2, hc[1] - 0.62 * hh, -0.2], [0.2, hc[1] - 0.36 * hh, 0.2], (x, y, z) => Math.hypot(Math.hypot(x, z - hc[2]) - 0.37 * hh, (y - (hc[1] - 0.47 * hh)) * 0.8) - 0.055 * hh, { col: dk, k: 0.012 * hh });
    t.both((d) => { t.cone(h(d * 0.47, 0.0, 0.05), h(d * 0.56, 0.0, 0.05), 0.12 * hh, 0.1 * hh, { col: dk, k: 0.01 * hh }); t.chain([[...h(d * 0.5, -0.15, 0.1), 0.03 * hh], [...h(d * 0.46, -0.45, 0.35), 0.03 * hh], [d * 0.03, shY - 0.05, 0.085, 0.03 * hh]], { col: dk, k: 0.006 * hh }); }); t.ell(h(0, 0.03, -0.42), hr(0.385, 0.32, 0.22), { op: CARVE, col: dk, k: 0.02 * hh });
    const geo = t.mesh({ lo: [-0.4, 0.3, -0.4], hi: [0.4, 1.4, 0.4], cell: ch * 1.5 }), hm = bodyMaterial({ cloth: 'chitin', clothRough: 0.26, clothMetal: 0.35, depthCloth: 0.05, tileCloth: 5, clothCoat: 0.7 }, uni), mh = new Mesh(geo, hm); mh.castShadow = mh.receiveShadow = true; mh.frustumCulled = false; rig.hang(mh, 'head'); disposables.push(geo, hm);
    const visor = new Mesh(HG(new SphereGeometry(1, 48, 32)), HM({ color: body.family === 'Suited, face hidden' ? 0x1a1206 : 0x0a0d12, roughness: 0.03, metalness: 1, clearcoat: 1, envMapIntensity: 2.2, iridescence: 0.5, iridescenceIOR: 1.6 })); visor.material.color.set(R() < 0.5 ? 0xc08a34 : 0x5b6b80); visor.scale.set(...hr(0.44, 0.45, 0.47)); inHead(visor, h(0, 0.035, -0.05));
  } else if (body.headwear === 'bubble') { const b = new Mesh(HG(new SphereGeometry(headH * 0.74, 48, 32)), HM({ color: body.headwearColour ? new Color().setRGB(...body.headwearColour) : 0xe6f4ff, roughness: 0.02, transparent: true, opacity: 0.16, clearcoat: 1, specularIntensity: 1, envMapIntensity: 2, depthWrite: false })); b.renderOrder = 4; inHead(b, h(0, 0.03, -0.02)); const ring = new Mesh(HG(new TorusGeometry(headH * 0.44, headH * 0.045, 12, 48)), HM({ color: 0x8f959c, roughness: 0.25, metalness: 0.9 })); ring.rotation.x = Math.PI / 2; inHead(ring, h(0, -0.57, 0)); }
  else if (body.headwear === 'mask') { const v = new Mesh(HG(new SphereGeometry(1, 48, 24, 0, Math.PI * 2, Math.PI * 0.34, Math.PI * 0.24)), HM({ color: 0x101216, roughness: 0.06, metalness: 0.7, clearcoat: 1, envMapIntensity: 1.6, side: DoubleSide })); v.scale.set(...hr(0.37, 0.42, 0.44)); inHead(v, h(0, 0.0, -0.03)); }
  else if (body.headwear === 'cap') { const m = HM({ color: new Color().setRGB(...hwc), roughness: 0.7 }), top = new Mesh(HG(new CylinderGeometry(headH * 0.33, headH * 0.36, headH * 0.26, 40)), m), brim = new Mesh(HG(new CylinderGeometry(headH * 0.5, headH * 0.5, headH * 0.03, 40)), m); top.castShadow = brim.castShadow = true; inHead(top, h(0, 0.44, 0.02)); inHead(brim, h(0, 0.33, -0.03)); }
  // wings: jointed bones with a skin or feather web between them
  if (ex.has('wings')) [-1, 1].forEach((d) => {
    const feather = kind === 'feathered', root = [d * 0.03, shY - 0.03, 0.052], wrist = [d * 0.2, shY + 0.17, 0.17], tipsW = feather ? [[0.52, 0.02], [0.5, -0.1], [0.45, -0.2], [0.38, -0.28], [0.3, -0.34], [0.2, -0.36], [0.11, -0.33]] : [[0.58, 0.03], [0.5, -0.19], [0.35, -0.31], [0.17, -0.32]], pts = tipsW.map(([x, y]) => [d * x, shY + y, 0.2 + x * 0.12]), bm = HM({ color: new Color().setRGB(...mul(skin, 0.75)), roughness: 0.6 });
    const tube = (a, b, r0, bow) => { const m = [(a[0] + b[0]) / 2 + d * bow, (a[1] + b[1]) / 2 + bow * 0.7, (a[2] + b[2]) / 2 + bow * 0.4], ge = HG(new TubeGeometry(new CatmullRomCurve3([new Vector3(...a), new Vector3(...m), new Vector3(...b)]), 16, r0, 8)); const p = ge.attributes.position; for (let i = 0; i <= 16; i++) { const k = 1 - 0.75 * (i / 16), c = new CatmullRomCurve3([new Vector3(...a), new Vector3(...m), new Vector3(...b)]).getPointAt(i / 16); for (let j = 0; j <= 8; j++) { const o = i * 9 + j; p.setXYZ(o, c.x + (p.getX(o) - c.x) * k, c.y + (p.getY(o) - c.y) * k, c.z + (p.getZ(o) - c.z) * k); } } ge.computeVertexNormals(); const o = new Mesh(ge, bm); o.castShadow = true; rig.hang(o, 'chest'); };
    tube(root, wrist, 0.017, 0.03); pts.forEach((t) => tube(wrist, t, feather ? 0.006 : 0.0085, 0.028));
    const web = (A, B, sag, col) => { const n1 = 14, n2 = 8, P = [], U = [], I = []; const bow = (t, e) => { const b = 0.028 * 4 * t * (1 - t); return [lerp(wrist[0], e[0], t) + d * b, lerp(wrist[1], e[1], t) + b * 0.7, lerp(wrist[2], e[2], t) + b * 0.4]; }; for (let i = 0; i <= n1; i++) { const t = i / n1, a = bow(t, A), b = bow(t, B); for (let j = 0; j <= n2; j++) { const u = j / n2, sg = Math.sin(u * Math.PI) * sag * t, sc = 1 - Math.sin(u * Math.PI) * 0.14 * t * (feather ? 0.2 : 1); P.push(wrist[0] + (lerp(a[0], b[0], u) - wrist[0]) * sc, wrist[1] + (lerp(a[1], b[1], u) - wrist[1]) * sc, lerp(a[2], b[2], u) + sg); U.push(t, u); } } for (let i = 0; i < n1; i++) for (let j = 0; j < n2; j++) { const o = i * (n2 + 1) + j; I.push(o, o + 1, o + n2 + 1, o + 1, o + n2 + 2, o + n2 + 1); } const ge = HG(new BufferGeometry()); ge.setAttribute('position', new BufferAttribute(new Float32Array(P), 3)); ge.setAttribute('uv', new BufferAttribute(new Float32Array(U), 2)); ge.setIndex(I); ge.computeVertexNormals(); const o = new Mesh(ge, col); o.castShadow = true; o.receiveShadow = true; rig.hang(o, 'chest'); };
    const wm = HM({ color: new Color().setRGB(...mul(skin, 0.8)), roughness: 0.62, side: DoubleSide, sheen: 0.4, map: wingTexture(feather), bumpMap: wingTexture(feather), bumpScale: 2 }); for (let i = 0; i + 1 < pts.length; i++) web(pts[i], pts[i + 1], 0.035, wm); web(pts.at(-1), [root[0] + d * 0.02, hipY + 0.05, 0.06], 0.03, wm);
  });
  if (body.tool) { const m = HM({ color: 0xa9adb2, metalness: 0.95, roughness: 0.25 }), b = hands[0]; if (b) { const c = [(b.lo[0] + b.hi[0]) / 2, b.lo[1] + (b.hi[1] - b.lo[1]) * 0.55, b.lo[2] + 0.012], rod = new Mesh(HG(new CylinderGeometry(0.0065, 0.008, 0.1, 16)), m), lamp = new Mesh(HG(new SphereGeometry(0.009, 16, 12)), new MeshBasicMaterial({ color: new Color(0x8fe8ff).multiplyScalar(4) })); disposables.push(lamp.material); rod.position.set(...c); rod.rotation.x = 1.2; rod.castShadow = true; lamp.position.set(c[0], c[1] + 0.02, c[2] - 0.05); rig.hang(rod, 'wr0'); rig.hang(lamp, 'wr0'); } }
  if (isGlow || body.glow === 'clothing') { const l = new PointLight(new Color().setRGB(...mixc(isGlow ? skin : cloth || skin, [1, 1, 1], 0.3)), 1.0 * H, H * 5, 2); l.position.set(0, 0.6, -0.15); parts.add(l); }
  rig.bind(); parts.scale.setScalar(H); const eyeY = eyes.length ? eyes[0].c[1] : hc[1]; let t = R() * 10;
  return {
    object, spanM: ex.has('wings') ? H * 1.5 : 0, heightM: H, eyeHeightM: eyeY * H, headM: headH * H, triangles: geos.reduce((a, ge) => a + ge.index.count / 3, 0),
    /** breathing, weight shift, and a head that looks around on its own */
    animate(dt, o) { t += dt; sharedTime.value = t % 1000; rig.animate(Math.min(dt, 0.1), o); for (const [l, open] of lids) l.rotation.x = lerp(open, -1.05, rig.blink); },
    /** height of the eyes above the floor when seated, in units of standing height */
    seatEye: eyeY - hipY * 0.44 - 0.004, setHead(v) { headGroup.visible = v; for (const m of rig.meshes) if (m.geometry === geos[1]) m.visible = v; for (const o of rig.by.head.children) o.visible = v; },
    setLook(a) { rig.lookGoal = a; rig.nextLook = 3; }, rig,
    dispose() { rig.dispose(); for (const ge of geos) ge.dispose(); material.dispose(); for (const x of disposables) x.dispose(); object.removeFromParent(); },
  };
}
let _w = {};
function wingTexture(feather) {
  const key = feather ? 'f' : 'm'; if (_w[key]) return _w[key]; const c = document.createElement('canvas'); c.width = c.height = 256; const g = c.getContext('2d'), im = g.createImageData(256, 256);
  for (let y = 0; y < 256; y++) for (let x = 0; x < 256; x++) { let v; if (feather) { const f = (y / 256) * 3; const a = Math.abs((f % 1) - 0.5) * 2; v = 0.55 + 0.35 * (1 - a) + 0.1 * Math.sin((x + a * 60) * 0.7); } else { const vein = Math.pow(1 - Math.abs(noise3(x * 0.016, y * 0.045, 1.7, 5)), 14) * 0.5 + Math.pow(1 - Math.abs(noise3(x * 0.05, y * 0.09, 4.1, 8)), 16) * 0.25; v = 0.62 + noise3(x * 0.03, y * 0.03, 0, 2) * 0.25 + vein * 0.6; } const o = (y * 256 + x) * 4, q = clamp(v, 0, 1) * 255; im.data[o] = q; im.data[o + 1] = q * (feather ? 1 : 0.93); im.data[o + 2] = q * (feather ? 1 : 0.9); im.data[o + 3] = 255; }
  g.putImageData(im, 0, 0); return (_w[key] = new CanvasTexture(c));
}
void MeshStandardMaterial;
