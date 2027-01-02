// Pier Nineteen - the whole level as plain data, shared by the game and the light baker.
// Units are metres. +x = east, +z = south (the water). Every solid is an axis-aligned box.
export const BOUNDS = { x0: -45, x1: 45, z0: -30, z1: 25 };
export const PROBE = { x0: -47, y0: 0.0, z0: -32, nx: 94, ny: 10, nz: 60, s: 1 };
export const SUNS = {
  dusk:  { dir: [-0.66, 0.36, 0.66], col: [1.0, 0.62, 0.34], power: 7.2 },
  day:   { dir: [-0.42, 0.78, 0.46], col: [1.0, 0.93, 0.82], power: 7.5 },
  storm: { dir: [-0.5, 0.8, 0.3],    col: [0.6, 0.7, 0.8],   power: 0.0 },
};
export const solids = [];      // {x0,x1,y0,y1,z0,z1,mat,tint,vis,nav,sound}
export const containers = [];  // drawn as corrugated steel
export const props = [];       // {type,x,y,z,r,...} detailed dressing
export const lamps = [];       // {x,y,z,col,p}
export const signs = [];       // wall / ground decals {k,x,y,z,w,h,face}
export const spawns = { a: [], b: [] };
export const zones = [];
export const pickups = [];

const C = {
  red: [0.30, 0.045, 0.03], blue: [0.035, 0.10, 0.20], green: [0.045, 0.14, 0.085], grey: [0.26, 0.27, 0.27],
  orange: [0.42, 0.13, 0.025], white: [0.52, 0.52, 0.49], teal: [0.03, 0.17, 0.18], yellow: [0.50, 0.30, 0.03],
  steel: [0.13, 0.145, 0.155], dark: [0.05, 0.055, 0.06], cream: [0.48, 0.44, 0.35], conc: [1, 1, 1],
};
export { C as COLORS };

export function box(x0, x1, y0, y1, z0, z1, mat = 'wall', tint = C.conc, o = {}) {
  const b = { x0, x1, y0, y1, z0, z1, mat, tint, vis: true, ...o };
  b.sound = o.sound || ({ wall: 'stone', yard: 'stone', paint: 'metal', wood: 'wood', cloth: 'soft', glass: 'glass' })[mat] || 'stone';
  solids.push(b); return b;
}
const vis = (x0, x1, y0, y1, z0, z1, mat, tint, o = {}) => { props.push({ type: 'box', x0, x1, y0, y1, z0, z1, mat, tint, ...o }); };

// -------- shipping containers (6.06 m and 12.19 m)
const W = 2.44, H = 2.59;
function cont(x, z, dir, len, col, lvl = 0, o = {}) {
  const L = len === 40 ? 12.19 : 6.06, hx = dir === 'x' ? L / 2 : W / 2, hz = dir === 'x' ? W / 2 : L / 2, y = lvl * H;
  containers.push({ x, y, z, dir, L, col: C[col], open: !!o.open, brand: o.brand ?? (containers.length % 4), flip: !!o.flip });
  const t = { vis: false, sound: 'metal', mat: 'paint', tint: C[col] };
  if (!o.open) box(x - hx, x + hx, y, y + H, z - hz, z + hz, 'paint', C[col], t);
  else {
    box(x - hx, x + hx, y, y + .14, z - hz, z + hz, 'wood', C.conc, { ...t, sound: 'wood' });
    box(x - hx, x + hx, y + H - .12, y + H, z - hz, z + hz, 'paint', C[col], t);
    if (dir === 'x') { box(x - hx, x + hx, y, y + H, z - hz, z - hz + .1, 'paint', C[col], t); box(x - hx, x + hx, y, y + H, z + hz - .1, z + hz, 'paint', C[col], t); }
    else { box(x - hx, x - hx + .1, y, y + H, z - hz, z + hz, 'paint', C[col], t); box(x + hx - .1, x + hx, y, y + H, z - hz, z + hz, 'paint', C[col], t); }
  }
}
// boundary stacks, west and east
for (const s of [-1, 1]) {
  const cs = s < 0 ? ['blue', 'grey', 'red', 'green'] : ['orange', 'teal', 'white', 'blue'];
  [-22.5, -9.9, 2.7, 15.3].forEach((z, i) => { cont(s * 44.4, z, 'z', 40, cs[i]); cont(s * 44.4, z + (i % 2 ? .35 : -.2), 'z', 40, cs[(i + 1) % 4], 1); if (i !== 1) cont(s * 44.5, z, 'z', 40, cs[(i + 2) % 4], 2); });
}
// middle yard
cont(-29, -8.4, 'x', 40, 'red'); cont(-31.5, -8.4, 'x', 20, 'white', 1);
cont(-32.5, 1.2, 'z', 20, 'blue'); cont(-32.5, 1.3, 'z', 20, 'green', 1);
cont(-22, 3.2, 'x', 40, 'teal', 0, { open: true }); cont(-22, 3.1, 'x', 40, 'orange', 1);
cont(-12.5, -5.2, 'z', 20, 'grey'); cont(-12.4, -5.2, 'z', 20, 'red', 1);
cont(-5, 5.0, 'x', 20, 'green');
cont(3.5, -7.4, 'x', 40, 'blue', 0, { open: true }); cont(6.4, -7.4, 'x', 20, 'cream', 1);
cont(13.5, 2.2, 'z', 20, 'orange'); cont(13.5, 2.0, 'z', 20, 'blue', 1);
cont(22, -5.4, 'x', 40, 'white'); cont(24.8, -5.4, 'x', 20, 'red', 1);
cont(24, 4.6, 'x', 40, 'green', 0, { open: true }); cont(21, 4.7, 'x', 20, 'grey', 1);
cont(33.5, -1.4, 'z', 20, 'red'); cont(33.6, -1.3, 'z', 20, 'teal', 1);
// quay lane
cont(-31, 14.6, 'x', 20, 'orange'); cont(-18.5, 13.2, 'z', 20, 'grey'); cont(-18.5, 13.4, 'z', 20, 'blue', 1);
cont(-6, 18.4, 'x', 40, 'red'); cont(-3, 18.4, 'x', 20, 'green', 1); cont(7.5, 13.8, 'z', 20, 'white');
cont(14.5, 20.4, 'x', 20, 'teal');

// -------- warehouse "Cold store 4"
const X0 = -20, X1 = 20, Z0 = -29, Z1 = -12, WH = 7.2, T = .3, wt = [.92, .93, .9];
const wallX = (z, x0, x1, y0, y1, o) => box(x0, x1, y0, y1, z, z + T, 'wall', wt, o);
const wallZ = (x, z0, z1, y0, y1, o) => box(x, x + T, y0, y1, z0, z1, 'wall', wt, o);
// north
wallX(Z0 - T, X0, X1, 0, WH);
// south, two roller doors + a person door + a window band
const doors = [[-15, -10.6, 4.1], [-2.2, -.9, 2.3], [9, 13.4, 4.1]]; let px = X0;
for (const [a, b, h] of doors) { wallX(Z1, px, a, 0, 4.6); wallX(Z1, a, b, h, 4.6); px = b; }
wallX(Z1, px, X1, 0, 4.6); wallX(Z1, X0, X1, 6.0, WH);
for (let x = X0; x <= X1; x += 4) wallX(Z1, Math.max(X0, x - .25), Math.min(X1, x + .25), 4.6, 6.0);
// west / east
for (const x of [X0 - T, X1]) { wallZ(x, Z0 - T, -22.4, 0, WH); wallZ(x, -22.4, -19, 3.1, WH); wallZ(x, -19, Z1 + T, 0, WH); }
// roof with skylight slots
const slots = [-16, -8, 0, 8, 16]; px = X0 - .5;
for (const s of slots) { box(px, s - 1, WH, WH + .22, Z0 - .5, Z1 + .5, 'paint', C.steel); px = s + 1; }
box(px, X1 + .5, WH, WH + .22, Z0 - .5, Z1 + .5, 'paint', C.steel);
for (const s of slots) { box(s - 1, s + 1, WH, WH + .22, Z0 - .5, -27, 'paint', C.steel); box(s - 1, s + 1, WH, WH + .22, -14, Z1 + .5, 'paint', C.steel); props.push({ type: 'skylight', x: s, y: WH + .1, z0: -27, z1: -14 }); }
// columns + trusses
for (const x of [-12, -4, 4, 12]) { box(x - .16, x + .16, 0, WH, -20.66, -20.34, 'paint', C.yellow, { wear: .5 }); props.push({ type: 'truss', x, z0: Z0, z1: Z1, y: WH - .75 }); }
// mezzanine and stairs
box(X0, 3, 3.0, 3.2, Z0, -24.6, 'paint', C.steel); for (const x of [-16, -10, -4, 2.8]) box(x - .1, x + .1, 0, 3, -24.85, -24.65, 'paint', C.steel);
for (let i = 0; i < 10; i++) box(3 + i * .46, 3.46 + i * .46, 0, 3.2 - i * .32, -28.4, -26.6, 'wall', wt);
for (const [a, b] of [[X0, -13], [-11, 3]]) { box(a, b, 3.2, 4.15, -24.72, -24.62, 'paint', C.yellow, { vis: false, thin: true }); props.push({ type: 'rail', x0: a, x1: b, y: 3.2, z: -24.67 }); }
box(2.95, 3.05, 3.2, 4.15, -26.5, -24.6, 'paint', C.yellow, { vis: false, thin: true }); props.push({ type: 'rail', x0: 3, x1: 3, z: -26.5, z1: -24.65, y: 3.2 });
// racking inside
function rack(x, z, n) { const L = n * 2.7; for (let i = 0; i < n; i++) for (let l = 0; l < 2; l++) if ((i * 7 + l * 3 + Math.round(x)) % 4) { const cx = x - L / 2 + 1.35 + i * 2.7, y = .12 + l * 1.75; box(cx - 1.05, cx + 1.05, y, y + 1.15, z - .48, z + .48, 'wood', [.95, .85, .7], { vis: false }); props.push({ type: 'crate', x: cx, y, z, w: 2.1, h: 1.15, d: .96, s: i + l }); } props.push({ type: 'rack', x, z, L, h: 4.1 }); for (let i = 0; i <= n; i++) box(x - L / 2 + i * 2.7 - .05, x - L / 2 + i * 2.7 + .05, 0, 4.1, z - .5, z + .5, 'paint', C.blue, { vis: false, sound: 'metal', thin: true }); }
rack(-13.2, -17.2, 3); rack(5.5, -17.2, 3); rack(13.5, -23.6, 3); rack(-7.6, -22.3, 2);

// -------- harbour office, east quay
const ox0 = 24, ox1 = 34, oz0 = 12, oz1 = 19.4, ow = [1.0, .97, .88];
const oX = (z, a, b, y0, y1) => box(a, b, y0, y1, z, z + .22, 'wall', ow), oZ = (x, a, b, y0, y1) => box(x, x + .22, y0, y1, a, b, 'wall', ow);
oX(oz0, ox0, 26.2, 0, 3); oX(oz0, 26.2, 27.5, 2.25, 3); oX(oz0, 27.5, 29.2, 0, 3); oX(oz0, 29.2, 32.4, 0, 1.0); oX(oz0, 29.2, 32.4, 2.3, 3); oX(oz0, 32.4, ox1, 0, 3);
oX(oz1, ox0, 25.2, 0, 3); oX(oz1, 25.2, 28.6, 0, 1.0); oX(oz1, 25.2, 28.6, 2.3, 3); oX(oz1, 28.6, 31, 0, 3); oX(oz1, 31, 32.3, 2.25, 3); oX(oz1, 32.3, ox1 + .22, 0, 3);
oZ(ox0, oz0, 14.2, 0, 3); oZ(ox0, 14.2, 17, 0, 1.0); oZ(ox0, 14.2, 17, 2.3, 3); oZ(ox0, 17, oz1, 0, 3); oZ(ox1, oz0, oz1, 0, 3);
box(ox0 - .15, ox1 + .37, 3, 3.22, oz0 - .15, oz1 + .37, 'wall', [.8, .8, .8]);
for (const [a, b, c, d] of [[ox0 - .1, ox1 + .3, oz0 - .1, oz0 + .1], [ox0 - .1, ox0 + .1, oz0, oz1 + .3], [ox0 + .1, ox1 + .3, oz1 + .12, oz1 + .32]]) box(a, b, 3.22, 4.05, c, d, 'wall', ow);
box(ox1 + .1, ox1 + .3, 3.22, 4.05, oz0, 16.4, 'wall', ow);
for (let i = 0; i < 10; i++) box(ox1 + .37, ox1 + 1.7, 0, 3.22 - i * .322, 18.9 - i * .46 - .46, 18.9 - i * .46, 'paint', C.steel);
box(28.4, 31.4, 0, .8, 15.2, 16.1, 'wood', [.7, .6, .5]); box(33.2, 33.95, 0, 1.9, 13, 15.6, 'paint', C.grey);
// -------- gantry crane legs
for (const x of [-26, -10]) for (const z of [10.2, 22.4]) { box(x - .55, x + .55, 0, 26, z - .45, z + .45, 'paint', C.orange, { wear: .35 }); box(x - 1.5, x + 1.5, 0, 1.15, z - .6, z + .6, 'paint', C.yellow, { wear: .6 }); }
// -------- truck in the middle
box(-3.4, 6.2, .95, 1.25, -2.3, .1, 'paint', C.dark, { vis: false }); box(-3.2, 2.9, 1.25, 1.25 + H, -2.32, .12, 'paint', C.cream, { vis: false });
containers.push({ x: -.15, y: 1.25, z: -1.1, dir: 'x', L: 6.06, col: C.cream, open: false, brand: 1 });
box(6.3, 8.6, .45, 3.0, -2.3, .1, 'paint', C.red, { vis: false }); box(-3.4, -.6, 0, .95, -2.3, .1, 'paint', C.dark, { vis: false }); box(4.2, 6.2, 0, .95, -2.3, .1, 'paint', C.dark, { vis: false });
props.push({ type: 'truck', x: 0, z: -1.1 });
// -------- cover
const jersey = (x, z, d, n = 1) => { for (let i = 0; i < n; i++) { const a = (i - (n - 1) / 2) * 3.05, cx = d === 'x' ? x + a : x, cz = d === 'x' ? z : z + a; d === 'x' ? box(cx - 1.5, cx + 1.5, 0, .95, cz - .28, cz + .28, 'wall', C.conc, { vis: false }) : box(cx - .28, cx + .28, 0, .95, cz - 1.5, cz + 1.5, 'wall', C.conc, { vis: false }); props.push({ type: 'jersey', x: cx, z: cz, d }); } };
jersey(-37.2, -3, 'z', 2); jersey(37.4, 5, 'z', 2); jersey(-25, 20.2, 'x', 2); jersey(2.5, 23.0, 'x', 2); jersey(18.5, 11.4, 'z'); jersey(-36, 9.5, 'x'); jersey(17.8, -9.6, 'x'); jersey(37.5, -12, 'x'); jersey(-37.4, -14, 'x'); jersey(-20.4, -3.4, 'z');
const crate = (x, z, w, h, d, y = 0, s = 0) => { box(x - w / 2, x + w / 2, y, y + h, z - d / 2, z + d / 2, 'wood', C.conc, { vis: false }); props.push({ type: 'crate', x, y, z, w, h, d, s }); };
crate(-20.6, -9.6, 1.3, 1.25, 1.3); crate(-9.3, -9.9, 1.6, 1.3, 1.3, 0, 1); crate(-8.2, .6, 1.3, 1.25, 1.3, 0, 2); crate(-35.2, -11.2, 1.3, 1.25, 1.3, 0, 1); crate(29.6, .6, 1.6, 1.3, 1.3, 0, 3); crate(16.6, 6.8, 1.3, 1.25, 1.3, 0, 2); crate(-12.9, 12.3, 1.3, 1.25, 1.3, 0, 1); crate(1.2, 12.2, 1.6, 1.3, 1.3, 0, 2); crate(20.2, 15.0, 1.3, 1.25, 1.3); crate(30.4, -9.9, 1.6, 1.3, 1.3, 0, 1); crate(10.4, -2.6, 1.2, 1.2, 1.2, 0, 3); crate(-26.2, -2.3, 1.3, 1.25, 1.3, 0, 1);
crate(-16.5, -14.2, 1.3, 1.25, 1.3); crate(-.4, -15.5, 1.5, 1.3, 1.5, 0, 1); crate(.9, -21.4, 1.3, 1.25, 1.3, 0, 2); crate(17.6, -15.4, 1.5, 1.3, 1.3, 0, 3); crate(-17.4, -21.6, 1.3, 1.25, 1.3, 0, 2); crate(8.6, -22.6, 1.3, 1.2, 1.3, 0, 1); crate(-8, -26.4, 1.3, 1.1, 1.1, 3.2, 1);
const drums = (x, z, n) => { box(x - .31 * (n > 1 ? 2 : 1), x + .31 * (n > 1 ? 2 : 1), 0, .9, z - .31 * (n > 2 ? 2 : 1), z + .31 * (n > 2 ? 2 : 1), 'paint', C.blue, { vis: false, sound: 'metal' }); for (let i = 0; i < n; i++) props.push({ type: 'drum', x: x + (n > 1 ? (i % 2 ? .31 : -.31) : 0), z: z + (n > 2 ? (i > 1 ? .31 : -.31) : 0), s: i }); };
drums(-15.3, -1.1, 4); drums(18.4, -2.9, 3); drums(-24.4, 11.6, 4); drums(36.6, 16.5, 4); drums(-18.9, -25.6, 2); drums(18.6, -27.6, 4); drums(10.6, 10.8, 2); drums(-38.6, 18, 4); drums(21.8, 21.6, 3);
const reel = (x, z) => { box(x - .85, x + .85, 0, 1.7, z - .5, z + .5, 'wood', C.conc, { vis: false }); props.push({ type: 'reel', x, z }); }; reel(-14.4, 22.2); reel(29.4, 22.3); reel(-34.6, 21.5);
const bags = (x, z, d) => { const a = d === 'x' ? 1.25 : .32, b = d === 'x' ? .32 : 1.25; box(x - a, x + a, 0, 1.0, z - b, z + b, 'cloth', C.conc, { vis: false }); props.push({ type: 'bags', x, z, d }); }; bags(-13.4, 6.9, 'x'); bags(8.2, 7.4, 'x'); bags(-27.6, 7.4, 'z'); bags(30.5, 8.6, 'x'); bags(0, -11.0, 'x');
// forklift
box(13.4, 15.6, 0, 1.15, -19.1, -17.9, 'paint', C.yellow, { vis: false }); props.push({ type: 'forklift', x: 14.5, z: -18.5 });
// -------- perimeter
box(-46, X0 - T, 0, 3.4, -30.4, -30, 'wall'); box(X1 + T, 46, 0, 3.4, -30.4, -30, 'wall'); // north walls
box(-46, 46, 0, .32, 24.5, 25, 'wall', [.9, .8, .4]);        // quay kerb
const inv = { vis: false, clip: true }; box(-47, 47, 0, 40, 25, 26, 'wall', C.conc, inv); box(-47, 47, 3.4, 40, -31, -30, 'wall', C.conc, inv); box(-46.5, -45.6, 0, 40, -31, 26, 'wall', C.conc, inv); box(45.6, 46.5, 0, 40, -31, 26, 'wall', C.conc, inv);
for (let x = -40; x <= 40; x += 10) props.push({ type: 'bollard', x, z: 24.1 }), box(x - .25, x + .25, 0, .6, 23.9, 24.35, 'paint', C.dark, { vis: false, sound: 'metal' });
for (const x of [-43, 43]) for (const z of [21.8, 23.4]) box(x - 1.6, x + 1.6, 0, 2.2, z, z + 1.2, 'wall', C.conc);
// -------- lights
for (const x of [-12, -4, 4, 12]) for (const z of [-24.0, -15.6]) { lamps.push({ x: x + 4 > 16 ? x - 4 : x + 4, y: 5.9, z, col: [1, .86, .66], p: 13 }); }
for (const x of [26.8, 31.4]) lamps.push({ x, y: 2.85, z: 15.8, col: [1, .84, .62], p: 7 });
lamps.push({ x: -14, y: 2.8, z: -26.8, col: [.75, .9, 1], p: 5 }, { x: -3, y: 2.8, z: -26.8, col: [.75, .9, 1], p: 5 });
lamps.push({ x: -22, y: 2.35, z: 3.2, col: [1, .55, .25], p: 2.6 }, { x: 24, y: 2.35, z: 4.6, col: [1, .55, .25], p: 2.6 }, { x: 3.5, y: 2.35, z: -7.4, col: [1, .55, .25], p: 2.6 });
lamps.push({ x: -12.8, y: 4.35, z: -11.3, col: [1, .7, .4], p: 6, wall: 1 }, { x: 11.2, y: 4.35, z: -11.3, col: [1, .7, .4], p: 6, wall: 1 });
// -------- decals
for (const [x, z, w, h, k] of [[-38, 0, 5, 5, 'bayA'], [38, 0, 5, 5, 'bayB'], [-17, 8.6, 6, 1.5, 'arrow'], [18, 8.8, 6, 1.5, 'arrow'], [-9, 8.6, 3, 3, 'oil'], [3, 3.1, 4, 4, 'oil'], [27, -11.5 + 2.5, 4, 4, 'oil'], [-24, -5, 3, 3, 'oil'], [-4, -18.6, 5, 5, 'oil'], [10, 17.5, 4, 4, 'oil'], [-36, 15, 4, 4, 'oil']]) signs.push({ k, x, y: .012, z, w, h, face: 'y' });
signs.push({ k: 'store', x: -5.8, y: 3.4, z: Z1 + T + .012, w: 5.2, h: 1.5, face: 'z' }, { k: 'hazard', x: -15.35, y: 1.2, z: Z1 + T + .012, w: .5, h: 2.4, face: 'z' }, { k: 'hazard', x: -10.25, y: 1.2, z: Z1 + T + .012, w: .5, h: 2.4, face: 'z' }, { k: 'hazard', x: 8.65, y: 1.2, z: Z1 + T + .012, w: .5, h: 2.4, face: 'z' }, { k: 'hazard', x: 13.75, y: 1.2, z: Z1 + T + .012, w: .5, h: 2.4, face: 'z' }, { k: 'notice', x: 1, y: 1.7, z: Z1 + T + .012, w: 1, h: 1.3, face: 'z' }, { k: 'office', x: 28.4, y: 2.66, z: oz0 - .012, w: 1.7, h: .5, face: '-z' }, { k: 'notice', x: -5, y: 1.7, z: Z0 + .012, w: 1, h: 1.3, face: 'z' }, { k: 'graf', x: 6, y: 1.9, z: Z0 + .012 + .0, w: 0, h: 0, face: 'z' });
// -------- spawns / zones
for (let i = 0; i < 8; i++) { spawns.a.push([-40.5 + (i % 2) * 1.9, -25 + Math.floor(i / 2) * 11 + (i % 2) * 2]); spawns.b.push([40.5 - (i % 2) * 1.9, -25 + Math.floor(i / 2) * 11 + (i % 2) * 2]); }
spawns.a.push([-28, -25], [-24, -18], [-38, 7], [-30, 18.5]); spawns.b.push([28, -25], [24, -18], [38, 9], [38, 20]);
zones.push({ name: 'Cold store', x: -2, z: -18.8, r: 4.6, y: 0 }, { name: 'Flatbed', x: 1.5, z: 2.6, r: 4.4, y: 0 }, { name: 'Crane', x: -14.5, z: 17.2, r: 4.4, y: 0 }, { name: 'Harbour office', x: 29, z: 15.8, r: 4.6, y: 0 }, { name: 'Red stack', x: -27, z: -4.2, r: 4.2, y: 0 });
// callouts shown under the compass
export const areas = [['Cold store', -20, 20, -30, -12], ['Harbour office', 23, 36, 11, 20], ['Flatbed', -6, 11, -12, 4], ['Crane quay', -30, 2, 9, 26], ['East quay', 2, 46, 8, 26], ['West gate', -46, -34, -31, 26], ['East gate', 34, 46, -31, 26], ['Red stack', -34, -14, -12, 9], ['Green row', 11, 34, -12, 9]];

// -------- ray helpers, used by bullets, sight lines and the baker
const BK = 4, GX = Math.ceil(96 / BK), GZ = Math.ceil(62 / BK), grid = Array.from({ length: GX * GZ }, () => []);
export const real = solids.filter(b => !b.clip);
for (const b of real) for (let i = Math.max(0, Math.floor((b.x0 + 48) / BK)); i <= Math.min(GX - 1, Math.floor((b.x1 + 48) / BK)); i++) for (let k = Math.max(0, Math.floor((b.z0 + 33) / BK)); k <= Math.min(GZ - 1, Math.floor((b.z1 + 33) / BK)); k++) grid[k * GX + i].push(b);
let stamp = 0; const res = { t: 0, b: null, ax: 0, s: 1 };
export function ray(ox, oy, oz, dx, dy, dz, max) {
  stamp++; res.t = max; res.b = null; const ix = 1 / (dx || 1e-9), iy = 1 / (dy || 1e-9), iz = 1 / (dz || 1e-9);
  let i = Math.floor((ox + 48) / BK), k = Math.floor((oz + 33) / BK); const si = dx > 0 ? 1 : -1, sk = dz > 0 ? 1 : -1;
  let tx = ((i + (si > 0 ? 1 : 0)) * BK - 48 - ox) * ix, tz = ((k + (sk > 0 ? 1 : 0)) * BK - 33 - oz) * iz; const ex = Math.abs(BK * ix), ez = Math.abs(BK * iz); let t = 0;
  while (t <= res.t && i >= 0 && k >= 0 && i < GX && k < GZ) {
    for (const b of grid[k * GX + i]) {
      if (b.stamp === stamp) continue; b.stamp = stamp;
      let a = (b.x0 - ox) * ix, c = (b.x1 - ox) * ix, n = 0, f, ax = 0; if (a > c) { f = a; a = c; c = f; } n = a; let m = c;
      a = (b.y0 - oy) * iy; c = (b.y1 - oy) * iy; if (a > c) { f = a; a = c; c = f; } if (a > n) { n = a; ax = 1; } if (c < m) m = c;
      a = (b.z0 - oz) * iz; c = (b.z1 - oz) * iz; if (a > c) { f = a; a = c; c = f; } if (a > n) { n = a; ax = 2; } if (c < m) m = c;
      if (m >= n && n > 0 && n < res.t) { res.t = n; res.b = b; res.ax = ax; res.s = ax === 0 ? -si : ax === 1 ? (dy > 0 ? -1 : 1) : -sk; }
    }
    if (tx < tz) { t = tx; tx += ex; i += si; } else { t = tz; tz += ez; k += sk; }
  }
  if (dy < 0) { const g = -oy * iy; if (g > 0 && g < res.t) { res.t = g; res.b = GROUND; res.ax = 1; res.s = 1; } }
  return res;
}
export const GROUND = { mat: 'yard', sound: 'stone', tint: [1, 1, 1], ground: true };
export const inside = (x, y, z) => { for (const b of real) if (x > b.x0 && x < b.x1 && y > b.y0 && y < b.y1 && z > b.z0 && z < b.z1) return b; return null; };
