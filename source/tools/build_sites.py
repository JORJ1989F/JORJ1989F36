#!/usr/bin/env python3
"""Cuts real measured ground for every place in src/places/sites.js:
   python3 tools/build_sites.py <dem dir> <sites.json> <out dir> <land mask .npz> [only ids...]
Sources (public GitHub copies): Earth - Viewfinder Panoramas by Jonathan de Ferranti, about 90 m and 500 m (jaanga/terrain-de3-*, terrain-de15);
Moon - NASA LRO at 64 pixels per degree (jaanga/moon); Mars - NASA MOLA at 128 pixels per degree (jaanga/mars-heightmaps-128p).
Each place gets two squares on a plane touching the globe at the landmark: a fine one and a wide one. 8-bit, with lowest height and step in sites.json."""
import sys, os, io, json, math, subprocess, functools
import numpy as np
from PIL import Image
from scipy import ndimage as ndi
D, SITES, OUT, MASK = sys.argv[1] + '/', json.load(open(sys.argv[2])), sys.argv[3], sys.argv[4]; ONLY = set(sys.argv[5:])
RAD = {'earth': 6.371e6, 'moon': 1.7374e6, 'mars': 3.3895e6}; os.makedirs(OUT, exist_ok=True); land = None
def blob(r, p):
    q = subprocess.run(['git', '-C', D + r, 'show', 'HEAD:' + p], capture_output=True); return q.stdout if q.returncode == 0 and q.stdout else None
def img(b): a = np.asarray(Image.open(io.BytesIO(b))); return a
@functools.lru_cache(4)
def t3(X, Y):
    b = blob('jaanga_terrain-de3-' + ('0-31' if X < 32 else '32-63' if X < 64 else '64-95' if X < 96 else '96-127'), f'{X}/{Y}.png'); a = img(b) if b else None; return None if a is None else (a if a.ndim == 2 else a[..., 0])
@functools.lru_cache(40)
def t15(X, Y):
    b = blob('jaanga_terrain-de15', f'{X}/{Y}.png'); a = img(b) if b else None; return None if a is None else (a if a.ndim == 2 else a[..., 0])
def tiles(fn, lat, lon, scale):      # bilinear from Mercator tiles
    x = ((lon + 180) % 360) / 360 * 128; y = (1 - np.arcsinh(np.tan(np.radians(np.clip(lat, -84.9, 84.9)))) / math.pi) / 2 * 128; out = np.zeros(lat.shape, np.float32); raw = np.zeros(lat.shape, np.float32)
    for X in np.unique(x.astype(int)):
        for Y in np.unique(y.astype(int)):
            m = (x.astype(int) == X) & (y.astype(int) == Y)
            if not m.any(): continue
            a = fn(int(X) % 128, int(Y))
            if a is None: continue
            H, W = a.shape; c = [(y[m] - Y) * H - 0.5, (x[m] - X) * W - 0.5]; out[m] = ndi.map_coordinates(a.astype(np.float32), c, order=1, mode='nearest'); raw[m] = ndi.map_coordinates(a, c, order=0, mode='nearest')
    return out * scale - 50, raw      # both sets run from -50 m to 5,000 or 8,000 m in 255 steps (checked against the published levels of 14 lakes and salt flats)
@functools.lru_cache(90)
def moont(X, Y): b = blob('jaanga_moon', f'heightmaps/64p/{X}/64p-{X}-{Y}.png'); a = img(b).astype(np.int32) if b else None; return None if a is None else a[..., 0] + a[..., 1] * 256 - 10000.0
s = lambda n: ('+' if n >= 0 else '-') + str(abs(n))
@functools.lru_cache(900)
def marst(lo, la): b = blob('jaanga_mars-heightmaps-128p', f'{s(lo)}/128p{s(lo)}{s(la)}.png'); a = img(b).astype(np.int32) if b else None; return None if a is None else a[..., 0] + a[..., 1] * 256 - 32768.0
mola = np.frombuffer(blob('jaanga_mars', 'heightmaps/megt90n000cb.img'), dtype='>i2').reshape(720, 1440).astype(np.float32)
def mola4(lat, lon): return ndi.map_coordinates(mola, [(90 - lat) * 4 - 0.5, (lon % 360) * 4 - 0.5], order=1, mode='grid-wrap')
def deg_tiles(fn, lat, lon, size, px, key, wrap):
    X, Y = np.floor(lon / size).astype(int), np.floor((90 - lat) / size).astype(int); out = np.full(lat.shape, np.nan, np.float32)
    # stitch the needed tiles so interpolation crosses their edges
    if wrap: X = X % wrap
    ux, uy = np.unique(X), np.unique(Y)
    for A in ux:
        for B in uy:
            m = (X == A) & (Y == B)
            if not m.any(): continue
            a = fn(*key(int(A), int(B)))
            if a is None: continue
            fx, fy = (lon[m] / size - np.floor(lon[m] / size)) * px - 0.5, ((90 - lat[m]) / size - B) * px - 0.5; big = np.pad(a, 1, mode='edge')
            for dx, dy, sl in ((1, 0, (slice(1, -1), -1)), (-1, 0, (slice(1, -1), 0)), (0, 1, (-1, slice(1, -1))), (0, -1, (0, slice(1, -1)))):
                n = fn(*key(int((A + dx) % wrap if wrap else A + dx), int(B + dy))) if 0 <= B + dy < 180 / size else None
                if n is not None: big[sl] = n[:, 0] if dx == 1 else n[:, -1] if dx == -1 else n[0] if dy == 1 else n[-1]
            out[m] = ndi.map_coordinates(big, [fy + 1, fx + 1], order=1, mode='nearest')
    return out
# which corner does a Mars file name give? the version that agrees with the coarse NASA map
def mars_key(k): return lambda A, B: ((A if A < 180 else A - 360), 89 - B + k)
def pick():
    la, lo = np.meshgrid(np.linspace(18, 24, 60), np.linspace(222, 232, 60), indexing='ij'); e = []
    for k in (0, 1): h = deg_tiles(marst, la, lo, 1, 128, mars_key(k), 360); e.append(np.nanmean(np.abs(h - mola4(la, lo))))
    print('Mars tile naming error', e); return int(np.argmin(e))
MK = mars_key(pick())
def plane(site, half, n):      # latitude and longitude of every sample on the touching plane
    la, lo = math.radians(site['lat']), math.radians(site['lon']); up = np.array([math.cos(la) * math.cos(lo), math.cos(la) * math.sin(lo), math.sin(la)]); e = np.array([-math.sin(lo), math.cos(lo), 0.0]); nn = np.cross(up, e); g = (np.arange(n) + 0.5) / n * 2 - 1
    E, N = np.meshgrid(g, -g); p = up + (E[..., None] * e + N[..., None] * nn) * (half / RAD[site['body']]); p /= np.linalg.norm(p, axis=-1, keepdims=True); return np.degrees(np.arcsin(p[..., 2])), np.degrees(np.arctan2(p[..., 1], p[..., 0]))
def dequant(h, step, sigma):      # undo the staircase of 8-bit heights: smooth, but never further than half a step from the source
    f = ndi.gaussian_filter(h, sigma); return np.clip(f, h - step * 0.62, h + step * 0.62)
def earth(site, half, n, fine):
    global land
    lat, lon = plane(site, half, n); px = 2 * half / n
    if land is None: z = np.load(MASK); land = z['mask']      # True = sea
    h15, r15 = tiles(t15, lat, lon, 8050 / 255); h = h15; raw = r15; step = 31.6
    if fine:
        h3, r3 = tiles(t3, lat, lon, 5050 / 255)
        if r3.max() > 0:
            step = 19.8; over = r3 >= 252
            if over.any():      # above 5,000 m only the coarser set has data: blend across the join, then sharpen the ridges back
                w = np.clip(ndi.distance_transform_edt(over) / max(6, 500 / px), 0, 1); up15 = ndi.gaussian_filter(h15, 300 / px); h = np.where(over, np.maximum(up15, 4950) * w + np.maximum(h3, 4950) * (1 - w), h3)
            else: h = h3
            raw = r3
    top = site.get('top')
    if fine and top:      # rebuild the summit block that the data clips
        lim = np.percentile(h, 100) - 40 if top > 8000 else None
        if lim: cap = h >= lim; d = ndi.distance_transform_edt(cap); lab, _ = ndi.label(cap); c = lab[n // 2, n // 2] or np.argmax(np.bincount(lab.ravel())[1:]) + 1; d = np.where(lab == c, d, 0); h = h + (top - h[n // 2 - 2:n // 2 + 3, n // 2 - 2:n // 2 + 3].max()) * np.clip(d / max(d.max(), 1), 0, 1) ** 0.8
    r0, r1 = max(int((90 - lat.max()) * 120) - 2, 0), min(int((90 - lat.min()) * 120) + 3, 21600)
    if lon.max() - lon.min() < 180: c0, c1 = max(int((lon.min() + 180) * 120) - 2, 0), min(int((lon.max() + 180) * 120) + 3, 43200); sea_mask = ndi.map_coordinates(land[r0:r1, c0:c1].astype(np.float32), [(90 - lat) * 120 - 0.5 - r0, (lon + 180) * 120 - 0.5 - c0], order=1, mode='nearest') > 0.5
    else: sea_mask = land[np.clip(((90 - lat) * 120).astype(int), 0, 21599), np.clip(((lon + 180) * 120).astype(int), 0, 43199)]
    if raw.max() == 0: return None
    sea = (raw < (1 if site['id'] == 'mount-erebus' else 3.5)) & sea_mask & (h < 14); sea = ndi.binary_opening(sea, iterations=1) if sea.any() else sea
    h = dequant(h, step, 1.6 if fine else 0.9); h = np.where(sea, 0, np.maximum(h, 1.5))
    if sea.any(): d = ndi.distance_transform_edt(sea) * px; beach = np.minimum(1, ndi.distance_transform_edt(~sea) * px / 260); h = np.where(sea, -np.minimum(2 + d * 0.045, 240), 1.2 + (h - 1.2) * (0.25 + 0.75 * beach)); h = ndi.gaussian_filter(h, 0.7)
    if site['id'] == 'death-valley': low = np.clip(1 - (h - 1.5) / 60, 0, 1) if not sea.any() else 0; h = h - 86 * ndi.gaussian_filter(low, 6)      # the tiles stop just below sea level; the basin floor is at -86 m
    if 'lake' in site and fine:
        lv, deep = site['lake']; m = (np.abs(ndi.uniform_filter(h, 5) - lv) < (14 if lv > 100 else 9)) & (ndi.generic_gradient_magnitude(h, ndi.sobel) / 8 / px < 0.05); m = ndi.binary_closing(ndi.binary_opening(m, iterations=2), iterations=3); lab, k = ndi.label(m)
        if k:
            c = np.argmax(np.bincount(lab.ravel())[1:]) + 1; m = ndi.binary_fill_holes(lab == c) & (h < lv + 12); d = ndi.distance_transform_edt(m); h = np.where(m, lv - 1 - deep * np.clip(d / (d.max() * 0.55), 0, 1) ** 0.7, np.where(ndi.binary_dilation(m, iterations=4), np.maximum(h, lv + 0.6), h)); h = ndi.gaussian_filter(h, 0.5); print('   lake area', round(m.sum() * px * px / 1e6, 1), 'sq km')
    return h
def moon(site, half, n, fine): lat, lon = plane(site, half, n); h = deg_tiles(moont, lat, lon % 360, 4, 256, lambda A, B: (A, B), 90); return h
def mars(site, half, n, fine):
    lat, lon = plane(site, half, n); h = deg_tiles(marst, lat, lon % 360, 1, 128, MK, 360); return np.where(np.isfinite(h), h, mola4(lat, lon % 360))
FN = {'earth': earth, 'moon': moon, 'mars': mars}; TOP = {}      # the two summits above 8,000 m are finished in ground.js from their surveyed heights; meta = {}
mf = OUT + '/heights.json'
if os.path.exists(mf): meta = json.load(open(mf))
for site in SITES:
    if ONLY and site['id'] not in ONLY: continue
    if not ONLY and site['id'] in meta: continue      # already cut
    if TOP.get(site['id']): site['top'] = TOP[site['id']]
    v = site['view'][1]; e = site['body'] == 'earth'; half = (min(max(v * 1.45, 13), 42) if e else min(max(v * 1.45, 45), 420)) * 1000; wide = max(half * 4.2, 110e3) if e else min(max(half * 3.4, 220e3), RAD[site['body']] * 0.42); m = {}
    for k, hf, n in (('f', half, 320), ('w', wide, 256)):
        h = FN[site['body']](site, hf, n, k == 'f')
        if h is None: print('   no data', site['id'], k); continue
        if not np.isfinite(h).all(): bad = ~np.isfinite(h); print('   gaps', site['id'], k, int(bad.sum())); h = np.where(bad, np.nanmedian(h), h); h = np.where(ndi.binary_dilation(bad, iterations=2), ndi.gaussian_filter(h, 2), h)
        lo, hi = float(h.min()), float(h.max()); st = max((hi - lo) / 255, 0.02); a = np.clip(np.round((h - lo) / st), 0, 255).astype(np.uint8); Image.fromarray(a).save(f"{OUT}/{site['id']}-{k}.webp", lossless=True, quality=100, method=6); m[k] = [round(hf), n, round(lo, 2), round(st, 4)]
        if k == 'f': m['centre'] = round(float(h[n // 2, n // 2]), 1); m['max'] = round(hi, 1); m['min'] = round(lo, 1)
    meta[site['id']] = m; print(site['id'], m, flush=True); json.dump(meta, open(mf, 'w'), separators=(',', ':'))
if not ONLY or 'mars-global' in ONLY:      # the whole of Mars, 16-bit in two channels
    q = np.clip(np.round(mola + 9000), 0, 65535).astype(np.uint16); a = np.dstack([q >> 8, q & 255, np.zeros_like(q)]).astype(np.uint8); a = np.roll(a, 720, axis=1); Image.fromarray(a).save(os.path.join(OUT, '..', 'maps', 'mars_height.png'), optimize=True); print('mars_height', os.path.getsize(os.path.join(OUT, '..', 'maps', 'mars_height.png')) // 1024, 'KB')
