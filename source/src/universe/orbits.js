// Orbital mechanics and body orientation. Pure math (uses three's double-precision vector classes).
import { Vector3, Quaternion, Matrix4 } from 'three';
import { AU, DEG, DAY, G } from '../core/math.js';

const EPS = 23.4392911 * DEG;
export const J2000_MS = Date.UTC(2000, 0, 1, 12, 0, 0);
export const secondsSinceJ2000 = (date = new Date()) => (date.getTime() - J2000_MS) / 1000;

/** Equatorial (J2000) unit vector from RA/Dec degrees, in kit axes (X equinox, Y ecliptic north). */
export function radecToKit(raDeg, decDeg, out = new Vector3()) {
  const ra = raDeg * DEG, dec = decDeg * DEG;
  const x = Math.cos(dec) * Math.cos(ra), y = Math.cos(dec) * Math.sin(ra), z = Math.sin(dec);
  const ye = y * Math.cos(EPS) + z * Math.sin(EPS), ze = -y * Math.sin(EPS) + z * Math.cos(EPS);
  return out.set(x, ze, -ye);
}
/** Inverse of radecToKit: returns {ra, dec} in degrees for a direction. */
export function kitToRadec(v) {
  const n = v.clone().normalize();
  const xe = n.x, ye = -n.z, ze = n.y;
  const y = ye * Math.cos(EPS) - ze * Math.sin(EPS), z = ye * Math.sin(EPS) + ze * Math.cos(EPS);
  return { ra: ((Math.atan2(y, xe) / DEG) + 360) % 360, dec: Math.asin(z) / DEG };
}

export function solveKepler(M, e) {
  M = ((M + Math.PI) % (2 * Math.PI) + 2 * Math.PI) % (2 * Math.PI) - Math.PI;
  let E = e < 0.8 ? M : Math.PI * Math.sign(M || 1);
  for (let i = 0; i < 12; i++) {
    const d = (E - e * Math.sin(E) - M) / (1 - e * Math.cos(E));
    E -= d;
    if (Math.abs(d) < 1e-12) break;
  }
  return E;
}

/**
 * Position (metres, kit axes) of an orbiting body relative to its parent.
 * el: { a (m), e, i, node, peri (longitude of periapsis), L0 (mean longitude at epoch), period (s) } angles in degrees.
 * planeQuat rotates the reference plane (identity = ecliptic).
 */
export function orbitPosition(el, t, out = new Vector3(), planeQuat = null) {
  const n = (2 * Math.PI) / el.period;
  const M = (el.L0 - el.peri) * DEG + n * t;
  const E = solveKepler(M, el.e);
  const xp = el.a * (Math.cos(E) - el.e), yp = el.a * Math.sqrt(1 - el.e * el.e) * Math.sin(E);
  const w = (el.peri - el.node) * DEG, O = el.node * DEG, i = el.i * DEG;
  const cw = Math.cos(w), sw = Math.sin(w), cO = Math.cos(O), sO = Math.sin(O), ci = Math.cos(i), si = Math.sin(i);
  const x = (cw * cO - sw * sO * ci) * xp + (-sw * cO - cw * sO * ci) * yp;
  const y = (cw * sO + sw * cO * ci) * xp + (-sw * sO + cw * cO * ci) * yp;
  const z = (sw * si) * xp + (cw * si) * yp;
  out.set(x, z, -y);                    // ecliptic -> kit axes
  if (planeQuat) out.applyQuaternion(planeQuat);
  return out;
}

export const orbitalPeriod = (a, parentMass) => 2 * Math.PI * Math.sqrt((a * a * a) / (G * parentMass));
export const circularSpeed = (r, mass) => Math.sqrt((G * mass) / r);
export const escapeSpeed = (r, mass) => Math.sqrt((2 * G * mass) / r);
export const surfaceGravity = (mass, radius) => (G * mass) / (radius * radius);

const _q = new Vector3(), _x = new Vector3(), _z = new Vector3(), _m = new Matrix4();
/**
 * Body-fixed -> universe rotation at time t.
 * rot: { poleRA, poleDec, W0, Wrate (deg/day) } following the IAU convention.
 * Body axes: +X prime meridian on the equator, +Y north pole, -Z longitude 90 E.
 */
export function bodyOrientation(rot, t, out = new Quaternion()) {
  const pole = radecToKit(rot.poleRA, rot.poleDec, new Vector3());
  radecToKit(rot.poleRA + 90, 0, _q);
  const W = (rot.W0 + rot.Wrate * (t / DAY)) * DEG;
  _z.crossVectors(pole, _q);                              // 90 deg east of the node
  _x.copy(_q).multiplyScalar(Math.cos(W)).addScaledVector(_z, Math.sin(W)).normalize();
  _z.crossVectors(_x, pole).normalize();
  _m.makeBasis(_x, pole, _z);
  return out.setFromRotationMatrix(_m);
}
/** Rotation taking the ecliptic plane to a body's equatorial plane (for moons orbiting over the equator). */
export function equatorPlaneQuat(rot, out = new Quaternion()) {
  return out.setFromUnitVectors(new Vector3(0, 1, 0), radecToKit(rot.poleRA, rot.poleDec));
}

/** Unit direction in body axes for latitude/longitude in degrees (east positive). */
export function latLonToDir(latDeg, lonDeg, out = new Vector3()) {
  const la = latDeg * DEG, lo = lonDeg * DEG;
  return out.set(Math.cos(la) * Math.cos(lo), Math.sin(la), -Math.cos(la) * Math.sin(lo));
}
export function dirToLatLon(d) {
  const n = Math.hypot(d.x, d.y, d.z) || 1;
  return { lat: Math.asin(d.y / n) / DEG, lon: Math.atan2(-d.z, d.x) / DEG };
}
export { AU };
