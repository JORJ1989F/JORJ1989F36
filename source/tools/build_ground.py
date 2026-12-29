#!/usr/bin/env python3
"""Packs photo-scanned CC0 ground materials into two strips the game loads as texture arrays:
   python3 tools/build_ground.py <source dir> <out dir> [size]
   ground_color.webp  = colour of each layer divided by its average (so planet maps keep control of overall colour)
   ground_normal.webp = normal x, normal y, height/occlusion"""
import sys, os
import numpy as np
from PIL import Image, ImageFilter
src, out, N = sys.argv[1], sys.argv[2], int(sys.argv[3]) if len(sys.argv) > 3 else 1024
im = lambda f, m='RGB': np.asarray(Image.open(os.path.join(src, f)).convert(m).resize((N, N), Image.LANCZOS)).astype(np.float32) / 255
lin = lambda a: np.where(a <= 0.04045, a / 12.92, ((a + 0.055) / 1.055) ** 2.4)
srgb = lambda a: np.where(a <= 0.0031308, a * 12.92, 1.055 * np.clip(a, 0, None) ** (1 / 2.4) - 0.055)
wrapblur = lambda a, r: np.asarray(Image.fromarray(np.tile((np.clip(a, 0, 1) * 255).astype(np.uint8), (3, 3))).filter(ImageFilter.GaussianBlur(r))).astype(np.float32)[N:2 * N, N:2 * N] / 255
def from_height(h, k):      # normals from a height picture (OpenGL convention)
    return np.stack([(np.roll(h, 1, 1) - np.roll(h, -1, 1)) * k, (np.roll(h, -1, 0) - np.roll(h, 1, 0)) * k], -1)
nrm = lambda a: (a[..., :2] * 2 - 1)
def layer(col, n, h=None, flat=0.5):
    c = lin(col); L = c.mean((0, 1)); big = np.stack([wrapblur(np.clip(c[..., i] / L[i] * 0.4, 0, 1), N / 9) / 0.4 for i in range(3)], -1)
    c = c / L / (big ** flat)      # remove some of the broad light and dark patches: they are what makes tiling visible
    g = c @ np.array([0.3, 0.59, 0.11], np.float32)
    if h is None: h = np.clip(0.5 + (wrapblur(np.clip(g * 0.45, 0, 1), 1.5) - wrapblur(np.clip(g * 0.45, 0, 1), 14)) * 1.6, 0, 1)
    else: h = np.clip((h - np.percentile(h, 1)) / max(np.percentile(h, 99) - np.percentile(h, 1), 1e-3), 0, 1)
    return np.clip(c / c.mean((0, 1)), 0, 4), np.clip(n, -1, 1), h
g037, r023 = im('ground037_alb_ht.png', 'RGBA'), im('rock023_alb_ht.png', 'RGBA')
flipg = lambda n: n * np.array([1, -1], np.float32)
L = [
    layer(im('sandstone_cracks_diff_2k.jpg'), nrm(im('sandstone_cracks_nor_2k.jpg'))),                              # 0 cracked clay
    layer(im('sand_albedo.png'), nrm(im('sand_normal.png')), im('sand_depth.png', 'L')),                             # 1 gritty sand
    layer(g037[..., :3], nrm(im('ground037_nrm_rgh.png', 'RGBA')), g037[..., 3]),                                    # 2 short grass
    layer(im('aerial_grass_rock_diff_2k.jpg'), nrm(im('aerial_grass_rock_nor_2k.jpg')), None, 0.35),                 # 3 mossy upland, seen from the air
    layer(im('Rocks07_col.png'), nrm(im('Rocks07_nrm.jpg')), im('Rocks07_disp.jpg', 'L')),                           # 4 broken stone
    layer(r023[..., :3], nrm(im('rock023_nrm_rgh.png', 'RGBA')), r023[..., 3], 0.4),                                 # 5 cliff strata
    layer(im('Snow004_2K_Color.jpg'), nrm(im('Snow004_2K_Normal.jpg')) * 1.6, im('Snow004_2K_Displacement.jpg', 'L')),   # 6 snow
]
C = np.concatenate([np.clip(srgb(c / 4), 0, 1) for c, _, _ in L], 0); M = np.concatenate([np.dstack([n * 0.5 + 0.5, h]) for _, n, h in L], 0)
Image.fromarray((C * 255 + 0.5).astype(np.uint8)).save(os.path.join(out, 'ground_color.webp'), quality=76, method=6)
Image.fromarray((M * 255 + 0.5).astype(np.uint8)).save(os.path.join(out, 'ground_normal.webp'), quality=80, method=6)
for f in ('ground_color.webp', 'ground_normal.webp'): print(f, Image.open(os.path.join(out, f)).size, os.path.getsize(os.path.join(out, f)) // 1024, 'KB')
