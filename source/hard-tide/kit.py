import bpy,bmesh,math,numpy as np,struct,json
from mathutils import Vector,Matrix
from mathutils.bvhtree import BVHTree
# material table: name:(rgb linear, rough, metal, type)
# types 0 smooth 1 camo cloth 2 nylon 3 polymer 4 metal 5 rubber/leather 6 skin 7 glass 8 emissive
M={
'camo':((.5,.5,.5),.92,0,1),'nylon':((.06,.062,.055),.85,0,2),'nylon2':((.095,.09,.07),.85,0,2),'glove':((.035,.036,.036),.8,0,2),'glovepad':((.022,.022,.023),.55,0,5),
'boot':((.05,.042,.034),.7,0,5),'sole':((.015,.015,.015),.9,0,5),'bala':((.03,.031,.032),.95,0,2),'helmet':((.5,.5,.5),.75,0,9),'rail':((.018,.018,.019),.5,0,3),
'poly':((.021,.022,.023),.52,0,3),'poly_e':((.05,.052,.054),.42,0,3),'polytan':((.15,.115,.075),.6,0,3),'polytan_e':((.24,.19,.13),.5,0,3),
'alloy':((.032,.034,.037),.44,.55,4),'alloy_e':((.17,.175,.18),.34,.9,4),'steel':((.05,.052,.055),.36,.85,4),'steel_e':((.3,.3,.3),.27,1,4),'bright':((.5,.49,.47),.25,1,4),
'brass':((.62,.42,.17),.28,1,4),'glass':((.01,.014,.018),.05,0,7),'lens':((.05,.02,.06),.04,.6,7),'red':((1,.05,.02),.4,0,8),'green':((.1,1,.3),.4,0,8),'rubber':((.014,.014,.015),.85,0,5),
'team':((.5,.5,.5),.7,0,10),'skin':((.45,.27,.19),.55,0,6),'orange':((.6,.13,.02),.5,0,3)}
def reset():bpy.ops.wm.read_factory_settings(use_empty=True)
def obj(name,verts,faces,mat):
    m=bpy.data.meshes.new(name);m.from_pydata([tuple(v) for v in verts],[],[tuple(f) for f in faces]);o=bpy.data.objects.new(name,m);bpy.context.scene.collection.objects.link(o)
    setm(o,mat);m.update();return o
def gm(n):
    return bpy.data.materials.get(n) or bpy.data.materials.new(n)
def setm(o,mat):
    o.data.materials.clear();o.data.materials.append(gm(mat))
def act(o):
    for x in bpy.context.selected_objects:x.select_set(False)
    o.select_set(True);bpy.context.view_layer.objects.active=o
def apply(o):
    act(o)
    for m in list(o.modifiers):bpy.ops.object.modifier_apply(modifier=m.name)
def bevel(o,w=.001,seg=2,edge=None,ang=30,ap=True):
    if edge:o.data.materials.append(gm(edge))
    m=o.modifiers.new('b','BEVEL');m.width=w;m.segments=seg;m.limit_method='ANGLE';m.angle_limit=math.radians(ang);m.use_clamp_overlap=True
    if edge:m.material=1
    if ap:apply(o)
    return o
def box(x0,x1,y0,y1,z0,z1,mat='poly',b=.0012,edge=True,seg=2,rot=None,at=None):
    v=[(x,y,z) for x in(x0,x1) for y in(y0,y1) for z in(z0,z1)]
    f=[(0,1,3,2),(4,6,7,5),(0,4,5,1),(2,3,7,6),(0,2,6,4),(1,5,7,3)]
    o=obj('box',v,f,mat)
    if b:bevel(o,b,seg,(mat+'_e') if edge and mat+'_e' in M else None)
    if rot is not None:xf(o,Matrix.Translation(at)@rot.to_4x4()@Matrix.Translation(-Vector(at)))
    return o
def xf(o,m):o.data.transform(m);o.data.update();return o
def cyl(p0,p1,r0,r1=None,mat='steel',n=28,b=.0006,hole=0,edge=True):
    r1=r0 if r1 is None else r1;p0=Vector(p0);p1=Vector(p1);q=(p1-p0).to_track_quat('Z','Y');L=(p1-p0).length
    v=[];f=[]
    rings=[(r0,0),(r1,L)]
    if hole:rings+=[(hole,L),(hole,0)]
    for r,z in rings:
        for i in range(n):a=2*math.pi*i/n;v.append(p0+q@Vector((r*math.cos(a),r*math.sin(a),z)))
    k=len(rings)
    for j in range(k if hole else 1):
        for i in range(n):f.append((j*n+i,j*n+(i+1)%n,((j+1)%k)*n+(i+1)%n,((j+1)%k)*n+i))
    if not hole:f+=[tuple(range(n))[::-1],tuple(range(n,2*n))]
    o=obj('cyl',v,f,mat)
    if b:bevel(o,b,2,(mat+'_e') if edge and mat+'_e' in M else None,40)
    return o
def prof(pts,x0,x1,mat='poly',b=.0015,edge=True,seg=2,axis='x'):
    """extrude a (z,y) side profile along x. pts ordered"""
    n=len(pts);v=[(x0,y,z) for z,y in pts]+[(x1,y,z) for z,y in pts]
    f=[tuple(range(n)),tuple(range(2*n-1,n-1,-1))]+[(i,i+n,(i+1)%n+n,(i+1)%n) for i in range(n)]
    o=obj('prof',v,f,mat);bm=bmesh.new();bm.from_mesh(o.data);bmesh.ops.recalc_face_normals(bm,faces=bm.faces);bm.to_mesh(o.data);bm.free()
    if b:bevel(o,b,seg,(mat+'_e') if edge and mat+'_e' in M else None,25)
    return o
def cut(o,c):
    m=o.modifiers.new('c','BOOLEAN');m.object=c;m.operation='DIFFERENCE';m.solver='EXACT';apply(o);bpy.data.objects.remove(c);return o
def noise(p,seed=0):
    p=np.asarray(p,float);i=np.floor(p).astype(np.int64);f=p-i;u=f*f*(3-2*f);r=0
    def h(a):
        n=(a[:,0]*374761393+a[:,1]*668265263+a[:,2]*2147483647+seed*1274126177)&0xffffffff
        n=((n^(n>>13))*1274126177)&0xffffffff;return ((n^(n>>16))&0xffff)/65535
    for dx in(0,1):
        for dy in(0,1):
            for dz in(0,1):
                w=(u[:,0] if dx else 1-u[:,0])*(u[:,1] if dy else 1-u[:,1])*(u[:,2] if dz else 1-u[:,2]);r=r+w*h(i+[dx,dy,dz])
    return r*2-1
def gather(objs,bones=None,ao=True,smooth=42,aorad=.12,ground=False):
    """returns dict of arrays. each obj may have ['bone'] or vertex groups 'b<i>'"""
    P=[];N=[];C=[];A=[];I=[];S=[];SW=[];base=0
    for o in objs:
        me=o.data
        act(o)
        for p in me.polygons:p.use_smooth=True
        try:bpy.ops.object.shade_smooth_by_angle(angle=math.radians(smooth))
        except Exception:pass
        if not o.get('organic'):
            m=o.modifiers.new('wn','WEIGHTED_NORMAL');m.keep_sharp=True
            try:apply(o)
            except Exception as e:print(e)
        me=o.data;me.calc_loop_triangles()
        cn=me.corner_normals
        key={};names=[m.name for m in me.materials]
        vg={g.index:g.name for g in o.vertex_groups}
        for t in me.loop_triangles:
            mn=names[t.material_index] if names else 'poly'
            for li in t.loops:
                vi=me.loops[li].vertex_index;n=cn[li].vector;k=(vi,mn,round(n.x,2),round(n.y,2),round(n.z,2))
                j=key.get(k)
                if j is None:
                    j=key[k]=base+len(key);co=me.vertices[vi].co;P.append(co[:]);N.append(n[:]);m=M[mn];C.append(m[0]);A.append((m[1],m[2],m[3]/16))
                    if bones is not None:
                        if 'bone' in o:S.append((bones.index(o['bone']),0,0,0));SW.append((1,0,0,0))
                        else:
                            g=sorted([(x.weight,bones.index(vg[x.group])) for x in me.vertices[vi].groups if x.weight>0 and vg[x.group] in bones],reverse=True)[:4];g+=[(0,0)]*(4-len(g));s=sum(x[0] for x in g) or 1
                            S.append([x[1] for x in g]);SW.append([x[0]/s for x in g])
                I.append(j)
        base=len(P)
    P=np.array(P,np.float32);N=np.array(N,np.float32);N/=np.maximum(np.linalg.norm(N,axis=1,keepdims=True),1e-6);I=np.array(I,np.uint32)
    occ=np.ones(len(P))
    if ao:
        bv=BVHTree.FromPolygons([Vector(p) for p in P],I.reshape(-1,3).tolist());rng=np.random.default_rng(1);K=40
        u=rng.random((K,2));ph=2*np.pi*u[:,0];r=np.sqrt(u[:,1]);ld=np.stack([r*np.cos(ph),r*np.sin(ph),np.sqrt(1-u[:,1])],1)
        for i in range(len(P)):
            n=Vector(N[i]);q=n.to_track_quat('Z','Y');o=Vector(P[i])+n*.0006;h=0
            for d in ld:
                x=bv.ray_cast(o,q@Vector(d),aorad)
                if x[0] is not None:h+=1-(x[3]/aorad)**.5
            occ[i]=1-h/K
    return dict(P=P,N=N,C=np.array(C,np.float32),A=np.array(A,np.float32),I=I,O=occ.astype(np.float32),S=np.array(S,np.uint8).reshape(-1,4) if S else None,W=np.array(SW,np.float32) if SW else None)
def pack(d):
    """binary: header json + buffers"""
    n=len(d['P']);col=np.concatenate([np.sqrt(np.clip(d['C'],0,1)),d['O'][:,None]],1);aux=np.concatenate([d['A'],np.zeros((n,1))],1)
    parts=[('position',d['P'].astype('<f4')),('normal',(d['N']*127).round().astype(np.int8)),('color',(col*255).round().astype(np.uint8)),('aux',(aux*255).round().astype(np.uint8))]
    if d['S'] is not None:
        w=(d['W']*255).round().astype(int);w[:,0]+=255-w.sum(1);parts+=[('skinIndex',d['S']),('skinWeight',w.astype(np.uint8))]
    nn=np.zeros((n,4),np.int8);nn[:,:3]=parts[1][1];parts[1]=('normal',nn)
    parts.append(('index',d['I'].astype('<u4') if n>65535 else d['I'].astype('<u2')))
    h={'n':n,'parts':[]};b=b''
    for k,a in parts:h['parts'].append([k,a.dtype.str,a.shape[1] if a.ndim>1 else 1,len(b),a.size]);b+=a.tobytes();b+=b'\0'*(-len(b)%4)
    return h,b
def preview(path,objs,cam,at,lens=50,res=(1100,700),spp=24,up='Y'):
    s=bpy.context.scene;s.render.engine='CYCLES';s.cycles.samples=spp;s.cycles.use_denoising=True;s.render.resolution_x,s.render.resolution_y=res
    for o in bpy.data.objects:o.hide_render=o not in objs
    for n,(c,r,m,t) in M.items():
        mt=gm(n);mt.use_nodes=True;b=mt.node_tree.nodes.get('Principled BSDF')
        cc=(.16,.17,.13) if t in(1,9) else c;b.inputs['Base Color'].default_value=(*cc,1);b.inputs['Roughness'].default_value=r;b.inputs['Metallic'].default_value=m
        if t==8:b.inputs['Emission Color'].default_value=(*c,1);b.inputs['Emission Strength'].default_value=5
    w=bpy.data.worlds.get('pw') or bpy.data.worlds.new('pw');s.world=w;w.use_nodes=True;w.node_tree.nodes['Background'].inputs[0].default_value=(.45,.55,.7,1)
    for nm,e,r in(('k',4.5,Matrix.Rotation(-.7,3,'X')@Matrix.Rotation(.6,3,'Y')),('f',2,Matrix.Rotation(-1.2,3,'X')@Matrix.Rotation(-2.2,3,'Y'))):
        l=bpy.data.objects.get(nm) or bpy.data.objects.new(nm,bpy.data.lights.new(nm,'SUN'))
        if l.name not in s.collection.objects:s.collection.objects.link(l)
        l.data.energy=e;l.data.angle=.1;l.matrix_world=r.to_4x4();l.hide_render=False
    c=bpy.data.objects.get('pc') or bpy.data.objects.new('pc',bpy.data.cameras.new('pc'))
    if c.name not in s.collection.objects:s.collection.objects.link(c)
    c.data.lens=lens;c.data.clip_start=.01;s.camera=c;z=(Vector(cam)-Vector(at)).normalized();x=Vector((0,1,0)).cross(z).normalized();y=z.cross(x)
    m=Matrix((x,y,z)).transposed().to_4x4();m.translation=Vector(cam);c.matrix_world=m
    s.render.filepath=path;bpy.ops.render.render(write_still=True)
