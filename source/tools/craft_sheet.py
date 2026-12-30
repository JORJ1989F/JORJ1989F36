#!/usr/bin/env python3
"""Contact sheets of craft on the menu stand:  python3 tools/craft_sheet.py <out prefix> [ids or 'reported' or 'all']   (env COLS, W, H, PER)"""
import sys, os, io
from playwright.sync_api import sync_playwright
from PIL import Image, ImageDraw
out = sys.argv[1]; want = sys.argv[2:] or ['reported']; W, H, C, PER = (int(os.environ.get(k, d)) for k, d in (('W', 480), ('H', 270), ('COLS', 5), ('PER', 25)))
with sync_playwright() as p:
    b = p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--no-sandbox', '--mute-audio', '--disable-background-networking'])
    pg = b.new_page(viewport={'width': W, 'height': H}); pg.on('console', lambda m: print('LOG', m.text[:400]) if m.type == 'error' else None)
    pg.goto(f"file://{os.environ.get('GAME', '/home/claude/starkit/dist/unidentified-test-flight.html')}?size=full&noscale=1&res=match&aniso=2"); pg.wait_for_function('window.__game && window.__game.ready', timeout=300000)
    pg.add_style_tag(content='#hud,#toast,#ui{display:none!important}')
    pg.evaluate("() => { window.g = window.__game; g.save.pilot = null; g.keys(false); window.step = (n) => new Promise((r) => { const f = () => (n-- > 0 ? requestAnimationFrame(f) : r()); f(); }); }")
    ids = pg.evaluate("(w) => g.craftList().filter((c) => w[0] === 'all' || (w[0] === 'reported' ? c.reported : w.includes(c.id))).map((c) => [c.id, c.name])", want); im = []
    for i, (cid, name) in enumerate(ids):
        pg.evaluate("async (id) => { window.__freeze = false; window.__norender = true; g.craftView(id); for (let k = 0; k < 30; k++) { for (const x of g.director.bodies.values()) x.buildBudgetMs = 200; await step(2); if (k > 1 && [...g.director.bodies.values()].every((b) => b.settled !== false)) break; } window.__norender = false; await step(2); window.__freeze = true; }", cid)
        im.append((name, Image.open(io.BytesIO(pg.screenshot(timeout=120000))).convert('RGB')))
        if len(im) == PER or i == len(ids) - 1:
            n = i // PER; s = Image.new('RGB', (W * C, H * ((len(im) + C - 1) // C))); d = ImageDraw.Draw(s)
            for k, (t, q) in enumerate(im): s.paste(q, ((k % C) * W, (k // C) * H)); d.text(((k % C) * W + 6, (k // C) * H + 4), t, fill=(255, 255, 0))
            s.save(f'{out}-{n}.jpg', quality=88); im = []; print('sheet', n, pg.evaluate('g.errors'), flush=True)
    b.close()
