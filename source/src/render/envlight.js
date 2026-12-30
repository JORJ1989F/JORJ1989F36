// Reflections and ambient light for craft, beings and scenery: a small picture of the surroundings (sky, sun,
// ground or planet, starlight) is rebuilt whenever they change noticeably and pre-blurred for every roughness.
import { BackSide, Mesh, PMREMGenerator, Scene, ShaderMaterial, SphereGeometry, Vector3 } from 'three';

export class EnvLight {
  constructor(renderer, scene) {
    this.scene = scene; this.gen = new PMREMGenerator(renderer); this.env = new Scene(); this.target = null; this.cool = 0; this.key = [];
    this.u = { uUp: { value: new Vector3(0, 1, 0) }, uSun: { value: new Vector3(0, 1, 0) }, uSunCol: { value: new Vector3() }, uZen: { value: new Vector3() }, uHor: { value: new Vector3() }, uGround: { value: new Vector3() }, uDip: { value: 0 }, uAir: { value: 1 } };
    this.mesh = new Mesh(new SphereGeometry(10, 48, 32), new ShaderMaterial({ side: BackSide, depthWrite: false, uniforms: this.u,
      vertexShader: 'varying vec3 vD; void main(){ vD = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader: `uniform vec3 uUp, uSun, uSunCol, uZen, uHor, uGround; uniform float uDip, uAir; varying vec3 vD;
        float H(vec3 p) { p = fract(p * 0.3183 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
        float N(vec3 x) { vec3 i = floor(x), f = fract(x); f = f * f * (3.0 - 2.0 * f); return mix(mix(mix(H(i), H(i + vec3(1, 0, 0)), f.x), mix(H(i + vec3(0, 1, 0)), H(i + vec3(1, 1, 0)), f.x), f.y), mix(mix(H(i + vec3(0, 0, 1)), H(i + vec3(1, 0, 1)), f.x), mix(H(i + vec3(0, 1, 1)), H(i + vec3(1, 1, 1)), f.x), f.y), f.z); }
        float F(vec3 p) { return N(p) * 0.52 + N(p * 2.1 + 3.0) * 0.28 + N(p * 4.3 + 7.0) * 0.2; }
        void main(){ vec3 d = normalize(vD); float h = dot(d, uUp) - uDip;
          vec3 sky = mix(uHor, uZen, pow(clamp(h, 0.0, 1.0), 0.45));
          sky += vec3(0.010, 0.011, 0.016) * (1.0 + 2.0 * pow(1.0 - abs(d.y), 6.0));                 // starlight and the galactic band
          float s = max(dot(d, uSun), 0.0); sky += uSunCol * (pow(s, 220.0) * 8.0 + uAir * pow(s, 24.0) * 0.16);
          { vec3 e = cross(uUp, abs(uUp.y) < 0.9 ? vec3(0.0, 1.0, 0.0) : vec3(1.0, 0.0, 0.0)); e = normalize(e); vec3 f = cross(uUp, e); float hh = max(h, 0.02); vec3 q = vec3(dot(d, e) / (hh + 0.16), dot(d, f) / (hh + 0.16), 4.0) * 1.35; float c = smoothstep(0.50, 0.66, F(q + 5.0)) * smoothstep(0.0, 0.10, h); vec3 lit = uHor * 0.75 + uSunCol * uAir * (0.10 + 0.22 * pow(s, 3.0)); sky = mix(sky, lit, c * 0.75 * uAir); }      // broken cloud, so mirrors have something to show
          float land = F(vec3(d.x, d.y, d.z) * 9.0 + 2.0), hill = 0.02 + 0.045 * F(vec3(d.x, 0.0, d.z) * 5.0); vec3 g = uGround * (0.75 + 0.25 * exp(h * 5.0)) * (0.62 + 0.76 * land); g = mix(g, uHor * 0.9, uAir * exp(h * 16.0) * 0.8);     // haze toward the horizon
          gl_FragColor = vec4(mix(g, sky, smoothstep(-0.02, 0.02, h - (hill - 0.03) * uAir)), 1.0); }` }));
    this.env.add(this.mesh);
  }
  /** p: { up, sunDir, sunCol:[r,g,b], zenith, horizon, ground:[...], dip (negative sine of the horizon dip), air } */
  update(dt, p) {
    this.cool -= dt;
    const k = [p.up.x * 6, p.up.y * 6, p.up.z * 6, p.sunDir.x * 6, p.sunDir.y * 6, p.sunDir.z * 6, p.dip * 8, ...p.zenith.map((v) => v * 6), ...p.horizon.map((v) => v * 6), ...p.ground.map((v) => v * 6), p.sunCol[0] * 2];
    let d = this.key.length ? 0 : 9; for (let i = 0; i < k.length && i < this.key.length; i++) d = Math.max(d, Math.abs(k[i] - this.key[i]));
    if (d < 0.22 || (this.cool > 0 && d < 1.5)) return;
    this.key = k; this.cool = 0.5; const u = this.u;
    u.uUp.value.copy(p.up); u.uSun.value.copy(p.sunDir); u.uSunCol.value.fromArray(p.sunCol); u.uZen.value.fromArray(p.zenith); u.uHor.value.fromArray(p.horizon); u.uGround.value.fromArray(p.ground); u.uDip.value = p.dip; u.uAir.value = p.air;
    const old = this.target; this.target = this.gen.fromScene(this.env, 0, 0.1, 50); this.scene.environment = this.target.texture; if (old) old.dispose();
  }
  dispose() { if (this.target) this.target.dispose(); this.gen.dispose(); this.mesh.geometry.dispose(); this.mesh.material.dispose(); }
}
