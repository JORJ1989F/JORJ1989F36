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
    this._env = {}; this.time = 0;
  }
  setDrive(d) { this.drive = d; this.failed = null; }
  /** Place the craft at local position p, level, facing heading (radians east of north), at rest relative to the ground. */
  place(p, env, headingRad = 0) {
    this.pos.copy(p); this.heading = headingRad; this.vs.set(0, 0, 0); this.bank = 0; this.pitchAngle = this.cls === 'rocket' && this.drive === 'asBuilt' ? Math.PI / 2 : 0; this.failed = null; this.landed = false; this.fuel = 1;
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
    const f = _a.copy(this._fwd).applyAxisAngle(this._right, this.pitchAngle), u = _b.copy(e.up).applyAxisAngle(this._right, this.pitchAngle).applyAxisAngle(f, this.bank);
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
        const sink = -this.vs.dot(e2.up);
        this.pos.addScaledVector(e2.up, floor - e2.altitudeRef);
        if (this.drive === 'asBuilt' && !this.failed && (sink > 6 || (WING_CLASSES.has(this.cls) && !this.landed))) this.failed = e2.overWater ? 'splash' : 'crash';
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
    const vUp = air.dot(e.up); air.addScaledVector(e.up, -vUp);                               // horizontal air velocity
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
    const climb = f.climb ?? 3, wantUp = ctl.lift >= 0 ? ctl.lift * climb * Math.max(margin, 0) + Math.min(margin, 0) * climb : ctl.lift * climb;
    const vUp2 = vUp + clamp(wantUp - vUp, -Math.max(aLong, 3) * dt, Math.max(aLong, 3) * dt);
    const aH = Math.hypot(stepL, stepS) / dt, aV = (vUp2 - vUp) / dt;
    T.g = Math.hypot(aH, G0 + aV) / G0; T.turnRadius = stepS > 1e-9 && sp > 1 ? (sp * sp) / (stepS / dt) : Infinity;
    // craft that tilt to move (rotors, disc) lean into the acceleration; spheres and capsules do not bank
    const tilts = this.cls === 'multirotor' || this.cls === 'disc';
    const fa = air.dot(this._fwd) - (sp ? 0 : 0), targetPitch = tilts ? -clamp(stepL / dt / G0, -0.5, 0.5) * Math.sign(air.dot(this._fwd) || 1) : 0;
    this.pitchAngle = lerp(this.pitchAngle, targetPitch, Math.min(1, dt * 4)); this.bank = lerp(this.bank, tilts ? clamp(ctl.strafe * 0.3 + ctl.yaw * 0.2, -0.5, 0.5) : 0, Math.min(1, dt * 4)); void fa;
    this.vs.copy(air).add(e.wind).addScaledVector(e.up, vUp2);
    if (e.wind.length() > (f.maxWind ?? 99) * 1.5 && this.cls !== 'field') this._fail('wind');
    this._burn(dt, air.length()); this.vel.copy(this.vs).add(e.frameVel); this._orient(e);
  }
  // ---------------------------------------------------------------- as-built: winged craft, flocks and swarms (leader)
  _wing(dt, ctl, e) {
    const f = this.f, T = this.telemetry; T.regime = 'surface';
    this._basis(e);
    const air = _a.copy(this.vs).sub(e.wind); let vUp = air.dot(e.up); air.addScaledVector(e.up, -vUp);
    let v = air.length(); if (v < 0.1) { air.copy(this._fwd); v = 0.1; }
    const vmin = (f.min ?? 10), vtop = f.top ?? 100;
    const target = ctl.brake ? vmin * 1.05 : lerp(vmin * 1.05, ctl.boost ? vtop : (f.cruise ?? vtop * 0.8), clamp(ctl.throttle, 0, 1));
    const a = f.accel ?? 3, v2 = clamp(v + clamp(target - v, -a * dt, a * dt), vmin, vtop);
    // sideways pull bends the flight path: heading rate = a / v
    const lat = clamp(ctl.roll + ctl.yaw * 0.5, -1, 1) * (f.turn ?? 10);
    this.heading += (lat / Math.max(v2, 1)) * dt;
    const margin = f.ceiling ? clamp((f.ceiling - e.altitudeRef) / (0.12 * f.ceiling), -0.5, 1) : 1;
    const climb = f.climb ?? 5, wantUp = ctl.pitch >= 0 ? ctl.pitch * climb * Math.max(margin, 0) + Math.min(margin, 0) * climb : ctl.pitch * climb * 1.5;
    const vUp2 = vUp + clamp(wantUp - vUp, -G0 * 0.6 * dt, G0 * 0.6 * dt);
    this._basis(e);
    this.vs.copy(this._fwd).multiplyScalar(v2).add(e.wind).addScaledVector(e.up, vUp2);
    this.bank = lerp(this.bank, Math.atan2(lat, G0), Math.min(1, dt * 3)); this.pitchAngle = lerp(this.pitchAngle, Math.atan2(vUp2, v2), Math.min(1, dt * 3));
    T.g = Math.hypot(lat, G0 + (vUp2 - vUp) / dt) / G0; T.turnRadius = Math.abs(lat) > 1e-6 ? (v2 * v2) / Math.abs(lat) : Infinity;
    this._burn(dt, v2); this.vel.copy(this.vs).add(e.frameVel); this._orient(e);
  }
  // ---------------------------------------------------------------- as-built: balloon (wind only; valve and ballast for height)
  _balloon(dt, ctl, e) {
    const f = this.f, T = this.telemetry; T.regime = 'surface';
    const margin = f.ceiling ? clamp((f.ceiling - e.altitudeRef) / (0.12 * f.ceiling), -0.5, 1) : 1, climb = f.climb ?? 1.5;
    const vUp = this.vs.dot(e.up), want = ctl.lift >= 0 ? ctl.lift * climb * Math.max(margin, 0) + Math.min(margin, 0) * climb : ctl.lift * climb;
    const vUp2 = vUp + clamp(want - vUp, -0.5 * dt, 0.5 * dt);
    const hv = _a.copy(this.vs).addScaledVector(e.up, -vUp).lerp(_b.copy(e.wind), Math.min(1, dt * 0.8));      // takes on the wind within seconds
    this.vs.copy(hv).addScaledVector(e.up, vUp2);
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
    const nose = _a.set(0, 0, -1).applyQuaternion(this.quat);
    // Lift-off push is the workbook's 1.4 g; as propellant burns the same thrust pushes a lighter rocket,
    // peaking near the workbook's "about 5 g". Burn time (390 s) is this kit's assumption.
    const massLeft = 1 - 0.72 * (1 - this.fuel);
    const thrust = this.fuel > 0 ? (clamp(ctl.throttle, 0, 1) * (f.accel ?? 14)) / massLeft : 0;
    const acc = _b.copy(e.gravity).addScaledVector(nose, thrust);
    const air = _c.copy(this.vel).sub(e.frameVel).sub(e.wind), q = 0.5 * e.density * air.lengthSq();
    const area = Math.PI * ((this.spec.size.diameter || 3.7) / 2) ** 2, mass = f.mass || 5e5;
    if (q > 0) acc.addScaledVector(air.normalize(), -(q * 0.3 * area) / mass);
    if (this.landed && thrust <= acc.clone().negate().dot(e.up)) { this.vel.copy(e.frameVel); acc.set(0, 0, 0); }
    this.vel.addScaledVector(acc, dt); this.vs.copy(this.vel).sub(e.frameVel);
    T.g = thrust / G0; T.turnRadius = Infinity;
    if (thrust > 0) this.fuel = Math.max(0, this.fuel - (dt * clamp(ctl.throttle, 0, 1)) / 390);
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
