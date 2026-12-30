// The real solar system: physical data, J2000 mean orbital elements, IAU rotation models.
import { AU, DAY } from '../core/math.js';
import { orbitalPeriod } from './orbits.js';

const SUN_MASS = 1.98847e30;
const el = (aAU, e, i, L0, peri, node) => ({ a: aAU * AU, e, i, L0, peri, node, period: orbitalPeriod(aAU * AU, SUN_MASS) });
const moonEl = (aKm, e, i, periodDays, L0 = 0, peri = 0, node = 0) => ({ a: aKm * 1e3, e, i, L0, peri, node, period: periodDays * DAY });

// Scattering coefficients are per metre at the surface. density0 (kg/m^3) and scaleHeight drive aerodynamics.
const ATM = {
  earth: { top: 100e3, betaR: [5.8e-6, 13.5e-6, 33.1e-6], HR: 8000, betaM: 2.1e-5, HM: 1200, g: 0.76, density0: 1.225, scaleHeight: 8500, pressureBar: 1.013, soundSpeed: 340 },
  mars: { top: 90e3, betaR: [8.0e-6, 5.6e-6, 2.9e-6], HR: 11100, betaM: 6.5e-6, HM: 8000, g: 0.65, mieColor: [1.0, 0.72, 0.5], density0: 0.020, scaleHeight: 11100, pressureBar: 0.006, soundSpeed: 240 },
  venus: { top: 140e3, betaR: [3.0e-5, 3.2e-5, 2.2e-5], HR: 15900, betaM: 6e-5, HM: 9000, g: 0.7, mieColor: [1.0, 0.9, 0.65], density0: 65, scaleHeight: 15900, pressureBar: 92, soundSpeed: 410 },
  titan: { top: 400e3, betaR: [1.6e-6, 1.2e-6, 0.6e-6], HR: 40000, betaM: 1.2e-5, HM: 60000, g: 0.6, mieColor: [1.0, 0.62, 0.25], density0: 5.4, scaleHeight: 20000, pressureBar: 1.45, soundSpeed: 194 },
  jupiter: { top: 400e3, betaR: [3.0e-7, 5.0e-7, 9.0e-7], HR: 27000, betaM: 2.5e-6, HM: 20000, g: 0.7, mieColor: [1.0, 0.9, 0.75], density0: 0.16, scaleHeight: 27000, pressureBar: 1, soundSpeed: 1000 },
  saturn: { top: 500e3, betaR: [3.0e-7, 4.6e-7, 7.0e-7], HR: 59500, betaM: 2.5e-6, HM: 40000, g: 0.7, mieColor: [1.0, 0.92, 0.7], density0: 0.19, scaleHeight: 59500, pressureBar: 1, soundSpeed: 800 },
  uranus: { top: 400e3, betaR: [2.0e-7, 6.0e-7, 9.0e-7], HR: 27700, betaM: 1.5e-6, HM: 20000, g: 0.7, density0: 0.42, scaleHeight: 27700, pressureBar: 1, soundSpeed: 560 },
  neptune: { top: 400e3, betaR: [1.6e-7, 4.0e-7, 1.1e-6], HR: 19700, betaM: 1.5e-6, HM: 15000, g: 0.7, density0: 0.45, scaleHeight: 19700, pressureBar: 1, soundSpeed: 560 },
};

export const SOLAR_SYSTEM = {
  id: 'sol', name: 'Sol', real: true,
  star: {
    id: 'sun', name: 'Sun', kind: 'star', radius: 6.9634e8, mass: SUN_MASS, temperature: 5772, luminosity: 1, spectral: 'G2V',
    rot: { poleRA: 286.13, poleDec: 63.87, W0: 84.176, Wrate: 14.1844 }, surface: { type: 'star', color: 'sun_color' },
  },
  bodies: [
    { id: 'mercury', name: 'Mercury', kind: 'planet', parent: 'sun', radius: 2.4397e6, mass: 3.3011e23, orbit: el(0.38709927, 0.20563593, 7.00497902, 252.2503235, 77.45779628, 48.33076593),
      rot: { poleRA: 281.0, poleDec: 61.4, W0: 329.5469, Wrate: 6.1385025 }, surface: { type: 'textured', color: 'mercury_color', relief: 'cratered', reliefScale: 4500, roughness: 0.95 } },
    { id: 'venus', name: 'Venus', kind: 'planet', parent: 'sun', radius: 6.0518e6, mass: 4.8675e24, orbit: el(0.72333566, 0.00677672, 3.39467605, 181.9790995, 131.60246718, 76.67984255),
      rot: { poleRA: 272.76, poleDec: 67.16, W0: 160.2, Wrate: -1.4813688 }, atmosphere: ATM.venus, surface: { type: 'textured', color: 'venus_color', relief: 'volcanic', reliefScale: 5000, cloudDeck: { altitude: 55e3, color: [0.93, 0.86, 0.66], opacity: 1 } } },
    { id: 'earth', name: 'Earth', kind: 'planet', parent: 'sun', radius: 6.371e6, mass: 5.97237e24, orbit: el(1.00000261, 0.01671123, 0.00005, 100.46457166, 102.93768193, 0),
      rot: { poleRA: 0, poleDec: 90, W0: 190.147, Wrate: 360.9856235 }, atmosphere: ATM.earth,
      surface: { type: 'earth', color: 'earth_color', night: 'earth_night', height: 'earth_height', clouds: 'earth_clouds', ocean: true, seaLevel: 0 } },
    { id: 'moon', name: 'Moon', kind: 'moon', parent: 'earth', radius: 1.7374e6, mass: 7.342e22, orbit: moonEl(384400, 0.0549, 5.145, 27.321661, 218.316, 83.353, 125.045), plane: 'ecliptic',
      rot: { poleRA: 269.9949, poleDec: 66.5392, W0: 38.3213, Wrate: 13.17635815 }, surface: { type: 'moon', color: 'moon_color', height: 'moon_height', tint: [0.46, 0.45, 0.44], heightMin: -9200, heightMax: 10800, roughness: 0.97 } },
    { id: 'mars', name: 'Mars', kind: 'planet', parent: 'sun', radius: 3.3895e6, mass: 6.4171e23, orbit: el(1.52371034, 0.0933941, 1.84969142, -4.55343205, -23.94362959, 49.55953891),
      rot: { poleRA: 317.68, poleDec: 52.89, W0: 176.63, Wrate: 350.89198226 }, atmosphere: ATM.mars, surface: { type: 'mars', color: 'mars_color', height: 'mars_height', tint: [0.74, 0.8, 0.82], roughness: 0.92 } },
    { id: 'phobos', name: 'Phobos', kind: 'moon', parent: 'mars', radius: 11.1e3, mass: 1.0659e16, orbit: moonEl(9376, 0.0151, 1.08, 0.31891, 30), surface: { type: 'procedural', preset: 'asteroid' } },
    { id: 'deimos', name: 'Deimos', kind: 'moon', parent: 'mars', radius: 6.2e3, mass: 1.4762e15, orbit: moonEl(23463, 0.0003, 0.93, 1.263, 200), surface: { type: 'procedural', preset: 'asteroid' } },
    { id: 'jupiter', name: 'Jupiter', kind: 'planet', parent: 'sun', radius: 6.9911e7, mass: 1.8982e27, orbit: el(5.202887, 0.04838624, 1.30439695, 34.39644051, 14.72847983, 100.47390909),
      rot: { poleRA: 268.06, poleDec: 64.5, W0: 284.95, Wrate: 870.536 }, atmosphere: ATM.jupiter, surface: { type: 'gas', color: 'jupiter_color', oblateness: 0.0649 } },
    { id: 'io', name: 'Io', kind: 'moon', parent: 'jupiter', radius: 1.8216e6, mass: 8.9319e22, orbit: moonEl(421700, 0.0041, 0.05, 1.769, 100), surface: { type: 'procedural', preset: 'sulfur' } },
    { id: 'europa', name: 'Europa', kind: 'moon', parent: 'jupiter', radius: 1.5608e6, mass: 4.7998e22, orbit: moonEl(671034, 0.009, 0.47, 3.551, 220), surface: { type: 'procedural', preset: 'ice' } },
    { id: 'ganymede', name: 'Ganymede', kind: 'moon', parent: 'jupiter', radius: 2.6341e6, mass: 1.4819e23, orbit: moonEl(1070412, 0.0013, 0.2, 7.155, 310), surface: { type: 'procedural', preset: 'icerock' } },
    { id: 'callisto', name: 'Callisto', kind: 'moon', parent: 'jupiter', radius: 2.4103e6, mass: 1.0759e23, orbit: moonEl(1882709, 0.0074, 0.19, 16.689, 60), surface: { type: 'procedural', preset: 'darkcratered' } },
    { id: 'saturn', name: 'Saturn', kind: 'planet', parent: 'sun', radius: 5.8232e7, mass: 5.6834e26, orbit: el(9.53667594, 0.05386179, 2.48599187, 49.95424423, 92.59887831, 113.66242448),
      rot: { poleRA: 40.59, poleDec: 83.54, W0: 38.9, Wrate: 810.7939024 }, atmosphere: ATM.saturn,
      surface: { type: 'gas', color: 'saturn_color', oblateness: 0.098 }, rings: { inner: 7.45e7, outer: 1.4022e8, map: 'saturn_ring' } },
    { id: 'enceladus', name: 'Enceladus', kind: 'moon', parent: 'saturn', radius: 2.521e5, mass: 1.08e20, orbit: moonEl(237948, 0.0047, 0.02, 1.37, 150), surface: { type: 'procedural', preset: 'ice' } },
    { id: 'titan', name: 'Titan', kind: 'moon', parent: 'saturn', radius: 2.5747e6, mass: 1.3452e23, orbit: moonEl(1221870, 0.0288, 0.35, 15.945, 15), atmosphere: ATM.titan, surface: { type: 'procedural', preset: 'titan' } },
    { id: 'uranus', name: 'Uranus', kind: 'planet', parent: 'sun', radius: 2.5362e7, mass: 8.681e25, orbit: el(19.18916464, 0.04725744, 0.77263783, 313.23810451, 170.9542763, 74.01692503),
      rot: { poleRA: 257.31, poleDec: -15.18, W0: 203.81, Wrate: -501.1600928 }, atmosphere: ATM.uranus, surface: { type: 'gas', color: 'uranus_color', oblateness: 0.0229 },
      rings: { inner: 3.8e7, outer: 5.12e7, color: [0.55, 0.6, 0.62], opacity: 0.25 } },
    { id: 'neptune', name: 'Neptune', kind: 'planet', parent: 'sun', radius: 2.4622e7, mass: 1.02413e26, orbit: el(30.06992276, 0.00859048, 1.77004347, -55.12002969, 44.96476227, 131.78422574),
      rot: { poleRA: 299.36, poleDec: 43.46, W0: 253.18, Wrate: 536.3128492 }, atmosphere: ATM.neptune, surface: { type: 'gas', color: 'neptune_color', oblateness: 0.0171 } },
    { id: 'triton', name: 'Triton', kind: 'moon', parent: 'neptune', radius: 1.3534e6, mass: 2.139e22, orbit: moonEl(354759, 0.00002, 157, 5.877, 80), surface: { type: 'procedural', preset: 'ice' } },
    { id: 'pluto', name: 'Pluto', kind: 'dwarf', parent: 'sun', radius: 1.1883e6, mass: 1.303e22, orbit: el(39.48211675, 0.2488273, 17.14001206, 238.92903833, 224.06891629, 110.30393684),
      rot: { poleRA: 132.99, poleDec: -6.16, W0: 302.695, Wrate: 56.3625225 }, surface: { type: 'procedural', preset: 'icerock' } },
  ],
};

/** Named places for the "start on Earth" hangar and for test routes. Latitude/longitude in degrees. */
export const EARTH_SITES = [
  { id: 'mojave', name: 'Mojave Desert', lat: 35.05, lon: -117.6 },
  { id: 'atlantic', name: 'Mid-Atlantic Ocean', lat: 28.0, lon: -45.0 },
  { id: 'pacific', name: 'Pacific Ocean', lat: 5.0, lon: -150.0 },
  { id: 'himalaya', name: 'Himalaya', lat: 28.0, lon: 86.9, alt: 1500 },
  { id: 'sahara', name: 'Sahara', lat: 23.0, lon: 12.0 },
  { id: 'andes', name: 'Andes', lat: -16.5, lon: -69.0 },
  { id: 'antarctica', name: 'Antarctic Plateau', lat: -80.0, lon: 60.0 },
  { id: 'hawaii', name: 'Hawaii', lat: 19.6, lon: -155.5 },
  { id: 'wv', name: 'West Virginia', lat: 38.6, lon: -80.6 },
];
export const MOON_SITES = [
  { id: 'tranquility', name: 'Sea of Tranquility', lat: 0.67, lon: 23.47 },
  { id: 'tycho', name: 'Tycho Crater', lat: -43.3, lon: -11.2 },
  { id: 'southpole', name: 'South Pole-Aitken', lat: -55, lon: -170 },
  { id: 'copernicus', name: 'Copernicus Crater', lat: 9.6, lon: -20.1 },
];
export const MARS_SITES = [
  { id: 'olympus', name: 'Olympus Mons', lat: 18.65, lon: -133.8 },
  { id: 'marineris', name: 'Valles Marineris', lat: -13.35, lon: -59.2, alt: 2600, heading: 5.9 },
  { id: 'gale', name: 'Gale Crater', lat: -5.4, lon: 137.8 },
  { id: 'hellas', name: 'Hellas Basin', lat: -42.4, lon: 70.5 },
  { id: 'northpole', name: 'North Polar Cap', lat: 87, lon: 0 },
];
