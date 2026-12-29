// Input (keyboard, mouse, gamepad, touch sticks) and per-craft control schemes.
// The scheme for each flight class mirrors the workbook's "How to steer it" column.
import { clamp } from '../core/math.js';
import { emptyControls, HOVER_CLASSES, WING_CLASSES } from '../flight/flightmodel.js';

export const DEFAULT_BINDINGS = {
  forward: ['KeyW', 'ArrowUp'], back: ['KeyS', 'ArrowDown'], left: ['KeyA', 'ArrowLeft'], right: ['KeyD', 'ArrowRight'], yawLeft: ['KeyQ'], yawRight: ['KeyE'],
  up: ['KeyR', 'Space'], down: ['KeyF', 'KeyC'], boost: ['ShiftLeft', 'ShiftRight'], brake: ['KeyX'], throttleUp: ['Equal', 'NumpadAdd', 'PageUp'], throttleDown: ['Minus', 'NumpadSubtract', 'PageDown'],
  foot: ['KeyB'], view: ['KeyV'], sensor: ['KeyT'], drive: ['KeyG'], level: ['KeyL'], constellations: ['KeyK'], pause: ['Escape', 'KeyP'],
};

export class Input {
  constructor(target = window, bindings = DEFAULT_BINDINGS) {
    this.bindings = JSON.parse(JSON.stringify(bindings)); this.keys = new Set(); this.pressed = new Set(); this.mouse = { dx: 0, dy: 0, wheel: 0, down: false }; this.touch = { lx: 0, ly: 0, rx: 0, ry: 0, active: false };
    this._on = [];
    const on = (el, ev, fn, opt) => { el.addEventListener(ev, fn, opt); this._on.push([el, ev, fn]); };
    on(target, 'keydown', (e) => { if (e.target && /INPUT|SELECT|TEXTAREA/.test(e.target.tagName)) return; if (!this.keys.has(e.code)) this.pressed.add(e.code); this.keys.add(e.code); if (['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.code)) e.preventDefault(); });
    on(target, 'keyup', (e) => this.keys.delete(e.code));
    on(target, 'blur', () => this.keys.clear());
  }
  /** Attach mouse-look + wheel to an element (drag to look). */
  attachPointer(el) {
    const on = (ev, fn, opt) => { el.addEventListener(ev, fn, opt); this._on.push([el, ev, fn]); };
    on('pointerdown', (e) => { if (e.pointerType !== 'touch') { this.mouse.down = true; el.setPointerCapture(e.pointerId); } });
    on('pointerup', () => { this.mouse.down = false; });
    on('pointermove', (e) => { if (this.mouse.down) { this.mouse.dx += e.movementX; this.mouse.dy += e.movementY; } });
    on('wheel', (e) => { this.mouse.wheel += Math.sign(e.deltaY); e.preventDefault(); }, { passive: false });
    // two-thumb touch: left half = move stick, right half = look/turn stick
    const sticks = new Map();
    on('touchstart', (e) => { for (const t of e.changedTouches) sticks.set(t.identifier, { x0: t.clientX, y0: t.clientY, left: t.clientX < el.clientWidth / 2 }); this.touch.active = true; e.preventDefault(); }, { passive: false });
    on('touchmove', (e) => { for (const t of e.changedTouches) { const s = sticks.get(t.identifier); if (!s) continue; const x = clamp((t.clientX - s.x0) / 70, -1, 1), y = clamp((t.clientY - s.y0) / 70, -1, 1); if (s.left) { this.touch.lx = x; this.touch.ly = y; } else { this.touch.rx = x; this.touch.ry = y; } } e.preventDefault(); }, { passive: false });
    const end = (e) => { for (const t of e.changedTouches) { const s = sticks.get(t.identifier); if (s) { if (s.left) this.touch.lx = this.touch.ly = 0; else this.touch.rx = this.touch.ry = 0; sticks.delete(t.identifier); } } };
    on('touchend', end); on('touchcancel', end);
  }
  held(action) { return (this.bindings[action] || []).some((k) => this.keys.has(k)); }
  /** True once per key press. */
  hit(action) { return (this.bindings[action] || []).some((k) => this.pressed.has(k)); }
  axis(neg, pos) { return (this.held(pos) ? 1 : 0) - (this.held(neg) ? 1 : 0); }
  gamepad() { const g = (navigator.getGamepads ? [...navigator.getGamepads()] : []).find(Boolean); if (!g) return null; const dz = (v) => (Math.abs(v) < 0.12 ? 0 : v); return { lx: dz(g.axes[0]), ly: dz(g.axes[1]), rx: dz(g.axes[2]), ry: dz(g.axes[3]), lt: g.buttons[6]?.value || 0, rt: g.buttons[7]?.value || 0, a: g.buttons[0]?.pressed, b: g.buttons[1]?.pressed, lb: g.buttons[4]?.pressed, rb: g.buttons[5]?.pressed }; }
  /** Call at the end of each frame. */
  endFrame() { this.pressed.clear(); this.mouse.dx = this.mouse.dy = this.mouse.wheel = 0; }
  dispose() { for (const [el, ev, fn] of this._on) el.removeEventListener(ev, fn); }
}

/** Which scheme a craft uses, with the key legend shown to the player. */
export function schemeFor(spec, drive) {
  if (drive === 'origin') return { id: 'origin', legend: ['W/S  forward / back', 'A/D  slide left / right', 'R/F  up / down', 'Arrows or drag  turn', 'Q/E  roll', '+/-  speed range (ground to galaxy)', 'Shift  surge', 'X  stop dead', 'L  self-level'] };
  const c = spec.flightClass;
  if (c === 'none') return { id: 'none', legend: ['Not a craft: move the light source with A/D and W/S'] };
  if (c === 'balloon') return { id: 'balloon', legend: ['R  drop ballast (rise)', 'F  open valve (sink)', 'No sideways steering: it goes where the wind goes'] };
  if (c === 'rocket') return { id: 'rocket', legend: ['+/-  throttle', 'W/S  pitch', 'A/D  yaw', 'Q/E  roll'] };
  if (HOVER_CLASSES.has(c)) return { id: 'hover', legend: ['W/S  forward / back', 'A/D  slide left / right', 'Q/E  spin', 'R/F  up / down', 'Shift  top speed', 'X  brake to a hover'] };
  if (WING_CLASSES.has(c)) return { id: 'wing', legend: ['A/D  bank and turn', 'W/S  nose down / up', '+/-  throttle', 'Shift  top speed', 'X  slow to minimum'] };
  return { id: 'hover', legend: [] };
}

/** Per-frame: read the devices and produce flight controls for the craft's scheme. state keeps throttle between frames. */
export function readControls(input, scheme, state, dt) {
  const c = emptyControls(), g = input.gamepad(), t = input.touch;
  const x = clamp(input.axis('left', 'right') + (g ? g.lx : 0) + t.lx, -1, 1), y = clamp(input.axis('back', 'forward') - (g ? g.ly : 0) - t.ly, -1, 1);
  const yaw = clamp(input.axis('yawLeft', 'yawRight') + (g ? g.rx : 0) + t.rx, -1, 1), v = clamp(input.axis('down', 'up') - (g ? g.ry : 0) - t.ry, -1, 1);
  state.throttle = clamp((state.throttle ?? 0.6) + (input.axis('throttleDown', 'throttleUp') + (g ? g.rt - g.lt : 0)) * dt * 0.5, 0, 1);
  c.throttle = state.throttle; c.boost = input.held('boost') || !!(g && g.rb); c.brake = input.held('brake') || !!(g && g.b);
  if (input.hit('level')) state.level = !(state.level ?? true); c.level = state.level ?? true;
  switch (scheme.id) {
    case 'origin': {            // W/S/A/D/R/F translate, arrows (or right stick) turn, Q/E roll, +/- or wheel set the speed range
      const k = (code) => (input.keys.has(code) ? 1 : 0);
      c.forward = clamp(k('KeyW') - k('KeyS') - (g ? g.ly : 0) - t.ly, -1, 1); c.strafe = clamp(k('KeyD') - k('KeyA') + (g ? g.lx : 0) + t.lx, -1, 1); c.lift = clamp(k('KeyR') + k('Space') - k('KeyF') - k('KeyC'), -1, 1);
      c.yaw = clamp(k('ArrowRight') - k('ArrowLeft') + (g ? g.rx : 0) + t.rx, -1, 1); c.pitch = clamp(k('ArrowUp') - k('ArrowDown') - (g ? g.ry : 0) - t.ry, -1, 1); c.roll = k('KeyE') - k('KeyQ');
      c.throttleDelta = (input.axis('throttleDown', 'throttleUp') + (g ? g.rt - g.lt : 0)) * 0.35 - input.mouse.wheel * 1.2; break;
    }
    case 'hover': c.forward = y; c.strafe = x; c.yaw = yaw; c.lift = v; break;
    case 'wing': c.roll = x; c.pitch = -y; c.yaw = yaw; break;                 // W / stick forward = nose down, S / stick back = nose up
    case 'balloon': c.lift = v; break;
    case 'rocket': c.pitch = y; c.yaw = x; c.roll = yaw; break;
    default: break;
  }
  return c;
}
