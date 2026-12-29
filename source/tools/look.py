#!/usr/bin/env python3
"""Quick in-game looks:  python3 tools/look.py <outdir> name=js ...   (js runs with g = window.__game; D('text') finds a destination, F(alt) sets height)"""
import sys, os, time
from playwright.sync_api import sync_playwright
out = sys.argv[1]; W, H = int(os.environ.get('W', 960)), int(os.environ.get('H', 540))
with sync_playwright() as p:
    b = p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--no-sandbox', '--disable-background-networking', '--disable-sync', '--disable-component-update', '--no-first-run'])
    pg = b.new_page(viewport={'width': 320, 'height': 180}); pg.on('console', lambda m: print('LOG', m.text[:300]) if m.type == 'error' else None)
    pg.goto(f"file://{os.environ.get('GAME', '/home/claude/starkit/dist/unidentified-test-flight.html')}?size=full&noscale=1&res=match&aniso={os.environ.get('ANISO', '4')}&{os.environ.get('Q', '')}"); pg.wait_for_function('window.__game && window.__game.ready', timeout=90000)
    pg.evaluate("() => { window.g = window.__game; const l = g.destinations(); window.D = (s) => l.findIndex((x) => x.includes(s)); g.save.pilot = g.firstOfFamily()['Gray']; g.keys(false); window.step = (n) => new Promise((r) => { const f = () => (n-- > 0 ? requestAnimationFrame(f) : r()); f(); }); }")
    if os.environ.get('CLEAN'): pg.add_style_tag(content='#hud,#toast{display:none!important}')
    for a in sys.argv[2:]:
        name, js = a.split('=', 1); t = time.time(); pg.set_viewport_size({'width': 320, 'height': 180}); pg.evaluate('window.__freeze = false; window.__norender = true'); pg.evaluate('async () => { ' + js + '; await step(3); }')
        for k in range(int(os.environ.get('MAX', 60))):
            if pg.evaluate("async () => { for (const x of g.director.bodies.values()) x.buildBudgetMs = 200; await step(3); return [...g.director.bodies.values()].every((b) => b.settled !== false); }"): break
        pg.evaluate('window.__norender = false'); pg.set_viewport_size({'width': W, 'height': H}); ms = pg.evaluate("async () => { await step(2); const t = performance.now(); await step(1); return Math.round((performance.now() - t)); }")
        pg.evaluate('window.__freeze = true'); pg.wait_for_timeout(300); pg.screenshot(path=f'{out}/{name}.png', timeout=120000); print(name, ms, 'ms/frame, waited', k, round(time.time() - t), 's', pg.evaluate('g.errors'), flush=True)
    b.close()
