// Photo-scanned ground materials (public domain, CC0: ambientCG and Poly Haven), loaded as two texture arrays.
import { DataArrayTexture, LinearFilter, LinearMipmapLinearFilter, RepeatWrapping, RGBAFormat } from 'three';
export const GROUND = { CLAY: 0, SAND: 1, GRASS: 2, MOSS: 3, STONE: 4, CLIFF: 5, SNOW: 6, COUNT: 7 };
let _arr = null;
function toArray(img, size, aniso) {
  const n = GROUND.COUNT, c = document.createElement('canvas'); c.width = size; c.height = size; const g = c.getContext('2d', { willReadFrequently: true }), data = new Uint8Array(size * size * 4 * n), src = img.naturalWidth || img.width;
  for (let i = 0; i < n; i++) { g.drawImage(img, 0, i * src, src, src, 0, 0, size, size); data.set(g.getImageData(0, 0, size, size).data, i * size * size * 4); }
  const t = new DataArrayTexture(data, size, size, n); t.format = RGBAFormat; t.wrapS = t.wrapT = RepeatWrapping; t.magFilter = LinearFilter; t.minFilter = LinearMipmapLinearFilter; t.generateMipmaps = true; t.anisotropy = aniso; t.needsUpdate = true; return t;
}
/** images: { color, normal } HTML images holding the layers one above the other. */
export function setGroundImages(images, { size = 1024, anisotropy = 4 } = {}) {
  if (_arr) { _arr.color.dispose(); _arr.normal.dispose(); } _arr = images.color && images.normal ? { color: toArray(images.color, size, anisotropy), normal: toArray(images.normal, size, anisotropy), size } : null; return _arr;
}
export const groundArrays = () => _arr;

/** GLSL: lay(layer, weight, tiles, relief) mixes one material into gCol / gN / gH. "tiles" = how many fives of tiles fit in 256 m
 *  (so the pattern meets itself exactly from square to square). Needs vFine, gDx, gDy. */
export const GROUND_GLSL = /* glsl */`
uniform highp sampler2DArray uGC, uGN; uniform float uPhoto;
vec3 gCol = vec3(0.0); vec2 gN = vec2(0.0); float gH = 0.0, gW = 0.0;
vec3 photoC(vec2 p, vec2 dx, vec2 dy, float layer) { vec3 c = textureGrad(uGC, vec3(p, layer), dx, dy).rgb; return c * c * (c * 0.305306 + 0.682171) * 4.0 + c * 0.05; }
void layAt(float layer, float w, vec2 p, vec2 dx, vec2 dy, float k, bool turn, float relief, float near, float far) {
  if (w < 0.012) return;
  vec3 c = vec3(1.0); vec2 n = vec2(0.0); float h = 0.5, u = k / 256.0;                  // k*5 tiles across 256 m, turned 3-4-5
  if (near > 0.01) { mat2 m = turn ? mat2(3.0, -4.0, 4.0, 3.0) * u : mat2(5.0, 0.0, 0.0, 5.0) * u; vec2 a = m * dx, b = m * dy; vec3 q = vec3(m * p, layer); c = mix(c, photoC(q.xy, a, b, layer), near); vec3 t = textureGrad(uGN, q, a, b).rgb; n += transpose(m) * (t.rg * 2.0 - 1.0) / (5.0 * u) * near; h = mix(h, t.b, near); }
  if (far > 0.01) { float f = max(floor(k / 8.0 + 0.5), 1.0) / 256.0; mat2 m = turn ? mat2(4.0, 3.0, -3.0, 4.0) * f : mat2(5.0, 0.0, 0.0, 5.0) * f; vec2 a = m * dx, b = m * dy; vec3 q = vec3(m * p + 0.37, layer); c *= mix(vec3(1.0), photoC(q.xy, a, b, layer), far * 0.62); vec3 t = textureGrad(uGN, q, a, b).rgb; n += transpose(m) * (t.rg * 2.0 - 1.0) / (5.0 * f) * far * 0.6; h = mix(h, t.b, far * 0.4); }
  gCol += c * w; gN += n * relief * w; gH += h * w; gW += w;
}
void lay(float layer, float w, float k, float relief, float near, float far) { layAt(layer, w, vFine.xy, gDx, gDy, k, true, relief, near, far); }
`;
