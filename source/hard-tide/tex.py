import cv2,numpy as np,os
from scipy.ndimage import gaussian_filter as G
A='/home/claude/src/af/package/asset/';O='/home/claude/game/assets/'
rd=lambda p:cv2.imread(A+p)[...,::-1].astype(np.float32)/255
lin=lambda c:np.where(c<.04045,c/12.92,((c+.055)/1.055)**2.4);srgb=lambda c:np.where(c<.0031308,c*12.92,1.055*np.clip(c,1e-6,None)**(1/2.4)-.055)
S=2048
def sz(a,s=S):return cv2.resize(a,(s,s),interpolation=cv2.INTER_AREA)
def wr(n,a,q=86):cv2.imwrite(O+n+'.jpg',(np.clip(a,0,1)*255+.5).astype(np.uint8)[...,::-1],[cv2.IMWRITE_JPEG_QUALITY,q]);print(n,a.shape,os.path.getsize(O+n+'.jpg')//1024,'KB',a.mean((0,1)).round(3))
def fl(c,s=90):# flatten lowfreq
    l=c.mean(2);b=G(l,s,mode='wrap');return c*(b.mean()/b)[...,None]
def nsign(d,n):
    gx=np.roll(d,-1,1)-np.roll(d,1,1);gy=np.roll(d,-1,0)-np.roll(d,1,0);return np.corrcoef(gx.ravel()[::97],n[...,0].ravel()[::97])[0,1],np.corrcoef(gy.ravel()[::97],n[...,1].ravel()[::97])[0,1]
for k in('rock_05','mossy_rock','bark_brown_02'):print(k,nsign(rd(f'{k}_2k_jpg/{k}_disp_2k.jpg')[...,0],rd(f'{k}_2k_jpg/{k}_nor_2k.jpg')))
def pn(n,r):o=n.copy();o[...,0]-=o[...,0].mean()-.5;o[...,1]-=o[...,1].mean()-.5;o[...,2]=r;return o
def tn(n,k):return np.clip((n-.5)*k+.5,0,1)
def blur_noise(s,seed,size=S):
    r=np.random.default_rng(seed).standard_normal((size,size)).astype(np.float32);r=G(r,s,mode='wrap');return r/r.std()
rk=rd('rock_05_2k_jpg/rock_05_diff_2k.jpg');rn=rd('rock_05_2k_jpg/rock_05_nor_2k.jpg');rr=rd('rock_05_2k_jpg/rock_05_rough_2k.jpg')[...,0];rao=rd('rock_05_2k_jpg/rock_05_ao_2k.jpg')[...,0]
sn=rd('sandstone_cracks_2k_jpg/sandstone_cracks_nor_2k.jpg');sd=rd('sandstone_cracks_2k_jpg/sandstone_cracks_diff_2k.jpg');sr=rd('sandstone_cracks_2k_jpg/sandstone_cracks_rough_2k.jpg')[...,0]
ag=rd('aerial_grass_rock_2k_jpg/aerial_grass_rock_diff_2k.jpg');an=rd('aerial_grass_rock_2k_jpg/aerial_grass_rock_nor_2k.jpg')
# yard concrete: aggregate + cracks
g=fl(lin(rk).mean(2,keepdims=True).repeat(3,2),60)[...,0];g=g/g.mean();s1=lin(sd).mean(2);s1=s1/G(s1,40,mode='wrap')
cr=np.clip((1-s1)*2.2,0,1);h=np.random.default_rng(3).random((S,S)).astype(np.float32);agg=G((h>.985).astype(np.float32),1.3,mode='wrap')*6
v=.235*(.55+.45*g)*(1-.55*cr)*(1+.10*blur_noise(50,5))*(1+.06*blur_noise(6,6))+.03*np.clip(agg,0,1)
al=v[...,None]*np.array([1.0,.985,.95]);al=al*(1+.03*blur_noise(90,9)[...,None]*np.array([1,.3,-1]))
nn=tn(rn,.45)+tn(sn,.8)-.5;wr('yard_a',srgb(al));wr('yard_n',pn(nn,np.clip(.80+.12*(rr-rr.mean())-.05*blur_noise(30,8),.3,1)))
# wall concrete: smoother, pores & stains
s2=s1*(.8+.2*g);por=G((np.random.default_rng(4).random((S,S))>.9993).astype(np.float32),2.2,mode='wrap')*26;por=np.clip(por,0,1)
v=.33*s2*(1+.07*blur_noise(70,11))*(1+.04*blur_noise(9,12))*(1-.45*por);al=v[...,None]*np.array([1.,.975,.93])
gx=(np.roll(por,-1,1)-np.roll(por,1,1));gy=(np.roll(por,-1,0)-np.roll(por,1,0));nn=tn(sn,.55)+tn(rn,.22)-.5;nn[...,0]+=gx*.35;nn[...,1]-=gy*.35
wr('wall_a',srgb(al));wr('wall_n',pn(nn,np.clip(.86+.1*(sr-sr.mean()),.3,1)))
# rust
L=fl(lin(rk),70);l=L.mean(2,keepdims=True);r=l+(L-l)*1.7;r=r/r.mean((0,1))*np.array([.16,.062,.026]);dk=np.clip(.75+.35*blur_noise(14,15),.3,1.3)[...,None]
wr('rust_a',srgb(np.clip(r*dk,0,1)));wr('rust_n',pn(tn(rn,.7),np.clip(.82+.15*(rr-rr.mean()),.3,1)))
# planks
p=lin(rd('WoodFloor041_2K-JPG/WoodFloor041_2K_Color.jpg')) if os.path.exists(A+'WoodFloor041_2K-JPG/WoodFloor041_2K_Color.jpg') else None
import glob
wf=[f for f in glob.glob(A+'WoodFloor*/*')];print(wf)
wd=[f for f in wf if 'Color' in f][0].replace(A,'');wnm=[f for f in wf if 'Normal' in f][0].replace(A,'');wro=[f for f in wf if 'Rough' in f][0].replace(A,'')
p=lin(rd(wd));pl=p.mean(2,keepdims=True);p=pl+(p-pl)*.8;wr('wood_a',srgb(np.clip(p*1.25,0,1)),84);wr('wood_n',pn(rd(wnm),rd(wro)[...,0]*.6+.38),84)
# fabric wrinkles + weave (1k), noise rgba
s=1024;x,y=np.meshgrid(np.arange(s),np.arange(s));f=2*np.pi*128/s
wv=np.maximum(np.sin(x*f)*(.5+.5*np.sign(np.sin(y*f))),np.sin(y*f)*(.5-.5*np.sign(np.sin(y*f))))
w1=1-np.abs(blur_noise(38,21,s)+.5*blur_noise(20,22,s));w2=1-np.abs(blur_noise(16,23,s));hh=w1*5+w2*1.6+wv*.16+blur_noise(1,24,s)*.05
gx=np.roll(hh,-1,1)-np.roll(hh,1,1);gy=np.roll(hh,-1,0)-np.roll(hh,1,0);n=np.dstack([.5-gx*.9,.5+gy*.9,np.clip(.6+.25*(G(w1,2)-G(w1,2).mean()),0,1)]);wr('cloth_n',n,90)
def oct_(s0,seed,size=s):return sum(blur_noise(s0/2**i,seed+i,size)/2**i for i in range(5))/1.9
c=[np.clip(.5+.22*oct_(a,b_),0,1) for a,b_ in((60,31),(26,41),(110,51))];cv2.imwrite(O+'noise.jpg',(np.dstack(c)*255).astype(np.uint8),[cv2.IMWRITE_JPEG_QUALITY,92])
