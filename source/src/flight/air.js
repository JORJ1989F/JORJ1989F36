// Air by height, from published models. Returns temperature (K), pressure (Pa), density (kg/m^3) and speed of sound (m/s).
// Earth: U.S. Standard Atmosphere 1976 (layers to 86 km, tabulated values above). Mars: NASA Glenn model from Mars Global Surveyor
// data. Venus and Titan: tabulated probe-based reference values. Everything else: a simple exponential fall-off.
const G = 9.80665, RA = 287.0528, LAYERS = [];
{ let T = 288.15, p = 101325; for (const [h0, L, h1] of [[0, -0.0065, 11e3], [11e3, 0, 20e3], [20e3, 0.001, 32e3], [32e3, 0.0028, 47e3], [47e3, 0, 51e3], [51e3, -0.0028, 71e3], [71e3, -0.002, 84852]]) { LAYERS.push([h0, h1, T, p, L]); const T1 = T + L * (h1 - h0); p *= L === 0 ? Math.exp((-G * (h1 - h0)) / (RA * T)) : Math.pow(T1 / T, -G / (RA * L)); T = T1; } }
const HIGH = [[86e3, 186.87, 6.958e-6], [90e3, 186.87, 3.416e-6], [100e3, 195.08, 5.604e-7], [110e3, 240, 9.708e-8], [120e3, 360, 2.222e-8], [150e3, 634.39, 2.076e-9], [200e3, 854.56, 2.541e-10], [300e3, 976.01, 1.916e-11], [400e3, 995.83, 2.803e-12], [500e3, 999.24, 5.215e-13], [1000e3, 1000, 3.561e-15]];
const VENUS = [[0, 735, 92.10e5], [5e3, 697, 66.65e5], [10e3, 658, 47.39e5], [20e3, 581, 22.52e5], [30e3, 496, 9.851e5], [40e3, 416, 3.501e5], [50e3, 348, 1.066e5], [60e3, 263, 0.2357e5], [70e3, 230, 3690], [80e3, 197, 476], [90e3, 169, 37.36], [100e3, 175, 2.66], [140e3, 220, 1e-4]];
const TITAN = [[0, 93.7, 146.7e3], [5e3, 88.5, 112.5e3], [10e3, 83.0, 85e3], [20e3, 75.2, 47e3], [40e3, 70.5, 12.6e3], [60e3, 81, 3.8e3], [80e3, 120, 1.7e3], [100e3, 142, 975], [200e3, 172, 70], [400e3, 160, 0.6]];
const row = (t, h) => { let i = 0; while (i < t.length - 2 && h > t[i + 1][0]) i++; const a = t[i], b = t[i + 1], k = Math.min(1.5, Math.max(0, (h - a[0]) / (b[0] - a[0]))); return [a[1] + (b[1] - a[1]) * k, a[2] * Math.pow(b[2] / a[2], k)]; };

/** Earth, by geometric height in metres. */
export function standardAtmosphere(z, out = {}) {
  if (z >= 86e3) { const [T, rho] = row(HIGH, z); out.T = T; out.rho = rho; out.p = rho * RA * T; out.a = Math.sqrt(1.4 * RA * Math.min(T, 200)); return out; }
  const h = (6356766 * z) / (6356766 + z); let l = LAYERS[0]; for (const q of LAYERS) if (h >= q[0]) l = q; const T = l[2] + l[4] * (h - l[0]);
  out.T = T; out.p = l[3] * (l[4] === 0 ? Math.exp((-G * (h - l[0])) / (RA * T)) : Math.pow(T / l[2], -G / (RA * l[4]))); out.rho = out.p / (RA * T); out.a = Math.sqrt(1.4 * RA * T); return out;
}
export function marsAtmosphere(h, out = {}) {
  const C = h > 7000 ? -23.4 - 0.00222 * h : -31 - 0.000998 * h, T = Math.max(C + 273.1, 110); out.T = T; out.p = 699 * Math.exp(-0.00009 * h); out.rho = out.p / (192.1 * T); out.a = Math.sqrt(1.29 * 188.9 * T); return out;
}
const table = (t, R, g) => (h, out = {}) => { const [T, p] = row(t, h); out.T = T; out.p = p; out.rho = p / (R * T); out.a = Math.sqrt(g * R * T); return out; };
export const venusAtmosphere = table(VENUS, 191.4, 1.2), titanAtmosphere = table(TITAN, 290, 1.4);
const BY = { earth: standardAtmosphere, mars: marsAtmosphere, venus: venusAtmosphere, titan: titanAtmosphere };

/** def: body definition with .atmosphere; h: metres above its reference surface. */
export function airAt(def, h, out = {}) {
  const a = def.atmosphere; if (!a) { out.T = 0; out.p = 0; out.rho = 0; out.a = 0; return out; } const f = BY[def.id];
  if (f) return f(Math.max(h, def.id === 'mars' ? -8500 : -450), out);
  const k = Math.exp(-Math.max(h, 0) / a.scaleHeight); out.rho = (a.density0 || 1) * k; out.p = (a.pressureBar || 1) * 1e5 * k; out.a = a.soundSpeed || 340; out.T = 0; return out;
}

/** Continuous random gusts with the statistics of real turbulence (Dryden model): each axis forgets itself over L/V seconds. */
export class Gusts {
  constructor(seed = 1) { this.s = seed >>> 0 || 1; this.u = 0; this.v = 0; this.w = 0; }
  _n() { let t = 0; for (let i = 0; i < 6; i++) { this.s = (Math.imul(this.s, 1664525) + 1013904223) >>> 0; t += this.s / 4294967296; } return (t - 3) * 1.414; }
  /** V: airspeed; h: height above ground; wind: wind speed. */
  update(dt, V, h, wind, extra = 1) {
    const low = Math.min(Math.max(h, 3), 300), s = Math.min(3.2, 0.1 * wind + 0.12) * extra * (h > 2000 ? Math.max(0.25, 1 - (h - 2000) / 9000) : 1), Lh = low / Math.pow(0.177 + 0.0027 * low, 1.2), sh = s / Math.pow(0.177 + 0.0027 * low, 0.4), sp = Math.max(V, 3);
    const one = (g, L, q) => { const k = Math.min(1, (sp / Math.max(L, 5)) * dt); return g * (1 - k) + q * Math.sqrt(2 * k) * this._n(); };
    this.u = one(this.u, Lh, Math.min(sh, 4)); this.v = one(this.v, Lh, Math.min(sh, 4)); this.w = one(this.w, low, s); return this;
  }
}
/** Extra drag near the speed of sound, as a multiple of the low-speed value. */
export const waveDrag = (M) => (M < 0.75 ? 1 : M < 1.08 ? 1 + 1.55 * Math.pow((M - 0.75) / 0.33, 2) : 1 + 1.55 / Math.pow(M / 1.08, 1.15));
