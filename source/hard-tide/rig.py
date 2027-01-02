import json,struct,numpy as np
MH='/home/claude/src/mh/'
def load_obj():
    V=[];T=[];F=[];FT=[];G=[];g=''
    for l in open(MH+'base.obj'):
        p=l.split()
        if not p: continue
        if p[0]=='v':V.append([float(x) for x in p[1:4]])
        elif p[0]=='vt':T.append([float(x) for x in p[1:3]])
        elif p[0]=='g':g=p[1]
        elif p[0]=='f':
            a=[x.split('/') for x in p[1:]];F.append([int(x[0])-1 for x in a]);FT.append([int(x[1])-1 for x in a]);G.append(g)
    return np.array(V),np.array(T),F,FT,G
def target(V,name,w):
    for l in open(MH+name+'.target'):
        if l[0]=='#' or not l.strip():continue
        p=l.split();V[int(p[0])]+=w*np.array([float(x) for x in p[1:4]])
def make():
    V,T,F,FT,G=load_obj();V=V.copy()
    target(V,'caucasian-male-young',1);target(V,'universal-male-young-maxmuscle-averageweight',.55);target(V,'male-young-maxmuscle-averageweight-idealproportions',.6)
    gv={}
    for f,g in zip(F,G): gv.setdefault(g,set()).update(f)
    body=np.array(sorted(gv['body']));lo=V[body,1].min();h=V[body,1].max()-lo
    s=1.82/h;V[:,1]-=lo;V*=s
    r=json.load(open(MH+'rig.mixamo.json'))['bones'];bones={}
    def pt(d):
        st=d['strategy']
        if st=='CUBE':return V[sorted(gv[d['cube_name']])].mean(0)
        if st=='MEAN':return V[d['vertex_indices']].mean(0)
        if st=='VERTEX':return V[d['vertex_index']]
        raise Exception(st)
    for k,b in r.items(): bones[k[10:]]={'head':pt(b['head']),'tail':pt(b['tail']),'parent':b['parent'][10:] or None}
    order=[];
    def add(n):
        order.append(n)
        for k in bones:
            if bones[k]['parent']==n:add(k)
    for k in bones:
        if not bones[k]['parent']:add(k)
    W=np.zeros((len(V),len(order)))
    for k,l in json.load(open(MH+'weights.mixamo.json'))['weights'].items():
        i=order.index(k[10:])
        for v,w in l:W[v,i]+=w
    W/=np.maximum(W.sum(1,keepdims=True),1e-9)
    return V,T,F,FT,G,body,bones,order,W
def rotbetween(a,b):
    a=a/np.linalg.norm(a);b=b/np.linalg.norm(b);v=np.cross(a,b);c=a@b
    if c<-.9999:return -np.eye(3)
    K=np.array([[0,-v[2],v[1]],[v[2],0,-v[0]],[-v[1],v[0],0]]);return np.eye(3)+K+K@K/(1+c)
def axang(ax,t):
    ax=ax/np.linalg.norm(ax);K=np.array([[0,-ax[2],ax[1]],[ax[2],0,-ax[0]],[-ax[1],ax[0],0]]);return np.eye(3)+np.sin(t)*K+(1-np.cos(t))*K@K
def quat(M):
    t=np.trace(M)
    if t>0:s=np.sqrt(t+1)*2;q=[(M[2,1]-M[1,2])/s,(M[0,2]-M[2,0])/s,(M[1,0]-M[0,1])/s,s/4]
    else:
        i=int(np.argmax(np.diag(M)));j,k=(i+1)%3,(i+2)%3;s=np.sqrt(max(1+M[i,i]-M[j,j]-M[k,k],1e-12))*2;q=[0]*4
        q[i]=s/4;q[3]=(M[k,j]-M[j,k])/s;q[j]=(M[j,i]+M[i,j])/s;q[k]=(M[k,i]+M[i,k])/s
    return np.array(q)
def fk(bones,order,R,root=None):
    """R: world rotation (relative to rest) per bone; missing inherits parent's. returns R,P"""
    O={};P={}
    for n in order:
        p=bones[n]['parent'];O[n]=R.get(n,O[p] if p else np.eye(3))
        P[n]=(bones[n]['head'] if root is None else root) if not p else P[p]+O[p]@(bones[n]['head']-bones[p]['head'])
    return O,P
def skin(V,W,bones,order,O,P):
    out=np.zeros_like(V)
    for i,n in enumerate(order):
        w=W[:,i:i+1];m=w[:,0]>0
        if m.any():out[m]+=w[m]*((V[m]-bones[n]['head'])@O[n].T+P[n])
    return out
def ik(bones,O,P,a,b,c,tgt,pole):
    """two bone ik; sets O[a],O[b]"""
    A=P[a];l1=np.linalg.norm(bones[b]['head']-bones[a]['head']);l2=np.linalg.norm(bones[c]['head']-bones[b]['head'])
    d=tgt-A;L=min(np.linalg.norm(d),(l1+l2)*.998);d=d/np.linalg.norm(d)
    x=(l1*l1-l2*l2+L*L)/(2*L);y=np.sqrt(max(l1*l1-x*x,0));pp=pole-d*(pole@d);pp/=np.linalg.norm(pp)
    E=A+d*x+pp*y;H=A+d*L
    return rotbetween(bones[b]['head']-bones[a]['head'],E-A),rotbetween(bones[c]['head']-bones[b]['head'],H-E)
