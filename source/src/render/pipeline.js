// Rendering pipeline: HDR scene -> bloom -> tone mapping -> camera/eye pass.
// One log-depth scene covers a craft one metre away and a planet a billion kilometres away.
import { DepthTexture, FloatType, ACESFilmicToneMapping, PCFSoftShadowMap, HalfFloatType, PerspectiveCamera, Scene, SRGBColorSpace, Vector2, WebGLRenderer, WebGLRenderTarget } from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { CloudPass } from '../sky/clouds.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { FXAAShader } from 'three/examples/jsm/shaders/FXAAShader.js';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';
import { Footage } from './footage.js';

export const QUALITY = {
  low: { scatter: 0.45, galaxySteps: 22, label: 'Low (effects off)', bloom: false, msaa: 0, fxaa: true, patchRes: 24, splitFactor: 1.9, atmoViewSteps: 8, atmoLightSteps: 3, groundAtmoSteps: 4, groundLightSteps: 2, galaxyParticles: 15000, bakeWidth: 512, buildBudgetMs: 4, minCell: 3 },
  medium: { scatter: 0.8, galaxySteps: 30, label: 'Medium', cloudSteps: 44, cloudLight: 4, cloudScale: 0.45, bloom: true, msaa: 0, fxaa: true, patchRes: 40, splitFactor: 2.15, atmoViewSteps: 12, atmoLightSteps: 4, groundAtmoSteps: 6, groundLightSteps: 3, galaxyParticles: 40000, bakeWidth: 1024, buildBudgetMs: 6, minCell: 1.5 },
  high: { scatter: 1.2, galaxySteps: 44, label: 'High', cloudSteps: 64, cloudLight: 5, cloudScale: 0.5, bloom: true, msaa: 0, fxaa: true, patchRes: 48, splitFactor: 2.5, atmoViewSteps: 16, atmoLightSteps: 6, groundAtmoSteps: 8, groundLightSteps: 4, galaxyParticles: 90000, bakeWidth: 2048, buildBudgetMs: 8, minCell: 1 },
  ultra: { scatter: 1.6, galaxySteps: 64, label: 'Ultra', cloudSteps: 96, cloudLight: 6, cloudScale: 0.6, bloom: true, msaa: 4, patchRes: 64, splitFactor: 3.3, atmoViewSteps: 24, atmoLightSteps: 8, groundAtmoSteps: 10, groundLightSteps: 4, galaxyParticles: 160000, bakeWidth: 2048, buildBudgetMs: 10, minCell: 0.75 },
};
export const RESOLUTIONS = { '720p': [1280, 720], '1080p': [1920, 1080], '1440p': [2560, 1440], '4K': [3840, 2160] };

// Camera / eye modes. The infrared look follows the released footage: grey-scale, either polarity,
// soft centre hot-spot (lens narcissus), grain, faint line banding, centre cross and corner ticks.
export const SENSOR_MODES = { normal: 0, ir: 1, nvg: 2, swir: 3, film: 4, handheld: 5 };
// Field-of-view steps of the Navy targeting pod that filmed FLIR/GIMBAL/GOFAST (degrees).
export const ATFLIR_FOV = { WFOV: 6.0, MFOV: 3.0, NAR: 0.7, 'NAR 2x': 0.35 };

const SENSOR_SHADER = {
  uniforms: { tDiffuse: { value: null }, uMode: { value: 0 }, uPolarity: { value: 1 }, uTime: { value: 0 }, uRes: { value: new Vector2(1280, 720) }, uNarcissus: { value: 0.35 }, uGrain: { value: 0.05 },
    uReticle: { value: 0 }, uTint: { value: new Vector2(0, 0) }, uSat: { value: 1 }, uGain: { value: 1 }, uVignette: { value: 0 }, uPop: { value: 1 } },
  vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }',
  fragmentShader: /* glsl */`
    uniform sampler2D tDiffuse; uniform float uMode, uPolarity, uTime, uNarcissus, uGrain, uReticle, uSat, uGain, uVignette; uniform float uPop; uniform vec2 uRes; uniform vec2 uTint; varying vec2 vUv;
    float hash(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
    void main() {
      vec2 uv = vUv; vec2 c = uv - 0.5; c.x *= uRes.x / uRes.y; float r = length(c);
      if (uMode > 4.5) uv += vec2(sin(uTime * 7.3) + sin(uTime * 13.1), cos(uTime * 5.7) + sin(uTime * 11.3)) * 0.0016;     // hand shake
      vec3 col = texture2D(tDiffuse, uv).rgb;
      float n = hash(uv * uRes + fract(uTime) * 91.7) - 0.5;
      if (uMode > 0.5 && uMode < 3.5) {
        float l = dot(col, vec3(0.299, 0.587, 0.114));
        float m = 0.0, v = 0.0; for (int i = 0; i < 12; i++) { float a = float(i) * 2.0944 + 0.4; vec2 o = vec2(cos(a), sin(a)) * (0.16 + 0.032 * float(i)); float s = min(dot(texture2D(tDiffuse, 0.5 + o * vec2(0.9, 0.95)).rgb, vec3(0.299, 0.587, 0.114)), 1.0); m += s; v += s * s; }
        m /= 12.0; v = sqrt(max(v / 12.0 - m * m, 0.0));                        // automatic gain: stretch whatever contrast the scene has
        l = clamp(0.40 + (l - m) * clamp(0.13 / max(v, 0.012), 1.0, 5.0), 0.0, 1.15);
        if (uPolarity < 0.0) l = 1.0 - l;
        l = l * 0.82 + 0.09;
        l += uNarcissus * (exp(-r * r * 9.0) * 0.22 - 0.07 + 0.05 * sin(r * 26.0) * exp(-r * 3.0));           // centre hot-spot and ring
        l += n * uGrain * 1.3 + sin(uv.y * uRes.y * 3.14159) * 0.008 + (hash(vec2(floor(uv.y * uRes.y * 0.5), floor(uTime * 24.0))) - 0.5) * 0.02;
        col = uMode > 1.5 && uMode < 2.5 ? vec3(0.12, 1.0, 0.22) * (l * 1.25) : vec3(l);
      } else if (uMode > 3.5 && uMode < 4.5) {                                 // 16 mm / 8 mm film
        float l = dot(col, vec3(0.3, 0.59, 0.11)); col = mix(vec3(l), col, 0.55) * vec3(1.06, 1.0, 0.88) + n * uGrain * 3.0;
        col *= 0.92 + 0.08 * hash(vec2(floor(uTime * 18.0), 3.0));
      } else {
        float l = dot(col, vec3(0.299, 0.587, 0.114)); 
        if (uPop > 0.0) {      // finish of a good camera: a little sharpness, gentle contrast, richer colour in the middle tones
          vec2 px = 1.0 / uRes; vec3 b = (texture2D(tDiffuse, uv + vec2(px.x, 0.0)).rgb + texture2D(tDiffuse, uv - vec2(px.x, 0.0)).rgb + texture2D(tDiffuse, uv + vec2(0.0, px.y)).rgb + texture2D(tDiffuse, uv - vec2(0.0, px.y)).rgb) * 0.25;
          col = max(col + clamp((col - b) * 0.55, -0.06, 0.06) * uPop, 0.0); vec3 s = col * col * (3.0 - 2.0 * col); col = mix(col, s, 0.22 * uPop); l = dot(col, vec3(0.299, 0.587, 0.114)); float hi = max(col.r, max(col.g, col.b)), sat = (hi - min(col.r, min(col.g, col.b))) / max(hi, 1e-3); col = max(mix(vec3(l), col, 1.0 + 0.14 * uPop * (1.0 - sat)), 0.0);
        }
        col = mix(vec3(l), col, uSat) * uGain; col.r *= 1.0 + uTint.x; col.b *= 1.0 + uTint.y; col += n * uGrain;
      }
      col *= 1.0 - uVignette * smoothstep(0.35, 0.95, r);
      if (uReticle > 0.5) {                                                    // centre cross with a gap, plus corner ticks
        vec2 p = (vUv - 0.5) * uRes; vec2 a = abs(p); float t = 0.0;
        t += step(a.y, 0.8) * step(7.0, a.x) * step(a.x, 22.0) + step(a.x, 0.8) * step(7.0, a.y) * step(a.y, 22.0);
        vec2 q = abs(a - uRes * vec2(0.23, 0.27)); t += (step(q.x, 6.0) * step(q.y, 0.8) + step(q.y, 6.0) * step(q.x, 0.8)) * 0.8;
        col = mix(col, uMode > 0.5 ? vec3(0.35, 0.85, 0.9) : vec3(0.85, 1.0, 0.85), clamp(t, 0.0, 1.0) * 0.85);
      }
      gl_FragColor = vec4(col, 1.0);
    }`,
};

export class Pipeline {
  constructor(canvas, { quality = 'medium', width = 1280, height = 720 } = {}) {
    this.canvas = canvas; this.qualityName = quality; this.quality = QUALITY[quality];
    this.renderer = new WebGLRenderer({ canvas, antialias: false, logarithmicDepthBuffer: true, powerPreference: 'high-performance', preserveDrawingBuffer: false });
    this.renderer.outputColorSpace = SRGBColorSpace; this.renderer.toneMapping = ACESFilmicToneMapping; this.renderer.toneMappingExposure = 1; this.renderer.setPixelRatio(1);
    this.renderer.shadowMap.enabled = true; this.renderer.shadowMap.type = PCFSoftShadowMap;
    this.scene = new Scene();
    this.camera = new PerspectiveCamera(55, width / height, 0.1, 1e14);
    this._build(width, height);
  }
  _build(w, h) {
    this.width = w; this.height = h; this.renderer.setSize(w, h, false);
    if (this.composer) { for (const p of this.composer.passes) if (p.dispose && !(this.footage && p === this.footage.pass)) p.dispose(); this.composer.renderTarget1.dispose(); this.composer.renderTarget2.dispose(); this.composer.dispose(); }
    const rt = new WebGLRenderTarget(w, h, { type: HalfFloatType, samples: this.quality.msaa });
    rt.depthTexture = new DepthTexture(w, h, FloatType); this.composer = new EffectComposer(this.renderer, rt); this.composer.renderTarget2.depthTexture = new DepthTexture(w, h, FloatType);      // its own depth: the copy made by the composer would share one
    this.composer.setPixelRatio(1); this.composer.setSize(w, h);
    this.base = new RenderPass(this.stage ? this.stage.scene : this.scene, this.stage ? this.stage.cam : this.camera); this.composer.addPass(this.base);
    this.clouds = null; if (this.quality.cloudSteps) { this.clouds = new CloudPass(this.quality, this.camera.far); this.clouds.setSize(w, h); this.composer.addPass(this.clouds); }
    this.bloom = null;
    if (this.quality.bloom) { this.bloom = new UnrealBloomPass(new Vector2(w, h), 0.34, 0.6, 1.3);
      for (const m of this.bloom.separableBlurMaterials) { const c = m.uniforms.gaussianCoefficients.value, s = Math.max(c.length / 2.3, 1.1); for (let i = 0; i < c.length; i++) c[i] = Math.exp(-0.5 * i * i / (s * s)); }
      this.bloom.materialHighPassFilter.fragmentShader = this.bloom.materialHighPassFilter.fragmentShader.replace('gl_FragColor = mix(', 'texel.rgb *= min(1.0, 14.0 / max(max(texel.r, texel.g), max(texel.b, 1e-4)));\n\t\t\t\t\tgl_FragColor = mix(');
      this.composer.addPass(this.bloom); }
    this.composer.addPass(new OutputPass());
    this.fxaa = null; if (this.quality.fxaa) { this.fxaa = new ShaderPass(FXAAShader); this.fxaa.uniforms.resolution.value.set(1 / w, 1 / h); this.composer.addPass(this.fxaa); }      // smooths edges for a fraction of what multisampling costs on finely divided ground
    this.sensor = new ShaderPass(SENSOR_SHADER); this.sensor.uniforms.uRes.value.set(w, h); this.composer.addPass(this.sensor);
    this.footage = this.footage || new Footage(); this.footage.pass.uniforms.uRes.value.set(w, h); this.composer.addPass(this.footage.pass);      // real-camera look, used by Just Watch
    this.camera.aspect = w / h; this.camera.updateProjectionMatrix();
  }
  /** Internal render size in pixels (up to 3840x2160). The canvas is stretched to its CSS box by the page. */
  setResolution(w, h) {
    if (w === this.width && h === this.height) return;
    this.width = w; this.height = h; this.renderer.setSize(w, h, false); this.composer.setSize(w, h); this.sensor.uniforms.uRes.value.set(w, h); this.footage.pass.uniforms.uRes.value.set(w, h); if (this.fxaa) this.fxaa.uniforms.resolution.value.set(1 / w, 1 / h); this.camera.aspect = w / h; this.camera.updateProjectionMatrix();
  }
  setQuality(name) { this.qualityName = name; this.quality = QUALITY[name]; this._build(this.width, this.height); }
  /** mode: key of SENSOR_MODES. opts: { polarity: 'white'|'black', reticle, narcissus, grain } */
  setSensor(mode, opts = {}) {
    const u = this.sensor.uniforms; this.sensorMode = mode; u.uMode.value = SENSOR_MODES[mode] ?? 0; u.uPolarity.value = opts.polarity === 'black' ? -1 : 1;
    u.uReticle.value = opts.reticle ? 1 : 0; u.uNarcissus.value = opts.narcissus ?? (mode === 'ir' || mode === 'swir' ? 0.35 : 0); u.uGrain.value = opts.grain ?? (mode === 'normal' ? 0 : 0.05); u.uVignette.value = mode === 'normal' ? 0 : 0.35;
  }
  /** Pilot eyesight: { saturation, gain, warm, cool, vignette } on top of the normal view. */
  setVision(v = {}) { const u = this.sensor.uniforms; u.uSat.value = v.saturation ?? 1; u.uGain.value = v.gain ?? 1; u.uTint.value.set(v.warm ?? 0, v.cool ?? 0); if (this.sensorMode === 'normal' || !this.sensorMode) u.uVignette.value = v.vignette ?? 0; }
  /** Draw another scene through the same lens and finish, or null to go back to the world. */
  setStage(scene, cam) { this.stage = scene ? { scene, cam } : null; this.base.scene = scene || this.scene; this.base.camera = cam || this.camera; if (this.clouds) this.clouds.enabled = false; this.footage.use(null); }
  get pxPerRad() { return this.height / (2 * Math.tan((this.camera.fov * Math.PI) / 360)); }
  /** Finer clouds for a zoomed-in camera: { steps, scale } or null for the normal setting. */
  setCloudDetail(d) { const c = this.clouds; if (!c) return; const n = d ? Math.max(d.steps, this.quality.cloudSteps) : this.quality.cloudSteps, s = d ? Math.max(d.scale, this.quality.cloudScale) : this.quality.cloudScale; if (c.mat.defines.CLOUD_STEPS !== n) { c.mat.defines.CLOUD_STEPS = n; c.mat.needsUpdate = true; } if (c.scale !== s) { c.scale = s; c.setSize(this.width, this.height); } c.mat.uniforms.uSpin.value = d ? 1 : 0; }
  render(time) { this.sensor.uniforms.uTime.value = time % 1000; this.composer.render(); }
}
