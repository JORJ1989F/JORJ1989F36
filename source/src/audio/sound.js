// All sound is synthesised live from the real state of the flight: engines, air rushing past, sea, thumps and booms.
// Outside in a vacuum there is nothing to hear; inside the cabin you still feel the hull hum.
import { clamp } from '../core/math.js';
const NOISE_S = 4;
export class Sound {
  constructor(volume = 0.6) { this.volume = volume; this.ctx = null; this.cls = null; this.last = {}; const go = () => this.start(); for (const e of ['pointerdown', 'keydown', 'touchstart']) window.addEventListener(e, go, { passive: true }); this._off = () => { for (const e of ['pointerdown', 'keydown', 'touchstart']) window.removeEventListener(e, go); }; }
  start() {
    if (this.ctx) { if (this.ctx.state === 'suspended') this.ctx.resume().catch(() => {}); return; }
    const AC = window.AudioContext || window.webkitAudioContext; if (!AC) return; let c; try { c = this.ctx = new AC(); } catch { return; }
    const mk = (fn) => { const b = c.createBuffer(1, c.sampleRate * NOISE_S, c.sampleRate), d = b.getChannelData(0); fn(d); return b; };
    this.white = mk((d) => { for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1; }); this.brown = mk((d) => { let v = 0; for (let i = 0; i < d.length; i++) { v = (v + (Math.random() * 2 - 1) * 0.05) * 0.985; d[i] = v * 3.2; } const n = c.sampleRate * 0.2 | 0; for (let i = 0; i < n; i++) d[i] = d[i] * (i / n) + d[d.length - n + i] * (1 - i / n); });
    this.master = c.createGain(); this.master.gain.value = this.volume; const comp = c.createDynamicsCompressor(); comp.threshold.value = -16; comp.ratio.value = 5; this.tone = c.createBiquadFilter(); this.tone.type = 'lowpass'; this.tone.frequency.value = 18000; this.tone.connect(comp); comp.connect(this.master); this.master.connect(c.destination);
    const loop = (buf, type, f, q) => { const s = c.createBufferSource(); s.buffer = buf; s.loop = true; const b = c.createBiquadFilter(); b.type = type; b.frequency.value = f; b.Q.value = q; const g = c.createGain(); g.gain.value = 0; s.connect(b); b.connect(g); g.connect(this.tone); s.start(0, Math.random() * 3); return { g: g.gain, f: b.frequency, r: s.playbackRate }; };
    this.wind = loop(this.white, 'bandpass', 500, 0.7); this.gust = loop(this.brown, 'lowpass', 300, 0.3); this.roar = loop(this.brown, 'lowpass', 220, 0.4); this.hiss = loop(this.white, 'highpass', 2500, 0.3); this.sea = loop(this.brown, 'bandpass', 420, 0.5); this.fizz = loop(this.white, 'bandpass', 900, 2.5);
    const reel = mk((d) => { const n = c.sampleRate / 24; for (let i = 0; i < d.length; i++) { const p = i % n, q = (i + n * 0.45) % n; d[i] = (Math.random() * 2 - 1) * (Math.exp(-p / 90) + 0.45 * Math.exp(-q / 60) + 0.07) + 0.10 * Math.sin((i / c.sampleRate) * 6.2832 * 120); } });      // a projector pulling 24 pictures a second
    this.reel = loop(reel, 'bandpass', 1500, 0.4); this.tape = loop(this.white, 'bandpass', 4200, 0.35); this.radio = loop(this.white, 'bandpass', 1700, 1.6); this.mic = loop(this.brown, 'lowpass', 240, 0.6);
    const tone = (type, f) => { const o = c.createOscillator(), g = c.createGain(); o.type = type; o.frequency.value = f; g.gain.value = 0; o.connect(g); g.connect(this.tone); o.start(); return { f: o.frequency, g: g.gain }; };
    this.hum = [tone('sine', 46), tone('sine', 69.4), tone('triangle', 92.5), tone('sine', 139)]; this.shim = tone('sine', 880); this.whine = [tone('sawtooth', 1400), tone('sine', 2810)]; this.blade = [tone('sawtooth', 90), tone('triangle', 181), tone('square', 60)];
  }
  setVolume(v) { this.volume = v; if (this.master) this.master.gain.setTargetAtTime(v, this.ctx.currentTime, 0.05); }
  /** One short sound. kind: thud, boom, click, pass, fail, splash, step */
  hit(kind, k = 1) {
    const c = this.ctx; if (!c || c.state !== 'running') return; const t = c.currentTime, g = c.createGain(); g.connect(this.tone);
    const osc = (type, f0, f1, d, a, at = 0) => { const o = c.createOscillator(), q = c.createGain(); o.type = type; o.frequency.setValueAtTime(f0, t + at); o.frequency.exponentialRampToValueAtTime(Math.max(f1, 1), t + at + d); q.gain.setValueAtTime(0.0001, t + at); q.gain.exponentialRampToValueAtTime(a * k, t + at + 0.008); q.gain.exponentialRampToValueAtTime(0.0001, t + at + d); o.connect(q); q.connect(g); o.start(t + at); o.stop(t + at + d + 0.05); };
    const burst = (buf, type, f, d, a, at = 0) => { const s = c.createBufferSource(), b = c.createBiquadFilter(), q = c.createGain(); s.buffer = buf; b.type = type; b.frequency.value = f; q.gain.setValueAtTime(a * k, t + at); q.gain.exponentialRampToValueAtTime(0.0001, t + at + d); s.connect(b); b.connect(q); q.connect(g); s.start(t + at, Math.random() * 3); s.stop(t + at + d + 0.05); };
    if (kind === 'boom') { for (const at of [0, 0.13]) { osc('sine', 70, 24, 0.6, 0.9, at); burst(this.brown, 'lowpass', 420, 0.7, 1.4, at); } burst(this.brown, 'lowpass', 160, 3.2, 0.6, 0.25); }
    else if (kind === 'thud') { osc('sine', 95, 34, 0.32, 0.7); burst(this.brown, 'lowpass', 500, 0.35, 0.9); } else if (kind === 'splash') { burst(this.white, 'bandpass', 900, 1.1, 0.5); burst(this.brown, 'lowpass', 500, 0.8, 1); }
    else if (kind === 'step') burst(this.brown, 'bandpass', 260 + Math.random() * 160, 0.11, 0.5); else if (kind === 'click') osc('sine', 1250, 900, 0.045, 0.05); else if (kind === 'pass') { osc('sine', 660, 660, 0.35, 0.12); osc('sine', 990, 990, 0.6, 0.12, 0.14); } else if (kind === 'ring') { osc('sine', 880, 880, 0.18, 0.12); osc('sine', 1320, 1320, 0.42, 0.12, 0.07); } else if (kind === 'done') [523, 659, 784, 1047].forEach((f, i) => osc('triangle', f, f, 0.5, 0.13, i * 0.12)); else if (kind === 'fail') osc('sine', 300, 170, 0.6, 0.16);
  }
  /** s: { flying, cls, prop, origin, thrust 0..1, speed, top, airspeed, density (1 = sea level), mach, q, inside, overWater, clearance, underwater, heat, landed, paused, foot } */
  update(dt, s) {
    const c = this.ctx; if (!c || c.state !== 'running') return; const t = c.currentTime, set = (p, v, k = 0.09) => p.setTargetAtTime(v, t, k), on = s.flying && !s.paused ? 1 : 0, cam = s.cam || '', air = clamp(Math.sqrt(Math.max(s.density, 0)), 0, 1.2), heard = s.inside ? 1 : clamp(air * 1.4, 0, 1), foot = s.foot ? 0 : 1;
    set(this.tone.frequency, s.underwater ? 420 : s.inside ? 4200 : 18000, 0.15);
    // air
    const v = s.airspeed || 0, w = on * foot * clamp(Math.sqrt(Math.max(s.q || 0, 0)) / 190, 0, 1) * (s.inside ? 0.6 : 1); set(this.wind.g, w * 0.34); set(this.wind.f, 260 + clamp(v, 0, 1200) * 1.7); set(this.gust.g, w * 0.6 + on * clamp(air, 0, 1) * clamp(1 - (s.clearance || 0) / 900, 0, 1) * (0.10 + 0.05 * Math.sin(t * 0.7) + 0.04 * Math.sin(t * 1.9))); set(this.gust.f, 180 + clamp(v, 0, 800) * 0.7);
    set(this.sea.g, on * (s.overWater ? clamp(1 - s.clearance / 260, 0, 1) : 0) * (0.22 + 0.16 * Math.sin(t * 0.85) + 0.08 * Math.sin(t * 1.7 + 1)) * (s.underwater ? 1.6 : 1)); set(this.fizz.g, on * (s.underwater ? 0.10 + 0.05 * Math.sin(t * 7) : 0));
    // engines
    const th = clamp(s.thrust || 0, 0, 1), k = on * heard * foot * (cam ? 0.3 : 1), jet = !s.origin && s.cls === 'wing' && !s.prop, prop = !s.origin && (s.prop || ['multirotor', 'swarm', 'disc'].includes(s.cls)), rocket = !s.origin && s.cls === 'rocket', field = s.origin || ['field', 'omni', 'vectored'].includes(s.cls);
    set(this.roar.g, k * (rocket ? 1.9 * th : jet ? 0.55 * (0.3 + th) : 0) + on * clamp((s.heat || 0), 0, 1) * 1.2); set(this.roar.f, rocket ? 260 + th * 320 : 240 + th * 420); set(this.hiss.g, k * (rocket ? 0.12 * th : jet ? 0.05 * (0.4 + th) : 0));
    set(this.whine[0].g, k * (jet ? 0.007 : 0)); set(this.whine[1].g, k * (jet ? 0.011 : 0)); set(this.whine[0].f, 900 + th * 1500, 0.4); set(this.whine[1].f, 1900 + th * 3100, 0.4);
    const small = s.cls === 'multirotor' || s.cls === 'swarm', bf = small ? 150 + th * 130 : 62 + th * 50; set(this.blade[0].g, k * (prop ? 0.05 : 0)); set(this.blade[1].g, k * (prop ? 0.06 : 0)); set(this.blade[2].g, k * (prop ? 0.012 : 0)); set(this.blade[0].f, bf * (1 + 0.012 * Math.sin(t * 5)), 0.2); set(this.blade[1].f, bf * 2.01, 0.2); set(this.blade[2].f, bf * 0.5, 0.2);
    const sp = clamp(Math.log10(1 + (s.speed || 0)) / 9, 0, 1), up = 1 + sp * 0.9 + th * 0.12, beat = 0.72 + 0.28 * Math.sin(t * (1.1 + sp * 5)); this.hum.forEach((h, i) => { set(h.g, k * (field ? [0.20, 0.12, 0.05, 0.035][i] * (i % 2 ? beat : 1) : 0)); set(h.f, [46, 69.4, 92.5, 139][i] * up * (1 + 0.004 * Math.sin(t * (0.6 + i * 0.3))), 0.25); }); set(this.shim.g, k * (field ? 0.006 + sp * 0.014 : 0) * (0.6 + 0.4 * Math.sin(t * 3.1))); set(this.shim.f, 620 + sp * 900, 0.3);
    // what the camera itself adds: a projector, tape hiss, wind buffeting a phone, a voice channel with nobody on it
    const film = cam.startsWith('film'), pod = cam === 'ir' || cam === 'swir', buff = Math.max(0, Math.sin(t * 0.9) + Math.sin(t * 2.3 + 1) * 0.7 + Math.sin(t * 5.1) * 0.35); set(this.reel.g, on * (film ? 0.16 : 0)); set(this.tape.g, on * (cam === 'tape' ? 0.035 : cam === 'nvg' ? 0.02 : 0)); set(this.radio.g, on * (pod ? 0.016 + (Math.sin(t * 0.8) + Math.sin(t * 1.37) > 1.35 ? 0.05 : 0) : 0), 0.02); set(this.mic.g, on * (cam === 'phone' ? 0.22 + buff * 0.55 : cam === 'tape' ? 0.12 + buff * 0.25 : 0), 0.06);
    // moments
    const L = this.last; if (on) { if (L.mach < 1 && s.mach >= 1 && !s.inside && s.density > 0.02) this.hit('boom', 1); if (s.landed && !L.landed) this.hit('thud', 0.8); if (s.underwater !== L.underwater && L.underwater !== undefined) this.hit('splash', 1); } L.mach = s.mach || 0; L.landed = s.landed; L.underwater = s.underwater;
  }
  dispose() { this._off(); if (this.ctx) this.ctx.close(); }
}
