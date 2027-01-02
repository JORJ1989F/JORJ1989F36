import {ray,real,PROBE as P,SUNS,lamps,inside} from '/home/claude/game/js/map.js';import fs from 'fs';
const K=128,D=[];for(let i=0;i<K;i++){const y=1-2*(i+.5)/K,r=Math.sqrt(1-y*y),a=i*2.399963;D.push([Math.cos(a)*r,y,Math.sin(a)*r])}
const N=P.nx*P.ny*P.nz,idx=(i,j,k)=>(k*P.ny+j)*P.nx+i,alb={wall:.36,yard:.2,paint:1,wood:.25,cloth:.25,glass:.1};
const pos=(i,j,k)=>[P.x0+i*P.s+.013,P.y0+j*P.s+(j?0:.15),P.z0+k*P.s+.017];
const valid=new Uint8Array(N);for(let k=0;k<P.nz;k++)for(let j=0;j<P.ny;j++)for(let i=0;i<P.nx;i++)valid[idx(i,j,k)]=inside(...pos(i,j,k))?0:1;
console.log('solids',real.length,'valid',valid.reduce((a,b)=>a+b)/N);
function dilate(A,c){for(let it=0;it<4;it++){const ok=dil,B=A.slice(),n2=ok.slice();for(let k=0;k<P.nz;k++)for(let j=0;j<P.ny;j++)for(let i=0;i<P.nx;i++){const q=idx(i,j,k);if(ok[q])continue;let s=new Float32Array(c),n=0;for(const[a,b,d]of[[1,0,0],[-1,0,0],[0,1,0],[0,-1,0],[0,0,1],[0,0,-1]]){const x=i+a,y=j+b,z=k+d;if(x<0||y<0||z<0||x>=P.nx||y>=P.ny||z>=P.nz)continue;const r=idx(x,y,z);if(ok[r]){n++;for(let e=0;e<c;e++)s[e]+=A[r*c+e]}}if(n){for(let e=0;e<c;e++)B[q*c+e]=s[e]/n;n2[q]=1}}A.set(B);dil=n2}}
let dil;
const sky=new Float32Array(N*4),hit=new Int32Array(N*K*0+1);
const out={};let bin=[];
// sky visibility + L1
for(let k=0;k<P.nz;k++)for(let j=0;j<P.ny;j++)for(let i=0;i<P.nx;i++){const q=idx(i,j,k);if(!valid[q])continue;const[x,y,z]=pos(i,j,k);let v=0,a=0,b=0,c=0;for(const d of D){if(d[1]<0)continue;if(!ray(x,y,z,...d,80).b){v++;a+=d[0];b+=d[1];c+=d[2]}}const H=K/2;sky[q*4]=v/H;sky[q*4+1]=a/H;sky[q*4+2]=b/H;sky[q*4+3]=c/H}
dil=valid.slice();dilate(sky,4);console.log('sky done');
const S8=new Uint8Array(N*4);for(let q=0;q<N;q++){S8[q*4+3]=sky[q*4]*255;for(let e=0;e<3;e++)S8[q*4+e]=Math.max(0,Math.min(255,(sky[q*4+1+e]*.5+.5)*255))}
function lookup(A,x,y,z,o){const i=Math.max(0,Math.min(P.nx-1,Math.round((x-P.x0)))),j=Math.max(0,Math.min(P.ny-1,Math.round(y-P.y0))),k=Math.max(0,Math.min(P.nz-1,Math.round(z-P.z0))),q=idx(i,j,k);o[0]=A[q*3];o[1]=A[q*3+1];o[2]=A[q*3+2];return q}
const SKYC={dusk:[.62,.66,.78],day:[.75,.95,1.3],storm:[.5,.55,.62]};
for(const name of Object.keys(SUNS)){const S=SUNS[name],L=Math.hypot(...S.dir),sd=S.dir.map(v=>v/L),sc=S.col.map(v=>v*S.power),sk=SKYC[name];let cur=new Float32Array(N*3);const o=[0,0,0];
 for(let b=0;b<3;b++){const nx=new Float32Array(N*3);for(let k=0;k<P.nz;k++)for(let j=0;j<P.ny;j++)for(let i=0;i<P.nx;i++){const q=idx(i,j,k);if(!valid[q])continue;const[x,y,z]=pos(i,j,k);let R=0,G=0,B=0;
  for(const d of D){const h=ray(x,y,z,...d,60);if(!h.b)continue;const t=h.t,bx=h.b,ax=h.ax,s=h.s,px=x+d[0]*t,py=y+d[1]*t,pz=z+d[2]*t,n=[0,0,0];n[ax]=s;const al=alb[bx.mat]??.3,tx=bx.tint;
   const qx=px+n[0]*.02,qy=py+n[1]*.02,qz=pz+n[2]*.02;let e=0;const nd=n[0]*sd[0]+n[1]*sd[1]+n[2]*sd[2];if(nd>0&&S.power>0&&!ray(qx,qy,qz,...sd,90).b)e=nd;
   const p=lookup(cur,px+n[0]*.6,py+n[1]*.6,pz+n[2]*.6,o),sv=Math.max(0,sky[p*4]*.5+(sky[p*4+1]*n[0]+sky[p*4+2]*n[1]+sky[p*4+3]*n[2])*.5);
   R+=al*tx[0]*(e*sc[0]/3.14+sv*sk[0]+o[0]);G+=al*tx[1]*(e*sc[1]/3.14+sv*sk[1]+o[1]);B+=al*tx[2]*(e*sc[2]/3.14+sv*sk[2]+o[2])}
  R/=K;G/=K;B/=K;R*=1.35;G*=1.35;B*=1.35;
  for(const l of lamps){const a=l.x-x,c=l.y-y,e=l.z-z,d=Math.hypot(a,c,e);if(d>13||d<.02)continue;if(ray(x,y,z,a/d,c/d,e/d,d-.15).b)continue;const w=l.p*.16/(d*d+1.2)*(1-d/13);R+=l.col[0]*w;G+=l.col[1]*w;B+=l.col[2]*w}
  nx[q*3]=R;nx[q*3+1]=G;nx[q*3+2]=B}dil=valid.slice();dilate(nx,3);cur=nx}
 const U=new Uint8Array(N*4);for(let q=0;q<N;q++){for(let e=0;e<3;e++)U[q*4+e]=Math.min(255,Math.sqrt(cur[q*3+e]/2)*255);U[q*4+3]=255}out[name]=Buffer.from(U).toString('base64');let m=0;for(const v of cur)m=Math.max(m,v);console.log(name,'max',m.toFixed(2),'mean',(cur.reduce((a,b)=>a+b)/N/3).toFixed(3))}
fs.writeFileSync('/home/claude/game/assets/light.json',JSON.stringify({sky:Buffer.from(S8).toString('base64'),...out}));
