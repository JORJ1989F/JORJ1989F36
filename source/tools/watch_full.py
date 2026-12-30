#!/usr/bin/env python3
"""Plays every sighting through the real Just Watch screen, drawing both cuts, and tracks memory:  python3 tools/watch_full.py <html or url> [from] [to]"""
import sys, time
from playwright.sync_api import sync_playwright
src = sys.argv[1]; a = int(sys.argv[2]) if len(sys.argv) > 2 else 0; z = int(sys.argv[3]) if len(sys.argv) > 3 else 9999
with sync_playwright() as p:
    b = p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--no-sandbox', '--mute-audio', '--disable-background-networking', '--enable-precise-memory-info', '--js-flags=--expose-gc'])
    pg = b.new_page(viewport={'width': 320, 'height': 180}); E = []; pg.on('console', lambda m: E.append(m.text[:200]) if m.type == 'error' else None); pg.on('pageerror', lambda e: E.append(str(e)[:200]))
    pg.goto((src if src.startswith('http') else 'file://' + src) + '?size=full&noscale=1&res=fast&quality=low'); pg.wait_for_function('window.__game && window.__game.ready', timeout=300000)
    n = pg.evaluate("async () => { window.g = __game; window.__manual = true; g.theater.options.voice = false; g.theater.click({ wpick: 0 }); g.theater.start('all'); window.c = performance.now(); window.tick = async (ok, max) => { let k = 0; for (; k < max; k++) { c += 90; g.frame(c); if (ok()) break; await new Promise((r) => setTimeout(r, 4)); } return k < max; }; return g.theater.plan.length; }"); t = time.time(); bad = []
    for i in range(a, min(n, z)):
        r = pg.evaluate("""async (i) => { const T = g.theater, S = T.state, out = []; window.__norender = true; T.go(i); for (let n = 0; n < 2; n++) { const ok = await tick(() => S.k === i && S.phase === 'play' && S.n === n && S.t > (n ? 1 : 2.5), 400); window.__norender = false; await tick(() => false, 1); window.__norender = true; out.push(ok); const q = new Uint8Array(4); if (n === 0) S.t = S.cuts[0].dur; } return out; }""", i)
        if not all(r): bad.append((i, r))
        if i % 25 == 0 or i == min(n, z) - 1: print(i, round(time.time() - t), 's', pg.evaluate("() => { if (window.gc) gc(); const m = g.pipeline.renderer.info.memory; return `geo ${m.geometries} tex ${m.textures} heap ${Math.round(performance.memory.usedJSHeapSize / 1e6)} MB prog ${g.pipeline.renderer.info.programs.length}`; }"), 'errors', len(E), pg.evaluate('g.errors.length'), flush=True)
    print('did not play:', bad[:10], 'errors:', E[:4], pg.evaluate('g.errors').__str__()[:600]); b.close()
