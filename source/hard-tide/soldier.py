from kit import *
from rig import *
import sys
V,T,F,FT,G,body,bones,order,W=make()
dom=W.argmax(1);dn=np.array(order)[dom]
faces=[f for f,g in zip(F,G) if g=='body']
ALLF=faces
# adjacency smoothing
E=np.array(sorted({tuple(sorted((f[i],f[(i+1)%len(f)]))) for f in faces for i in range(len(f))}))
deg=np.zeros(len(V));np.add.at(deg,E[:,0],1);np.add.at(deg,E[:,1],1);deg=np.maximum(deg,1)[:,None]
def smooth(X,mask,it,lam=.6):
    X=X.copy()
    for _ in range(it):
        s=np.zeros_like(X);np.add.at(s,E[:,0],X[E[:,1]]);np.add.at(s,E[:,1],X[E[:,0]]);X=X+(s/deg-X)*lam*mask[:,None]
    return X
def normals(X):
    N=np.zeros_like(X)
    for f in faces:
        n=np.cross(X[f[2]]-X[f[0]],X[f[3 if len(f)>3 else 1]]-X[f[1 if len(f)>3 else 0]]);
        for i in f:N[i]+=n
    return N/np.maximum(np.linalg.norm(N,axis=1,keepdims=True),1e-9)
has=lambda *k:np.array([any(x in n for x in k) for n in dn])
hand=has('Hand')&True;foot=has('Foot','Toe');head=has('Head');neck=dn=='Neck'
hw=W[:,[i for i,n in enumerate(order) if 'Hand' in n]].sum(1);y=V[:,1];X=V.copy()
torso=~(hand|foot|head|neck)
X=smooth(X,torso*1.,14)
X=smooth(X,foot*(V[:,1]<.1)*1.,40,.5)
X=smooth(X,head*1.,10)
N=normals(X)
leg=has('Leg');arm=has('Arm')&~hand
off=np.where(torso,.011,0.)+np.where(head,.004,0)+np.where(neck,.008,0)+np.where(hand,.0022,0)
boot=(has('Leg')&(y<.27))|foot
lw=leg&~boot
off+=np.where(lw,.016+.020*np.exp(-((y-.33)/.07)**2)+.012*np.exp(-((y-.72)/.16)**2),0)   # baggy trousers
off=np.where(boot,.014,off);off+=np.where(arm,.004+.006*np.exp(-((np.abs(X[:,0])-.33)/.08)**2),0)
off=smooth(np.repeat(off[:,None],3,1),np.ones(len(V)),3)[:,0]
# wrinkles: ridged, tighter near joints
p=X.copy();r1=1-np.abs(noise(p*[17,34,17],3))*2;r2=1-np.abs(noise(p*[36,55,36]+5,7))*2
near=np.zeros(len(V))
for b in('LeftForeArm','RightForeArm','LeftLeg','RightLeg','LeftUpLeg','RightUpLeg','Spine','LeftArm','RightArm'):
    near+=np.exp(-(np.linalg.norm(X-bones[b]['head'],axis=1)/.13)**2)
wr=(r1*.0032+r2*.0014)*(.45+np.minimum(near,1.3));cl=torso&~boot
off+=np.where(cl,wr,0)
X=X+N*off[:,None]
# boots: flat sole
bm_=foot&(X[:,1]<.03);X[:,1]=np.where(foot,np.maximum(X[:,1],.0),X[:,1])
def mat(f):
    c=X[f].mean(0);n=dn[f[0]]
    if hw[f].mean()>.5 or ('Hand' in n):return 'glove'
    if boot[f].mean()>.5:return 'sole' if c[1]<.022 else 'boot'
    if 'Head' in n or 'Neck' in n:return 'bala'
    return 'camo'
mats=['camo','glove','boot','sole','bala']
faces=[f for f in faces if not (X[f][:,1].max()<.24)]
used=sorted({i for f in faces for i in f});mp={v:i for i,v in enumerate(used)}
b=obj('body',X[used],[[mp[i] for i in f] for f in faces],'camo')
for m in mats[1:]:b.data.materials.append(gm(m))
for p_,f in zip(b.data.polygons,faces):p_.material_index=mats.index(mat(f))
for i,n in enumerate(order):
    g=b.vertex_groups.new(name=n)
    for v in used:
        if W[v,i]>.004:g.add([mp[v]],float(W[v,i]),'REPLACE')
b['organic']=1
np.savez('/tmp/body.npz',X=X,used=used,V=V)
full=b.copy();full.data=b.data.copy();
if '--arms' not in sys.argv:
    dv=b.vertex_groups.new(name='dec')
    for v in used:dv.add([mp[v]],1. if (head[v] or hand[v] or foot[v]) else .25,'REPLACE')
    m=b.modifiers.new('d','DECIMATE');m.ratio=.5;m.vertex_group='dec';m.vertex_group_factor=1;apply(b);print('body faces',len(b.data.polygons))
bv=BVHTree.FromPolygons([Vector(x) for x in X[used]],[[mp[i] for i in f] for f in faces])
gear=[]
def put(o,bone):o['bone']=bone;gear.append(o);return o
# --- helmet
hh=V[body][np.array([head[i] for i in body])];top=hh[:,1].max();cz=(hh[:,2].max()+hh[:,2].min())/2-.012;c=Vector((0,top-.105,cz))
ring=36;rows=16;vs=[];fs=[]
for j in range(rows+1):
    t=j/rows
    for i in range(ring):
        a=2*math.pi*i/ring;z=math.cos(a);x=math.sin(a)
        # lower rim: high at ears, lower at back, brow at front
        rim=math.radians(92+ (10 if z<0 else -3)*abs(z)**1.5 - 20*math.exp(-((abs(math.degrees(a if a<math.pi else 2*math.pi-a))-95)/28)**2))
        ph=max(t*rim,1e-3);R=(.100,.131,.122 if z>0 else .128)
        vs.append(c+Vector((R[0]*math.sin(ph)*x,R[1]*math.cos(ph),R[2]*math.sin(ph)*z))*1.0)
for j in range(rows):
    for i in range(ring):k=(i+1)%ring;fs.append((j*ring+i,(j+1)*ring+i,(j+1)*ring+k,j*ring+k))
h=obj('helm',vs,fs,'helmet');bm=bmesh.new();bm.from_mesh(h.data);bmesh.ops.remove_doubles(bm,verts=bm.verts,dist=.0009);bmesh.ops.recalc_face_normals(bm,faces=bm.faces);bm.to_mesh(h.data);bm.free()
s=h.modifiers.new('s','SOLIDIFY');s.thickness=.011;s.offset=1;apply(h);bevel(h,.002,2,None,50);put(h,'Head')
for sx in(-1,1):
    put(box(sx*.109-.006,sx*.109+.006,c.y+.012,c.y+.036,c.z-.075,c.z+.06,'rail',.002),'Head')
    put(box(sx*.114-.004,sx*.114+.004,c.y+.018,c.y+.030,c.z-.07,c.z+.055,'rail',.001),'Head')
    put(cyl((sx*.082,c.y-.035,c.z-.008),(sx*.122,c.y-.037,c.z-.008),.036,.029,'rail',20,.004),'Head')
    put(box(sx*.096-.004,sx*.096+.004,c.y-.02,c.y+.02,c.z-.016,c.z+.004,'rail',.001),'Head')
put(box(-.022,.022,c.y+.040,c.y+.084,c.z+.110,c.z+.127,'rail',.003,rot=Matrix.Rotation(-.42,3,'X'),at=(0,c.y+.06,c.z+.118)),'Head')
put(box(-.040,.040,c.y+.05,c.y+.085,c.z-.150,c.z-.120,'nylon2',.006,rot=Matrix.Rotation(.3,3,'X'),at=(0,c.y+.06,c.z-.13)),'Head')
# goggles conformed to the face
ey=c.y-.022;vs=[];nx,ny=24,6
for j in range(ny):
    for i in range(nx):
        u=(i/(nx-1)-.5)*2;v=j/(ny-1)*2-1;a=u*1.18;x=math.sin(a)*.082;z0=math.cos(a)*.108
        hgt=.031*(1-.25*abs(u)**4)-(.010*math.exp(-(u/.14)**2) if v<0 else 0);vs.append((x,ey+v*hgt,c.z+.006+z0))
fs=[(j*nx+i,j*nx+i+1,(j+1)*nx+i+1,(j+1)*nx+i) for j in range(ny-1) for i in range(nx-1)]
g=obj('gog',vs,fs,'glass');s=g.modifiers.new('s','SOLIDIFY');s.thickness=.006;s.offset=1;apply(g);put(g,'Head')
vs2=[(x*1.03,ey+(yy-ey)*1.22,(z-c.z)*.985+c.z-.002) for x,yy,z in vs];g=obj('gogf',vs2,fs,'rubber');s=g.modifiers.new('s','SOLIDIFY');s.thickness=.012;s.offset=0;apply(g);bevel(g,.003,2,None,50);put(g,'Head')
# --- plate carrier, shot onto the torso
def panel(x0,x1,y0,y1,front,offs,th,m,bone,nx=14,ny=16,rc=.03,b_=.004):
    vs=[]
    for j in range(ny):
        for i in range(nx):
            x=x0+(x1-x0)*i/(nx-1);yy=y0+(y1-y0)*j/(ny-1);d=-1 if front else 1
            hs=[bv.ray_cast(Vector((x*k,yy+e,.6 if front else -.6)),Vector((0,0,d))) for k in(1,.6) for e in(-.03,0,.03)];zs=[h[0].z for h in hs if h[0]]
            z=(max(zs) if front else min(zs)) if zs else 0
            vs.append([x,yy,z+(offs if front else -offs)])
    A=np.array(vs).reshape(ny,nx,3)
    for _ in range(10):
        B=np.pad(A[...,2],1,mode='edge');A[...,2]=(B[:-2,1:-1]+B[2:,1:-1]+B[1:-1,:-2]+B[1:-1,2:])/4
    A[...,2]+=(.004 if front else -.004)
    fs=[(j*nx+i,j*nx+i+1,(j+1)*nx+i+1,(j+1)*nx+i) for j in range(ny-1) for i in range(nx-1)]
    o=obj('pan',A.reshape(-1,3),fs,m);bm=bmesh.new();bm.from_mesh(o.data)
    if not front:bmesh.ops.reverse_faces(bm,faces=bm.faces)
    bm.to_mesh(o.data);bm.free();s=o.modifiers.new('s','SOLIDIFY');s.thickness=-th;s.offset=-1;apply(o);bevel(o,b_,3,None,60);put(o,bone);return A
chest=1.20;fr=panel(-.145,.145,1.17,1.47,True,.006,.030,'nylon','Spine2');bk=panel(-.15,.15,1.15,1.49,False,.006,.030,'nylon','Spine2')
zf=lambda x,yy:fr[int(np.clip((yy-1.17)/.3*15,0,15)),int(np.clip((x+.145)/.29*13,0,13)),2]+.030
zb=lambda x,yy:bk[int(np.clip((yy-1.15)/.34*15,0,15)),int(np.clip((x+.15)/.3*13,0,13)),2]-.030
for k in range(5):  # webbing
    yy=1.20+k*.048;z=zf(0,yy);put(box(-.135,.135,yy,yy+.024,z-.014,z+.0035,'nylon2',.001),'Spine2')
    yy=1.19+k*.056;z=zb(0,yy);put(box(-.14,.14,yy,yy+.024,z-.0035,z+.014,'nylon2',.001),'Spine2')
for i in(-1,0,1):  # mag pouches with magazines
    x=i*.088;z=zf(x,1.22)-.004
    put(box(x-.039,x+.039,1.155,1.285,z,z+.034,'nylon',.005,seg=3),'Spine1');put(box(x-.031,x+.031,1.27,1.318,z+.007,z+.027,'poly',.003),'Spine1');put(box(x-.012,x+.012,1.20,1.335,z+.032,z+.037,'nylon2',.001),'Spine1')
z=zf(0,1.42);put(box(-.05,.05,1.395,1.45,z-.006,z+.006,'team',.002),'Spine2')
put(box(.07,.125,1.33,1.45,zf(.1,1.4)-.002,zf(.1,1.4)+.032,'nylon',.005),'Spine2');put(cyl((.11,1.44,zf(.1,1.4)+.015),(.125,1.66,zf(.1,1.4)-.02),.0035,.002,'rubber',8,0),'Spine2')
z=zb(0,1.3);put(box(-.105,.105,1.19,1.45,z-.075,z+.006,'nylon2',.02,seg=4),'Spine2');put(box(-.085,.085,1.20,1.32,z-.105,z-.07,'nylon',.012,seg=3),'Spine2');put(box(-.05,.05,1.36,1.41,z-.081,z-.072,'team',.002),'Spine2')
# cummerbund & straps via shells of the body
def band(y0,y1,offs,th,m,bone,n=44,ny=4,skip=None):
    vs=[]
    for j in range(ny):
        yy=y0+(y1-y0)*j/(ny-1)
        for i in range(n):
            a=2*math.pi*i/n;d=Vector((math.sin(a),0,math.cos(a)));h=bv.ray_cast(Vector((0,yy,.0))+d*.6,-d);r=h[0] if h[0] and abs(h[0].x)<.24 else Vector((0,yy,0))+d*.15
            vs.append(np.array(r)+np.array(d)*offs)
    A=np.array(vs).reshape(ny,n,3)
    for _ in range(4):A=(np.roll(A,1,1)+np.roll(A,-1,1)+2*A)/4
    fs=[(j*n+i,j*n+(i+1)%n,(j+1)*n+(i+1)%n,(j+1)*n+i) for j in range(ny-1) for i in range(n)]
    o=obj('band',A.reshape(-1,3),fs,m);s=o.modifiers.new('s','SOLIDIFY');s.thickness=th;s.offset=1;apply(o);bevel(o,.002,2,None,60);put(o,bone);return A
band(1.175,1.30,.006,.014,'nylon','Spine1');B=band(.985,1.035,.006,.010,'nylon2','Hips')
for a,m,w,hh_,t in((1.35,'nylon',.045,.12,.045),(2.1,'nylon2',.05,.1,.05),(-1.9,'nylon',.06,.13,.055),(-1.2,'nylon',.035,.12,.04),(2.9,'nylon2',.07,.09,.05)):
    i=int((a%(2*math.pi))/(2*math.pi)*44);p0=Vector(B[2,i]);R=Matrix.Rotation(a,3,'Y');o=box(-w,w,-hh_*.7,hh_*.3,0,t,'nylon',.008,seg=3);setm(o,m);xf(o,Matrix.Translation(p0)@R.to_4x4());put(o,'Hips')
for sx in(-1,1):
    pts=[]
    for k in range(13):
        a=k/12*math.pi;o_=Vector((sx*.092,1.43,-.01));d=Vector((0,math.sin(a),math.cos(a)));h=bv.ray_cast(o_+d*.4,-d);pts.append((h[0] if h[0] else o_+d*.1)+d*.008)
    vs=[];[vs.extend([(q.x-.028,q.y,q.z),(q.x+.028,q.y,q.z)]) for q in pts];fs=[(2*i,2*i+1,2*i+3,2*i+2) for i in range(12)]
    o=obj('strap',vs,fs,'nylon');bm=bmesh.new();bm.from_mesh(o.data);bmesh.ops.recalc_face_normals(bm,faces=bm.faces);bm.to_mesh(o.data);bm.free();s=o.modifiers.new('s','SOLIDIFY');s.thickness=.014;s.offset=0;apply(o);bevel(o,.003,2,None,60);put(o,'Spine2')
    L='Left' if sx>0 else 'Right'
    k=bones[L+'Leg']['head'];h=bv.ray_cast(Vector((k.tolist()[0],k[1]+.01,.5)),Vector((0,0,-1)))[0]
    o=box(-.058,.058,-.075,.085,-.022,.012,'rail',.014,seg=4);xf(o,Matrix.Translation(h+Vector((0,0,.006))));put(o,L+'Leg')
    o=box(-.064,.064,-.012,.012,-.08,.0,'nylon',.004);xf(o,Matrix.Translation(h+Vector((0,.055,0))));put(o,L+'Leg')
    a=(bones[L+'Arm']['head']*.45+bones[L+'ForeArm']['head']*.55);o=box(-.032,.032,-.03,.03,.0,.006,'team',.002);d=Vector((sx*.75,.66,0)).normalized();h=bv.ray_cast(Vector(a)+d*.3,-d)[0]
    xf(o,Matrix.Translation(h-d*.001)@d.to_track_quat('Z','Y').to_matrix().to_4x4());put(o,L+'Arm')
# boots
def loft(rings,m,bone,cap=True):
    n=len(rings[0]);vs=[v for r in rings for v in r];fs=[(j*n+i,j*n+(i+1)%n,(j+1)*n+(i+1)%n,(j+1)*n+i) for j in range(len(rings)-1) for i in range(n)]
    if cap:fs+=[tuple(range(n))[::-1],tuple(range((len(rings)-1)*n,len(rings)*n))]
    o=obj('loft',vs,fs,m);bm=bmesh.new();bm.from_mesh(o.data);bmesh.ops.recalc_face_normals(bm,faces=bm.faces);bm.to_mesh(o.data);bm.free();put(o,bone);return o
for sx in(-1,1):
    L='Left' if sx>0 else 'Right';an=bones[L+'Foot']['head'];cx=an[0];cz0=an[2];T_=18
    R=[]
    for yy,rx,rz,dz in((.075,.046,.066,.006),(.10,.045,.062,.0),(.13,.046,.058,-.004),(.17,.052,.060,-.006),(.22,.060,.066,-.008),(.26,.063,.069,-.01),(.285,.064,.070,-.01),(.29,.056,.062,-.01)):
        lx=cx+(bones[L+'Leg']['head'][0]-cx)*(yy-.075)/.46;R.append([(lx+rx*math.cos(a)*(1+.02*math.sin(5*a+yy*90)),yy,cz0+dz+rz*math.sin(a)) for a in np.linspace(0,2*math.pi,T_,endpoint=False)])
    loft(R,'boot',L+'Leg')
    R=[]
    for z,w,hh2 in((-.082,.020,.055),(-.074,.034,.085),(-.05,.041,.108),(-.01,.043,.118),(.04,.045,.112),(.08,.048,.092),(.12,.051,.074),(.16,.051,.066),(.195,.045,.060),(.215,.033,.050),(.224,.018,.036)):
        r=[]
        for a in np.linspace(0,math.pi,11):r.append((cx+sx*.006*(z/.2)+w*math.copysign(abs(math.cos(a))**.7,math.cos(a)),.018+(hh2-.018)*math.sin(a)**.75,cz0+z))
        R.append(r)
    loft(R,'boot',L+'Foot')
    out=[(-.086,.022),(-.08,.036),(-.05,.044),(0,.043),(.05,.046),(.11,.055),(.16,.055),(.2,.047),(.222,.032),(.231,.012)]
    pl=[(cx+w,cz0+z) for z,w in out]+[(cx-w,cz0+z) for z,w in out[::-1]]
    R=[[(x,yy,z) for x,z in pl] for yy in(.0,.026)];o=loft(R,'sole',L+'Foot');bevel(o,.004,2,None,50)
    for k in range(6):
        yy=.105+k*.026;zz=cz0+.064-.004*k;put(box(cx-.022,cx+.022,yy,yy+.006,zz-.012,zz+.004,'nylon',.002,edge=False),L+'Leg')
# gaiter
R=[]
for k in range(6):
    yy=1.525+k*.019;q=bones['Neck']['head'];r=[]
    for a in np.linspace(0,2*math.pi,24,endpoint=False):
        d=Vector((math.sin(a),0,math.cos(a)));o_=Vector((0,yy,.0));h=bv.ray_cast(o_+d*.085,-d);rr=(h[0]-o_).length if h[0] else .06;rr=min(max(rr,.058),.078);r.append(o_+d*(rr+.010+.004*math.sin(k*2.4+a*3)))
    R.append(r)
o=loft(R,'bala','Neck',False);s_=o.modifiers.new('s','SOLIDIFY');s_.thickness=.006;apply(o)
# holster
h=bv.ray_cast(Vector((-.5,.80,.0)),Vector((1,0,0)))[0];put(box(h.x-.045,h.x+.004,.70,.88,-.05,.045,'rail',.008),'RightUpLeg');put(box(h.x-.035,h.x-.008,.84,.94,-.055,-.01,'poly',.005),'RightUpLeg')
if __name__=='__main__':
    al=[b]+gear
    if '--prev' in sys.argv:
        preview('/home/claude/shots/s_front.png',al,(.9,1.5,2.6),(0,.95,0),60,(700,1000));preview('/home/claude/shots/s_back.png',al,(-1.2,1.5,-2.4),(0,.95,0),60,(700,1000));preview('/home/claude/shots/s_head.png',al,(.35,1.68,.8),(0,1.55,0),60,(700,1000))
    else:
        d=gather(al,order,smooth=50);print('verts',len(d['P']),'tris',len(d['I'])//3);h,bn=pack(d)
        h['bones']=[[n,bones[n]['parent'],*[round(float(x),5) for x in bones[n]['head']]] for n in order]
        json.dump(h,open('/tmp/soldier.json','w'));open('/tmp/soldier.bin','wb').write(bn)
