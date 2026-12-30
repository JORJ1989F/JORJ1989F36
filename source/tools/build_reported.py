#!/usr/bin/env python3
"""Turns the list of real reported cases into craft and sightings:  python3 tools/build_reported.py <kit dir>
Reads data/reported/cases.txt and writes data/reported/reported.json: { craft: [...], sightings: [...] }. Each case gives one craft (its shape is
built in src/craft/reported.js) and one sighting. Flight figures are borrowed from the closest of the 18 workbook types and scaled to the
reported size; accounts almost never give any."""
import json, sys, copy
R = sys.argv[1] + '/'; K = {'balloon-ship': 'balloon', 'formation-ship': 'disc'}; B = {c['id']: c for c in json.load(open(R + 'data/workbook/craft.json'))['craft']}
SIZE = {'orb': 1.2, 'glow-orb': 0.9, 'tic-tac': 12.2, 'disc': 15.2, 'triangle': 0.3, 'balloon': 3.7, 'heat-spot': 2.1}; C, S = [], []
for line in open(R + 'data/reported/cases.txt', encoding='utf8'):
    if line.startswith('#') or not line.strip(): continue
    q = [x.strip() for x in line.split('|')]; (cid, name, case, date, year, place, lat, lon, look, size, L, did, who, found, base, move, el, many, cam, src) = q; bid = K.get(base, base); b = B[bid]; L = float(L); k = max(min(L / SIZE[bid], 60), 0.4)
    f = copy.deepcopy(b['flight']); d = copy.deepcopy(b.get('drag') or {})
    if f.get('mass'): f['mass'] = round(f['mass'] * k ** 2, 2)
    if d.get('frontalArea'): d['frontalArea'] = round(d['frontalArea'] * k ** 2, 3)
    if bid == 'triangle' and L > 1: f.update(cruise=18.0, top=36.0, ceiling=1500, climb=5.0, endurance=3600)      # a car-sized drone, not a toy
    c = dict(id=cid, name=name, shape='reported', size={'length': L, 'diameter': L}, flightClass=b['flightClass'] if bid != 'glow-orb' else 'omni', finish='polished-metal', flight=f if bid != 'glow-orb' else copy.deepcopy(B['orb']['flight']), drag=d, reported=True, base=b['name'], sheet={'type': {}, 'flight': {}})
    if int(many) > 1: c['members'] = int(many)
    C.append(c); early = el.endswith('e'); e = float(el.rstrip('e')); space = cid in ('gemini-cylinder', 'black-knight')
    S.append(dict(id='r-' + cid, official=False, case=True, craftId=cid, title=case, objectType=name, description=look, dimensions=size, where=place, capability=did, altitude='Not stated', filmedBy=who, dateSeen=date, year=int(year), finding=found, releasedBy=src, source=src, link=None,
        site=dict(lat=float(lat), lon=float(lon), precision='orbit' if space else 'place'), sensor='film' if cam == 'film' else 'handheld' if cam == 'handheld' else 'ir' if cam == 'ir' else 'eye', altitudeM=400e3 if space else 300, watch=dict(move=move, el=e, side=1 if early else -1, camera=cam, many=int(many), size=L)))
json.dump({'craft': C, 'sightings': S}, open(R + 'data/reported/reported.json', 'w'), ensure_ascii=False, separators=(',', ':')); print(len(C), 'reported craft and cases')
