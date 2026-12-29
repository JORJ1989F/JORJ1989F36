#!/usr/bin/env python3
"""Leak and stability check: jumps through many places several times and watches GPU object counts and errors.
   python3 tools/leaktest.py <bench.html>"""
import sys, json
from playwright.sync_api import sync_playwright
with sync_playwright() as p:
    b = p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--no-sandbox', '--disable-background-networking', '--disable-sync', '--disable-component-update', '--no-first-run'])
    pg = b.new_page(viewport={'width': 960, 'height': 540}); logs = []
    pg.on('console', lambda m: logs.append(m.text) if m.type == 'error' else None); pg.on('pageerror', lambda e: logs.append('PAGEERROR ' + str(e)))
    pg.goto('file://' + sys.argv[1] + '?size=full&noscale=1&q=low&res=match'); pg.wait_for_function('window.__bench && window.__bench.ready', timeout=90000)
    route = ['earth-mojave', 'earth-pacific', 'earth-dive', 'earth-orbit', 'moon-tycho', 'mars-olympus', 'saturn', 'star-rigil-kentaurus', 'interstellar', 'gal-m31', 'intergalactic', 'star-vega', 'jupiter', 'earth-himalaya']
    rows = []
    for lap in range(3):
        for pid in route:
            pg.evaluate("(id) => { const s = document.getElementById('place'); s.value = id; s.onchange(); }", pid); pg.wait_for_timeout(2200)
        pg.evaluate("() => { const s = document.getElementById('place'); s.value = 'earth-mojave'; s.onchange(); }"); pg.wait_for_timeout(5000)
        for c in ['disc', 'birds', 'formation', 'spiral', 'jellyfish', 'tic-tac']:
            pg.evaluate("(id) => { const s = document.getElementById('craft'); s.value = id; s.onchange(); }", c); pg.wait_for_timeout(500)
        for q in ['medium', 'low']:
            pg.evaluate("(id) => { const s = document.getElementById('quality'); s.value = id; s.onchange(); }", q); pg.wait_for_timeout(1500)
        pg.wait_for_timeout(4000)
        r = pg.evaluate("() => ({ ...window.__bench.info, errors: window.__bench.errors.length, heapMB: performance.memory ? Math.round(performance.memory.usedJSHeapSize / 1048576) : null, programs: window.__bench.pipeline.renderer.info.programs.length })")
        rows.append(r); print('lap', lap + 1, json.dumps(r))
    print('errors logged:', len(logs)); [print('  ', l[:200]) for l in logs[:5]]
    g = [r['geometries'] for r in rows]; t = [r['textures'] for r in rows]
    print('RESULT', 'stable' if g[-1] <= g[0] * 1.15 + 5 and t[-1] <= t[0] + 2 else 'GROWING', 'geometries', g, 'textures', t)
    b.close()
