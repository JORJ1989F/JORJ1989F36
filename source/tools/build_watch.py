#!/usr/bin/env python3
"""Plans the Just Watch mode:  python3 tools/build_watch.py <kit dir>
Reads data/workbook/sightings.json and writes data/watch/plan.json: for every sighting, how the craft moves, the time of day, the cameras
and the narrator's line. The movement comes from the words of each account. Spoken lines live in data/watch/voice/<number>.mp3 (made with
the open Kokoro voice model); the plan lists which exist."""
import json,re,sys,os,hashlib
R=sys.argv[1]+'/'; W=json.load(open(R+'data/workbook/sightings.json')); S=W['official']+W['other']
MON={}
def seed(t): return int(hashlib.md5(t.encode()).hexdigest()[:5],16)%997
def date(x):
    d=x['dateSeen'] or ''; m=re.match(r'^(?:(Late|Early|Mid|About|Around) )?([A-Z][a-z]{2,3})\.? (?:\d{1,2}(?:–\d+)?, )?(\d{4})$',d)
    if m: return ((m[1].lower()+' ') if m[1] else '')+MON.get(m[2],m[2])+' '+m[3]
    return d if re.search(r'\d{4}',d) and len(d)<16 else (str(x['year']) if x['year'] else '')
def title(x):
    t=x['title']; n=lambda s:str(int(s))
    m=re.match(r'^(DOW|DoW|LLE)-UAP-PR0*(\d+)',t); 
    if m: return ''
    m=re.match(r'^FBI-UAP-PR0*(\d+)',t); 
    if m: return 'FBI file '+n(m[1])
    m=re.match(r'^AARO PR-0*(\d+)',t); 
    if m: return ''
    m=re.match(r'^CBP video ([\d.]+)',t)
    if m: return 'Border patrol video'
    return re.sub(r'["“”]','',t).replace('FLIR (Tic Tac)','The Tic Tac').replace('GOFAST','Go Fast').replace('GIMBAL','Gimbal')
def clean(t):
    t=re.sub(r'\([^)]*\)','',t); t=re.sub(r'["“”]','',t).replace('AARO',"the Pentagon's UAP office").replace('–',' to ').replace(' ft',' feet').replace('war.gov','the release').replace('GEIPAN:','French investigators:').replace('SEFAA:','Chilean investigators:'); t=re.sub(r'(\d) m\b',r'\1 meters',t); t=re.sub(r'(\d) km\b',r'\1 kilometers',t); t=t.replace("the Pentagon's UAP office's","the Pentagon's").replace('Aṉangu','Anangu').replace('meters volcano','meter volcano'); return re.sub(r'\s+',' ',t).strip(' .')
def short(t,n):
    t=clean(t); 
    if len(t.split())<=n: return t
    for sep in ('; ',', per ',', but ',', '):
        a=t.split(sep)[0]
        if 3<=len(a.split())<=n: return a
    if len(t.split())<=n+4: return t
    a=re.split(r'[;,]',t)[0]; return a if len(a.split())<=n+6 else ' '.join(a.split()[:n])
def place(x):
    w=clean(x['where']); w=re.split(r', title| title says',w)[0]
    q=[z.strip() for z in w.split(',')]; k=q[0]
    for z in q[1:]:
        if len((k+' '+z).split())<=4: k+=', '+z
    w=re.sub(r'^Over water near','Near',k)
    return '' if re.search(r'not stated|withheld|undisclosed|not given|unknown',w,re.I) else w
def verdict(x):
    f=re.sub(r'^(None given|None published|No official finding|No finding published|None official); ','',clean(x['finding'] or '')); m=re.match(r'^(Resolved|Explained|Closed|Likely|Probably|Possibly)',f)
    if m or re.search(r'Starlink|balloon|bird|aircraft|debris|missile|insect|lantern|floodlight|drone|bats|Delta|flare|meteor|probabl|hoax|reflection|star\b|Venus|lens',f,re.I): return short(f.replace('Resolved: ','Resolved. A ' if False else 'Resolved: '),7)
    if re.match(r'^Unidentified',f): return 'Officially unidentified'
    return ''
def verb(x):
    q=(x['description']+' '+x['capability']).lower()
    if x['craftId'] in ('spiral','plume'): return 'launch'
    if re.search(r'div(e|ing)|into the (water|sea|ocean)|splash|fell|falling|dropp|broke apart|descend',q): return 'dive'
    if re.search(r'erratic|dart|zig|jump|flit|shot away|sudden|rapid|abrupt|maneuver|bounc',q) and not re.search(r'no (unusual|maneuver|sudden)',q): return 'dart'
    if re.search(r'in an instant|streak|about three seconds|a second or so|fast|crossed the frame|speed',q) and not re.search('no anomalous speed',q): return 'streak'
    if re.search(r'hover|stationary|still|stayed|fixed|appeared to stop|held',q): return 'hover'
    if re.search(r'rise|rose|climb|ascend|launch',q): return 'rise'
    if x['craftId'] in ('balloon','jellyfish','star') or 'drift' in q: return 'drift'
    if x['craftId'] in ('aircraft','birds','formation','disc','tic-tac','triangle'): return 'cross'
    return ['cross','drift','hover'][seed(x['id'])%3]
def hour(x):
    q=(x['title']+' '+x['description']+' '+x['capability']).lower(); side=-1 if seed(x['id'])%4 else 1
    if x['craftId']=='spiral': return {'el':-6,'side':-1}
    if x['sensor']=='nvg': return {'el':-7,'side':-1}
    if re.search(r'dusk|sunset|evening|twilight|last light',q): return {'el':-1.5,'side':-1}
    if re.search(r'dawn|sunrise|early morning',q): return {'el':1.5,'side':1}
    if (re.search(r'night|dark sky|stars|lights?\b|glow|fireball',q) and not re.search('daylight|daytime|light-colou?red',q)) or x['craftId']=='glow-orb': return {'el':-4.2,'side':side}
    return [0.9,-0.8,1.1,-1.1,0.6][seed(x['id'])%5]
def enc(i,x):
    w,d=place(x),(str(x['year']) if x['year'] else ''); a=[title(x)]; b=', '.join(q for q in (w,d) if q); v=verdict(x); t=(a[0]+". " if a[0] else "")+(b[0].upper()+b[1:]+'. ' if b else '')
    desc=short(x['description'],9); t+=desc[0].upper()+desc[1:]+'.'
    if v: t+=' '+v[0].upper()+v[1:]+'.'
    t=re.sub(r'\bTitled ','Listed as ',t).replace('F-','F ').replace('PR0','PR ').replace('..','.')
    s=x['sensor']; sp=x['site']['precision']; q=(x['where']+x['filmedBy']+x['description']+x['title']).lower(); space=sp in('orbit','space'); air=bool(re.search(r'airliner|passenger|from (a|the) (plane|jet|cockpit)|flight\b|airplane|pilot film|cockpit',q)) and s not in('ir','swir')
    m=verb(x); alt=x['altitudeM']; lat=x['site'].get('lat'); lon=x['site'].get('lon'); lat=28 if lat is None else lat; lon=-45 if lon is None else lon
    h=0.9 if space else hour(x); base=400e3 if space else (min(max(alt or 9500,1500),12000) if air else (alt and min(max(alt,300),9000)) or 0)
    rec={'ir':'ir','swir':'swir','nvg':'nvg','film':'film','handheld':'handheld','video':'handheld'}[s]
    if s in('ir','swir') and not space: h=h if not isinstance(h,dict) else {'el':14,'side':-1}
    col=next((c for w,c in (('blue','#3f8cff'),('green','#39e07a'),('white','#f4f8ff'),('orange','#ff8a2a'),('yellow','#ffd447'),('red','#ff3b2e'),('amber','#ffae3a')) if re.search(r'\b'+w,(x['title']+' '+x['description']).lower())),None) if x['craftId']=='glow-orb' else None
    r=dict(id=x['id'],n=i+1,craft=x['craftId'],lat=lat,lon=lon,alt=base if (space or air) else 30,podAlt=alt or 0,hour=h,move=m,sensor=rec,seed=seed(x['id']),say=t)
    if s in('ir','swir'): r['fov']=[1.5,2.2,3.0][seed(x['id'])%3]; r['pol']='black' if seed(x['id'])%2 else 'white'
    for key,val in (('space',space),('air',air and not space),('night',isinstance(h,dict) and h['el']<-2),('leave',m=='hover'),('color',col),('clouds','cloud' in q)):
        if val: r[key]=val
    if os.path.exists(R+f'data/watch/voice/{i+1:03d}.mp3'): r['voice']=1
    return r

AIR={'arnold-heel':2800,'chiles-rocket':1500,'nash-coin':2450,'carson-delta':3350,'goose-bay-shape':5800,'lago-cote-disc':3050,'valentich-craft':1370,'coyne-cigar':760,'anchorage-walnut':10700,'alderney-cigar':1220,'cube-in-sphere':3600}
POD={'lake-huron-octagon':6100,'yukon-cylinder':12200}; UPRIGHT={'cennina-spindle','vins-top','kirtland-egg','cash-landrum-diamond','emilcin-bus','devon-cross','goose-bay-shape','kecksburg-acorn','delphos-mushroom','loch-raven-egg','levelland-egg','minot-ellipse','nuremberg-tube','oloron-cylinder','tehran-strobe','exeter-lights','shag-harbour-craft'}
LOW={'cennina-spindle','villas-boas-egg','levelland-egg','eagle-river-bowls','hill-pancake','socorro-egg','valensole-craft','exeter-lights','dexter-football','westall-saucer','falcon-lake-disc','schirmer-craft','imjarvi-disc','delphos-mushroom','pascagoula-craft','langenburg-bowl','north-bergen-craft','kofu-disc','walton-disc','broad-haven-craft','emilcin-bus','livingston-sphere','rosedale-top','todmorden-diamond','rendlesham-cone','cash-landrum-diamond','nancy-amaranth','knowles-egg','voronezh-ball','ariel-disc','varginha-submarine','vins-top','kera-hat','galdar-sphere'}
FACE={'devon-cross':1,'exeter-lights':1,'hill-pancake':1,'pascagoula-craft':1,'knowles-egg':1,'shag-harbour-craft':2,'anchorage-walnut':3,'emilcin-bus':1,'voronezh-ball':1,'galdar-sphere':1,'tehran-strobe':1}
def case(i,x,c):
    w=x['watch']; k=x['craftId']; e=max(w['el'],-5.5); space=x['site']['precision']=='orbit'; cam=w['camera']; dt=x['dateSeen']
    t=f"{x['title']}. {x['where']}. {dt}. {x['description']}. {x['finding']}."
    t=t.replace('F-','F ').replace('C-47','C 47').replace('B-29','B 29').replace('B-52','B 52').replace('STS-88','S T S 88').replace(' ft',' feet').replace('..','.')
    r=dict(id=x['id'],n=i+1,craft=k,lat=x['site']['lat'],lon=x['site']['lon'],alt=400e3 if space else AIR.get(k,30),podAlt=POD.get(k,0),hour=dict(el=e,side=w['side']),move=w['move'],sensor=cam if cam!='-' else 'film' if x['year']<1976 else 'handheld',seed=seed(x['id']),say=t,own=1)
    if space: r['hour']=0.9; r['space']=True
    if k in AIR: r['air']=True
    if k=='lago-cote-disc': r['below']=True
    if cam=='-': r['imagined']=1
    if cam=='ir': r['fov']=2.2; r['pol']='white'
    if e<-2: r['night']=True
    if c['base'] in ('Balloon or lantern','Glowing orb or light','Solid orb or sphere') and k not in ('sacramento-airship','aurora-airship') or k in UPRIGHT: r['round']=1
    if c['base'] in ('Disc or saucer','Triangle'): r['flat']=1
    if k in LOW: r['low']=1
    if k in FACE: r['face']=FACE[k]
    if w['move']=='hover' and i%2: r['leave']=True
    return r
REP=json.load(open(R+'data/reported/reported.json')); LEN=json.load(open(R+'data/watch/voice/len.json')) if os.path.exists(R+'data/watch/voice/len.json') else {}
plan=[enc(i,x) for i,x in enumerate(S)]; plan+=[case(len(plan)+i,x,c) for i,(x,c) in enumerate(zip(REP['sightings'],REP['craft']))]
for p in plan:
    p.pop('voice',None); L=LEN.get(str(p['n']))
    if L and os.path.exists(R+f"data/watch/voice/{p['n']:03d}.mp3"): p['voice']=L
for q in plan:      # never on the join between two faces of the globe
    for e in (-135, -45, 45, 135):
        if abs(q['lon'] - e) < 0.6: q['lon'] = round(e - 0.9, 3)
json.dump(plan,open(R+'data/watch/plan.json','w'),ensure_ascii=False,separators=(',',':')); print(len(plan),'sightings planned,',sum('voice' in p for p in plan),'with narration')
