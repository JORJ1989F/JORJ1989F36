// Background thread: builds terrain squares so the picture never waits for them.
import { createSurface, EquirectMap } from './surfaces.js';
import { buildPatchArrays } from './patchbuild.js';
import { cloudNoise } from '../sky/cloudnoise.js';
const maps = {}, surfaces = new Map();
self.onmessage = ({ data: m }) => {
  if (m.map) { maps[m.map] = new EquirectMap(m.w, m.h, m.data, m.c); return; }
  if (m.noise) { const a = cloudNoise(m.noise); self.postMessage({ id: m.id, a }, [a.buffer]); return; }
  if (m.def) { surfaces.set(m.def.id, createSurface(m.def, maps)); return; }
  const s = surfaces.get(m.body); if (!s) { self.postMessage({ id: m.id, fail: true }); return; }
  const a = buildPatchArrays(m.q, s.height); self.postMessage({ id: m.id, a }, [a.p.buffer, a.n.buffer, a.dr.buffer, a.det.buffer, a.fine.buffer, a.hh.buffer, ...(a.wp ? [a.wp.buffer] : [])]);
};
