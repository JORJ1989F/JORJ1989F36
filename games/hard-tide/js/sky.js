import { THREE, WEATHER, loadImg, U } from './render.js';
const cache = {};
// Decodes the sky photo to light values once, then builds the reflection map from it.
export async function setSky(R, scene, far, name, sd, s) {
  const w = WEATHER[name]; let c = cache[name];
  if (!c) {
    const img = await loadImg('assets/' + w.sky + '.jpg'), t = new THREE.Texture(img); t.minFilter = t.magFilter = THREE.LinearFilter; t.generateMipmaps = false; t.wrapS = THREE.RepeatWrapping; t.needsUpdate = true;
    const W = 512, H = 256, cv = document.createElement('canvas'); cv.width = W; cv.height = H; const g = cv.getContext('2d'); g.drawImage(img, 0, 0, W, Math.round(H * 660 / 1024)); const d = g.getImageData(0, 0, W, H).data, f = new Float32Array(W * H * 4), rot = .5 - (Math.atan2(sd.z, sd.x) / 6.2831853 + .5), G = [.075, .075, .07], sb = s.power * .006;
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const o = (y * W + x) * 4, yy = Math.min(y, H / 2 - 1), xs = ((Math.round(x + rot * W) % W) + W) % W, i = (yy * W + xs) * 4; for (let k = 0; k < 3; k++) { let v = (d[i + k] / 255) ** 2.2; v = v / Math.max(1 - v, .02); if (y > H / 2) { const a = Math.min(1, (y - H / 2) / 14); v = v * (1 - a) + (G[k] * (1.2 + sb * 18 * s.col[k])) * a; } f[((H - 1 - y) * W + x) * 4 + k] = v; } f[((H - 1 - y) * W + x) * 4 + 3] = 1; }
    const e = new THREE.DataTexture(f, W, H, THREE.RGBAFormat, THREE.FloatType); e.mapping = THREE.EquirectangularReflectionMapping; e.minFilter = e.magFilter = THREE.LinearFilter; e.needsUpdate = true; const pm = new THREE.PMREMGenerator(R.r), env = pm.fromEquirectangular(e).texture; pm.dispose(); e.dispose(); c = cache[name] = { t, env, rot };
  }
  scene.environment = c.env; scene.environmentIntensity = w.env; const u = far.sky.material.uniforms; u.t.value = c.t; u.uRot.value = c.rot; u.uSun.value.copy(sd); u.uSc.value.set(...s.col).multiplyScalar(s.power); u.uBg.value = w.bg;
  const F = R.pFin.uniforms; F.uSun.value.copy(sd); F.uSc.value.set(...s.col).multiplyScalar(s.power); F.uFog.value.set(...w.fog); F.uFogD.value = w.fogD; F.uSat.value = w.sat; F.uExp.value = w.exp; R.pAO.uniforms.uSun.value.copy(sd); R.pAO.uniforms.uDen.value = w.den;
  U.uWet.value = w.wet; U.uRain.value = w.rain;
}
