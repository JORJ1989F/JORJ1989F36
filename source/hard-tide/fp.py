from kit import *
import rig,sys
args=sys.argv[:];sys.argv=['x','--arms'];exec(open('soldier.py').read().split("if __name__")[0]);sys.argv=args
from anim import finger,orient,handframe
def arm(s,weapon=None):
    sx=1 if s=='Left' else -1
    o=full.copy();o.data=full.data.copy();bpy.context.scene.collection.objects.link(o);o.vertex_groups.clear() if False else None
    names={g.index:g.name for g in o.vertex_groups};keep=set()
    for v in o.data.vertices:
        w=sum(g.weight for g in v.groups if names[g.group].startswith(s) and ('Hand' in names[g.group] or 'ForeArm' in names[g.group]))
        if w>.5:keep.add(v.index)
    bm=bmesh.new();bm.from_mesh(o.data);bm.verts.ensure_lookup_table();bmesh.ops.delete(bm,geom=[v for v in bm.verts if v.index not in keep],context='VERTS');bm.to_mesh(o.data);bm.free()
    m=o.modifiers.new('ss','SUBSURF');m.levels=2;apply(o);o['organic']=1
    # extra detail on sleeve + glove
    me=o.data;co=np.array([v.co[:] for v in me.vertices]);nn=np.array([v.normal[:] for v in me.vertices]);hb=bones[s+'Hand']['head'];fa=bones[s+'ForeArm']['head'];ax=(hb-fa)/np.linalg.norm(hb-fa);t=(co-hb)@ax
    sl=t<-.012
    rr=(1-np.abs(noise(co*[60,95,60],21))*2)*.0013+(1-np.abs(noise(co*[130,160,130],22))*2)*.0002
    extra=np.where(sl,.0035+rr+.003*np.clip(-t/.1,0,1),np.where(t<.02,.0012,rr*.10))
    for v,c in zip(me.vertices,co+nn*extra[:,None]):v.co=c
    mi={m_.name:i for i,m_ in enumerate(me.materials)}
    for p in me.polygons:
        tt=np.mean([t[i] for i in p.vertices]);p.material_index=mi['camo'] if tt<-.012 else mi['glove']
    me.update();parts=[o]
    d,n_,u,L=handframe(s);bvh=BVHTree.FromObject(o,bpy.context.evaluated_depsgraph_get())
    def pad(a,b_,w,l,th,mt,bone,r=.003):
        p0=Vector(hb+d*a+u*b_);h=bvh.ray_cast(p0-Vector(n_)*.08,Vector(n_));p0=h[0]
        nrm=h[1] if h[1].dot(Vector(n_))<0 else -h[1]
        z=Vector(d)-nrm*Vector(d).dot(nrm);z.normalize();x=nrm.cross(z);R=Matrix((x,nrm,z)).transposed()
        q=box(-w,w,-.003,th,-l,l,mt,r,seg=3);xf(q,Matrix.Translation(p0)@R.to_4x4());q['bone']=bone;parts.append(q)
    for k,b_ in enumerate((.027,.009,-.009,-.026)):pad(L*.99,b_,.0078,.0105,.0052,'glovepad',s+'Hand',.0035)
    pad(L*.52,.0,.026,.020,.0035,'glovepad',s+'Hand',.004);pad(.006,0,.020,.011,.0045,'nylon2',s+'Hand',.002)
    for f in('Index','Middle','Ring','Pinky'):
        for q_ in(1,2):
            k=f'{s}Hand{f}{q_}';a=bones[k]['head']*.45+bones[k]['tail']*.55;rel=a-hb;pad(rel@d,rel@u,.0058,.0085 if q_==1 else .006,.0026,'glovepad',k,.002)
    # watch / strap on left
    if s=='Left':
        c=hb-ax*.045;q=box(-.019,.019,-.002,.011,-.022,.022,'rubber',.004,seg=3);h=bvh.ray_cast(Vector(c)-Vector(n_)*.1,Vector(n_));nrm=-Vector(n_);z=Vector(ax);nrm=(nrm-z*nrm.dot(z)).normalized();x=nrm.cross(z)
        xf(q,Matrix.Translation(h[0])@Matrix((x,nrm,z)).transposed().to_4x4());q['bone']=s+'ForeArm';parts.append(q)
        g=box(-.014,.014,.0105,.0118,-.015,.015,'glass',.001);xf(g,Matrix.Translation(h[0])@Matrix((x,nrm,z)).transposed().to_4x4());g['bone']=s+'ForeArm';parts.append(g)
    O={}
    if s=='Right':
        O[s+'Hand']=orient(s,(.10,-.10,1),(1,.0,-.05));wr=np.array([-.034,-.030,-.082]);el=wr+np.array([-.10,-.14,-.20])
        finger(O,s,[(.02,.12,.08),(.95,1.25,.75),(1.0,1.3,.75),(1.05,1.25,.75)],(.25,.45,.35))
        for q in(1,2,3):O[f'RightHandIndex{q}']=axang(np.array([0,1.,0]),-.30)@axang(np.array([1.,0,0]),-.06)@O[f'RightHandIndex{q}']
    else:
        O[s+'Hand']=orient(s,(-.55,.12,.80),(-.18,1,.12));wr=np.array([.052,-.050,-.062]);el=wr+np.array([.13,-.17,-.16])
        finger(O,s,[(.75,.85,.5),(.8,.9,.5),(.85,.9,.5),(.85,.9,.5)],(.15,.25,.2))
    rest=bones[s+'Hand']['head']-bones[s+'ForeArm']['head'];w=wr-el
    O[s+'ForeArm']=rotbetween(O[s+'Hand']@rest,w)@O[s+'Hand'];P={s+'Hand':wr};P[s+'ForeArm']=wr-O[s+'ForeArm']@rest
    for k in order:
        if k not in O:
            O[k]=O[s+'ForeArm'];P[k]=P[s+'ForeArm']+O[k]@(bones[k]['head']-bones[s+'ForeArm']['head'])
    for k in order:
        if k.startswith(s+'Hand') and k!=s+'Hand':p=bones[k]['parent'];P[k]=P[p]+O[p]@(bones[k]['head']-bones[p]['head'])
    for o_ in parts:
        me=o_.data;n=len(me.vertices);co=np.array([v.co[:] for v in me.vertices]);W_=np.zeros((n,len(order)))
        if 'bone' in o_:W_[:,order.index(o_['bone'])]=1
        else:
            nm_={g.index:g.name for g in o_.vertex_groups}
            for v in me.vertices:
                for g in v.groups:
                    if nm_[g.group] in order:W_[v.index,order.index(nm_[g.group])]=g.weight
            W_/=np.maximum(W_.sum(1,keepdims=True),1e-6)
        for v,c in zip(me.vertices,skin(co,W_,bones,order,O,P)):v.co=c
        me.update()
    return parts
R=arm('Right');L=arm('Left')
if '--prev' in args:
    import guns
    parts,info=guns.carbine();al=[o for p in parts.values() for o in p]
    for o in L:xf(o,Matrix.Translation(info['fore']))
    a=R+L+al
    preview('/home/claude/shots/f1.png',a,(.0+.06,.17,-.42),(0,.02,.25),28,(1000,620),20);preview('/home/claude/shots/f2.png',a,(-.45,.2,.25),(0,.0,.1),45,(1000,620),20);preview('/home/claude/shots/f3.png',a,(.45,.2,.1),(0,.0,.15),45,(1000,620),20)
else:
    hd={};bl=b''
    for k,p in(('R',R),('L',L)):
        for o in p:o.vertex_groups.clear()
        h,b_=pack(gather(p,None,aorad=.03,smooth=60));h['off']=len(bl);bl+=b_;hd[k]=h;print(k,h['n'],h['parts'][-1][4]//3)
    json.dump(hd,open('/tmp/arms.json','w'));open('/tmp/arms.bin','wb').write(bl)
