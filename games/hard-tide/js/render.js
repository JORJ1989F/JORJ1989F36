// Hard Tide - renderer. Produced by Jack Orville Rose Jr
import * as THREE from './three.module.js';
import { PROBE, SUNS } from './map.js';
export const U = {   // shared uniforms
  uSky: { value: null }, uGI: { value: null }, uPo: { value: new THREE.Vector3(PROBE.x0, PROBE.y0, PROBE.z0) }, uPd: { value: new THREE.Vector3(PROBE.nx, PROBE.ny, PROBE.nz) },
  uNoise: { value: null }, uCloth: { value: null }, uTime: { value: 0 }, uWet: { value: .35 }, uRain: { value: 0 }, uRefl: { value: null }, uReflM: { value: new THREE.Matrix4() }, uReflOn: { value: 1 },
  uVmFov: { value: 1 }, uMuzzle: { value: new THREE.Vector4(0, 0, 0, 0) },
};
const COMMON = `
uniform mediump sampler3D uSky,uGI;uniform vec3 uPo,uPd;uniform sampler2D uNoise,uCloth;uniform float uTime,uWet,uRain;uniform vec4 uMuzzle;
varying vec3 vWPos;varying vec3 vWN;
vec3 gW;float gSkyA;
void probes(vec3 p,vec3 n,out float sv,out vec3 bounce,out vec4 raw){vec3 g=(p+n*.5-uPo+.5)/uPd;raw=texture(uSky,g);raw.rgb=raw.rgb*2.-1.;vec3 b=texture(uGI,g).rgb;bounce=b*b*2.;sv=clamp(raw.a*.5+dot(raw.rgb,n),0.,1.);gSkyA=raw.a;}
mat3 tframe(vec3 N,vec3 P,vec2 uv){vec3 q0=dFdx(P),q1=dFdy(P);vec2 s0=dFdx(uv),s1=dFdy(uv);vec3 a=cross(q1,N),b=cross(N,q0);vec3 T=a*s0.x+b*s1.x,B=a*s0.y+b*s1.y;float d=max(dot(T,T),dot(B,B));float s=d==0.?0.:inversesqrt(d);return mat3(T*s,B*s,N);}
`;
const IBL = `
#if defined( RE_IndirectDiffuse )
{ vec3 nW=normalize(inverseTransformDirection(geometryNormal,viewMatrix));float sv;vec3 bn;vec4 raw;probes(vWPos,normalize(vWN),sv,bn,raw);sv=clamp(raw.a*.5+dot(raw.rgb,nW),0.,1.);
  vec3 e=getIBLIrradiance(normalize(geometryNormal+(viewMatrix*vec4(0.,.55,0.,0.)).xyz));
  iblIrradiance+=(e*sv+bn*4.6)*vAO;
  float ndv=saturate(dot(geometryNormal,geometryViewDir));vec3 r=reflect(-geometryViewDir,geometryNormal);r=normalize(mix(r,geometryNormal,material.roughness*material.roughness));vec3 rW=inverseTransformDirection(r,viewMatrix);
  float rv=clamp(raw.a*.35+dot(raw.rgb,rW)*1.25,0.,1.);vec3 env=getIBLRadiance(geometryViewDir,geometryNormal,material.roughness);
  float so=saturate(pow(ndv+vAO,exp2(-16.*material.roughness-1.))-1.+vAO);
  radiance+=mix(bn*1.3,env,rv)*so;
  #ifdef YARD
    if(gWater>.01){vec3 rc=reflected(nW);radiance=mix(radiance,rc,gWater);}
  #endif
}
#endif`;
function patch(m, { vert = '', frag = '', normal = '', defs = '', vm = false, extra = {} }) {
  m.onBeforeCompile = s => {
    Object.assign(s.uniforms, U, extra);
    s.vertexShader = s.vertexShader.replace('#include <common>', `#include <common>\n${defs}\nvarying vec3 vWPos;varying vec3 vWN;uniform float uVmFov;varying float vVz;\n${vert}`)
      .replace('#include <project_vertex>', `#include <project_vertex>\n{vec4 wp=vec4(transformed,1.);mat3 im=mat3(1.);\n#ifdef USE_INSTANCING\nwp=instanceMatrix*wp;im=mat3(instanceMatrix);\n#endif\nvWPos=(modelMatrix*wp).xyz;vWN=normalize(mat3(modelMatrix)*(im*objectNormal));vVz=-mvPosition.z;${vm ? 'gl_Position.xy*=uVmFov;gl_Position.z=gl_Position.w*(-1.+clamp(vVz,0.,3.)*.01);' : ''}}\n`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>\n${vert ? 'kitv();' : ''}`);
    s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>\n${defs}\n${COMMON}\nvarying float vVz;float vAO=1.;float gWater=0.;float gRough=1.;float gMetal=0.;vec3 gEmit=vec3(0.);vec3 gTN=vec3(0.,0.,1.);\n${frag}`)
      .replace('#include <map_fragment>', `${vm ? 'if(vVz<.125)discard;' : ''}\nsurf(diffuseColor);`)
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor=gRough;').replace('#include <metalnessmap_fragment>', 'float metalnessFactor=gMetal;')
      .replace('#include <normal_fragment_maps>', normal).replace('#include <emissivemap_fragment>', 'totalEmissiveRadiance+=gEmit;')
      .replace('#include <lights_fragment_maps>', IBL).replace('#include <fog_fragment>', '').replace('#include <tonemapping_fragment>', '').replace('#include <colorspace_fragment>', '');
  };
  m.customProgramCacheKey = () => defs + vm + vert.length; return m;
}
// ---- world surfaces: projected from world position so texel density is constant everywhere
export function worldMaterial(kind, A, N, scale) {
  const m = new THREE.MeshStandardMaterial({ color: 0xffffff, vertexColors: true });
  const refl = kind === 'YARD' ? `uniform sampler2D uRefl;uniform mat4 uReflM;uniform float uReflOn;
vec3 reflected(vec3 n){vec4 c=uReflM*vec4(vWPos,1.);vec2 u=c.xy/c.w*.5+.5+n.xz*.06;return uReflOn>.5?textureLod(uRefl,u,.6).rgb:vec3(.25);}` : '';
  return patch(m, {
    defs: `#define ${kind}\n`, extra: { uA: { value: A }, uN: { value: N } },
    vert: 'attribute float wear;varying float vWear;void kitv(){vWear=wear;}',
    frag: `uniform sampler2D uA,uN;varying float vWear;vec3 gTB,gT,gB;
float ring(vec2 p,float t){vec2 c=floor(p),f=fract(p)-.5;vec4 h=texture(uNoise,c*.0371+.01);vec2 o=(h.rg-.5)*.9;float tt=fract(t*1.4+h.b*7.+h.r*3.);float d=length(f-o)-tt*.45;return sin(d*60.)*smoothstep(.06,0.,abs(d))*(1.-tt);}
${refl}
void surf(inout vec4 dc){vec3 g=normalize(vWN),a=abs(g);vec2 uv;if(a.y>a.x&&a.y>a.z){uv=vec2(vWPos.x,-vWPos.z);gT=vec3(1,0,0);gB=vec3(0,0,-1);}else if(a.x>a.z){uv=vec2(vWPos.z,vWPos.y);gT=vec3(0,0,1);gB=vec3(0,1,0);}else{uv=vec2(vWPos.x,vWPos.y);gT=vec3(1,0,0);gB=vec3(0,1,0);}
 vec2 w=uv*${scale.toFixed(3)};vec4 m0=texture(uNoise,uv*.021+vWPos.y*.003),m1=texture(uNoise,uv*.13+.37);float mm=smoothstep(.35,.65,m0.r*.7+m1.g*.3);
 vec3 t1=texture(uA,w).rgb,t2=texture(uA,w.yx*.43+.21).rgb;vec3 n1=texture(uN,w).rgb,n2=texture(uN,vec2(-w.y,w.x)*.43+.21).rgb;
 vec3 tint=dc.rgb;float sv;vec3 bn;vec4 raw;probes(vWPos,g,sv,bn,raw);float open=smoothstep(.35,.75,raw.a+raw.g*.5);
 #if defined(PAINT)
  float str=texture(uNoise,vec2((uv.x)*.55,uv.y*.035+.1)).g;float l=dot(t1,vec3(.5));float hi=texture(uNoise,uv*.9).b;
  float k=m0.g*.50+m1.r*.34+hi*.22+l*.55+vWear*.42+smoothstep(.5,.0,vWPos.y)*.10*step(a.y,.5);float rust=smoothstep(.93,1.0,k);float halo=smoothstep(.80,.97,k);
  vec3 p=tint*(.86+.28*m1.b)*(1.-.34*smoothstep(.52,.72,str)*step(a.y,.5));p=mix(p,p*vec3(.72,.55,.42),halo*.6);float fade=smoothstep(.38,.64,m0.b*.6+m1.g*.4);p=mix(p,vec3(dot(p,vec3(.33)))*1.15+.022,.36+.26*fade);p*=.80+.3*m0.r;p=mix(p,vec3(.13,.11,.085),.35*smoothstep(.9,.0,vWPos.y)*m1.g*step(a.y,.5));
  float scr=smoothstep(.985,1.,texture(uNoise,vec2(uv.x*.3+uv.y*2.7,uv.y*.21-uv.x*1.3)).b+vWear*.02);p=mix(p,vec3(.25),scr*.25);
  dc.rgb=mix(p,t1*(.75+.5*m1.g),rust);gRough=mix(.40+.22*m1.r+.1*halo,.9,rust);gMetal=0.;gTN=mix(vec3(0.,0.,1.),vec3(n1.xy*2.-1.,1.)*vec3(1.3,1.3,1.),.10+.9*rust);
  float wt=uRain*open;gRough=mix(gRough,.16+.3*rust,wt*.75);dc.rgb*=1.-.25*wt;
 #elif defined(WOOD)
  vec3 wd=mix(t1,vec3(dot(t1,vec3(.4,.4,.2))),.42);dc.rgb=tint*wd*(.9+.5*m1.r);gRough=n1.b;gTN=vec3(n1.xy*2.-1.,1.);dc.rgb*=1.-.35*uRain*open;gRough=mix(gRough,.35,uRain*open*.6);
 #elif defined(CLOTH)
  vec3 c=texture(uN,uv*1.4).rgb,c2=texture(uN,uv*6.).rgb;dc.rgb=tint*vec3(.185,.165,.125)*(.7+.55*m1.r);gRough=.95;gTN=vec3((c.xy-.5)*.55+(c2.xy-.5)*.5,1.);
 #else
  vec3 t=mix(t1,t2,mm*.65);vec2 nn=mix(n1.xy,vec2(n2.y,1.-n2.x),mm*.65)*2.-1.;gRough=mix(n1.b,n2.b,mm*.6);gTN=vec3(nn*1.05,1.);
  dc.rgb=tint*t*(.80+.42*m0.g);
  #if defined(WALL)
   float str=texture(uNoise,vec2(uv.x*.42,uv.y*.03)).r;float side=step(a.y,.5);dc.rgb*=1.-.42*smoothstep(.50,.70,str)*side;
   dc.rgb=mix(dc.rgb,dc.rgb*vec3(.52,.47,.38),smoothstep(.75+m1.r*.7,.0,vWPos.y)*.75*side);
   float seam=abs(fract(uv.x/2.4)-.5)*2.4;float sh=abs(fract(uv.y/2.4+.5)-.5)*2.4;float ln=min(1.2-seam,1.2-sh);dc.rgb*=mix(1.,.62+.38*smoothstep(.0,.018,ln),side);
   dc.rgb=mix(dc.rgb,t2*vec3(.95,.9,.82)*.9,smoothstep(.55,.9,vWear)*.5);
   float wt=uRain*open;dc.rgb*=1.-.4*wt;gRough=mix(gRough,.35,wt*.7);
  #endif
  #if defined(YARD)
   vec2 js=abs(fract(uv/vec2(6.,5.)+.5)-.5)*vec2(6.,5.);float jn=min(js.x,js.y);float joint=1.-smoothstep(.006,.022,jn);dc.rgb*=1.-.65*joint;
   float tr=texture(uNoise,vec2(uv.x*.012,uv.y*.28)).r;dc.rgb*=1.-.22*smoothstep(.52,.68,tr);
   float in_=1.-open;dc.rgb=mix(dc.rgb,dc.rgb*vec3(1.05,1.05,1.0)*1.15,in_);gRough=mix(gRough,.42+.3*m1.r,in_*.8);
   float lo=m0.b*.62+m1.r*.26+t1.r*.18+uWet*.42;float pud=smoothstep(.735,.765,lo)*open;float damp=max(smoothstep(.55,.76,lo),uRain*.85)*open;
   dc.rgb*=1.-.52*damp;gRough=mix(gRough,.34,damp*.8);gWater=pud*.97;gRough=mix(gRough,.045,pud);dc.rgb*=1.-.45*pud;gTN=mix(gTN,vec3(0.,0.,1.),pud);
   if(uRain>.1&&open>.1){float d=distance(vWPos,cameraPosition);if(d<16.){vec2 e=vec2(.012,0.);vec2 q=uv*3.;float r0=ring(q,uTime)+ring(q*1.7+3.3,uTime+.4);float rx=ring(q+e.xy*3.,uTime)+ring((q+e.xy*3.)*1.7+3.3,uTime+.4),ry=ring(q+e.yx*3.,uTime)+ring((q+e.yx*3.)*1.7+3.3,uTime+.4);gTN.xy+=vec2(r0-rx,r0-ry)*.22*damp*(1.-d/16.);}}
   else gTN.xy+=(texture(uNoise,uv*.25+uTime*.008).rg-.5)*.016*pud;
  #endif
 #endif
}`,
    normal: '{vec3 g=normalize(vWN);vec3 nw=normalize(g*gTN.z+gT*gTN.x+gB*gTN.y);normal=normalize((viewMatrix*vec4(nw,0.)).xyz);}',
  });
}
// ---- kit surfaces: soldiers, weapons, arms, small props. colour and finish come from vertex data
export const CAMOS = { a: [[.105, .125, .135], [.18, .20, .205], [.045, .054, .062], [.27, .285, .28]], b: [[.155, .120, .078], [.26, .215, .145], [.070, .056, .038], [.115, .118, .07]] };
export function kitMaterial(o = {}) {
  const m = new THREE.MeshStandardMaterial({ color: 0xffffff });
  const ex = { uCamo: { value: (o.camo || CAMOS.a).map(c => new THREE.Vector3(...c)) }, uTeam: { value: new THREE.Vector3(...(o.team || [.1, .1, .1])) }, uFlash: { value: 0 }, uFade: { value: 0 } };
  patch(m, {
    vm: !!o.vm, defs: `#define KIT\n${o.vm ? '#define VMODEL\n' : ''}`, extra: ex,
    vert: 'attribute vec4 kcol;attribute vec4 aux;varying vec4 vK;varying vec4 vX;varying vec3 vBP;varying vec3 vBN;void kitv(){vK=kcol;vX=aux;vBP=position;vBN=normal;}',
    frag: `varying vec4 vK;varying vec4 vX;varying vec3 vBP;varying vec3 vBN;uniform vec3 uCamo[4];uniform vec3 uTeam;uniform float uFlash,uFade;vec2 gUV;float gBump;
vec3 tri(sampler2D t,vec3 p,vec3 b){return texture(t,p.zy).rgb*b.x+texture(t,p.xz).rgb*b.y+texture(t,p.xy).rgb*b.z;}
void surf(inout vec4 dc){vec3 a=abs(normalize(vBN));vec3 b=pow(a,vec3(4.));b/=b.x+b.y+b.z;int ty=int(vX.z*16.+.5);vec3 c=vK.rgb*vK.rgb;vAO=vK.a*vK.a*.9+.1;gRough=vX.x;gMetal=vX.y;
 gUV=a.y>a.x&&a.y>a.z?vBP.xz:a.x>a.z?vBP.zy:vBP.xy;gBump=0.;vec3 n0=tri(uNoise,vBP*3.1,b),n1=tri(uNoise,vBP*17.,b);
 if(ty==1||ty==9){float s=ty==1?1.:1.25;vec3 q=vBP*s;vec3 r=tri(uNoise,q*1.15+.13,b),r2=tri(uNoise,q*3.7,b);float h=r.r*.72+r2.g*.28,h2=r.b*.66+r2.r*.34;c=uCamo[0];if(h>.525)c=uCamo[1];if(h2>.565)c=uCamo[2];if(h2<.415)c=uCamo[3];c*=.82+.36*n1.g;c*=.9+.25*(n0.r-.3);gBump=ty==1?1.:.12;if(ty==9)gRough=.62+.2*n1.r;}
 else if(ty==2){c*=.8+.5*n1.r;gBump=.65;}
 else if(ty==3){c*=.85+.35*n0.r;gRough+=(n1.r-.5)*.22;gBump=.10;}
 else if(ty==4){float w=smoothstep(.56,.74,n0.g*.6+n1.r*.5);c*=.85+.35*n0.r;c=mix(c,c*1.25+.006,w);gRough+=(n1.g-.5)*.20+(n0.b-.5)*.12;gBump=.03;}
 else if(ty==5){c*=.8+.5*n1.g;gRough+=(n1.r-.5)*.2;gBump=.25;float mud=smoothstep(.22,.0,vBP.y)*step(.0,vBP.y)*step(length(vBP.xz),.5)*0.;c=mix(c,vec3(.13,.11,.085),mud);}
 else if(ty==10)c=uTeam*(.85+.3*n1.r);
 else if(ty==8){gEmit=c*6.;}
 
 #ifdef VMODEL
 if(ty==3||ty==4||ty==2)c=c*1.45+.004;
 #endif
 dc.rgb=c;if(ty!=8&&ty!=7)dc.rgb*=.55+.45*vK.a;gEmit+=uTeam*uFlash;
 if(uFade>0.){float d=n1.r*.6+n0.g*.4;if(d<uFade)discard;}
}`,
    normal: `if(gBump>0.){vec2 uv=gUV*(3.2);vec3 n=texture(uCloth,uv).xyz-.5;vec3 f=texture(uCloth,gUV*11.).xyz-.5;vec3 k=vec3(n.xy*.95*gBump+f.xy*.8*min(gBump,.6),1.);mat3 tb=tframe(normal,-vViewPosition,gUV);normal=normalize(tb*k);}`,
  });
  m.ex = ex; if (o.vm) m.side = THREE.FrontSide; return m;
}
// ---- textures
export const loadImg = (src) => new Promise((ok, no) => { const i = new Image(); i.onload = () => ok(i); i.onerror = () => no(new Error('Could not load ' + src)); i.src = src; });
export function tex(img, srgb, aniso) { const t = new THREE.Texture(img); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace; t.anisotropy = aniso; t.needsUpdate = true; return t; }
export const b64 = s => { const b = atob(s), n = b.length, u = new Uint8Array(n); for (let i = 0; i < n; i++)u[i] = b.charCodeAt(i); return u; };
export function probeTex(s) { const t = new THREE.Data3DTexture(b64(s), PROBE.nx, PROBE.ny, PROBE.nz); t.format = THREE.RGBAFormat; t.type = THREE.UnsignedByteType; t.minFilter = t.magFilter = THREE.LinearFilter; t.unpackAlignment = 1; t.needsUpdate = true; return t; }

// ---- post pipeline
const VS = `out vec2 v;void main(){v=vec2((gl_VertexID<<1)&2,gl_VertexID&2);gl_Position=vec4(v*2.-1.,0.,1.);}`;
const pass = (fs, un) => new THREE.RawShaderMaterial({ glslVersion: THREE.GLSL3, vertexShader: 'precision highp float;' + VS, fragmentShader: `precision highp float;precision highp int;in vec2 v;out vec4 o;\n` + fs, uniforms: un, depthTest: false, depthWrite: false });
const DEPTH = `uniform highp sampler2D tD;uniform mat4 uIP;uniform mat4 uCW;vec3 vp(vec2 u){float d=texture(tD,u).r;if(d<.03)return vec3(0.,0.,-.4);vec4 p=uIP*vec4(vec3(u,d)*2.-1.,1.);return p.xyz/p.w;}float ign(vec2 p){return fract(52.9829189*fract(dot(p,vec2(.06711056,.00583715))));}`;
export class Renderer {
  constructor(canvas) {
    this.r = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance', alpha: false, stencil: false });
    const r = this.r; r.shadowMap.enabled = true; r.shadowMap.type = THREE.PCFSoftShadowMap; r.toneMapping = THREE.NoToneMapping; r.outputColorSpace = THREE.LinearSRGBColorSpace; r.autoClear = true; r.info.autoReset = false;
    this.tri = new THREE.Mesh(new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(new Float32Array(9), 3)), null); this.tri.frustumCulled = false; this.ts = new THREE.Scene(); this.ts.add(this.tri); this.tc = new THREE.Camera();
    this.opt = { ao: 1, vol: 1, refl: 1, msaa: 4, blur: .35, bloom: 1, grain: 1 }; this.fx = { hurt: 0, low: 0, scope: 0, flash: 0, exposure: 1, desat: 0 };
    const D = { tD: { value: null }, uIP: { value: new THREE.Matrix4() }, uCW: { value: new THREE.Matrix4() } }; this.D = D;
    this.pAO = pass(`${DEPTH}uniform sampler2D tS;uniform mat4 uSM;uniform vec2 uR;uniform vec3 uSun;uniform float uF,uAO,uV,uDen,uProj;
float sh(vec3 w){vec4 c=uSM*vec4(w,1.);vec3 q=c.xyz/c.w;if(q.x<0.||q.x>1.||q.y<0.||q.y>1.)return 1.;return step(q.z-.0012,dot(texture(tS,q.xy),vec4(.99609375,.99609375/256.,.99609375/65536.,1./16777216.)));}
void main(){vec3 p=vp(v);float d0=texture(tD,v).r;float j=ign(gl_FragCoord.xy+uF*5.588);float ao=1.;
 if(uAO>0.&&d0>.03&&d0<1.){vec2 e=1./uR;vec3 l=vp(v-vec2(e.x,0.)),r=vp(v+vec2(e.x,0.)),u=vp(v+vec2(0.,e.y)),d=vp(v-vec2(0.,e.y));vec3 dx=abs(l.z-p.z)<abs(r.z-p.z)?p-l:r-p,dy=abs(d.z-p.z)<abs(u.z-p.z)?p-d:u-p;vec3 n=normalize(cross(dx,dy));
  float R=.75,s=0.;float thin=step(.6,min(length(l-p),length(r-p)))+step(.6,min(length(u-p),length(d-p)));float pr=clamp(R*uProj/-p.z,.004,.16);for(int i=0;i<11;i++){float a=(float(i)+j)*2.39996,q=sqrt((float(i)+.5)/11.)*pr;vec3 t=vp(v+vec2(cos(a),sin(a)*uR.x/uR.y)*q)-p;float L=dot(t,t);s+=max(0.,dot(t,n)-.012*-p.z*.3-.01)/(L+.02)*max(0.,1.-L/(R*R*1.6));}ao=clamp(1.-s*.26*uAO,0.,1.);ao=thin>.5?1.:pow(ao,1.35);}
 float L=0.;if(uV>0.){vec3 o_=(uCW*vec4(0.,0.,0.,1.)).xyz;vec3 w=d0<.03?(uCW*vec4(0.,0.,-1.,1.)).xyz:(uCW*vec4(p,1.)).xyz;vec3 q=w-o_;float len=length(q);q/=len;len=min(len,58.);float st=len/16.;
  for(int i=0;i<16;i++){vec3 x=o_+q*st*(float(i)+j);if(x.y>14.)continue;float dn=uDen*exp(-max(x.y,0.)*.10);if(abs(x.x)<20.&&x.z<-12.&&x.y<7.2)dn*=3.4;L+=sh(x)*dn*st;}}
 ao=mix(ao,1.,smoothstep(28.,60.,-p.z));o=vec4(ao,L,0.,1.);}`, { ...D, tS: { value: null }, uSM: { value: new THREE.Matrix4() }, uR: { value: new THREE.Vector2() }, uSun: { value: new THREE.Vector3() }, uF: { value: 0 }, uAO: { value: 1 }, uV: { value: 1 }, uDen: { value: .012 }, uProj: { value: 1 } });
    this.pBl = pass(`${DEPTH}uniform sampler2D t;uniform vec2 uE;void main(){float z=vp(v).z;vec2 s=texture(t,v).rg*.002;float w=.002;for(int y=-2;y<=1;y++)for(int x=-2;x<=1;x++){vec2 u=v+(vec2(x,y)+.5)*uE;float k=exp(-abs(vp(u).z-z)*2.2/(.3-z*.06));s+=texture(t,u).rg*k;w+=k;}o=vec4(s/w,0.,1.);}`, { ...D, t: { value: null }, uE: { value: new THREE.Vector2() } });
    this.pDn = pass(`uniform sampler2D t;uniform vec2 uE;uniform float uK;void main(){vec3 a=texture(t,v).rgb*4.;a+=texture(t,v+uE*vec2(1.,1.)).rgb+texture(t,v+uE*vec2(-1.,1.)).rgb+texture(t,v+uE*vec2(1.,-1.)).rgb+texture(t,v+uE*vec2(-1.,-1.)).rgb;a/=8.;if(uK>0.){a=min(a,vec3(24.));float l=max(a.r,max(a.g,a.b));a*=smoothstep(.5,2.2,l)*.9+.1;}o=vec4(a,1.);}`, { t: { value: null }, uE: { value: new THREE.Vector2() }, uK: { value: 0 } });
    this.pUp = pass(`uniform sampler2D t,t2;uniform vec2 uE;void main(){vec3 a=vec3(0.);a+=texture(t,v+uE*vec2(-1.,0.)).rgb*2.+texture(t,v+uE*vec2(1.,0.)).rgb*2.+texture(t,v+uE*vec2(0.,1.)).rgb*2.+texture(t,v+uE*vec2(0.,-1.)).rgb*2.+texture(t,v+uE).rgb+texture(t,v-uE).rgb+texture(t,v+uE*vec2(1.,-1.)).rgb+texture(t,v+uE*vec2(-1.,1.)).rgb+texture(t,v).rgb*4.;o=vec4(a/16.*.72+texture(t2,v).rgb,1.);}`, { t: { value: null }, t2: { value: null }, uE: { value: new THREE.Vector2() } });
    this.pFin = pass(`${DEPTH}uniform sampler2D tC,tA,tB;uniform mat4 uPV;uniform vec2 uR;uniform vec3 uSun,uSc,uFog;uniform float uT,uMB,uHurt,uLow,uScope,uFlash,uExp,uGrain,uBloom,uFogD,uSat,uAsp,uCool,uDes,uAOon;
vec3 tone(vec3 x){const mat3 A=mat3(.59719,.07600,.02840,.35458,.90834,.13383,.04823,.01566,.83777);const mat3 B=mat3(1.60475,-.10208,-.00327,-.53108,1.10813,-.07276,-.07367,-.00605,1.07602);x=A*x;x=(x*(x+.0245786)-.000090537)/(x*(.983729*x+.4329510)+.238081);return clamp(B*x,0.,1.);}
vec3 sc(vec2 u){return min(texture(tC,u).rgb,vec3(40.));}
void main(){vec2 u=v;vec2 c=v-.5;float r2=dot(c*vec2(uAsp,1.),c*vec2(uAsp,1.));float d=texture(tD,u).r;bool vm=d<.03;vec3 p=vp(u);vec3 w=(uCW*vec4(p,1.)).xyz;
 vec3 col;vec2 e=1./uR;
 vec3 m=sc(u);col=m;
 if(uMB>0.&&!vm){vec4 q=uPV*vec4(w,1.);vec2 o_=q.xy/q.w*.5+.5;vec2 vel=clamp((u-o_)*uMB,-.03,.03);if(length(vel*uR)>1.5){float n=1.;float j=ign(gl_FragCoord.xy)-.5;for(int i=0;i<7;i++){vec2 k=u-vel*((float(i)+j)/7.-.3);if(texture(tD,k).r>.03){col+=sc(k);n+=1.;}}col/=n;}}
 vec3 nb=sc(u+vec2(e.x,0.))+sc(u-vec2(e.x,0.))+sc(u+vec2(0.,e.y))+sc(u-vec2(0.,e.y));vec3 sharp=m-nb*.25;sharp=sharp/(1.+abs(sharp)*4.)*.38;col=max(col+clamp(sharp,-.25*m,vec3(.35)*m+.01),0.);
 vec2 av=texture(tA,u).rg;if(!vm&&d<1.)col*=mix(vec3(1.),pow(vec3(av.r),vec3(1.05,1.,.95)),uAOon);
 vec3 o_=(uCW*vec4(0.,0.,0.,1.)).xyz;vec3 rd=normalize(w-o_);float cs=max(dot(rd,uSun),0.);float L=length(w-o_);
 if(!vm&&d<1.){float f=1.-exp(-L*uFogD*(.55+.45*exp(-max(w.y,0.)*.05)));vec3 fc=uFog+uSc*(pow(cs,6.)*.09+pow(cs,48.)*.15);col=mix(col,fc,f);}
 col+=uSc*av.g*(.035+.11*pow(cs,5.)+.05*pow(cs,2.));
 vec3 bl=texture(tB,u).rgb;col=mix(col,bl*.25,.11*uBloom)+bl*.012*uBloom;
 col*=uExp;col*=1.-smoothstep(.15,1.15,r2)*.62;
 if(uScope>0.){float q=length(c*vec2(uAsp,1.));float k=smoothstep(.435,.452,q);col*=1.-smoothstep(.30,.44,q)*.6;vec2 g=abs(c*vec2(uAsp,1.));float ln=max(smoothstep(.0011,.0005,g.x),smoothstep(.0011,.0005,g.y))*step(.016,max(g.x,g.y));float th=max(step(g.x,.0028)*step(.16,g.y),step(g.y,.0028)*step(.16,g.x));float tk=0.;for(int i=1;i<6;i++){tk=max(tk,step(abs(g.y-float(i)*.03),.0007)*step(g.x,.006+.003*float(i%2)));tk=max(tk,step(abs(g.x-float(i)*.03),.0007)*step(g.y,.006));}col*=1.-max(max(ln,th),tk)*.95*uScope;col+=vec3(1.,.08,.03)*smoothstep(.0026,.0012,q)*1.4*uScope;col=mix(col,vec3(0.),k*uScope);}
 col=tone(col*1.55);float l=dot(col,vec3(.2126,.7152,.0722));
 col=mix(vec3(l),col,uSat*(1.-uDes));col=mix(col*vec3(.955,.995,1.045)+vec3(0.,.002,.006),col*vec3(1.035,1.,.955),smoothstep(.10,.75,l));col=mix(col,col*col*(3.-2.*col),.28);
 float hv=smoothstep(.10,.75,r2);float sp=fract(sin(dot(floor(v*uR/3.),vec2(12.9,78.2)))*43758.5);col=mix(col,vec3(.20,.008,.004)*(.6+.5*l),clamp(hv*(uHurt*.75+uLow*.55),0.,.82));
 col=mix(col,vec3(1.,.97,.9),uFlash);
 float gn=fract(sin(dot(gl_FragCoord.xy+fract(uT)*917.,vec2(12.9898,78.233)))*43758.5453)-.5;
 col=pow(clamp(col,0.,1.),vec3(1./2.2));col+=gn*(.020*uGrain*(1.-l*.6)+.004);o=vec4(col,1.);}`, { ...D, tC: { value: null }, tA: { value: null }, tB: { value: null }, uPV: { value: new THREE.Matrix4() }, uR: { value: new THREE.Vector2() }, uSun: { value: new THREE.Vector3() }, uSc: { value: new THREE.Vector3() }, uFog: { value: new THREE.Vector3() }, uT: { value: 0 }, uMB: { value: 0 }, uHurt: { value: 0 }, uLow: { value: 0 }, uScope: { value: 0 }, uFlash: { value: 0 }, uExp: { value: 1 }, uGrain: { value: 1 }, uBloom: { value: 1 }, uFogD: { value: .004 }, uSat: { value: 1 }, uAsp: { value: 1.77 }, uCool: { value: 0 }, uDes: { value: 0 }, uAOon: { value: 1 } });
    this.prevPV = new THREE.Matrix4(); this.w = this.h = 0; this.frame = 0;
  }
  resize(cw, ch, rw, rh) {   // canvas size, render size
    if (this.cw !== cw || this.ch !== ch) { this.r.setSize(cw, ch, false); this.cw = cw; this.ch = ch; }
    if (this.w === rw && this.h === rh && this.ms === this.opt.msaa) return; this.w = rw; this.h = rh; this.ms = this.opt.msaa;
    for (const k of ['rt', 'ao', 'ao2', 'rf']) this[k]?.dispose(); this.bl?.forEach(b => b.dispose()); this.up?.forEach(b => b.dispose());
    const H = { type: THREE.HalfFloatType, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, depthBuffer: false, generateMipmaps: false };
    this.rt = new THREE.WebGLRenderTarget(rw, rh, { ...H, depthBuffer: true, samples: this.opt.msaa }); this.rt.depthTexture = new THREE.DepthTexture(rw, rh, THREE.UnsignedIntType); this.rt.depthTexture.minFilter = this.rt.depthTexture.magFilter = THREE.NearestFilter;
    const a = Math.max(2, rw >> 1), b = Math.max(2, rh >> 1); this.ao = new THREE.WebGLRenderTarget(a, b, H); this.ao2 = new THREE.WebGLRenderTarget(a, b, H);
    this.rf = new THREE.WebGLRenderTarget(Math.round(Math.min(rw, 2560) / 2), Math.round(Math.min(rh, 1440) / 2), { ...H, depthBuffer: true, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter });
    this.bl = []; this.up = []; let x = a, y = b; for (let i = 0; i < 6; i++) { this.bl.push(new THREE.WebGLRenderTarget(x, y, H)); if (i < 5) this.up.push(new THREE.WebGLRenderTarget(x, y, H)); x = Math.max(2, x >> 1); y = Math.max(2, y >> 1); }
  }
  q(mat, rt) { this.tri.material = mat; this.r.setRenderTarget(rt); this.r.render(this.ts, this.tc); }
  render(scene, cam, sun, t) {
    const r = this.r, o = this.opt, D = this.D; r.info.reset(); cam.updateMatrixWorld(); this.frame++;
    if (o.refl) {
      const m = this.mc ||= new THREE.PerspectiveCamera(), e = cam.matrixWorld.elements; m.fov = cam.fov; m.aspect = cam.aspect; m.near = cam.near; m.far = cam.far; m.updateProjectionMatrix();
      const p = new THREE.Vector3(e[12], -e[13], e[14]), f = new THREE.Vector3(-e[8], e[9], -e[10]), u = new THREE.Vector3(-e[4], e[5], -e[6]); m.position.copy(p); m.up.copy(u); m.lookAt(p.x + f.x, p.y + f.y, p.z + f.z); m.layers.set(0); m.updateMatrixWorld();
      U.uReflM.value.multiplyMatrices(m.projectionMatrix, m.matrixWorldInverse); U.uRefl.value = null; r.setRenderTarget(this.rf); r.render(scene, m); r.shadowMap.autoUpdate = false;
    }
    U.uRefl.value = this.rf.texture; U.uReflOn.value = o.refl ? 1 : 0; r.setRenderTarget(this.rt); r.render(scene, cam); r.shadowMap.autoUpdate = true;
    D.tD.value = this.rt.depthTexture; D.uIP.value.copy(cam.projectionMatrixInverse); D.uCW.value.copy(cam.matrixWorld);
    const A = this.pAO.uniforms, sm = sun.shadow.map; A.tS.value = sm ? sm.texture : null; A.uSM.value.copy(sun.shadow.matrix); A.uR.value.set(this.ao.width, this.ao.height); A.uF.value = this.frame % 8; A.uAO.value = o.ao; A.uV.value = o.vol && sun.intensity > .1 && sm ? 1 : 0; A.uProj.value = cam.projectionMatrix.elements[0] * .5;
    this.q(this.pAO, this.ao); const B = this.pBl.uniforms; B.t.value = this.ao.texture; B.uE.value.set(1 / this.ao.width, 1 / this.ao.height); this.q(this.pBl, this.ao2);
    if (o.bloom) { let s = this.rt; this.bl.forEach((b, i) => { const n = this.pDn.uniforms; n.t.value = s.texture; n.uE.value.set(1 / s.width, 1 / s.height); n.uK.value = i ? 0 : 1; this.q(this.pDn, b); s = b; }); for (let i = 4; i >= 0; i--) { const n = this.pUp.uniforms; n.t.value = s.texture; n.t2.value = this.bl[i].texture; n.uE.value.set(1 / s.width, 1 / s.height); this.q(this.pUp, this.up[i]); s = this.up[i]; } }
    const F = this.pFin.uniforms, x = this.fx; F.tC.value = this.rt.texture; F.tA.value = this.ao2.texture; F.tB.value = this.up[0].texture; F.uBloom.value = o.bloom; F.uPV.value.copy(this.prevPV); F.uR.value.set(this.w, this.h); F.uT.value = t; F.uMB.value = o.blur; F.uHurt.value = x.hurt; F.uLow.value = x.low; F.uScope.value = x.scope; F.uFlash.value = x.flash; F.uGrain.value = o.grain; F.uAsp.value = cam.aspect; F.uDes.value = x.desat; F.uAOon.value = o.ao ? 1 : 0;
    this.q(this.pFin, null); this.prevPV.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse);
  }
}
export const WEATHER = {
  dusk:  { sky: 'sky_dusk', bg: 1.0, env: 1.35, exp: 1.06, fog: [.34, .36, .43], fogD: .0058, den: .020, wet: .46, rain: 0, sat: .93 },
  day:   { sky: 'sky_day', bg: 1.15, env: 1.15, exp: .74, fog: [.50, .60, .76], fogD: .0034, den: .009, wet: .12, rain: 0, sat: .95 },
  storm: { sky: 'sky_storm', bg: .85, env: 1.5, exp: 2.15, fog: [.24, .28, .32], fogD: .0125, den: 0, wet: .78, rain: 1, sat: .86 },
};
export { SUNS, THREE };
