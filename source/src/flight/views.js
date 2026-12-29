// Camera views for any craft at any scale. Each view returns where the camera is (local frame, double
// precision), which way it looks, and its field of view.
import { Vector3, Quaternion, Matrix4 } from 'three';
import { clamp, DEG } from '../core/math.js';
import { ATFLIR_FOV } from '../render/pipeline.js';

export const VIEWS = {
  cockpit: 'Pilot seat', chase: 'Chase', orbit: 'Free orbit', flyby: 'Fly-by', belly: 'Look down', wing: 'Wingman',
  sensor: 'Targeting pod (as filmed)', ground: 'Witness on the ground',
};
const _m = new Matrix4(), _a = new Vector3(), _b = new Vector3(), _c = new Vector3(), _q = new Quaternion();
const lookQuat = (eye, target, up, out) => out.setFromRotationMatrix(_m.lookAt(eye, target, up));

export class ViewRig {
  constructor() {
    this.mode = 'chase'; this.pos = new Vector3(); this.quat = new Quaternion(); this.fov = 55;
    this.yaw = 0; this.pitch = 0.18; this.zoom = 1; this.sensorFov = 'MFOV'; this.sensorRange = 9000; this.sensorPhase = 0;
    this._smooth = new Vector3(); this._has = false; this._fly = new Vector3(); this._flyOk = false; this._aim = new Vector3(); this._ground = new Vector3(); this._groundOk = false;
  }
  setMode(m) { this.mode = m; this._has = false; this._flyOk = false; this._groundOk = false; }
  /** Mouse / stick look: radians. Wheel zoom: multiplicative. */
  look(dYaw, dPitch) { this.yaw += dYaw; this.pitch = clamp(this.pitch + dPitch, -1.5, 1.5); }
  zoomBy(f) { this.zoom = clamp(this.zoom * f, 0.25, 4000); }
  /**
   * craft: { pos, quat, vel }; size: craft's largest dimension (m); up: local up (unit); pilot: { eyeHeightM } or null;
   * env: environment sample at the craft (for ground height), dt seconds.
   */
  // Remembered points (smoothed camera, tracker aim, witness position) are kept in the ground-fixed frame of
  // the body the craft is near, because that body is itself moving at tens of km/s in the local frame.
  _fix(v, out) { return this._f ? out.copy(v).sub(this._f.pos).applyQuaternion(_q.copy(this._f.quat).invert()) : out.copy(v); }
  _unfix(v, out) { return this._f ? out.copy(v).applyQuaternion(this._f.quat).add(this._f.pos) : out.copy(v); }
  /** frame: { pos, quat } of the nearby body (its BodyState), or null in deep space. */
  update(dt, craft, size, up, pilot, env, frame = null) {
    if ((frame && frame.id) !== this._fid) { this._fid = frame && frame.id; this._has = false; this._flyOk = false; this._groundOk = false; }
    this._f = frame; const pf = this._fix(craft.pos, this._pf || (this._pf = new Vector3())), W = this._w || (this._w = new Vector3());
    const p = craft.pos, q = craft.quat, s = Math.max(size, 0.3);
    const fwd = _a.set(0, 0, -1).applyQuaternion(q), cup = _b.set(0, 1, 0).applyQuaternion(q);
    const ref = up && up.lengthSq() > 0.5 ? up : cup;
    this.fov = 55;
    switch (this.mode) {
      case 'cockpit': {
        const seat = pilot ? Math.min(pilot.eyeHeightM * 0.45, s * 0.3) : s * 0.12;
        this.pos.copy(p).addScaledVector(cup, seat).addScaledVector(fwd, s * 0.12);
        this.quat.copy(q).multiply(_q.setFromAxisAngle(_c.set(0, 1, 0), -this.yaw)).multiply(_q.setFromAxisAngle(_c.set(1, 0, 0), this.pitch - 0.33));
        this.fov = 72; break;
      }
      case 'belly': { this.pos.copy(p).addScaledVector(cup, -s * 0.55); lookQuat(this.pos, _c.copy(this.pos).addScaledVector(ref, -1), fwd, this.quat); this.fov = 70; break; }
      case 'orbit': case 'wing': {
        const dist = s * (this.mode === 'wing' ? 4 : 5.5) * this.zoom;
        const side = _c.crossVectors(fwd, ref).normalize(), flat = new Vector3().crossVectors(ref, side);
        const dir = new Vector3().addScaledVector(flat, -Math.cos(this.yaw) * Math.cos(this.pitch)).addScaledVector(side, Math.sin(this.yaw) * Math.cos(this.pitch)).addScaledVector(ref, Math.sin(this.pitch));
        this.pos.copy(p).addScaledVector(dir, dist); lookQuat(this.pos, p, ref, this.quat); break;
      }
      case 'flyby': {
        const far = s * 60 + craft.vel.length() * 4;
        if (!this._flyOk || this._fly.distanceTo(pf) > far * 1.6) { const side = _c.crossVectors(fwd, ref).normalize(); W.copy(p).addScaledVector(craft.vs || craft.vel, 2.5).addScaledVector(side, s * 6 + 4).addScaledVector(ref, s * 1.5); this._fix(W, this._fly); this._flyOk = true; }
        this._unfix(this._fly, this.pos); lookQuat(this.pos, p, ref, this.quat); this.fov = clamp((s * 9 / Math.max(this.pos.distanceTo(p), 1)) / DEG, 4, 55); break;
      }
      case 'ground': {      // a witness standing below, as in most civilian footage
        if (!this._groundOk || this._ground.distanceTo(pf) > 30000) { const side = _c.crossVectors(fwd, ref).normalize(); const drop = env ? Math.max(env.clearance - 1.7, 0) : 300;
          W.copy(p).addScaledVector(ref, -drop).addScaledVector(side, Math.max(60, drop * 0.6)).addScaledVector(fwd, Math.max(80, drop * 0.5)); this._fix(W, this._ground); this._groundOk = true; }
        this._unfix(this._ground, this.pos); this._aim.lerp(pf, this._has ? Math.min(1, dt * 3) : 1); this._has = true; lookQuat(this.pos, this._unfix(this._aim, W), ref, this.quat); this.fov = clamp(40 / this.zoom, 1.5, 60); break;
      }
      case 'sensor': {      // an observing aircraft circling at range, tracking through a narrow lens
        this.sensorPhase += dt * 0.012;
        const side = _c.crossVectors(fwd, ref).normalize(), flat = new Vector3().crossVectors(ref, side);
        const R = clamp(s / (0.17 * (ATFLIR_FOV[this.sensorFov] || 3) * DEG), s * 6, this.sensorRange * 2);      // the operator picks a range that keeps the object in frame
        this.pos.copy(p).addScaledVector(flat, Math.cos(this.sensorPhase) * R).addScaledVector(side, Math.sin(this.sensorPhase) * R).addScaledVector(ref, R * 0.16);
        this._aim.lerp(pf, this._has ? Math.min(1, dt * 2.2) : 1); this._has = true;     // tracker lag
        lookQuat(this.pos, this._unfix(this._aim, W), ref, this.quat); this.fov = ATFLIR_FOV[this.sensorFov] || 3; break;
      }
      default: {            // chase: behind and above, eased so the craft moves within the frame
        const dist = s * 2.35 * this.zoom, target = _c.copy(p).addScaledVector(fwd, -dist).addScaledVector(ref, dist * (0.17 + this.pitch * 0.6));
        this._fix(target, W);
        if (!this._has || this._smooth.distanceTo(W) > dist * 8) { this._smooth.copy(W); this._has = true; } else this._smooth.lerp(W, 1 - Math.exp(-dt * 6));
        this._unfix(this._smooth, this.pos); lookQuat(this.pos, new Vector3().copy(p).addScaledVector(fwd, s * 1.2), ref, this.quat);
      }
    }
    return this;
  }
}
