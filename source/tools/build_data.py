#!/usr/bin/env python3
"""Builds the real-data map pack for the kit.

  python3 tools/build_data.py <three-globe img dir> <solar texture dir> <hyg csv.gz> <d3-celestial data dir> <out dir>

Outputs (all in <out dir>):
  maps/*.jpg|png        planet colour + height maps, re-encoded
  stars.bin             Float32 x,y,z (parsecs, kit axes), absMag, colourIndex per star
  stars.json            names, constellation line index pairs, counts
  galaxies.json         named real galaxies with 3D positions

Kit axes: X toward the vernal equinox, Y toward the north ecliptic pole,
Z = -(ecliptic y).  Everything in the universe uses these fixed axes.
"""
import sys, os, gzip, csv, json, math
import numpy as np
from PIL import Image
from scipy import ndimage

Image.MAX_IMAGE_PIXELS = None
globe, tex, hyg, cel, out = sys.argv[1:6]
os.makedirs(out + '/maps', exist_ok=True)
EPS = math.radians(23.4392911)


def eq_to_kit(x, y, z):
    ye = y * math.cos(EPS) + z * math.sin(EPS)
    ze = -y * math.sin(EPS) + z * math.cos(EPS)
    return (x, ze, -ye)


def radec_to_kit(ra_deg, dec_deg, r=1.0):
    ra, dec = math.radians(ra_deg), math.radians(dec_deg)
    return eq_to_kit(r * math.cos(dec) * math.cos(ra), r * math.cos(dec) * math.sin(ra), r * math.sin(dec))


def save_jpg(im, name, q=84, size=None):
    im = im.convert('RGB')
    if size and im.size != size:
        im = im.resize(size, Image.LANCZOS)
    im.save(f'{out}/maps/{name}', quality=q, optimize=True, progressive=True)


# ---------------------------------------------------------------- Earth
save_jpg(Image.open(f'{globe}/earth-blue-marble.jpg'), 'earth_color.jpg', 86)
save_jpg(Image.open(f'{globe}/earth-night.jpg'), 'earth_night.jpg', 80, (2048, 1024))
save_jpg(Image.open(f'{tex}/2k_earth_clouds.jpg').convert('L'), 'earth_clouds.jpg', 82)

topo = np.array(Image.open(f'{globe}/earth-topology.png').convert('L')).astype(np.float32)
water = np.array(Image.open(f'{globe}/earth-water.png').convert('L').resize((2048, 1024), Image.LANCZOS)).astype(np.float32) / 255
sea = (water > 0.5) & (topo < 3)
# Bathymetry is not in the source maps: build a plausible sea floor from the
# distance to the nearest coast (continental shelf, slope, abyssal plain).
dist_px = ndimage.distance_transform_edt(sea)
lat = np.linspace(math.pi / 2, -math.pi / 2, 1024)[:, None]
dist_km = dist_px * (40075 / 2048) * np.clip(np.cos(lat), 0.15, 1)
shelf = np.clip(dist_km / 120, 0, 1) * 180
slope = np.clip((dist_km - 120) / 260, 0, 1) ** 1.3 * 3600
ridge = 600 * np.exp(-((dist_km - 1900) / 500) ** 2)          # hint of mid-ocean ridges
depth = np.where(sea, shelf + slope - ridge + 250 * np.clip((dist_km - 380) / 1500, 0, 1), 0)
depth = ndimage.gaussian_filter(depth, 1.2) * sea
# R = land elevation (x24.5 m), G = ocean depth (x32 m), B = water mask (incl. lakes/rivers)
h = np.zeros((1024, 2048, 3), np.uint8)
h[..., 0] = np.clip(topo, 0, 255)
h[..., 1] = np.clip(depth / 32, 0, 255)
h[..., 2] = np.clip(water * 255, 0, 255)
Image.fromarray(h).save(f'{out}/maps/earth_height.png', optimize=True)

# ---------------------------------------------------------------- Moon (NASA LOLA elevation, km)
save_jpg(Image.open(f'{tex}/2k_moon.jpg'), 'moon_color.jpg', 84)
ld = np.array(Image.open(f'{tex}/ldem_16.tif').resize((1440, 720), Image.BOX)).astype(np.float32)
MOON_MIN, MOON_MAX = -9.2, 10.8
v = np.round(np.clip((ld - MOON_MIN) / (MOON_MAX - MOON_MIN), 0, 1) * 4095)   # 12 bit, ~5 m steps
m = np.zeros((720, 1440, 3), np.uint8)
m[..., 0] = (v // 16).astype(np.uint8)
m[..., 1] = ((v % 16) * 16).astype(np.uint8)
Image.fromarray(m).save(f'{out}/maps/moon_height.png', optimize=True)

# ---------------------------------------------------------------- other bodies (colour only)
for src, dst, q in [('2k_mars.jpg', 'mars_color.jpg', 86), ('2k_jupiter.jpg', 'jupiter_color.jpg', 84),
                    ('2k_saturn.jpg', 'saturn_color.jpg', 84), ('2k_mercury.jpg', 'mercury_color.jpg', 80),
                    ('2k_venus_surface.jpg', 'venus_color.jpg', 80), ('2k_uranus.jpg', 'uranus_color.jpg', 84),
                    ('2k_neptune.jpg', 'neptune_color.jpg', 84), ('2k_sun.jpg', 'sun_color.jpg', 80)]:
    save_jpg(Image.open(f'{tex}/{src}'), dst, q)
Image.open(f'{tex}/2k_saturn_ring_alpha.png').resize((1024, 16), Image.LANCZOS).save(f'{out}/maps/saturn_ring.png', optimize=True)

# ---------------------------------------------------------------- Stars (HYG v3.8)
rows = []
with gzip.open(hyg, 'rt') as f:
    r = csv.DictReader(f)
    for row in r:
        try:
            mag, dist = float(row['mag']), float(row['dist'])
        except ValueError:
            continue
        if dist >= 100000:            # unknown parallax in HYG
            continue
        if not (mag <= 8.0 or dist <= 25 or row['proper']):
            continue
        ci = float(row['ci']) if row['ci'] else 0.6
        rows.append((row, mag, dist, ci))
rows.sort(key=lambda t: t[1])
arr = np.zeros((len(rows), 5), np.float32)
names, radec = {}, np.zeros((len(rows), 2))
for i, (row, mag, dist, ci) in enumerate(rows):
    arr[i, :3] = eq_to_kit(float(row['x']), float(row['y']), float(row['z']))
    arr[i, 3] = float(row['absmag'])
    arr[i, 4] = ci
    radec[i] = (float(row['ra']) * 15, float(row['dec']))
    label = row['proper'] or (f"{row['bf'].strip()}" if row['bf'] and mag < 4.5 else '')
    if label:
        names[i] = ' '.join(label.split())
arr.tofile(f'{out}/stars.bin')

# constellation figures: snap every line vertex to the nearest catalogued star so
# the figure is tied to real 3D stars and distorts correctly as the viewer moves
bright = np.where(np.array([t[1] for t in rows]) < 7.2)[0]
bra, bdec = np.radians(radec[bright, 0]), np.radians(radec[bright, 1])
bvec = np.stack([np.cos(bdec) * np.cos(bra), np.cos(bdec) * np.sin(bra), np.sin(bdec)], 1)


def nearest_star(lon, lat):
    ra, dec = math.radians(lon % 360), math.radians(lat)
    v = np.array([math.cos(dec) * math.cos(ra), math.cos(dec) * math.sin(ra), math.sin(dec)])
    d = bvec @ v
    j = int(np.argmax(d))
    return int(bright[j]), math.degrees(math.acos(min(1, d[j])))


cnames = {f['id']: f['properties']['name'] for f in json.load(open(f'{cel}/constellations.json'))['features']}
cons, missed = [], 0
for f in json.load(open(f'{cel}/constellations.lines.json'))['features']:
    segs = []
    for line in f['geometry']['coordinates']:
        idx = []
        for lon, la in line:
            i, sep = nearest_star(lon, la)
            if sep > 0.35:
                missed += 1
            idx.append(i)
        segs += [[a, b] for a, b in zip(idx, idx[1:]) if a != b]
    cons.append({'id': f['id'], 'name': cnames.get(f['id'], f['id']), 'lines': segs})
json.dump({'count': len(rows), 'stride': 5, 'names': names, 'constellations': cons},
          open(f'{out}/stars.json', 'w'), separators=(',', ':'))
print('stars', len(rows), 'named', len(names), 'constellations', len(cons), 'loose vertices', missed)

# ---------------------------------------------------------------- Galaxies
# name, catalogue id, RA deg, Dec deg, distance Mly, kind, diameter kly, inclination deg, note
G = [
 ('Large Magellanic Cloud', 'LMC', 80.89, -69.76, 0.163, 'irregular', 32, 35, 'Satellite of the Milky Way'),
 ('Small Magellanic Cloud', 'SMC', 13.19, -72.83, 0.200, 'irregular', 19, 60, 'Satellite of the Milky Way'),
 ('Sagittarius Dwarf', 'SgrDEG', 283.83, -30.55, 0.070, 'elliptical', 10, 50, 'Being absorbed by the Milky Way'),
 ('Fornax Dwarf', 'ForDSph', 39.997, -34.449, 0.46, 'elliptical', 6, 40, 'Dwarf spheroidal'),
 ('Leo I', 'LeoI', 152.12, 12.31, 0.82, 'elliptical', 2, 30, 'Dwarf spheroidal'),
 ("Barnard's Galaxy", 'NGC 6822', 296.24, -14.80, 1.63, 'irregular', 7, 50, 'Local Group irregular'),
 ('IC 10', 'IC 10', 5.07, 59.30, 2.2, 'irregular', 5, 40, 'Starburst dwarf'),
 ('IC 1613', 'IC 1613', 16.20, 2.12, 2.38, 'irregular', 10, 35, 'Local Group irregular'),
 ('Andromeda Galaxy', 'M31', 10.685, 41.269, 2.54, 'spiral', 152, 77, 'Nearest large spiral'),
 ('M32', 'M32', 10.674, 40.865, 2.49, 'elliptical', 6.5, 30, 'Satellite of Andromeda'),
 ('M110', 'M110', 10.092, 41.685, 2.69, 'elliptical', 17, 50, 'Satellite of Andromeda'),
 ('Triangulum Galaxy', 'M33', 23.462, 30.660, 2.73, 'spiral', 61, 54, 'Third largest in the Local Group'),
 ('NGC 300', 'NGC 300', 13.723, -37.684, 6.07, 'spiral', 45, 42, 'Sculptor group spiral'),
 ('NGC 55', 'NGC 55', 3.723, -39.197, 6.5, 'irregular', 70, 80, 'Edge-on Magellanic type'),
 ('NGC 2403', 'NGC 2403', 114.214, 65.603, 9.65, 'spiral', 50, 60, 'M81 group spiral'),
 ('IC 342', 'IC 342', 56.702, 68.096, 10.7, 'spiral', 75, 20, 'Hidden behind the Milky Way dust'),
 ('Sculptor Galaxy', 'NGC 253', 11.888, -25.288, 11.4, 'spiral', 90, 76, 'Starburst spiral'),
 ("Bode's Galaxy", 'M81', 148.888, 69.065, 11.8, 'spiral', 90, 59, 'Grand design spiral'),
 ('Cigar Galaxy', 'M82', 148.968, 69.680, 11.9, 'irregular', 37, 80, 'Starburst, edge-on'),
 ('Centaurus A', 'NGC 5128', 201.365, -43.019, 12.0, 'lenticular', 60, 70, 'Radio galaxy with a dust lane'),
 ('Southern Pinwheel', 'M83', 204.254, -29.866, 15.2, 'barred', 55, 24, 'Barred spiral, face-on'),
 ('M94', 'M94', 192.721, 41.120, 16.0, 'ring', 50, 35, 'Spiral with a starburst ring'),
 ('Black Eye Galaxy', 'M64', 194.182, 21.683, 17.0, 'spiral', 54, 60, 'Dark dust band over the core'),
 ('Pinwheel Galaxy', 'M101', 210.802, 54.349, 20.9, 'spiral', 170, 18, 'Large face-on spiral'),
 ('M106', 'M106', 184.740, 47.304, 23.7, 'barred', 135, 65, 'Seyfert spiral'),
 ('Whale Galaxy', 'NGC 4631', 190.533, 32.541, 25.0, 'barred', 140, 85, 'Edge-on barred spiral'),
 ('Whirlpool Galaxy', 'M51', 202.470, 47.195, 28.0, 'spiral', 76, 22, 'Interacting grand design spiral'),
 ('Sunflower Galaxy', 'M63', 198.955, 42.029, 29.0, 'spiral', 98, 55, 'Flocculent spiral'),
 ('NGC 891', 'NGC 891', 35.639, 42.349, 30.0, 'spiral', 100, 89, 'Edge-on spiral'),
 ('Sombrero Galaxy', 'M104', 189.998, -11.623, 31.1, 'lenticular', 50, 84, 'Bright bulge and dust lane'),
 ('NGC 6744', 'NGC 6744', 287.442, -63.858, 31.0, 'barred', 175, 50, 'Milky Way look-alike'),
 ('Phantom Galaxy', 'M74', 24.174, 15.783, 32.0, 'spiral', 95, 5, 'Perfect face-on spiral'),
 ('M65', 'M65', 169.733, 13.092, 35.0, 'spiral', 90, 74, 'Leo Triplet'),
 ('M66', 'M66', 170.063, 12.991, 36.0, 'barred', 95, 65, 'Leo Triplet'),
 ('Needle Galaxy', 'NGC 4565', 189.087, 25.988, 39.0, 'spiral', 100, 86, 'Edge-on spiral'),
 ('M77', 'M77', 40.670, -0.013, 47.0, 'barred', 170, 40, 'Active Seyfert galaxy'),
 ('M61', 'M61', 185.479, 4.474, 52.0, 'barred', 100, 30, 'Virgo cluster spiral'),
 ('M86', 'M86', 186.549, 12.946, 52.0, 'lenticular', 135, 40, 'Virgo cluster'),
 ('Virgo A', 'M87', 187.706, 12.391, 53.5, 'elliptical', 130, 20, 'Giant elliptical with a relativistic jet'),
 ('M49', 'M49', 187.445, 8.000, 56.0, 'elliptical', 157, 30, 'Brightest Virgo cluster galaxy'),
 ('Great Barred Spiral', 'NGC 1365', 53.402, -36.140, 56.0, 'barred', 200, 40, 'Fornax cluster'),
 ('M60', 'M60', 190.917, 11.553, 57.0, 'elliptical', 120, 30, 'Virgo cluster'),
 ('M84', 'M84', 186.266, 12.887, 60.0, 'elliptical', 110, 30, 'Virgo cluster'),
 ('NGC 1300', 'NGC 1300', 49.921, -19.411, 61.0, 'barred', 110, 35, 'Textbook barred spiral'),
 ('NGC 1232', 'NGC 1232', 47.440, -20.580, 61.0, 'spiral', 200, 30, 'Many-armed face-on spiral'),
 ('Fornax A', 'NGC 1316', 50.674, -37.208, 62.0, 'lenticular', 230, 45, 'Radio galaxy'),
 ('Antennae Galaxies', 'NGC 4038', 180.47, -18.87, 65.0, 'irregular', 500, 50, 'Colliding pair'),
 ('Tadpole Galaxy', 'UGC 10214', 241.55, 55.425, 420.0, 'barred', 390, 60, 'Long tidal tail'),
 ('Cartwheel Galaxy', 'ESO 350-40', 9.421, -33.716, 500.0, 'ring', 150, 40, 'Collisional ring galaxy'),
 ("Hoag's Object", 'PGC 54559', 229.31, 21.585, 600.0, 'ring', 120, 15, 'Near-perfect ring galaxy'),
 ('IC 1101', 'IC 1101', 227.734, 5.745, 1045.0, 'elliptical', 400, 30, 'One of the largest known galaxies'),
]
# cross-check sky positions against the d3-celestial catalogue where the id matches
ref = {}
for fn in ('messier.json', 'dsos.14.json', 'lg.json'):
    for f in json.load(open(f'{cel}/{fn}'))['features']:
        ref.setdefault(str(f['id']).replace(' ', '').upper(), f['geometry']['coordinates'])
MLY_M = 9.4607304725808e21
PC_M = 3.0856775814913673e16
# Sun's place in the Milky Way: 8.2 kpc from the centre, which lies toward RA 266.405, Dec -28.936
gc_dir = radec_to_kit(266.405, -28.936)
sol_g = [-c * 8200 * PC_M for c in gc_dir]
gal = []
for name, cid, ra, dec, d, kind, diam, inc, note in G:
    key = cid.replace(' ', '').upper()
    if key in ref:
        rra, rdec = ref[key][0] % 360, ref[key][1]
        sep = math.hypot((rra - ra) * math.cos(math.radians(dec)), rdec - dec)
        if sep > 0.3:
            print(f'  position corrected from catalogue: {name} ({sep:.2f} deg)')
        ra, dec = rra, rdec
    u = radec_to_kit(ra, dec)
    gal.append({'id': cid.replace(' ', '').lower(), 'name': name, 'catalog': cid, 'kind': kind,
                'distanceMly': d, 'diameterKly': diam, 'inclinationDeg': inc, 'note': note,
                'dir': [round(c, 6) for c in u],
                'upos': [sol_g[k] + u[k] * d * MLY_M for k in range(3)]})
json.dump({'solInMilkyWay': sol_g,
           'galacticNorth': [round(c, 6) for c in radec_to_kit(192.859, 27.128)],
           'galacticCentreDir': [round(c, 6) for c in gc_dir],
           'galaxies': gal}, open(f'{out}/galaxies.json', 'w'), indent=1)
print('galaxies', len(gal))
for f in sorted(os.listdir(out + '/maps')):
    print(f'  {f:22s} {os.path.getsize(out + "/maps/" + f) / 1024:8.0f} KB')
