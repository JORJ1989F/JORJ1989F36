#!/usr/bin/env python3
"""Checks every Just Watch scene without drawing it:  python3 tools/watch_check.py <html>
Opens all sightings, flies each cut, and measures where the craft sits in the picture and how large it is."""
import sys, json, time
from playwright.sync_api import sync_playwright
with sync_playwright() as p:
    b = p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--no-sandbox', '--mute-audio', '--disable-background-networking'])
    pg = b.new_page(viewport={'width': 320, 'height': 180}); log = []; pg.on('console', lambda m: log.append(m.text[:200]) if m.type == 'error' else None); pg.on('pageerror', lambda e: log.append(str(e)[:200]))
    pg.goto(f"file://{sys.argv[1]}?size=full&noscale=1&res=fast&quality=low"); pg.wait_for_function('window.__game && window.__game.ready', timeout=300000); t = time.time(); n = pg.evaluate('() => { window.__manual = true; return __game.count.sight; }'); R = []
    for a in range(0, n, 20):
        R += pg.evaluate('''async ([a, e]) => { const g = __game, W = g.theater.watch, plan = g.theater.plan, out = []; for (let i = a; i < e; i++) { const s = plan[i]; try { await W.open(s); for (const view of ['film', 'eye', 'close']) { const cs = W.cuts(s, view, 'normal'), total = cs.reduce((x, c) => x + c.dur, 0); let t0 = 0; for (const c of cs) { W.begin(c, t0, total); let off = 0, big = 0, small = 9, n = 0, under = 0, bad = 0, first = -1; for (let t = 0; t < c.dur; t += 0.1) { W.move(1 / 30); W.camera(1 / 30); W.move(1 / 30); W.camera(1 / 30); W.move(1 / 30); W.camera(1 / 30); const d = g.fm().pos.clone().sub(g.rig.pos), D = d.length(); d.applyQuaternion(g.rig.quat.clone().invert()); const h = Math.tan(g.rig.fov * Math.PI / 360), x = d.x / -d.z / h / (16 / 9), y = d.y / -d.z / h, size = W.span / D / (2 * h); if (W.dance && W.dance.exit && t0 + t > W.dance.exit) continue; n++; if (!isFinite(x + y + D)) bad++; if (d.z > 0 || Math.abs(x) > 0.98 || Math.abs(y) > 0.96) off++; else if (first < 0) first = t; big = Math.max(big, size); small = Math.min(small, size); } out.push([i, s.id, s.craft, s.move, c.cam, +(off / n).toFixed(2), +small.toFixed(3), +big.toFixed(3), +first.toFixed(1), bad, +c.dur.toFixed(1)]); t0 += c.dur; } } } catch (err) { out.push([i, s.id, 'ERROR', String(err.stack || err).slice(0, 300)]); } } return out; }''', [a, min(a + 20, n)])
        print(a, round(time.time() - t), 's', flush=True)
    json.dump(R, open('/tmp/watch_check.json', 'w')); print('errors', [r for r in R if r[2] == 'ERROR'][:8], 'log', log[:5]); G = [r for r in R if r[2] != 'ERROR']; print(len(G), 'cuts; not a number:', sum(r[9] for r in G))
    print('out of frame more than a quarter of the time:'); [print(' ', r) for r in sorted(G, key=lambda r: -r[5]) if r[5] > 0.25][:40]
    print('too small (< 2.5% of the height at its largest):'); [print(' ', r) for r in G if r[7] < 0.025][:40]
    print('too big (> 1.3):'); [print(' ', r) for r in G if r[6] > 1.3][:40]
    import statistics as st; [print(c, 'cuts', len(q), 'out of frame avg', round(st.mean(r[5] for r in q), 3), 'max', max(r[5] for r in q), 'size median', round(st.median(r[7] for r in q), 3)) for c in ('record', 'pod', 'eye', 'close') for q in [[r for r in G if r[4] == c]] if q]
    b.close()
