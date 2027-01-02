from rig import *
import sys
V,T,F,FT,G,body,bones,order,W=make()
b=open('/home/claude/src/Soldier.glb','rb').read();n=struct.unpack('<I',b[12:16])[0];j=json.loads(b[20:20+n]);B=b[28+n:]
def acc(i):
    a=j['accessors'][i];v=j['bufferViews'][a['bufferView']];c={'SCALAR':1,'VEC3':3,'VEC4':4,'MAT4':16}[a['type']];dt={5126:'<f4',5123:'<u2',5125:'<u4',5121:'u1'}[a['componentType']]
    return np.frombuffer(B,dt,a['count']*c,v.get('byteOffset',0)+a.get('byteOffset',0)).reshape(a['count'],c)
def qm(q):
    x,y,z,w=q/np.linalg.norm(q);return np.array([[1-2*(y*y+z*z),2*(x*y-z*w),2*(x*z+y*w)],[2*(x*y+z*w),1-2*(x*x+z*z),2*(y*z-x*w)],[2*(x*z-y*w),2*(y*z+x*w),1-2*(x*x+y*y)]])
N=j['nodes'];par={c:i for i,x in enumerate(N) for c in x.get('children',[])};nm={x['name'].replace('mixamorig:',''):i for i,x in enumerate(N)}
def world(pose):
    R={};P={}
    def go(i):
        if i in R:return
        x=N[i];t=np.array(pose.get((i,'translation'),x.get('translation',[0,0,0])),float);r=qm(np.array(pose.get((i,'rotation'),x.get('rotation',[0,0,0,1])),float));s=np.array(x.get('scale',[1,1,1]),float)
        if i in par:
            go(par[i]);a=par[i];R[i]=R[a]@(r*s);P[i]=P[a]+R[a]@t
        else:R[i]=r*s;P[i]=t
    for i in range(len(N)):go(i)
    U={i:r/np.linalg.norm(r,axis=0) for i,r in R.items()};return U,P
def clip(name):
    a=[x for x in j['animations'] if x['name']==name][0];tr={}
    for c in a['channels']:
        s=a['samplers'][c['sampler']];tr[(c['target']['node'],c['target']['path'])]=(acc(s['input'])[:,0],acc(s['output']))
    return tr
def sample(tr,t):
    o={}
    for k,(ti,v) in tr.items():
        i=min(max(np.searchsorted(ti,t)-1,0),len(ti)-1);i2=min(i+1,len(ti)-1);f=0 if i==i2 else np.clip((t-ti[i])/(ti[i2]-ti[i]),0,1);a,b_=v[i],v[i2]
        if k[1]=='rotation' and a@b_<0:b_=-b_
        o[k]=a*(1-f)+b_*f
    return o
RT,PT=world(sample(clip('TPose'),0));root=qm(np.array([0,0,0,1.]))
chain={'Hips':'Spine','Spine':'Spine1','Spine1':'Spine2','Spine2':'Neck','Neck':'Head','LeftUpLeg':'LeftLeg','LeftLeg':'LeftFoot','LeftFoot':'LeftToeBase','RightUpLeg':'RightLeg','RightLeg':'RightFoot','RightFoot':'RightToeBase'}
fwd=PT[nm['LeftToeBase']]-PT[nm['LeftFoot']];print('src fwd',fwd,'height',PT[nm['Head']],'L',PT[nm['LeftUpLeg']])
# source faces? make facing +Z with left at +X
flip=np.diag([1.,1,1]) if fwd[2]>0 else np.diag([-1.,1,-1])
S={}
for k,c in chain.items():
    s=flip@(PT[nm[c]]-PT[nm[k]]);t=(bones[c]['head']-bones[k]['head']);S[k]=rotbetween(t,s) if 'Leg' in k or 'Foot' in k else np.eye(3)
scale=bones['Hips']['head'][1]/PT[nm['Hips']][1]
out={'fps':30,'bones':list(chain),'clips':{}}
for c in('Idle','Walk','Run'):
    tr=clip(c);T_=max(v[0][-1] for v in tr.values());K=int(round(T_*30));fr=[]
    for f in range(K):
        U,P=world(sample(tr,f/30));r=[]
        O={k:flip@U[nm[k]]@RT[nm[k]].T@flip.T@S[k] for k in chain}
        hp=flip@P[nm['Hips']]*scale
        prev=None
        for k in chain:
            p=bones[k]['parent'];L=(O[p].T@O[k]) if p in O else O[k];r+=[round(float(x),4) for x in quat(L)]
        fr.append([round(float(hp[1]),4)]+r)
    out['clips'][c]=fr;print(c,K,fr[0][:5])
# ---- combat hold: weapon frame sits on the chest. rifle coordinates: +Z muzzle, +Y up, grip at origin
def finger(O,side,curl,thumb,spread=0):
    s=side;h=bones[s+'Hand']['head'];a=bones[s+'HandIndex1']['head'];p=bones[s+'HandPinky1']['head'];m=bones[s+'HandMiddle1']['head']
    d=m-h;across=(a-p);nrm=np.cross(d,across);nrm/=np.linalg.norm(nrm)   # palm normal sign fixed below
    Th=bones[s+'HandThumb3']['head']-h
    if nrm@Th<0:nrm=-nrm
    for i,fn in enumerate(('Index','Middle','Ring','Pinky')):
        acc_=0
        for q in(1,2,3):
            k=f'{s}Hand{fn}{q}';d=bones[k]['tail']-bones[k]['head'];ax=np.cross(d,nrm);acc_+=curl[i][q-1];O[k]=O[s+'Hand']@axang(ax,acc_)
    acc_=0;ax=np.cross(bones[s+'HandThumb2']['tail']-bones[s+'HandThumb2']['head'],nrm*.3+(p-a)/np.linalg.norm(p-a))
    for q in(1,2,3):acc_+=thumb[q-1];O[f'{s}HandThumb{q}']=O[s+'Hand']@axang(ax,acc_)
def handframe(s):
    h=bones[s+'Hand']['head'];a=bones[s+'HandIndex1']['head'];p=bones[s+'HandPinky1']['head'];m=(a+p)/2;d=m-h;d/=np.linalg.norm(d)
    n=np.cross(d,a-p);n/=np.linalg.norm(n)
    if n@(bones[s+'HandThumb3']['head']-h)<0:n=-n
    u=np.cross(n,d);u=u if u@(a-p)>0 else -u   # toward index
    return d,n,u,np.linalg.norm(m-h)
def orient(s,d2,n2):
    """rotation taking rest hand to dir d2, palm normal n2"""
    d,n,u,_=handframe(s);d2=np.array(d2,float);d2/=np.linalg.norm(d2);n2=np.array(n2,float);n2-=d2*(n2@d2);n2/=np.linalg.norm(n2)
    A=np.stack([d,n,np.cross(d,n)],1);Bm=np.stack([d2,n2,np.cross(d2,n2)],1);return Bm@A.T
if __name__=='__main__':
    O={k:np.eye(3) for k in order}
    yaw=axang(np.array([0,1.,0]),-.42)   # bladed stance
    for k in order:
        if not any(x in k for x in('Hips','Leg','Foot','Toe')):O[k]=yaw
    O['Hips']=np.eye(3)
    O['Neck']=axang(np.array([0,0,1.]),-.06)@axang(np.array([1.,0,0]),.18);O['Head']=axang(np.array([0,0,1.]),-.14)@axang(np.array([1.,0,0]),.10)
    _,P=fk(bones,order,O)
    grip=P['RightArm']+np.array([.085,-.055,.30]);fore=grip+np.array([0,.065,.31])
    def setarm(s,o,tgt,pole):
        O[s+'Hand']=o;O_,P_=fk(bones,order,O);a,b_=ik(bones,O_,P_,s+'Arm',s+'ForeArm',s+'Hand',tgt,np.array(pole,float));O[s+'Arm']=a;O[s+'ForeArm']=b_;O[s+'Shoulder']=yaw
        for k in order:
            if k.startswith(s+'Hand') and k!=s+'Hand':O.pop(k,None)
    ho=orient('Right',(0,.35,1),(1,.0,-.0));setarm('Right',ho,grip+np.array([-.028,-.03,-.07]),(-.8,-1,-.1))
    finger(O,'Right',[(.35,.5,.3),(1.0,1.2,.7),(1.05,1.25,.7),(1.1,1.2,.7)],(.2,.5,.4))
    hl=orient('Left',(-.75,.15,.62),(-.1,1,.1));setarm('Left',hl,fore+np.array([.055,-.065,-.055]),(.6,-1,.1))
    finger(O,'Left',[(.7,.8,.5)]*4,(.3,.3,.3))
    O_,P_=fk(bones,order,O);loc={}
    for k in order:
        p=bones[k]['parent']
        if any(x in k for x in('Leg','Foot','Toe','Hips')):continue
        loc[k]=[round(float(x),4) for x in quat((O_[p] if p else np.eye(3)).T@O_[k])]
    g=O_['Spine2'].T@(grip-P_['Spine2']);out['aim']=loc;out['gun']={'pos':[round(float(x),4) for x in g],'quat':[round(float(x),5) for x in quat(O_['Spine2'].T)]}
    out['hand']=[round(float(x),3) for x in grip]
    json.dump(out,open('/tmp/anim.json','w'),separators=(',',':'))
    import pickle;pickle.dump((O_,P_,grip,fore),open('/tmp/aim.pkl','wb'));print(out['gun'])
