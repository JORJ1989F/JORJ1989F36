#!/usr/bin/env python3
"""Sharper map pack:  python3 tools/build_hires.py <dir with 8k source images> <data/maps dir>
Moon, Mars and cloud maps at 4096 px, and the real Milky Way panorama with its stars removed
(the kit draws the catalogue stars itself, in 3D)."""
import sys, os
import numpy as np
from PIL import Image
from scipy import ndimage
Image.MAX_IMAGE_PIXELS = None
src, out = sys.argv[1:3]
def conv(f, name, q, gray=False, w=4096):
    p = f'{src}/{f}'
    if not os.path.exists(p) or os.path.getsize(p) < 1e5: print('skip', f); return
    im = Image.open(p).convert('L' if gray else 'RGB').resize((w, w // 2), Image.LANCZOS)
    im.save(f'{out}/{name}', quality=q, optimize=True, progressive=True); print(name, os.path.getsize(f'{out}/{name}') // 1024, 'KB')
conv('mars8k.jpg', 'mars_color.jpg', 78); conv('moon8k.jpg', 'moon_color.jpg', 76); conv('clouds8k.jpg', 'earth_clouds.jpg', 74, True); conv('jup8k.jpg', 'jupiter_color.jpg', 80, w=2048)
# Milky Way: average down in float, take out point stars, stretch, and store flipped to north-up
im = np.array(Image.open(f'{src}/milky.jpg').convert('RGB')).astype(np.float32)
h, w, _ = im.shape; k = 4
a = im.reshape(h // k, k, w // k, k, 3)
a = np.sort(a.transpose(0, 2, 1, 3, 4).reshape(h // k, w // k, k * k, 3), axis=2)[:, :, :10].mean(2)      # drop the brightest pixels of each block
lum = a.mean(2); base = ndimage.median_filter(lum, 9); star = lum > base * 1.35 + 1.2
star = ndimage.binary_dilation(star, iterations=2)
for c in range(3):
    m = ndimage.median_filter(a[..., c], 11); a[..., c] = np.where(star, m, a[..., c])
a = ndimage.gaussian_filter(a, (0.8, 0.8, 0))
edge = 10; a[:edge] = a[edge]; a[-edge:] = a[-edge - 1]
# The source holds the faint sky in only a few 8-bit steps, which would show as contour lines. Keep its detail where it
# is bright, smooth it where it is faint, and add fine generated dust structure along the band.
L = np.clip(a.mean(2) - 0.6, 0, None); big = ndimage.gaussian_filter(L, (16, 26), mode=('nearest', 'wrap')); mid = ndimage.gaussian_filter(L, 3)
w = np.clip((mid - 3.0) / 8.0, 0, 1); L = big * (1 - w) + L * w
rs = np.random.RandomState(4); H, W = L.shape
def fractal(b, seed):                       # wrap-around fractal noise from a shaped spectrum
    n = np.random.RandomState(seed).randn(H, W); f = np.fft.fft2(n); fy = np.fft.fftfreq(H)[:, None]; fx = np.fft.fftfreq(W)[None, :] * 1.7
    r = np.sqrt(fx * fx + fy * fy); r[0, 0] = 1; g = np.real(np.fft.ifft2(f / r ** b)); return (g - g.mean()) / g.std()
lat = np.abs(np.linspace(-90, 90, H))[:, None]
n1, n2 = fractal(1.45, 1), fractal(1.25, 2)
dust = np.clip((n1 * 0.75 + n2 * 0.45 - 0.05) * 1.1, 0, 1.6) * np.exp(-(lat / 7.5) ** 2)
lonc = np.abs(np.linspace(-180, 180, W))[None, :]
fil = np.clip(1.15 - np.abs(n1 * 0.9 + n2 * 0.35) * 1.5, 0, 1) * np.exp(-((lat - 0.6) / 4.2) ** 2) * np.exp(-(lonc / 95) ** 2)
dust = dust + fil * 0.95
smooth_band = 9.0 * np.exp(-(lat / (6.5 + 7 * np.exp(-(lonc / 32) ** 2))) ** 1.35) * (0.30 + 0.95 * np.exp(-(lonc / 58) ** 2))
L = 13 * np.log1p(L / 13)                     # compress the photo's few very bright patches
L = (L * 0.62 + smooth_band * (1 + 0.16 * n2)) * np.exp(-dust * 1.25)
L = np.clip(L / np.percentile(L, 99.96), 0, 1) ** 0.8
t = np.clip(L * 1.25, 0, 1)[..., None]; warm = np.exp(-(lonc / 55) ** 2)[..., None] * np.ones((H, 1, 1))
cool = np.array([0.62, 0.70, 0.98]); hot = np.array([1.0, 0.86, 0.68]); red = np.array([1.0, 0.62, 0.42])
col = cool * (1 - warm * 0.85) + hot * warm * 0.85; col = col * (1 - 0.35 * np.clip(dust, 0, 1)[..., None]) + red * 0.35 * np.clip(dust, 0, 1)[..., None]
sat = a / np.clip(a.mean(2, keepdims=True), 1, None); nebula = (np.clip((mid - 9) / 14, 0, 1) * (1 - 0.75 * np.exp(-(lonc / 30) ** 2)))[..., None]      # keep the photo's own colours in bright nebulae and the Magellanic Clouds
out_im = L[..., None] * (col * (1 - 0.6 * nebula) + np.clip(sat, 0.4, 1.6) * 0.6 * nebula)
out_im = out_im * 255 + (rs.rand(H, W, 1) - 0.5) * 1.6
out_im = np.clip(out_im, 0, 255)[::-1]
Image.fromarray(out_im.astype(np.uint8)).save(f'{out}/milkyway.jpg', quality=88, optimize=True); print('milkyway', os.path.getsize(f'{out}/milkyway.jpg') // 1024, 'KB')
