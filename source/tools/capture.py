#!/usr/bin/env python3
"""Takes in-game screenshots in one browser session:  python3 tools/capture.py <game.html> <outdir> <part 1|2>"""
import sys, json, os, time
T0 = time.time()
from playwright.sync_api import sync_playwright
game, out, part = sys.argv[1], sys.argv[2], int(sys.argv[3])
HD = '--hd' in sys.argv
ONLY = [a for a in sys.argv[4:] if not a.startswith('--')]
FAMS = ['Gray', 'Nordic', 'Reptile-like', 'Robot-like', 'Insect-like', 'Hairy', 'Winged', 'Giant', 'Glowing or see-through', 'Frog- or fish-like', 'Suited, face hidden', 'Small being']
CRAFT = ['orb', 'glow-orb', 'tic-tac', 'diamond', 'disc', 'star', 'balloon', 'triangle', 'spiral', 'cube', 'jellyfish', 'rectangle']
with sync_playwright() as p:
    b = p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--no-sandbox', '--disable-background-networking', '--disable-sync', '--disable-component-update', '--no-first-run'])
    pg = b.new_page(viewport={'width': 960, 'height': 540})
    pg.goto('file://' + game + '?size=full&noscale=1&res=match&aniso=' + os.environ.get('ANISO', '4')); pg.wait_for_function('window.__game && window.__game.ready', timeout=90000)
    G = lambda js, arg=None: pg.evaluate(js, arg)
    n = [0]
    def settle(limit=30):                                                  # wait until the ground under the camera has its full detail
        G("() => { window.__freeze = false; window.__norender = true; for (const b of window.__game.director.bodies.values()) if (b.root) b.root.buildBudgetMs = 1500; for (const b of window.__game.director.bodies.values()) b.buildBudgetMs = 1500; }")
        for _ in range(limit):
            ok = G("() => { const f = (n) => new Promise((r) => { const g = () => (n-- > 0 ? requestAnimationFrame(g) : r()); g(); }); return f(2).then(() => [...window.__game.director.bodies.values()].every((b) => b.settled !== false)); }")
            if os.environ.get('TRACE'): print('   settle', _, round(time.time() - T0, 1), ok, G("[...window.__game.director.bodies.values()].filter((b) => b.settled !== undefined).map((b) => [b.def.id, b.settled, b.queue.length, b.quiet, b.patchCount])"), flush=True)
            if ok: break
        G('window.__norender = false'); return _
    def shot(name, wait=4.5):
        if os.path.exists(f'{out}/{name}.png') and '--again' not in sys.argv: return                      # already captured in an earlier run
        if ONLY and not any(o in name for o in ONLY): return
        pg.set_viewport_size({'width': 320, 'height': 180}); pg.wait_for_timeout(int(min(wait, 2.5) * 1000)); k = settle(); n[0] += 1        # load small, then enlarge for the picture
        pg.set_viewport_size({'width': 1920, 'height': 1080} if HD else {'width': 960, 'height': 540}); G("() => new Promise((r) => { let n = 4; const f = () => (n-- > 0 ? requestAnimationFrame(f) : r()); f(); })")
        G('window.__freeze = true'); pg.wait_for_timeout(400); pg.screenshot(path=f'{out}/{name}.png', timeout=120000); G('window.__freeze = false')
        print(name, G('window.__game.errors.length'), 'settle', k, flush=True)
    fam = G('window.__game.firstOfFamily()'); dest = G('window.__game.destinations()'); D = lambda s: next(i for i, x in enumerate(dest) if s in x)
    G("() => { window.__game.save.pilot = window.__game.firstOfFamily()['Gray']; }")
    if part == 1:
        for i, f in enumerate(FAMS): G('(id) => window.__game.pilotView(id)', 'b094-santa-rosa-black-suited-amphibian' if f.startswith('Frog') else fam[f]); shot(f'{i + 1:02d}-pilot-' + f.split(',')[0].split(' or ')[0].lower().replace(' ', '-').replace('-like', ''), 3.5)
        for i, c in enumerate(CRAFT[:8]): G('(id) => window.__game.craftView(id)', c); shot(f'{i + 13:02d}-craft-{c}', 3.5)
    else:
        for i, c in enumerate(CRAFT[8:]): G('(id) => window.__game.craftView(id)', c); shot(f'{i + 21:02d}-craft-{c}', 3.5)
        G("window.__game.craftView('tic-tac')"); G('window.__game.keys(false)')
        fly = [('25-galaxy-milky-way-from-above', "window.__game.galaxyView('milkyway', 1.1, 0.5)", 4), ('26-galaxy-andromeda', "window.__game.galaxyView('m31', 0.9, 1.3)", 4), ('27-galaxy-whirlpool', "window.__game.galaxyView('m51', 1.5, 0.2)", 4),
               ('28-galaxy-sombrero', "window.__game.galaxyView('m104', 0.3, 2.0)", 4), ('29-galaxy-pinwheel', "window.__game.galaxyView('m101', 1.4, 0.4)", 4), ('30-galaxy-milky-way-edge', "window.__game.galaxyView('milkyway', 0.12, 1.6)", 4)]
        for name, js, w in fly: G(js); G("() => { window.__game.rig.setMode('cockpit'); }"); shot(name, w)
        seq = [('31-flying-earth-orbit', f"window.__game.dest({D('Low Earth orbit')})", "disc", 7), ('32-flying-pacific', f"window.__game.dest({D('Pacific Ocean')})", "orb", 7), ('33-flying-himalaya', f"window.__game.dest({D('Himalaya')})", "tic-tac", 8),
               ('34-flying-moon-tycho', f"window.__game.dest({D('Tycho')})", "disc", 7), ('35-flying-mars-marineris', f"window.__game.dest({D('Valles Marineris')})", "diamond", 7), ('36-flying-saturn', f"window.__game.dest({D('Saturn')})", "tic-tac", 6)]
        for name, js, craft, w in seq:
            G('(c) => { window.__game.save.craft = c; }', craft); G(js)
            if 'saturn' in name: G("window.__game.lookAt('saturn')")
            shot(name, w)
        G("window.__game.run('disc', 1)"); shot('37-test-card-disc-speed-run', 6)
        G("window.__game.run('formation', 0)"); G("() => { window.__game.rig.zoom = 0.75; window.__game.rig.pitch = 0.5; }"); shot('38-test-card-formation-of-ten', 6)
        G('window.__game.sight(1)'); shot('39-sighting-gimbal-infrared', 7)
        G('window.__game.sight(0)'); G('window.__game.setCam(2)'); shot('40-sighting-flir-tic-tac-black-hot', 7)
    print('shots', n[0], 'errors', G('window.__game.errors')); b.close()
