#!/usr/bin/env python3
"""Game smoke test: every craft's test cards start and fly, a spread of sightings load, every menu opens,
and GPU object counts stay level.   python3 tools/game_smoke.py <game.html>"""
import sys, json
from playwright.sync_api import sync_playwright
with sync_playwright() as p:
    b = p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--no-sandbox', '--disable-background-networking', '--disable-sync', '--disable-component-update', '--no-first-run'])
    pg = b.new_page(viewport={'width': 960, 'height': 540}); logs = []
    pg.on('console', lambda m: logs.append(m.text) if m.type == 'error' and 'GPU stall' not in m.text else None); pg.on('pageerror', lambda e: logs.append('PAGEERROR ' + str(e)))
    pg.goto('file://' + sys.argv[1] + '?size=full&noscale=1&res=match&hold=forward:1,throttle:1'); pg.wait_for_function('window.__game && window.__game.ready', timeout=90000)
    cnt = pg.evaluate('window.__game.count'); print('catalogue', cnt)
    ids = pg.evaluate("(() => { const out = []; document.querySelector('[data-go=pilot]').click(); document.querySelector('[data-choose]').click(); document.querySelectorAll('[data-craft]').forEach((b) => out.push(b.dataset.craft)); return out; })()")
    snap = lambda: pg.evaluate("({ ...window.__game.info, errors: window.__game.errors.length })")
    base = None; started = 0
    for lap in range(2):
        for cid in ids:
            n = pg.evaluate("(c) => window.__game.run(c, 0)", cid)
            if n > 1: pg.wait_for_timeout(350); pg.evaluate("([c, k]) => window.__game.run(c, k)", [cid, n - 1]); started += 1
            started += 1; pg.wait_for_timeout(700)
        for i in range(0, cnt['sight'], 19): pg.evaluate("(i) => window.__game.sight(i)", i); pg.wait_for_timeout(500)
        for scr in ['paused', 'settings', 'codex', 'mission', 'craft', 'pilot', 'title']: pg.evaluate("(s) => window.__game.show(s)", scr); pg.wait_for_timeout(300)
        pg.wait_for_timeout(14000); s = snap(); print('lap', lap + 1, json.dumps(s)); base = base or s      # let unused ground detail expire before counting
    # controller check with a simulated pad: A on the title opens the next screen, Start pauses a flight, B resumes
    pg.evaluate("""() => { window.__pad = { b: Array(17).fill(false), a: [0, 0, 0, 0] }; navigator.getGamepads = () => [{ id: 'Simulated pad', connected: true, buttons: window.__pad.b.map((p) => ({ pressed: p, value: p ? 1 : 0 })), axes: window.__pad.a }]; }""")
    def press(i):
        pg.evaluate('(i) => { window.__pad.b[i] = true; }', i); pg.wait_for_timeout(450); pg.evaluate('(i) => { window.__pad.b[i] = false; }', i); pg.wait_for_timeout(450)
    press(0); press(0); s1 = pg.evaluate('window.__game.screen')
    pg.evaluate("window.__game.run('disc', 0)"); pg.wait_for_timeout(600); press(9); s2 = pg.evaluate('window.__game.screen'); press(1); s3 = pg.evaluate('window.__game.screen')
    pg.evaluate('() => { window.__pad.a[1] = -1; }'); pg.wait_for_timeout(2500); spd = pg.evaluate('window.__game.info.alt'); pg.evaluate('() => { window.__pad.a[1] = 0; }')
    pad_ok = s1 != 'title' and s2 == 'paused' and s3 == 'flight'
    print('controller:', 'title ->', s1, '| Start ->', s2, '| B ->', s3, '| connected:', pg.evaluate('window.__game.pad.on'), '=>', 'OK' if pad_ok else 'FAIL')
    last = snap()
    print('test cards started:', started, '| sightings loaded:', len(range(0, cnt['sight'], 19)) * 2, '| page errors:', len(logs), '| game errors:', last['errors'])
    [print('  ', l[:220]) for l in logs[:6]]
    print('RESULT', 'OK' if not logs and not last['errors'] and pad_ok and s['geo'] <= base['geo'] + 8 and s['tex'] <= base['tex'] + 2 else 'CHECK')
    b.close()
