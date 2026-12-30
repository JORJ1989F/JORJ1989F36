#!/usr/bin/env python3
"""Everything the beings say in Meet the Aliens, and who says it in which voice:  python3 tools/build_talk.py .   -> data/talk/talk.json"""
import json, sys, re, hashlib
R = sys.argv[1].rstrip('/') + '/'; T = R + 'data/talk/'; A = json.load(open(R + 'data/workbook/aliens.json'))['aliens']
rows = lambda f: [l.rstrip('\n').split('|') for l in open(T + f, encoding='utf-8') if l.strip() and not l.startswith('#')]
line = {int(a): t for f in ('a.txt', 'b.txt') for a, t in rows(f)}; assert sorted(line) == list(range(len(A))), 'every being needs a line'
home = {int(a): t for a, t in rows('homes.txt')}
SHORT = {'Suited, face hidden': 'Suited', 'Hooded or shadowy': 'Hooded', 'Glowing or see-through': 'Glowing', 'Unusual body': 'Unusual', 'Frog- or fish-like': 'Frog/fish'}
TOPICS = ['home', 'craft', 'us', 'love', 'space', 'advice']; bank = {}
for fam, v, topic, text in rows('bank.txt'): bank.setdefault(fam, {}).setdefault(int(v), {})[topic] = text
# voices: 0 af 1 bella 2 nicole 3 sarah 4 sky 5 adam 6 michael 7 emma 8 isabella 9 george 10 lewis;  women: 0-4, 7, 8
V = {'Small being': [4, 9, 8, 5], 'Human-like': [10, 3, 7], 'Giant': [9, 10, 5], 'Gray': [2, 7, 6], 'Nordic': [8, 9, 1], 'Suited': [6, 3], 'Hooded': [10, 2], 'Robot-like': [5, 0], 'Hairy': [10, 9], 'Reptile-like': [9, 2], 'Glowing': [1, 7], 'Tiny being': [4, 3], 'Unusual': [6, 8], 'Insect-like': [2, 10], 'Animal-like': [5, 1], 'Frog/fish': [9, 6], 'Winged': [8, 10]}
FX = {'Gray': 'mind', 'Robot-like': 'ring', 'Insect-like': 'wing', 'Glowing': 'glow', 'Hooded': 'dark', 'Suited': 'mask', 'Giant': 'deep', 'Frog/fish': 'wet', 'Reptile-like': 'dark'}
WOMEN = {0, 1, 2, 3, 4, 7, 8}; cast = []
for i, a in enumerate(A):
    fam = SHORT.get(a['family'], a['family']); vs = V[fam]; h = int(hashlib.md5(a['id'].encode()).hexdigest()[:8], 16); g = a['sheet'].get('Gender'); ok = [k for k, s in enumerate(vs) if (g == 'Male' and s not in WOMEN) or (g == 'Female' and s in WOMEN)] if g in ('Male', 'Female') else []
    v = (ok or list(range(len(vs))))[h % len(ok or vs)]; m = a['body']['heightM']; rate = {'Giant': 0.86, 'Tiny being': 1.24, 'Small being': 1.09, 'Robot-like': 0.94, 'Hairy': 0.86, 'Reptile-like': 0.88, 'Hooded': 0.90, 'Insect-like': 0.96, 'Frog/fish': 0.90, 'Winged': 0.94}.get(fam, 1.0) * (1 + ((h >> 8) % 9 - 4) * 0.011) * (0.93 if m > 4 else 1); sp = str(a['sheet'].get('How they speak') or '') + str(a['sheet'].get('Way of communicating') or ''); fx = FX.get(fam, 'mind' if re.search('elepath', sp) else 'room')
    cast.append([v, vs[v], round(rate, 3), fx])
small = {}
for kind, text in rows('small.txt'): small.setdefault(kind, []).append(text)
SAY = [(r'\bko kee\b', 'co key')]      # the spoken text only
clips = [{'k': f'i{i:03d}', 'sid': cast[i][1], 't': line[i]} for i in range(len(A))] + [{'k': f'h{i:03d}', 'sid': cast[i][1], 't': t} for i, t in home.items()]
for s in sorted({c[1] for c in cast}):
    for kind, L in small.items():
        for n, t in enumerate(L): clips.append({'k': f's{s}-{kind}{n}', 'sid': s, 't': t})
slug = lambda f: re.sub(r'[^a-z]', '', f.lower())
for fam, vs in bank.items():
    for v, ts in vs.items():
        assert set(ts) == set(TOPICS), (fam, v)
        for topic, t in ts.items(): clips.append({'k': f'b-{slug(fam)}{v}-{topic}', 'sid': V[fam][v], 't': t})
for c in clips: assert re.fullmatch(r"[\x20-\x7e\u00c0-\u024f]+", c['t']), c
json.dump({'line': [line[i] for i in range(len(A))], 'home': home, 'bank': {slug(f): [v[k] for k in sorted(v)] for f, v in bank.items()}, 'fam': [slug(SHORT.get(a['family'], a['family'])) for a in A], 'small': small, 'cast': cast}, open(T + 'talk.json', 'w'), ensure_ascii=False, separators=(',', ':'))
json.dump(clips, open(T + 'clips.json', 'w'), ensure_ascii=False, indent=0)
w = sum(len(c['t'].split()) for c in clips); print(len(clips), 'clips', w, 'words, about', round(w / 175), 'minutes', '| talk.json', round(len(open(T + 'talk.json').read()) / 1e3), 'KB')
