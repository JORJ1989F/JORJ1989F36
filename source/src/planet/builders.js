// A small crew of background threads that build terrain. Falls back to building on the main thread where threads are not allowed.
export class BuildCrew {
  constructor(source, heightMaps, count) {
    this.workers = []; this.jobs = new Map(); this.next = 0; this.known = new Set(); this.busy = 0; this.dead = false; if (!source) return;
    try {
      const url = URL.createObjectURL(new Blob([source], { type: 'text/javascript' }));
      for (let i = 0; i < count; i++) { const w = new Worker(url); w.load = 0; w.onmessage = ({ data }) => { w.load--; const j = this.jobs.get(data.id); if (j) { this.jobs.delete(data.id); this.busy--; j(data.fail ? null : data.a); } }; w.onerror = () => this._fail(); for (const [name, m] of Object.entries(heightMaps)) w.postMessage({ map: name, w: m.w, h: m.h, c: m.c, data: m.d }); this.workers.push(w); }
    } catch { this._fail(); }
  }
  _fail() { this.dead = true; for (const w of this.workers) w.terminate(); this.workers = []; const l = [...this.jobs.values()]; this.jobs.clear(); this.busy = 0; for (const j of l) j(null); }
  get ok() { return this.workers.length > 0; }
  get room() { return this.workers.length * 8 - this.busy; }
  know(def) { if (this.known.has(def.id)) return; this.known.add(def.id); for (const w of this.workers) w.postMessage({ def: JSON.parse(JSON.stringify(def)) }); }
  forget(id) { this.known.delete(id); }
  run(def, q, done) { this.know(def); const w = this.workers.reduce((a, b) => (b.load < a.load ? b : a)), id = ++this.next; w.load++; this.busy++; this.jobs.set(id, done); w.postMessage({ id, body: def.id, q }); }
  noise(n, done) { const w = this.workers[this.workers.length - 1], id = ++this.next; w.load++; this.busy++; this.jobs.set(id, done); w.postMessage({ id, noise: n }); }
  /** tell every thread about a measured place (bytes: null forgets it) */
  place(body, R, place, meta, bytes) { for (const w of this.workers) w.postMessage({ body, R, place, meta, bytes }); }
  shade(body, id, sun, done) { const w = this.workers[this.workers.length - 1], k = ++this.next; w.load++; this.busy++; this.jobs.set(k, done); w.postMessage({ id: k, body, shade: id, sun }); }
  dispose() { for (const w of this.workers) w.terminate(); this.workers = []; }
}
