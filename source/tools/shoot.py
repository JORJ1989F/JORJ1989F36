#!/usr/bin/env python3
"""Headless check of the bench:  python3 tools/shoot.py <bench.html> <outdir> name=query [name=query ...]"""
import sys, time, json
from playwright.sync_api import sync_playwright
import os; W, H = int(os.environ.get('W', 1280)), int(os.environ.get('H', 720))
bench, out = sys.argv[1], sys.argv[2]
with sync_playwright() as p:
    b = p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--enable-webgl', '--no-sandbox', '--disable-background-networking', '--disable-sync', '--disable-component-update', '--no-first-run', '--disable-default-apps'])
    for item in sys.argv[3:]:
        name, q = item.split('=', 1)
        wait = 6
        if '@' in q: q, wait = q.rsplit('@', 1); wait = float(wait)
        pg = b.new_page(viewport={'width': W, 'height': H})
        logs = []
        pg.on('console', lambda m: logs.append(m.text) if m.type in ('error', 'warning') else None)
        pg.on('pageerror', lambda e: logs.append('PAGEERROR ' + str(e)))
        pg.goto('file://' + bench + '?size=full&noscale=1&' + q)
        try: pg.wait_for_function('(window.__bench || window.__game) && ((window.__bench || window.__game).ready || (window.__bench || window.__game).errors.length)', timeout=90000)
        except Exception as e: logs.append('TIMEOUT waiting for ready')
        t0 = time.time()
        while time.time() - t0 < wait: pg.wait_for_timeout(500)
        info = pg.evaluate('(() => { const b = window.__bench || window.__game; return b ? { errors: b.errors, info: b.info } : null; })()')
        ft = pg.evaluate('new Promise(r => { let n = 0, t = performance.now(); const f = () => { if (++n > 3) { r(Math.round((performance.now() - t) / n)); window.__freeze = true; } else requestAnimationFrame(f); }; requestAnimationFrame(f); })')
        pg.wait_for_timeout(400); pg.screenshot(path=f'{out}/{name}.png', timeout=90000); print('   ms/frame', ft)
        print(name, json.dumps(info)[:400]); [print('   LOG', l[:300]) for l in logs[:6]]
        pg.close()
    b.close()
