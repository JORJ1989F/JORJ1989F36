// Background thread: builds terrain squares so the picture never waits for them.
import { createSurface, EquirectMap } from './surfaces.js';
import { Place, shadeRaster } from './ground.js';
import { buildPatchArrays } from './patchbuild.js';
import { cloudNoise } from '../sky/cloudnoise.js';
const maps = {}, surfaces = new Map();
self.onmessage = ({ data: m }) => {
  if (m.map) { maps[m.map] = new EquirectMap(m.w, m.h, m.data, m.c); return; }
  if (m.noise) { const a = cloudNoise(m.noise); self.postMessage({ id: m.id, a }, [a.buffer]); return; }
  if (m.place) { const all = maps.$places || (maps.$places = {}), l = all[m.body] || (all[m.body] = []), i = l.findIndex((p) => p.id === m.place.id); if (i >= 0) l.splice(i, 1); if (m.bytes) l.push(new Place(m.place, m.meta, m.bytes, m.R)); return; }
  if (m.shade) { const l = (maps.$places || {})[m.body] || [], p = l.find((q) => q.id === m.shade); const a = p ? { f: shadeRaster(p.f, p.w, m.sun), w: shadeRaster(p.w, null, m.sun) } : null; self.postMessage({ id: m.id, a }, a ? [a.f.buffer, a.w.buffer] : []); return; }
  if (m.def) { surfaces.set(m.def.id, createSurface(m.def, maps)); return; }
  const s = surfaces.get(m.body); if (!s) { self.postMessage({ id: m.id, fail: true }); return; }
  const a = buildPatchArrays(m.q, s.height, m.q.odd ? s.waterAt : null); self.postMessage({ id: m.id, a }, [a.p.buffer, a.n.buffer, a.n2.buffer, a.mo.buffer, a.dr.buffer, a.det.buffer, a.fine.buffer, a.hh.buffer, ...(a.wp ? [a.wp.buffer, a.wh.buffer] : [])]);
};
