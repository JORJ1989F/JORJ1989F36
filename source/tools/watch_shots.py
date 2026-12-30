#!/usr/bin/env python3
"""Pictures from Just Watch, played through the real screen:  python3 tools/watch_shots.py <out.jpg> <number or id> ...   (env FRAC, W, H, VIEW, HTML)
Each sighting gives one picture per cut."""
import sys, os, io, time
from playwright.sync_api import sync_playwright
from PIL import Image
W, H = int(os.environ.get('W', 640)), int(os.environ.get('H', 360)); F = float(os.environ.get('FRAC', 0.55)); out = sys.argv[1]
with sync_playwright() as p:
    b = p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--no-sandbox', '--mute-audio', '--disable-background-networking'])
    pg = b.new_page(viewport={'width': W, 'height': H}); pg.on('console', lambda m: print('LOG', m.text[:160]) if m.type == 'error' else None)
    pg.goto(f"file://{os.environ.get('HTML', '/home/claude/starkit/dist/unidentified-test-flight.html')}?size=full&noscale=1&res=match&aniso=4&quality={os.environ.get('QUAL', 'medium')}"); pg.wait_for_function('window.__game && window.__game.ready', timeout=300000)
    pg.evaluate("""([view]) => { window.g = __game; window.__manual = true; window.__norender = true; g.theater.options.view = view; g.theater.options.voice = false; let c = performance.now(); window.tick = async (ok, max) => { let k = 0; for (; k < max; k++) { c += 60; g.frame(c); if (ok()) break; await new Promise((r) => setTimeout(r, 8)); } return k; }; }""", [os.environ.get('VIEW', 'auto')])
    im = []
    for a in sys.argv[2:]:
        i = int(a) if a.isdigit() else pg.evaluate("(a) => g.theater.plan.findIndex((s) => s.id === a || s.craft === a)", a); t = time.time()
        pg.evaluate("async (i) => { const T = g.theater, S = T.state; if (!S.on) { T.click({ wpick: 0 }); T.start('all'); await new Promise((r) => setTimeout(r, 100)); } S.order = T.plan.map((_, k) => k); T.go(i); }", i); info = []
        for n in range(pg.evaluate("() => g.theater.watch.cuts(g.theater.plan[g.theater.options.at], g.theater.options.view, 'normal').length")):
            k = pg.evaluate("async ([n, f]) => { const S = g.theater.state; const k = await tick(() => S.phase === 'play' && S.n === n && S.t > S.cuts[n].dur * f, 900); window.__norender = false; await tick(() => false, 2); window.__norender = true; return [k, S.phase, S.n]; }", [n, F]); info.append(k); im.append(Image.open(io.BytesIO(pg.screenshot(timeout=120000))).convert('RGB'))
        print(i, a, info, round(time.time() - t, 1), 's', pg.evaluate('g.errors'), flush=True)
    c = int(os.environ.get('COLS', 4)); s = Image.new('RGB', (W * c, H * ((len(im) + c - 1) // c)))
    for k, q in enumerate(im): s.paste(q, ((k % c) * W, (k // c) * H))
    s.save(out, quality=86); b.close()
