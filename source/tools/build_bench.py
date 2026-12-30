#!/usr/bin/env python3
"""Builds a single-file page:  python3 tools/build_bench.py <kit dir> [game] [web]   (default: the engine test bench; "web" writes the game as a small page plus separate picture files in dist/web, which loads faster from a website)
Embeds the maps, star catalogue and workbook catalogues so the page opens by double-click with no server."""
import sys, os, json, base64, io, subprocess
from PIL import Image
root = sys.argv[1]; GAME = len(sys.argv) > 2 and sys.argv[2] == 'game'; APP = 'game' if GAME else 'bench'
D = root + '/data'
def data_url(path, max_w=None, q=82):
    ext = path.rsplit('.', 1)[1]
    if max_w and ext == 'jpg':
        im = Image.open(path)
        if im.width > max_w:
            im = im.resize((max_w, max_w // 2), Image.LANCZOS); b = io.BytesIO(); im.save(b, 'JPEG', quality=q, optimize=True); raw = b.getvalue()
        else: raw = open(path, 'rb').read()
    else: raw = open(path, 'rb').read()
    return f"data:image/{'jpeg' if ext == 'jpg' else ext};base64," + base64.b64encode(raw).decode()
small = {'mercury_color': 1024, 'venus_color': 1024, 'sun_color': 1024, 'uranus_color': 1024, 'neptune_color': 1024}
WEB = 'web' in sys.argv[2:]
if WEB: os.makedirs(root + '/dist/web/maps', exist_ok=True)
def as_file(name, url): open(f'{root}/dist/web/maps/{name}', 'wb').write(base64.b64decode(url.split(',', 1)[1])); return 'maps/' + name
maps = {f.rsplit('.', 1)[0]: (lambda u: as_file(f, u) if WEB else u)(data_url(f'{D}/maps/{f}', small.get(f[:-4]))) for f in sorted(os.listdir(D + '/maps'))}
INFO = ['Height', 'Main features', 'Clothing', 'Clothing color', 'Helmet or headwear', 'How they act', 'How they move', 'How they speak', 'Unusual abilities', 'Attitude to people', 'Place', 'Country', 'Date', 'Source']
aliens = [dict({k: a[k] for k in ('id', 'name', 'family', 'body', 'filled', 'home', 'craftShape')}, **({'info': {k: a['sheet'].get(k) for k in INFO}} if GAME else {})) for a in json.load(open(D + '/workbook/aliens.json'))['aliens']]
assets = {'maps': maps, 'stars': base64.b64encode(open(D + '/stars.bin', 'rb').read()).decode(), 'starsMeta': json.load(open(D + '/stars.json')),
          'galaxies': json.load(open(D + '/galaxies.json')), 'craft': json.load(open(D + '/workbook/craft.json'))['craft'],
          'sightings': json.load(open(D + '/workbook/sightings.json')), 'aliens': aliens}
if GAME: assets['notes'] = json.load(open(D + '/workbook/notes.json'))['notes']
if GAME and os.path.exists(D + '/reported/reported.json'):      # one hundred craft and cases from famous reports, the plan for Just Watch, and its narration
    rep = json.load(open(D + '/reported/reported.json')); assets['craft'] = assets['craft'] + rep['craft']; assets['sightings'] = {**assets['sightings'], 'cases': rep['sightings']}; assets['watch'] = json.load(open(D + '/watch/plan.json')); assets['voices'] = []
    if WEB: os.makedirs(root + '/dist/web/voice', exist_ok=True)
    for i, p in enumerate(assets['watch']):
        f = f'{D}/watch/voice/{i + 1:03d}.mp3'; p.pop('say', None)
        if not os.path.exists(f): assets['voices'].append(None); continue
        raw = open(f, 'rb').read()
        if WEB: open(f'{root}/dist/web/voice/{i + 1:03d}.mp3', 'wb').write(raw); assets['voices'].append(f'voice/{i + 1:03d}.mp3')
        else: assets['voices'].append('data:audio/mpeg;base64,' + base64.b64encode(raw).decode())
if GAME and os.path.isdir(D + '/watch/still'):      # one picture of every video, shown while it is introduced
    if WEB: os.makedirs(root + '/dist/web/still', exist_ok=True)
    def still(i):
        f = f'{D}/watch/still/{i + 1:03d}.webp'
        if not os.path.exists(f): return None
        raw = open(f, 'rb').read()
        if WEB: open(f'{root}/dist/web/still/{i + 1:03d}.webp', 'wb').write(raw); return f'still/{i + 1:03d}.webp'
        return 'data:image/webp;base64,' + base64.b64encode(raw).decode()
    assets['stills'] = [still(i) for i in range(len(assets['watch']))]
if GAME and not os.environ.get('NOMEET') and os.path.exists(D + '/talk/talk.json'):      # what every being says, and the recordings
    assets['talk'] = json.load(open(D + '/talk/talk.json')); V = D + '/talk/voice'; ks = sorted(f[:-4] for f in os.listdir(V) if f.endswith('.mp3')) if os.path.isdir(V) else []
    if WEB:
        os.makedirs(root + '/dist/web/talk', exist_ok=True)
        for k in ks: open(f'{root}/dist/web/talk/{k}.mp3', 'wb').write(open(f'{V}/{k}.mp3', 'rb').read())
        assets['talkVoices'] = {'web': ks}
    else:
        S = V + '-small'; assets['talkVoices'] = {'data': {k: base64.b64encode(open(f'{S if os.path.exists(f"{S}/{k}.mp3") else V}/{k}.mp3', 'rb').read()).decode() for k in ks}}
if GAME and os.path.exists(D + '/sites/heights.json'):      # measured ground for the named places, loaded one at a time
    if WEB: os.makedirs(root + '/dist/web/sites', exist_ok=True)
    def cut(n):
        raw = open(f'{D}/sites/{n}.webp', 'rb').read()
        if WEB: open(f'{root}/dist/web/sites/{n}.webp', 'wb').write(raw); return f'sites/{n}.webp'
        return 'data:image/webp;base64,' + base64.b64encode(raw).decode()
    assets['sites'] = {k: {'meta': {'f': v['f'], 'w': v['w']}, 'f': cut(k + '-f'), 'w': cut(k + '-w'), 'top': v.get('max')} for k, v in json.load(open(D + '/sites/heights.json')).items() if 'f' in v and 'w' in v}
open(root + f'/{APP}/assets.gen.js', 'w').write('export const ASSETS = ' + json.dumps(assets, separators=(',', ':')) + ';\n')
w = subprocess.run(['npx', 'esbuild', 'src/planet/worker.js', '--bundle', '--format=iife', '--minify', '--target=es2022', '--log-level=warning'], cwd=root, check=True, capture_output=True, text=True).stdout
open(root + f'/{APP}/worker.gen.js', 'w').write('export const TERRAIN_WORKER = ' + json.dumps(w) + ';\n')
subprocess.run(['npx', 'esbuild', f'{APP}/main.js', '--bundle', '--format=esm', *([] if os.environ.get('NOMIN') else ['--minify']), '--target=es2022', f'--outfile={APP}/bundle.js', '--log-level=warning'], cwd=root, check=True)
if WEB:
    import shutil, hashlib
    b = open(root + f'/{APP}/bundle.js', 'rb').read(); tag = hashlib.sha1(b).hexdigest()[:10]; open(root + '/dist/web/game.js', 'wb').write(b)
    open(root + '/dist/web/index.html', 'w').write(open(root + f'/{APP}/index.template.html').read().replace('<script type="module">/*BUNDLE*/</script>', f'<script type="module" src="game.js?v={tag}"></script>').replace('<head>', '<head><script src="../shared/screen.js" data-game="unidentified-test-flight" data-box="own"></script>', 1)); print('dist/web', round(len(b) / 1e6, 2), 'MB script', round(sum(os.path.getsize(root + '/dist/web/maps/' + f) for f in os.listdir(root + '/dist/web/maps')) / 1e6, 2), 'MB pictures'); sys.exit()
js = open(root + f'/{APP}/bundle.js').read().replace('</script', '<\\/script')
html = open(root + f'/{APP}/index.template.html').read().replace('/*BUNDLE*/', js)
ic = root + '/game/icon.png'
if os.path.exists(ic): html = html.replace('href="art/icon.png"', 'href="data:image/png;base64,' + base64.b64encode(open(ic, 'rb').read()).decode() + '"')      # the one-file game carries its own icon
os.makedirs(root + '/dist', exist_ok=True)
out = 'unidentified-test-flight.html' if GAME else 'engine-test-bench.html'
open(root + '/dist/' + out, 'w').write(html)
print(out, round(len(html) / 1e6, 2), 'MB')
