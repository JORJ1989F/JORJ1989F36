#!/usr/bin/env python3
"""Places stay level: flies to a dozen named places three times over, runs a ring race, and watches memory.   python3 tools/placetest.py <game.html>"""
import sys, json
from playwright.sync_api import sync_playwright
with sync_playwright() as p:
    b = p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--no-sandbox', '--enable-precise-memory-info', '--js-flags=--expose-gc'])
    pg = b.new_page(viewport={'width': 400, 'height': 225}); logs = []
    pg.on('console', lambda m: logs.append(m.text) if m.type == 'error' and 'ERR_FILE' not in m.text else None); pg.on('pageerror', lambda e: logs.append('PAGEERROR ' + str(e)))
    pg.goto('file://' + sys.argv[1] + '?size=full&noscale=1&res=match&aniso=1'); pg.wait_for_function('window.__game && window.__game.ready', timeout=90000); pg.evaluate("window.__game.save.pilot = window.__game.firstOfFamily()['Gray']"); rows = []
    for lap in range(3):
        for s in ['giza', 'stonehenge', 'very-large-array', 'new-river-gorge', 'grand-canyon', 'crater-lake', 'apollo-17', 'tsiolkovskiy', 'jezero', 'noctis', 'yosemite', 'machu-picchu']: pg.evaluate("(s) => window.__game.site(s)", s); pg.wait_for_timeout(3200)
        pg.evaluate("window.__game.rings('uluru')"); pg.wait_for_timeout(2500); pg.evaluate("window.__game.show('title')"); pg.wait_for_timeout(9000); r = pg.evaluate("() => { if (window.gc) gc(); return { geo: window.__game.info.geo, tex: window.__game.info.tex, heap: Math.round(performance.memory.usedJSHeapSize / 1048576), errors: window.__game.errors.length }; }"); rows.append(r); print('lap', lap + 1, json.dumps(r), flush=True)
    print('RESULT', 'stable' if rows[-1]['geo'] <= rows[1]['geo'] * 1.1 + 10 and rows[-1]['tex'] <= rows[1]['tex'] + 3 and rows[-1]['heap'] <= rows[1]['heap'] * 1.15 + 10 and not logs else 'CHECK', logs[:4]); b.close()
