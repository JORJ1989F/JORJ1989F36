// Flight engine. Two drives per craft:
//   'asBuilt' - flies inside the workbook's "Flight and steering" envelope for that object type
//               (cruise/top/slowest speed, speeding-up g, sideways g, climb, ceiling, flight time, wind).
//               Turn radius therefore comes out as speed^2 / sideways pull, exactly as the workbook computes it.
//   'origin'  - the unexplained version: no wings needed, no air needed, works under water and in space,
//               and scales its speed to the distance of the nearest thing so one control reaches other galaxies.
// Craft axes: -Z forward, +Y up, +X right.
import { Vector3, Quaternion, Matrix4 } from 'three';
import { clamp, lerp, C } from '../core/math.js';
import { G0 } from '../craft/catalog.js';
import { Gusts, waveDrag } from './air.js';

export const HOVER_CLASSES = new Set(['omni', 'field', 'multirotor', 'disc', 'lta']);
export const WING_CLASSES = new Set(['wing', 'vectored', 'flock', 'swarm']);
const _a = new Vector3(), _b = new Vector3(), _c = new Vector3(), _m = new Matrix4(), _q = new Quaternion();

export const emptyControls = () => ({ pitch: 0, roll: 0, yaw: 0, forward: 0, strafe: 0, lift: 0, throttle: 0.5, boost: false, brake: false, level: true });

export class FlightModel {
  constructor(spec, { drive = 'asBuilt', originAccelG = 120, pilot = null } = {}) {
    this.spec = spec; this.f = spec.flight || {}; this.cls = spec.flightClass; this.drive = drive; this.originAccel = originAccelG * G0; this.pilot = pilot;
    this.pos = new Vector3(); this.vel = new Vector3();          // local frame, inertial velocity
    this.vs = new Vector3();                                     // velocity relative to the surface frame and air mass
    this.quat = new Quaternion(); this.heading = 0; this.bank = 0; this.pitchAngle = 0;
    this.fuel = 1; this.failed = null; this.landed = false; this.warp = 0; this.speedSetting = 0.35;
    this.telemetry = { airspeed: 0, groundSpeed: 0, verticalSpeed: 0, altitude: 0, altitudeMSL: 0, g: 1, mach: 0, heading: 0, turnRadius: Infinity, regime: 'surface', speed: 0, cap: 0, dynamicPressure: 0 };
    this._env = {}; this.time = 0; this.gusts = new Gusts(71); this.stage = 1; this.stalled = false; this._aero();
  }
  /** Aerodynamics worked back from the workbook's figures: slowest speed gives the lift limit, top speed gives the thrust. */
  _aero() {
    const f = this.f, top = f.top || 100, cr = f.cruise || top * 0.8, nmax = Math.hypot(1, (f.turn || 5) / G0), vs = Math.min(f.min || top * 0.3, (cr / Math.sqrt(nmax)) * 0.98), LD = this.cls === 'flock' || this.cls === 'swarm' ? 9 : 13, vmd = 1.3 * vs;
    this.aero = { vs, cd0: G0 / (2 * LD * vmd * vmd), k: (vmd * vmd) / (2 * LD * G0) }; const a = this.aero; a.thrust = (a.cd0 * top * top * waveDrag(top / 340) + (a.k * G0 * G0) / (top * top)) * 1.02; a.excess = Math.max(a.thrust, (a.cd0 * cr * cr + (a.k * G0 * G0) / (cr * cr)) + (G0 * (f.climb || 3)) / cr * 1.05);
  }
  setDrive(d) { this.drive = d; this.failed = null; }
  /** Place the craft at local position p, level, facing heading (radians east of north), at rest relative to the ground. */
  place(p, env, headingRad = 0) {
    this.pos.copy(p); this.heading = headingRad; this.vs.set(0, 0, 0); this.bank = 0; this.pitchAngle = this.cls === 'rocket' && this.drive === 'asBuilt' ? Math.PI / 2 : 0; this.failed = null; this.landed = false; this.fuel = 1; this.stage = 1; this.stalled = false; this.manual = 0; this.lift = 0; this._bob = 0; this.jolt = null; this.gusts = new Gusts(71); this._failT = undefined;
    const e = env.sample(this.pos, this._env);
    if (WING_CLASSES.has(this.cls) && this.drive === 'asBuilt') { this._basis(e); this.vs.copy(this._fwd).multiplyScalar(this.f.cruise || 50); }
    this.vel.copy(this.vs).add(e.frameVel);
    this._sys = env.world.system; this.attached = e.body || null; if (this.attached) (this.rel || (this.rel = new Vector3())).copy(this.pos).sub(this.attached.pos);
    this._orient(e);
  }
  _basis(e) {      // local east/north/forward/right at the craft, from heading
    const up = e.up;
    const pole = _a.set(0, 1, 0); if (e.body) pole.applyQuaternion(e.body.quat);
    this._east = (this._east || new Vector3()).crossVectors(pole, up); if (this._east.lengthSq() < 1e-8) this._east.set(1, 0, 0); this._east.normalize();
    this._north = (this._north || new Vector3()).crossVectors(up, this._east);
    this._fwd = (this._fwd || new Vector3()).copy(this._north).multiplyScalar(Math.cos(this.heading)).addScaledVector(this._east, Math.sin(this.heading));
    this._right = (this._right || new Vector3()).crossVectors(this._fwd, up);
  }
  _orient(e) {
    this._basis(e);
    const jp = this.jolt && this.drive === 'asBuilt' && !this.landed ? this.jolt : [0, 0], pa = this.pitchAngle + jp[0], f = _a.copy(this._fwd).applyAxisAngle(this._right, pa), u = _b.copy(e.up).applyAxisAngle(this._right, pa).applyAxisAngle(f, this.bank + jp[1]);
    const r = _c.crossVectors(f, u).normalize();
    this.quat.setFromRotationMatrix(_m.makeBasis(r, u, f.clone().negate()));
  }

  step(dt, ctl, env) {
    const n = Math.max(1, Math.ceil(dt / (1 / 90))), h = dt / n;
    for (let i = 0; i < n; i++) this._step(h, ctl, env);
    return this.telemetry;
  }
  _step(dt, ctl, env) {
    this.time += dt;
    // The craft rides along with the nearest body: re-sync to where that body is now.
    if (this._sys !== env.world.system) { this._sys = env.world.system; this.attached = null; }
    if (this.attached) this.pos.copy(this.attached.pos).add(this.rel);
    const e = env.sample(this.pos, this._env), T = this.telemetry;
    if (this.drive === 'origin') this._origin(dt, ctl, e);
    else if (this.failed) this._failure(dt, ctl, e);
    else if (this.cls === 'rocket') this._rocket(dt, ctl, e);
    else if (this.cls === 'balloon') this._balloon(dt, ctl, e);
    else if (HOVER_CLASSES.has(this.cls)) this._hover(dt, ctl, e);
    else if (WING_CLASSES.has(this.cls)) this._wing(dt, ctl, e);
    // integrate position
    this.pos.addScaledVector(this.vel, dt);
    const e2 = env.sample(this.pos, this._env);
    // ground and water
    if (e2.body && T.regime !== 'warp') {
      const floor = (this.drive === 'origin' ? e2.ground : e2.surface) + (this.spec.gearHeight ?? 0.5);
      if (e2.altitudeRef < floor) {
        const sink = -this.vs.dot(e2.up); if (!this.landed && sink > 0.5) T.impact = Math.hypot(sink, 0);
        this.pos.addScaledVector(e2.up, floor - e2.altitudeRef);
        if (this.drive === 'asBuilt' && !this.failed && (sink > (this.cls === 'multirotor' || this.cls === 'balloon' || this.cls === 'lta' ? 5 : 6) || (WING_CLASSES.has(this.cls) && !this.landed))) this.failed = e2.overWater ? 'splash' : 'crash';
        this.vs.addScaledVector(e2.up, sink > 0 ? sink : 0); this.landed = true;
        if (this.failed || this.drive === 'asBuilt') this.vs.multiplyScalar(Math.max(0, 1 - dt * 4));
        this.vel.copy(this.vs).add(e2.frameVel);
      } else this.landed = false;
    }
    this.attached = e2.body || null; if (this.attached) (this.rel || (this.rel = new Vector3())).copy(this.pos).sub(this.attached.pos);
    T.altitude = e2.altitude; T.clearance = e2.clearance; T.altitudeMSL = e2.altitudeRef; T.verticalSpeed = this.vs.dot(e2.up);
    T.airspeed = _a.copy(this.vs).sub(e2.wind).length(); T.groundSpeed = _a.copy(this.vs).addScaledVector(e2.up, -T.verticalSpeed).length();
    T.speed = this.vel.length(); T.mach = e2.soundSpeed ? T.airspeed / e2.soundSpeed : 0; T.heading = ((this.heading * 180 / Math.PI) % 360 + 360) % 360;
    T.dynamicPressure = 0.5 * e2.density * T.airspeed * T.airspeed; T.underwater = e2.underwater; T.fuel = this.fuel; T.failed = this.failed; T.landed = this.landed;
    T.body = e2.body ? e2.body.name : null;
  }

  // ---------------------------------------------------------------- as-built: hovering craft
  _hover(dt, ctl, e) {
    const f = this.f, T = this.telemetry; T.regime = 'surface';
    const turnTime = f.turnAround || 6;
    this.heading += ctl.yaw * (Math.PI / turnTime) * dt * (this.cls === 'lta' ? 0.6 : 1.6);
    this._basis(e);
    const vmax = ctl.boost ? (f.top ?? 10) : (f.cruise ?? 5), air = _a.copy(this.vs).sub(e.wind);
    const vU0 = air.dot(e.up); air.addScaledVector(e.up, -vU0); const vUp = vU0 - (this._bob || 0);                               // horizontal air velocity, gust taken off
    const want = _b.copy(this._fwd).multiplyScalar(ctl.forward * vmax).addScaledVector(this._right, ctl.strafe * vmax);
    if (want.length() > vmax) want.setLength(vmax);
    if (ctl.brake) want.set(0, 0, 0);
    // split the needed change into along-track (speeding up / braking g) and across-track (sideways g)
    const dv = want.sub(air), sp = air.length();
    const along = sp > 0.5 ? _c.copy(air).multiplyScalar(1 / sp) : _c.copy(dv).normalize();
    const dAlong = dv.dot(along), dSide = dv.addScaledVector(along, -dAlong);
    const aLong = f.accel ?? 5, aSide = f.turn ?? aLong;
    const stepL = clamp(dAlong, -aLong * dt, aLong * dt), sideLen = dSide.length(), stepS = Math.min(sideLen, aSide * dt);
    air.addScaledVector(along, stepL); if (sideLen > 1e-9) air.addScaledVector(dSide, stepS / sideLen);
    // vertical: climb-rate limit that fades to zero at the ceiling
    const margin = f.ceiling ? clamp((f.ceiling - e.altitudeRef) / (0.12 * f.ceiling), -0.5, 1) : 1;
    const g = e.gravity.length(), hold = this.cls === 'field' ? 9 : this.cls === 'lta' ? (e.density / 1.225) * 1.02 * 9 : ((1.7 * e.density) / 1.225) * (G0 / Math.max(g, 0.1));      // rotors, fans and gas all need air: hold < 1 means it cannot carry its weight
    const climb = f.climb ?? 3, wantUp = ctl.lift >= 0 ? ctl.lift * climb * Math.max(margin, 0) + Math.min(margin, 0) * climb : ctl.lift * climb;
    let vUp2 = vUp + clamp(wantUp - vUp, -Math.max(aLong, 3) * dt, Math.max(aLong, 3) * dt); if (hold < 1) { const vt = Math.sqrt((2 * g * 60) / Math.max(e.density, 1e-9)); vUp2 = vUp - g * (1 - hold) * (1 - Math.min(1, (vUp * vUp) / (vt * vt))) * dt; }
    const aH = Math.hypot(stepL, stepS) / dt, aV = (vUp2 - vUp) / dt;
    T.g = Math.hypot(aH, G0 + aV) / G0; T.turnRadius = stepS > 1e-9 && sp > 1 ? (sp * sp) / (stepS / dt) : Infinity;
    // craft that tilt to move (rotors, disc) lean into the acceleration; spheres and capsules do not bank
    const tilts = this.cls === 'multirotor' || this.cls === 'disc';
    const fa = air.dot(this._fwd) - (sp ? 0 : 0), push = tilts ? (stepL / dt) * Math.sign(air.dot(this._fwd) || 1) + 0.36 * G0 * Math.pow(clamp(air.dot(this._fwd) / Math.max(f.top ?? 10, 1), -1, 1), 2) * Math.sign(air.dot(this._fwd)) : 0, targetPitch = tilts ? -Math.atan(clamp(push / G0, -0.7, 0.7)) : 0;      // leans to push against drag as well as to speed up
    this.pitchAngle = lerp(this.pitchAngle, targetPitch, Math.min(1, dt * 4)); const slip = air.dot(this._right) / Math.max(f.top ?? 10, 1); this.bank = lerp(this.bank, tilts ? clamp(Math.atan(0.36 * slip * Math.abs(slip)) + ctl.strafe * 0.22 + ctl.yaw * 0.08, -0.6, 0.6) : 0, Math.min(1, dt * 4)); void fa;
    const q = this.gusts.update(dt, Math.max(sp, e.wind.length()), e.clearance, e.wind.length()), soft = this.cls === 'field' ? 0 : this.cls === 'lta' ? 0.5 : 0.22; this._shake(q, soft * 0.05);
    this.vs.copy(air).add(e.wind).addScaledVector(e.up, vUp2 + (this._bob = this.landed ? 0 : q.w * soft * 0.35)); T.g += Math.abs(q.w) * soft * 0.06; T.stall = hold < 1;
    if (e.wind.length() > (f.maxWind ?? 99) * 1.5 && this.cls !== 'field') this._fail('wind');
    this._burn(dt, air.length()); this.vel.copy(this.vs).add(e.frameVel); this._orient(e);
  }
  // ---------------------------------------------------------------- as-built: winged craft, flocks and swarms (leader)
  _wing(dt, ctl, e) {
    const f = this.f, T = this.telemetry, A = this.aero; T.regime = 'surface';
    this._basis(e);
    const air = _a.copy(this.vs).sub(e.wind), g = Math.max(e.gravity.length(), 0.05); const vU0 = air.dot(e.up), vUp = vU0 - (this._bob || 0); air.addScaledVector(e.up, -vU0);
    let v = air.length(); if (v < 0.1) { air.copy(this._fwd); v = 0.1; } const va = Math.hypot(v, vUp), sig = e.density / 1.225;
    const vmin = f.min ?? 10, vtop = f.top ?? 100, a = f.accel ?? 3;
    // most lift the wing can make here, in units of its own weight: grows with air density and the square of speed
    const nLift = (sig * va * va * G0) / (A.vs * A.vs * g), stallV = A.vs * Math.sqrt(g / G0 / Math.max(sig, 1e-9));
    const wantLat = clamp(ctl.roll + ctl.yaw * 0.5, -1, 1) * (f.turn ?? 10), latMax = Math.sqrt(Math.max(nLift * nLift - 1, 0)) * g, lat = clamp(wantLat, -latMax, latMax), n = Math.min(Math.hypot(1, lat / g), Math.max(nLift, 0.02));
    const wasStalled = this.stalled; this.stalled = !this.landed && nLift < (wasStalled ? 1.12 : 1.0);
    // drag: skin friction and shape (more near the speed of sound) plus the price of making lift, which soars in tight turns
    const M = e.soundSpeed ? va / e.soundSpeed : 0, drag = A.cd0 * sig * va * va * waveDrag(M) + (A.k * n * n * g * g) / Math.max(sig * va * va, 1), lapse = Math.pow(Math.min(sig, 1.2), 0.72);
    // the flight computer holds the asked-for speed with the thrust there is; diving trades height for speed, climbing the reverse
    const target = ctl.brake ? Math.max(vmin, stallV) * 1.05 : lerp(Math.max(vmin, stallV * 1.12) * 1.05, ctl.boost ? vtop : (f.cruise ?? vtop * 0.8), clamp(ctl.throttle, 0, 1));
    const full = Math.max(A.thrust, A.excess) * lapse, slope = (g * vUp) / Math.max(va, 1), need = drag + slope + clamp((target - v) * 1.6, -a, a), thrust = clamp(need, 0, Math.max(full, sig > 0.02 ? drag * 0.2 : 0) + (sig > 0.02 ? a * lapse : 0) * (v < target ? 1 : 0)), brake = need < 0 ? Math.min(-need, a * Math.min(1, sig * 1.2)) : 0;
    const v2 = clamp(v + (thrust - drag - slope - brake) * dt, 0.5, Math.max(vtop, v));
    this.heading += (lat / Math.max(v2, 1)) * dt;
    const margin = f.ceiling ? clamp((f.ceiling - e.altitudeRef) / (0.12 * f.ceiling), -0.5, 1) : 1, power = Math.max(((full - drag) * va) / g, 0);
    const climb = Math.min(f.climb ?? 5, Math.max(power, 0) + (v > target * 0.9 ? 1.5 : 0) + (f.climb ?? 5) * 0.35 * Math.min(1, lapse)), wantUp = ctl.pitch >= 0 ? ctl.pitch * climb * Math.max(margin, 0) + Math.min(margin, 0) * climb : ctl.pitch * (f.climb ?? 5) * 1.5;
    let up2; if (this.stalled) { const vt = Math.sqrt((2 * g * 140) / Math.max(e.density, 1e-9)); up2 = vUp - g * (1 - Math.min(nLift, 0.95)) * (1 - Math.min(1, (vUp * vUp) / (vt * vt)) * 0.98) * dt; } else { const pull = Math.max(Math.sqrt(Math.max(nLift * nLift - (lat / g) ** 2, 0)) - 1, 0.05) * g; up2 = vUp + clamp(wantUp - vUp, -g * 0.6 * dt, Math.min(g * 0.6, pull) * dt); }
    // gusts change the angle of the air on the wing, so a fast light craft feels them as bumps
    const q = this.gusts.update(dt, va, e.clearance, e.wind.length(), 1), bump = clamp((q.w / Math.max(va, 5)) * Math.min(nLift, 12) * 3.2, -0.7, 0.7);
    this._basis(e); this.vs.copy(this._fwd).multiplyScalar(v2).add(e.wind).addScaledVector(e.up, up2 + (this._bob = this.landed ? 0 : bump * 0.5));
    this.bank = lerp(this.bank, Math.atan2(lat, g), Math.min(1, dt * 3)); const aoa = clamp((n / Math.max(nLift, 0.1)) * 0.24, 0.01, 0.30); this.pitchAngle = lerp(this.pitchAngle, Math.atan2(up2, v2) + (this.stalled ? -0.10 : aoa * 0.75), Math.min(1, dt * (this.stalled ? 1.2 : 3))); this._shake(q, this.stalled ? 0.05 : 0.018 * Math.min(1, 40 / Math.max(va, 10)) + (Math.abs(wantLat) > latMax * 1.02 ? 0.02 : 0));
    T.g = Math.hypot(lat, g + (up2 - vUp) / dt) / G0 + Math.abs(bump) * 0.5; T.turnRadius = Math.abs(lat) > 1e-6 ? (v2 * v2) / Math.abs(lat) : Infinity; T.stall = this.stalled; T.stallSpeed = stallV; T.drag = drag; T.thrust = thrust;
    this._burn(dt, v2); this.vel.copy(this.vs).add(e.frameVel); this._orient(e);
  }
  /** small attitude nudges from rough air */
  _shake(q, k) { this.jolt = this.jolt || [0, 0]; this.jolt[0] = clamp(q.w * k * 0.6, -0.12, 0.12); this.jolt[1] = clamp(q.v * k, -0.2, 0.2); }
  // ---------------------------------------------------------------- as-built: balloon (wind only; valve and ballast for height)
  _balloon(dt, ctl, e) {
    const f = this.f, T = this.telemetry; T.regime = 'surface';
    const margin = f.ceiling ? clamp((f.ceiling - e.altitudeRef) / (0.12 * f.ceiling), -0.5, 1) : 1, climb = f.climb ?? 1.5;
    // spare lift changes slowly as sand is poured or gas let out; the gas swells with height, so its lift holds until the envelope is full
    this.lift = lerp(this.lift || 0, clamp(ctl.lift, -1, 1), Math.min(1, dt * 0.45)); const sig = e.density / 1.225, thin = Math.pow(1 / Math.max(sig, 0.004), 1 / 6), L = this.lift >= 0 ? this.lift * Math.max(margin, 0) + Math.min(margin, 0) : this.lift, afloat = sig > 0.004;
    const vUp = this.vs.dot(e.up) - (this._bob || 0), g = e.gravity.length(), want = climb * Math.sign(L) * Math.sqrt(Math.abs(L)) * thin, vUp2 = afloat ? vUp + clamp(want - vUp, -0.5 * dt, 0.5 * dt) : vUp - g * dt; const q = this.gusts.update(dt, 4, e.clearance, e.wind.length()); this._bob = this.landed ? 0 : q.w * 0.12; this._shake(q, 0.02);
    const hv = _a.copy(this.vs).addScaledVector(e.up, -vUp).lerp(_b.copy(e.wind), Math.min(1, dt * 0.8));      // takes on the wind within seconds
    this.vs.copy(hv).addScaledVector(e.up, vUp2 + this._bob);
    T.g = 1; T.turnRadius = Infinity; this.heading += dt * 0.05; this.fuel = Math.max(0, this.fuel - dt / (f.endurance || 43200));
    if (this.fuel <= 0) this._fail('timer');
    this.vel.copy(this.vs).add(e.frameVel); this._orient(e);
  }
  // ---------------------------------------------------------------- as-built: rocket (thrust, gravity, drag; reaches orbit)
  _rocket(dt, ctl, e) {
    const f = this.f, T = this.telemetry; T.regime = e.density > 1e-7 ? 'ascent' : 'orbit';
    // attitude: free pitch/yaw/roll rates
    _q.setFromAxisAngle(_a.set(1, 0, 0), ctl.pitch * 0.35 * dt); this.quat.multiply(_q);
    _q.setFromAxisAngle(_a.set(0, 1, 0), -ctl.yaw * 0.35 * dt); this.quat.multiply(_q);
    _q.setFromAxisAngle(_a.set(0, 0, 1), -ctl.roll * 0.6 * dt); this.quat.multiply(_q).normalize();
    // hands off, the guidance flies a gravity turn and levels out at about 220 km; touch the stick and it is yours
    if (ctl.pitch || ctl.yaw || ctl.roll) this.manual = 3; else this.manual = Math.max(0, (this.manual || 0) - dt);
    if (!this.manual && !this.landed && e.body) {
      this._basis(e); const h = e.altitudeRef, vz = this.vs.dot(e.up), hv = Math.sqrt(Math.max(this.vel.lengthSq() - vz * vz, 0)); let el = Math.PI / 2 * (1 - Math.pow(clamp((h - 700) / 95e3, 0, 1), 0.46) * 0.93);
      if (this.stage === 2 || h > 90e3) { const at = Math.max(this._push || 8, 2), g = e.gravity.length(), vw = clamp((220e3 - h) / 110, -120, 900); el = Math.asin(clamp((g - (hv * hv) / e.radial + (vw - vz) * 0.03) / at, -0.35, 0.85)); }
      const want = _c.copy(e.up).multiplyScalar(Math.sin(el)).addScaledVector(this._fwd, Math.cos(el)), nz = _a.set(0, 0, -1).applyQuaternion(this.quat), an = nz.angleTo(want); if (an > 1e-4) { const ax = _b.crossVectors(nz, want).normalize(); _q.setFromAxisAngle(ax, Math.min(an, 0.045 * dt)); this.quat.premultiply(_q).normalize(); }
    }
    const nose = _a.set(0, 0, -1).applyQuaternion(this.quat);
    // Two stages with the mass shares, engine efficiency and thrust ratio of a Falcon 9 class rocket; the workbook's 1.4 g lift-off push sets the thrust.
    // fuel runs 1 -> 0 over both stages; the first stage drops away when its tanks are empty.
    const S1 = 0.727, D1 = 0.040, S2 = 0.190, REST = 0.043, tot = S1 + S2, used = (1 - this.fuel) * tot, one = used < S1; if (!one && this.stage === 1) { this.stage = 2; T.event = 'stage'; }
    const massLeft = one ? 1 - used : S2 + REST - (used - S1), pr = Math.min(1, (e.pressureBar || 0) / 1.013), isp = one ? lerp(311, 282, pr) : 348, f1 = f.accel ?? 14, ft = one ? f1 * (isp / 282) : f1 * 0.131, thr = clamp(ctl.throttle, 0, 1), limit = Math.min(1, (5 * G0 * massLeft) / ft), on = this.fuel > 0 ? thr * limit : 0;      // engines ease back to keep the push under 5 g
    const thrust = (on * ft) / massLeft; this._push = ft / massLeft; void D1;
    const acc = _b.copy(e.gravity).addScaledVector(nose, thrust);
    const air = _c.copy(this.vel).sub(e.frameVel).sub(e.wind), q = 0.5 * e.density * air.lengthSq();
    const area = Math.PI * ((this.spec.size.diameter || 3.7) / 2) ** 2, mass = (f.mass || 5.5e5) * massLeft, M = e.soundSpeed ? air.length() / e.soundSpeed : 0; const dr = q > 0 ? (q * 0.26 * waveDrag(M) * area) / mass : 0;
    if (q > 0) acc.addScaledVector(air.normalize(), -dr);
    if (this.landed && thrust <= acc.clone().negate().dot(e.up)) { this.vel.copy(e.frameVel); acc.set(0, 0, 0); }
    this.vel.addScaledVector(acc, dt); this.vs.copy(this.vel).sub(e.frameVel);
    T.g = this.landed ? 1 : Math.abs(thrust - dr) / G0; T.turnRadius = Infinity; T.stage = this.stage; T.q = q;
    if (on > 0) this.fuel = Math.max(0, this.fuel - (dt * on * ft) / (isp * G0) / tot);
  }
  // ---------------------------------------------------------------- failures, per the "If steering fails" column
  _fail(why) {
    const c = this.cls;
    this.failed = why; this.failMode = c === 'lta' || c === 'balloon' ? 'drift' : c === 'multirotor' ? 'autoland' : c === 'flock' || (c === 'wing' && (this.spec.crew || this.spec.id === 'aircraft')) ? 'glide' : 'parachute';
  }
  _failure(dt, ctl, e) {
    const T = this.telemetry; T.regime = 'failed';
    const vUp = this.vs.dot(e.up), hv = _a.copy(this.vs).addScaledVector(e.up, -vUp);
    const m = this.failMode || 'parachute';
    let sink;
    if (m === 'drift') { hv.lerp(_b.copy(e.wind), Math.min(1, dt * 0.8)); sink = -0.8; }
    else if (m === 'autoland') { hv.multiplyScalar(Math.max(0, 1 - dt * 1.5)); sink = -2; }
    else if (m === 'glide') { const v = Math.max(hv.length(), (this.f.min ?? 20)); hv.setLength(lerp(hv.length(), v, dt)); sink = -v / 12; }
    else { hv.lerp(_b.copy(e.wind), Math.min(1, dt * 0.5)); sink = this.time - (this._failT ?? (this._failT = this.time)) < 2 ? vUp - G0 * dt : -6; }   // free fall, then canopy
    const vUp2 = vUp + clamp(sink - vUp, -G0 * dt, 12 * dt);
    this.vs.copy(hv).addScaledVector(e.up, vUp2); this.vel.copy(this.vs).add(e.frameVel); T.g = 1; this._orient(e);
  }
  _burn(dt, v) {
    const f = this.f; if (!f.endurance) return;
    const ratio = f.cruise ? v / f.cruise : 1;
    this.fuel = Math.max(0, this.fuel - (dt / f.endurance) * (0.3 + 0.7 * ratio * ratio * Math.max(ratio, 0.3)));    // drag power grows with speed cubed
    if (this.fuel <= 0 && !this.failed) this._fail('empty');
  }

  // ---------------------------------------------------------------- origin drive: one control from hover to other galaxies
  _origin(dt, ctl, e) {
    const T = this.telemetry;
    // free attitude; optional self-levelling close to a surface
    const rate = 1.3;
    _q.setFromAxisAngle(_a.set(1, 0, 0), ctl.pitch * rate * dt); this.quat.multiply(_q);
    _q.setFromAxisAngle(_a.set(0, 1, 0), -ctl.yaw * rate * dt); this.quat.multiply(_q);
    _q.setFromAxisAngle(_a.set(0, 0, 1), -ctl.roll * rate * 1.4 * dt); this.quat.multiply(_q).normalize();
    const near = e.body && e.altitude < e.body.def.radius * 0.25;
    if (near && ctl.level && Math.abs(ctl.roll) < 0.05) {       // roll the craft's up toward local up
      const up = _a.set(0, 1, 0).applyQuaternion(this.quat), fw = _b.set(0, 0, -1).applyQuaternion(this.quat);
      const want = _c.copy(e.up).addScaledVector(fw, -e.up.dot(fw)).normalize();
      const ang = Math.atan2(_a.clone().cross(want).dot(fw), up.dot(want));
      _q.setFromAxisAngle(fw, clamp(ang, -1, 1) * Math.min(1, dt * 2.5)); this.quat.premultiply(_q).normalize();
    }
    // speed cap scales with the distance to the nearest thing, so the same throttle works at every scale
    const cap = clamp(e.nearestDistance * 0.55, 60, 4e21);
    const set = clamp(this.speedSetting + ctl.throttleDelta * dt || this.speedSetting, 0, 1); this.speedSetting = set;
    const vmax = Math.max(2, cap * Math.pow(set, 3) * (ctl.boost ? 3 : 1));
    const fw = _a.set(0, 0, -1).applyQuaternion(this.quat), rt = _b.set(1, 0, 0).applyQuaternion(this.quat), up = _c.set(0, 1, 0).applyQuaternion(this.quat);
    const want = new Vector3().addScaledVector(fw, ctl.forward).addScaledVector(rt, ctl.strafe).addScaledVector(up, ctl.lift);
    if (want.lengthSq() > 1) want.normalize();
    want.multiplyScalar(vmax); if (ctl.brake) want.set(0, 0, 0);
    // inertia is cancelled: velocity follows the command, limited only by the drive's acceleration at human scales
    const dv = want.sub(this.vs), dl = dv.length(), aMax = Math.max(this.originAccel, vmax * 1.5);
    if (dl > 0) this.vs.addScaledVector(dv, Math.min(1, (aMax * dt) / dl));
    this.vel.copy(this.vs).add(e.frameVel);
    const sp = this.vs.length();
    T.regime = sp > C ? 'warp' : e.density > 1e-7 || near ? 'surface' : 'space'; T.cap = cap; T.g = 0; T.turnRadius = 0;
    const f2 = _a.set(0, 0, -1).applyQuaternion(this.quat); this.heading = Math.atan2(f2.dot(this._east || _b.set(1, 0, 0)), f2.dot(this._north || _c.set(0, 0, -1)));
    if (e.body) this._basis(e);
  }
}

/** Slots for flocks and swarms: follower i steers toward the leader's position plus its slot offset. */
export class Formation {
  constructor(count, { spacing = 3, pattern = 'vee' } = {}) {
    this.offsets = []; this.members = [];
    for (let i = 1; i < count; i++) {
      const side = i % 2 ? 1 : -1, rank = Math.ceil(i / 2);
      const o = pattern === 'line' ? new Vector3(side * rank * spacing, 0, 0) : pattern === 'trio' ? new Vector3(side * spacing * (rank % 2), 0, spacing * Math.floor(rank / 1.5))
        : new Vector3(side * rank * spacing, 0, rank * spacing * 0.8);
      this.offsets.push(o); this.members.push({ pos: new Vector3(), vel: new Vector3(), quat: new Quaternion(), phase: i * 1.7 });
    }
    this._t = new Vector3();
  }
  /** Snap everyone into their slot (after a teleport). */
  reset(leader) { this.members.forEach((m, i) => { m.pos.copy(this.offsets[i]).applyQuaternion(leader.quat).add(leader.pos); m.vel.copy(leader.vel); m.quat.copy(leader.quat); }); }
  update(dt, leader, gapScale = 1) {
    this.members.forEach((m, i) => {
      const t = this._t.copy(this.offsets[i]).multiplyScalar(gapScale).applyQuaternion(leader.quat).add(leader.pos);
      // critically damped spring toward the slot
      const k = 6, d = 2 * Math.sqrt(k);
      m.pos.addScaledVector(m.vel, dt);
      m.vel.addScaledVector(t.sub(m.pos), k * dt).addScaledVector(_a.copy(m.vel).sub(leader.vel), -d * dt); m.quat.slerp(leader.quat, Math.min(1, dt * 3)); m.phase += dt;
    });
  }
}
