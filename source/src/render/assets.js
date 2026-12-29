// Browser-side asset helpers: turn loaded images into GPU textures and CPU height rasters.
import { LinearFilter, LinearMipmapLinearFilter, RepeatWrapping, ClampToEdgeWrapping, SRGBColorSpace, NoColorSpace, Texture } from 'three';
import { EquirectMap } from '../planet/surfaces.js';

export function loadImage(src) { return new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = () => rej(new Error('image failed: ' + String(src).slice(0, 60))); i.src = src; }); }
export function makeTexture(image, { srgb = true, anisotropy = 4 } = {}) {
  const t = new Texture(image); t.colorSpace = srgb ? SRGBColorSpace : NoColorSpace; t.wrapS = RepeatWrapping; t.wrapT = ClampToEdgeWrapping;
  t.magFilter = LinearFilter; t.minFilter = LinearMipmapLinearFilter; t.generateMipmaps = true; t.anisotropy = anisotropy; t.needsUpdate = true; return t;
}
export function imageToEquirect(image) {
  const c = document.createElement('canvas'); c.width = image.naturalWidth || image.width; c.height = image.naturalHeight || image.height;
  const g = c.getContext('2d', { willReadFrequently: true }); g.drawImage(image, 0, 0);
  return new EquirectMap(c.width, c.height, g.getImageData(0, 0, c.width, c.height).data, 4);
}
/** sources: { name: url }. heightNames: names to also decode as CPU rasters. Returns { textures, heightMaps }. */
export async function loadMaps(sources, heightNames = []) {
  const textures = {}, heightMaps = {}, images = {};
  await Promise.all(Object.entries(sources).map(async ([name, url]) => {
    const img = await loadImage(url);
    if (heightNames.includes(name)) heightMaps[name] = imageToEquirect(img); else if (name.startsWith('ground_')) images[name] = img; else textures[name] = makeTexture(img, { srgb: !/ring/.test(name) || true });
  }));
  return { textures, heightMaps, images };
}
