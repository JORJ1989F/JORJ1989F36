#!/usr/bin/env python3
"""One picture of every video, for the introductions and the list: plays each sighting, takes several frames and keeps the one where the craft shows best.
python3 tools/watch_stills.py <absolute html> [part] [of] [from] [to]   -> data/watch/still/NNN.webp"""
import sys, io, os, json, time
import numpy as np
from PIL import Image
from playwright.sync_api import sync_playwright
src = sys.argv[1]; part = int(sys.argv[2]) if len(sys.argv) > 2 else 0; of = int(sys.argv[3]) if len(sys.argv) > 3 else 1; a0 = int(sys.argv[4]) if len(sys.argv) > 4 else 0; a1 = int(sys.argv[5]) if len(sys.argv) > 5 else 9999
ONLY = {int(x) for x in os.environ.get('ONLY', '').split(',') if x}; MOMENTS = [float(x) for x in os.environ.get('MOMENTS', '2.4,3.6,5.2').split(',')]
O = os.path.dirname(os.path.dirname(os.path.abspath(__file__))) + '/data/watch/still/'; os.makedirs(O, exist_ok=True); W, H = 768, 432; rep = {}
with sync_playwright() as p:
    b = p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--no-sandbox', '--mute-audio', '--disable-background-networking'])
    pg = b.new_page(viewport={'width': W, 'height': H}); E = []; pg.on('pageerror', lambda e: E.append(str(e)[:200]))
    pg.goto('file://' + src + '?size=full&noscale=1&res=match&aniso=2&quality=medium'); pg.wait_for_function('window.__game && window.__game.ready', timeout=90000)
    pg.evaluate("()=>{ window.g=__game; window.__manual=true; window.__norender=true; const o=g.theater.options; o.voice=false; o.caps=false; o.view='film'; o.cam=''; o.zoom='wide'; g.theater.state.zoomK=0.64; const s=document.createElement('style'); s.textContent='#th .vf,#th .bar,#th .tag2,#th .cap{display:none!important}'; document.head.appendChild(s); let c=performance.now(); window.tick=async(ok,max,ms=34)=>{let k=0; for(;k<max;k++){c+=ms; g.frame(c); if(ok())break; if(k%6===5)await new Promise(r=>setTimeout(r,1));}return k;}; g.theater.click({wpick:0}); g.theater.start('all'); }"); pg.wait_for_timeout(200)
    n = pg.evaluate('g.theater.plan.length'); t0 = time.time()
    for i in range(a0, min(n, a1)):
        if i % of != part or ONLY and i + 1 not in ONLY: continue
        pg.evaluate("async(i)=>{ const T=g.theater,S=T.state; S.order=T.plan.map((_,k)=>k); T.go(i); }", i); best = None; seen = []
        for t in MOMENTS:
            r = pg.evaluate("async(t)=>{ const S=g.theater.state; window.__norender=true; const k=await tick(()=>S.phase==='play'&&S.t>=t-0.07,900); window.__norender=false; await tick(()=>false,2); window.__norender=true; const u=g.pipeline.footage.pass.uniforms, W=g.theater.watch; return [k<900, u.uObj.value.x, u.uObj.value.y, u.uObj.value.z, W.op?W.op.fov:0, !!(W.dance&&W.dance.gone(W.t0+W.t))]; }", t)
            im = Image.open(io.BytesIO(pg.screenshot(type='jpeg', quality=95, timeout=60000))).convert('RGB'); x, y, z = r[1] * W, (1 - r[2]) * H, max(r[3] * H, 3); s = -1.0
            if 0.06 * W < x < 0.94 * W and 0.05 * H < y < 0.95 * H and not r[5]:
                g = np.asarray(im.convert('L'), dtype=np.float32); yy, xx = np.mgrid[0:H, 0:W]; d = np.hypot(xx - x, yy - y); core = g[d < z * 0.8 + 1.5]; ring = g[(d > z * 2 + 5) & (d < z * 2 + 22)]; s = float(np.percentile(np.abs(core - np.median(ring)), 80) / (ring.std() + 6)); cx = abs(x / W - 0.5) + abs(y / H - 0.5); s *= 1.15 - 0.5 * cx
            seen.append(round(s, 2))
            if best is None or s > best[0]: best = (s, im)
        best[1].resize((576, 324), Image.LANCZOS).save(O + f'{i + 1:03d}.webp', quality=56, method=6); rep[i + 1] = seen
        if i % 20 == part: print(i, round(time.time() - t0), 's', pg.evaluate('g.errors.length'), len(E), flush=True)
    lost = {k: v for k, v in rep.items() if max(v) < 1.2}; print('faint or missing:', len(lost), json.dumps(lost)[:3000]); json.dump(rep, open(f'/tmp/still{part}.json', 'w')); print('errors', E[:3], pg.evaluate('g.errors').__str__()[:500]); b.close()
