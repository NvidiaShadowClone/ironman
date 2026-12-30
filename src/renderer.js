// Frame pipeline: opaque (MSAA) -> water (refraction + SSR) -> volumetric clouds -> FX -> bloom -> grade.
import * as THREE from 'three';
import { G, SKY_FN, NOISE_FN, LAYER } from './glsl.js';

const VS = 'varying vec2 vUv;void main(){vUv=position.xy*.5+.5;gl_Position=vec4(position.xy,0.,1.);}';
const DEPTH = `
float linD(float z){return uNear*uFar/(uFar-z*(uFar-uNear));}
vec3 worldAt(vec2 uv,float z){vec4 p=uInvVP*vec4(vec3(uv,z)*2.-1.,1.);return p.xyz/p.w;}`;

const quad = (() => {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), 3));
  return g;
})();
const pass = (fs, uniforms, o = {}) => new THREE.ShaderMaterial({
  vertexShader: VS, fragmentShader: fs, uniforms, depthTest: false, depthWrite: false, ...o,
});

// name: [pixel scale, msaa, shadow size, cloud scale, cloud steps, bloom, motion blur, SSR steps, view distance, tree radius]
export const QUALITY = {
  low:    { scale: .75, msaa: 0, shadow: 1024, near: 1024, far: 260, every: 7, box: 0, cloudScale: .25, cloudSteps: 22, bloom: 4, blur: 0, ssr: 0,  lod: .75, trees: 900,  detail: 350, water: 0, physical: false, det: 90, ao: 0 },
  medium: { scale: 1,   msaa: 2, shadow: 2048, near: 1024, far: 380, every: 4, box: 0, cloudScale: .34, cloudSteps: 32, bloom: 5, blur: 5, ssr: 0,  lod: 1,   trees: 1500, detail: 600, water: 1, physical: false, det: 320, ao: 0 },
  high:   { scale: 1,   msaa: 4, shadow: 3072, near: 2048, far: 560, every: 3, box: 1, cloudScale: .5,  cloudSteps: 44, bloom: 6, blur: 8, ssr: 18, lod: 1.3, trees: 2300, detail: 900, water: 1, physical: true, det: 700, ao: 8 },
  ultra:  { scale: 1.5, msaa: 4, shadow: 4096, near: 3072, far: 760, every: 2, box: 1, cloudScale: .5,  cloudSteps: 64, bloom: 6, blur: 11, ssr: 32, lod: 1.8, trees: 3200, detail: 1400, water: 1, physical: true, det: 1100, ao: 14 },
};

export class Pipeline {
  constructor(canvas) {
    const r = this.r = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance', stencil: false });
    r.toneMapping = THREE.NoToneMapping;
    r.outputColorSpace = THREE.LinearSRGBColorSpace;   // the grade pass encodes sRGB itself
    r.shadowMap.enabled = true;
    r.shadowMap.type = THREE.PCFSoftShadowMap;
    r.shadowMap.autoUpdate = false;
    r.info.autoReset = false;
    r.autoClear = false;
    this.scene = new THREE.Scene();
    this.scene.fog = new THREE.Fog(0, 1, 2);           // only switches USE_FOG on
    this.scene.matrixWorldAutoUpdate = false;
    this.camera = new THREE.PerspectiveCamera(65, 1, .25, 26000);
    this.qcam = new THREE.Camera();
    this.qmesh = new THREE.Mesh(quad); this.qmesh.frustumCulled = false;
    this.qscene = new THREE.Scene(); this.qscene.add(this.qmesh);
    this.prevVP = new THREE.Matrix4(); this.vp = new THREE.Matrix4();
    // shared by every pass and by water / soft particles
    this.u = {
      uColor: { value: null }, uDepth: { value: null }, uInvVP: { value: new THREE.Matrix4() }, uVP: { value: this.vp },
      uNear: { value: .25 }, uFar: { value: 26000 }, uRes: { value: new THREE.Vector2() }, uCam: { value: new THREE.Vector3() },
    };
    this.fx = { tint: new THREE.Vector3(1, .2, .1), tintK: 0, speed: 0, damage: 0, aberration: 0, flash: 0, blurScale: 1, helmet: 0, view: 0, helmOff: new THREE.Vector2(), water: 0, focus: 5 };
    this.cloudsOn = true;
    this._mats();
    this.quality = 'high'; this.renderScale = 1;
  }

  _mats() {
    const u = this.u;
    this.mCopy = pass(`varying vec2 vUv;uniform sampler2D uColor,uDepth;void main(){gl_FragColor=texture2D(uColor,vUv);gl_FragDepth=texture2D(uDepth,vUv).r;}`,
      { uColor: u.uColor, uDepth: u.uDepth }, { depthTest: true, depthWrite: true, depthFunc: THREE.AlwaysDepth });
    const cu = this.cu = { ...G, ...u, uVol: { value: null }, uFrame: { value: 0 }, uBase: { value: 900 }, uTop: { value: 1750 }, uHist: { value: null }, uHistK: { value: 0 }, uPrevVP: { value: this.prevVP } };
    this.mCloud = pass(`precision highp sampler3D;varying vec2 vUv;uniform sampler2D uDepth;uniform sampler3D uVol;uniform mat4 uInvVP;uniform vec3 uCam;
uniform float uNear,uFar,uFrame,uBase,uTop,uHistK;uniform sampler2D uHist;uniform mat4 uPrevVP;${SKY_FN}${NOISE_FN}${DEPTH}
float dens(vec3 p,bool hi){
  float h=(p.y-uBase)/(uTop-uBase);
  if(h<0.||h>1.)return 0.;
  vec3 w=p+vec3(uTime*9.,0.,uTime*4.);
  float cov=texture(uVol,vec3(w.xz*.000062,.37)).r*.75+texture(uVol,vec3(w.xz*.00019,.71)).r*.35;
  cov=smoothstep(1.02-uCover,1.35-uCover,cov+.18);
  if(cov<=.01)return 0.;
  vec4 n=texture(uVol,w*.00042);
  float shape=smoothstep(0.,.12,h)*smoothstep(1.,.35,h);
  float d=n.r*shape-(1.-cov);
  if(d<=0.)return 0.;
  if(hi){vec4 e=texture(uVol,w*.0026+vec3(0.,uTime*.004,0.));d-=(e.g*.7+e.b*.3)*.32*(1.-d);}
  return clamp(d*2.4,0.,1.);
}
void main(){
  float z=texture2D(uDepth,vUv).r;
  vec3 far=worldAt(vUv,.9999);vec3 d=normalize(far-uCam);
  float maxT=z>=1.?17000.:length(worldAt(vUv,z)-uCam);
  float t0=0.,t1=maxT;
  if(abs(d.y)<1e-4){if(uCam.y<uBase||uCam.y>uTop){gl_FragColor=vec4(0.,0.,0.,1.);return;}}
  else{float a=(uBase-uCam.y)/d.y,b=(uTop-uCam.y)/d.y;t0=max(0.,min(a,b));t1=min(maxT,max(a,b));}
  if(t0>=t1){gl_FragColor=vec4(0.,0.,0.,1.);return;}
  float jit=fract(52.9829189*fract(dot(gl_FragCoord.xy,vec2(.06711056,.00583715)))+uFrame*.618);
  float t=t0,T=1.;vec3 L=vec3(0.);float tAcc=0.,wAcc=0.;
  float cs=dot(d,uKeyDir);
  float phase=mix(.55+.45*cs*cs,2.6*pow(max(cs,0.),9.)+.35,.45);
  vec3 amb=mix(uHorizon,uZenith,.45)*1.05+uGround*.1+vec3(.6,.7,1.)*uFlash*2.5;
  float st=max(14.,(t1-t0)/float(STEPS)*.6);
  bool first=true;
  for(int i=0;i<STEPS;i++){
    float dt=st+(t-t0)*.055;
    float tt=t+dt*(first?jit:jit);
    if(tt>t1)break;
    vec3 p=uCam+d*tt;
    float D=dens(p,true);
    if(D>.004){
      float s=dens(p+uKeyDir*70.,false)*70.+dens(p+uKeyDir*190.,false)*140.+dens(p+uKeyDir*420.,false)*230.;
      float lit=exp(-s*.0105)*.8+exp(-s*.0026)*.2;
      float h=clamp((p.y-uBase)/(uTop-uBase),0.,1.);
      vec3 c=uKeyCol*lit*phase*(1.-.6*exp(-D*7.))*.80+amb*(.32+.68*h);
      float a=1.-exp(-D*dt*.022);
      L+=T*a*c;wAcc+=T*a;tAcc+=T*a*tt;T*=1.-a;
      if(T<.015){T=0.;break;}
    }
    t+=dt;first=false;
  }
  if(wAcc>0.){float dist=tAcc/wAcc;float f=fogAmount(uCam,d,dist);f=max(f,smoothstep(7000.,17000.,dist));
    L=mix(L,skyColor(normalize(vec3(d.x,max(d.y,.015),d.z)))*(1.-T),f);}
  vec4 o=vec4(L,T);
  if(uHistK>0.){float hd=wAcc>0.?tAcc/wAcc:min(maxT,4000.);vec4 q=uPrevVP*vec4(uCam+d*hd,1.);vec2 u=q.xy/q.w*.5+.5;
    if(q.w>0.&&u.x>0.&&u.x<1.&&u.y>0.&&u.y<1.){vec4 h=texture2D(uHist,u);float k=uHistK*(1.-smoothstep(.25,.6,abs(h.a-o.a)));o=mix(o,h,k);}}
  gl_FragColor=o;
}`, cu, { defines: { STEPS: 44 } });
    // the same cloud field from above, as a shadow map for everything on the ground
    this.rtCSh = new THREE.WebGLRenderTarget(384, 384, { format: THREE.RedFormat, depthBuffer: false }); G.uCSh.value = this.rtCSh.texture; this.cshT = 0;
    this.mCSh = pass(`precision highp sampler3D;varying vec2 vUv;uniform sampler3D uVol;uniform vec4 uCShO;uniform float uCover,uTime;
void main(){vec2 x=uCShO.xy+(vUv-.5)/uCShO.z;vec2 w=x+vec2(uTime*9.,uTime*4.);float cov=texture(uVol,vec3(w*.000062,.37)).r*.75+texture(uVol,vec3(w*.00019,.71)).r*.35;cov=smoothstep(1.02-uCover,1.35-uCover,cov+.18);
 float s=0.;for(int i=0;i<4;i++){float h=.12+float(i)*.16;float n=texture(uVol,vec3(w.x,900.+h*850.,w.y)*.00042).r;s+=clamp((n*smoothstep(0.,.12,h)*smoothstep(1.,.35,h)-(1.-cov))*2.4,0.,1.);}gl_FragColor=vec4(mix(1.,.10,1.-exp(-s*2.2)));}`, { uVol: cu.uVol, uCShO: G.uCShO, uCover: G.uCover, uTime: G.uTime });
    // eye adaptation: one pixel holds the scene's average brightness and follows it slowly
    this.rtEye = [0, 1].map(() => new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter, depthBuffer: false })); this.eyeI = 0; this.eyeK = 1;
    this.mEye = pass(`uniform sampler2D uColor,tOld;uniform float uK;void main(){float s=0.,w=0.;for(int j=0;j<9;j++)for(int i=0;i<14;i++){vec2 u=(vec2(float(i),float(j))+.5+.3*sin(vec2(float(j)*2.1,float(i)*1.7)))/vec2(14.,9.);vec3 c=texture2D(uColor,u).rgb;float l=clamp(dot(c,vec3(.2126,.7152,.0722)),.004,6.),k=1.-.65*smoothstep(.1,.6,length(u-.5));s+=log(l)*k;w+=k;}
 float e=s/w;gl_FragColor=vec4(mix(texture2D(tOld,vec2(.5)).r,e,uK));}`, { uColor: u.uColor, tOld: { value: null }, uK: { value: 1 } });
    // ambient occlusion from depth: half resolution, blurred, then folded into the opaque image
    this.mAO = pass(`varying vec2 vUv;uniform sampler2D uDepth;uniform mat4 uInvVP,uVP;uniform vec3 uCam;uniform vec2 uRes;uniform float uNear,uFar,uDay;uniform vec3 uKeyDir;${DEPTH}
void main(){float z=texture2D(uDepth,vUv).r;float d=linD(z);if(d>260.||d<.25){gl_FragColor=vec4(1.);return;}
 vec2 px=1./uRes;vec3 P=worldAt(vUv,z);vec3 r=worldAt(vUv+vec2(px.x*2.,0.),texture2D(uDepth,vUv+vec2(px.x*2.,0.)).r)-P,l=P-worldAt(vUv-vec2(px.x*2.,0.),texture2D(uDepth,vUv-vec2(px.x*2.,0.)).r),t=worldAt(vUv+vec2(0.,px.y*2.),texture2D(uDepth,vUv+vec2(0.,px.y*2.)).r)-P,b=P-worldAt(vUv-vec2(0.,px.y*2.),texture2D(uDepth,vUv-vec2(0.,px.y*2.)).r);
 vec3 dx=dot(r,r)<dot(l,l)?r:l,dy=dot(t,t)<dot(b,b)?t:b,n=normalize(cross(dx,dy));if(dot(n,uCam-P)<0.)n=-n;
 float R=.55+d*.028,sr=min(R/d*1.1,.16),j=fract(52.9829189*fract(dot(gl_FragCoord.xy,vec2(.06711056,.00583715)))),o=0.,asp=uRes.x/uRes.y;
 for(int i=0;i<AOS;i++){float k=(float(i)+j+.3)/float(AOS),a=(float(i)+j)*2.39996;vec2 u=vUv+vec2(cos(a),sin(a)*asp)*sr*k;if(u.x<0.||u.x>1.||u.y<0.||u.y>1.)continue;
  vec3 v=worldAt(u,texture2D(uDepth,u).r)-P;float q=dot(v,v),h=dot(v,n)-.012-d*.0016;o+=max(h,0.)/sqrt(q+1e-4)*smoothstep(R*R*2.2,R*R*.25,q);}
 o=1.-clamp(o/float(AOS)*2.1,0.,.86);
 // contact shadows: a short march through the depth buffer towards the light
 float cs=0.;if(uDay>.05&&d<120.&&dot(n,uKeyDir)>.02){float len=.10+d*.016,st=len/7.;vec3 S=P+n*(.006+d*.0016);for(int i=0;i<7;i++){vec4 q=uVP*vec4(S+uKeyDir*st*(float(i)+j),1.);vec2 w=q.xy/q.w*.5+.5;if(w.x<0.||w.x>1.||w.y<0.||w.y>1.)break;float dz=q.w-linD(texture2D(uDepth,w).r);if(dz>.004+d*.0016&&dz<len*.9){cs=1.-float(i)/9.;break;}}cs*=uDay*(1.-smoothstep(60.,120.,d));}
 gl_FragColor=vec4(mix(o,1.,smoothstep(90.,250.,d)),1.-cs,0.,1.);}`, { ...u, uKeyDir: G.uKeyDir, uDay: { value: 1 } }, { defines: { AOS: 8 } });
    this.mAOb = pass(`varying vec2 vUv;uniform sampler2D tAO,uDepth;uniform vec2 uLow;uniform float uNear,uFar;${DEPTH.split('\n')[1]}
void main(){float l=linD(texture2D(uDepth,vUv).r),w=0.;vec2 s=vec2(0.);for(int i=0;i<16;i++){vec2 u=vUv+(vec2(float(i&3),float(i>>2))-1.5)/uLow;float k=1./(.02+abs(linD(texture2D(uDepth,u).r)-l)/l);s+=texture2D(tAO,u).rg*k;w+=k;}gl_FragColor=vec4(s/w,0.,1.);}`, { uDepth: u.uDepth, uNear: u.uNear, uFar: u.uFar, tAO: { value: null }, uLow: { value: new THREE.Vector2() } });
    this.mCopyAO = pass(`varying vec2 vUv;uniform sampler2D uColor,uDepth,tAO;uniform vec2 uLow;uniform float uNear,uFar;${DEPTH.split('\n')[1]}
void main(){float z=texture2D(uDepth,vUv).r,l=linD(z);vec4 c=texture2D(uColor,vUv);if(l<260.){vec2 px=vUv*uLow-.5,b=floor(px),f=px-b;float w=0.;vec2 s=vec2(0.);for(int i=0;i<4;i++){vec2 o=vec2(float(i&1),float(i>>1)),u=(b+o+.5)/uLow;float k=(o.x>.5?f.x:1.-f.x)*(o.y>.5?f.y:1.-f.y)/(.01+abs(linD(texture2D(uDepth,u).r)-l)/l)+1e-4;s+=texture2D(tAO,u).rg*k;w+=k;}
 c.rgb*=mix(vec3(.40,.44,.54),vec3(1.),s.y/w);float a=s.x/w,m=max(c.r,max(c.g,c.b));a=mix(a,1.,smoothstep(.9,2.6,m));c.rgb*=mix(vec3(a),vec3(1.),vec3(.10,.05,0.)*(1.-a));}
 gl_FragColor=c;gl_FragDepth=z;}`, { uColor: u.uColor, uDepth: u.uDepth, uNear: u.uNear, uFar: u.uFar, tAO: { value: null }, uLow: { value: new THREE.Vector2() } }, { depthTest: true, depthWrite: true, depthFunc: THREE.AlwaysDepth });
    this.mCloudUp = pass(`varying vec2 vUv;uniform sampler2D uColor,uDepth,uCloud;uniform vec2 uLow;uniform float uNear,uFar;${DEPTH.split('\n')[1]}
void main(){
  float z=texture2D(uDepth,vUv).r;float l=linD(z);
  vec2 px=vUv*uLow-.5,b=floor(px),f=px-b;vec4 s=vec4(0.);float w=0.;
  for(int i=0;i<4;i++){vec2 o=vec2(float(i&1),float(i>>1));vec2 uv=(b+o+.5)/uLow;
    float dl=linD(texture2D(uDepth,uv).r);
    float k=(o.x>.5?f.x:1.-f.x)*(o.y>.5?f.y:1.-f.y)/(1e-3+abs(dl-l)/l)+1e-5;
    s+=texture2D(uCloud,uv)*k;w+=k;}
  s/=w;
  gl_FragColor=vec4(texture2D(uColor,vUv).rgb*s.a+s.rgb,1.);gl_FragDepth=z;}`,
      { uColor: u.uColor, uDepth: u.uDepth, uNear: u.uNear, uFar: u.uFar, uCloud: { value: null }, uLow: { value: new THREE.Vector2() } },
      { depthTest: true, depthWrite: true, depthFunc: THREE.AlwaysDepth });
    this.mDown = pass(`varying vec2 vUv;uniform sampler2D tSrc;uniform vec2 uPx;uniform float uFirst;
vec3 S(float x,float y){vec3 c=texture2D(tSrc,vUv+vec2(x,y)*uPx).rgb;c=min(c,vec3(60.));
 if(uFirst>.5){float l=max(c.r,max(c.g,c.b));float k=max(l-1.25,0.)/max(l,1e-4);c*=k;c/=1.+.03*l;}return c;}
void main(){vec3 c=S(0.,0.)*.125+(S(-2.,-2.)+S(2.,-2.)+S(-2.,2.)+S(2.,2.))*.03125+(S(-2.,0.)+S(2.,0.)+S(0.,2.)+S(0.,-2.))*.0625
 +(S(-1.,-1.)+S(1.,-1.)+S(-1.,1.)+S(1.,1.))*.125;gl_FragColor=vec4(max(c,vec3(0.)),1.);}`,
      { tSrc: { value: null }, uPx: { value: new THREE.Vector2() }, uFirst: { value: 0 } });
    this.mUp = pass(`varying vec2 vUv;uniform sampler2D tSrc;uniform vec2 uPx;uniform float uK;
vec3 S(float x,float y){return texture2D(tSrc,vUv+vec2(x,y)*uPx).rgb;}
void main(){vec3 c=S(0.,0.)*4.+(S(-1.,0.)+S(1.,0.)+S(0.,1.)+S(0.,-1.))*2.+S(-1.,-1.)+S(1.,-1.)+S(-1.,1.)+S(1.,1.);gl_FragColor=vec4(c/16.*uK,1.);}`,
      { tSrc: { value: null }, uPx: { value: new THREE.Vector2() }, uK: { value: 1 } }, { blending: THREE.AdditiveBlending, transparent: true });
    this.grade = { uLift: { value: new THREE.Vector3() }, uGam: { value: new THREE.Vector3(1, 1, 1) }, uGain: { value: new THREE.Vector3(1, 1, 1) }, uSat: { value: 1 }, uCon: { value: .22 }, uCrush: { value: 0 } };
    this.mFinal = pass(`varying vec2 vUv;uniform sampler2D uColor,uDepth,tBloom,tEye;uniform mat4 uInvVP,uPrevVP;uniform vec2 uRes,uSunUv;uniform vec3 uCam;
uniform vec4 uHaze;uniform float uTrip,uNear,uFar,uTime,uNight,uSpeed,uDamage,uAb,uFlashS,uBlur,uHelmet,uUnder,uExposure,uSunVis,uFocus,uRainL,uRays,uTeal,uSat,uCon,uView,uCrush;uniform vec2 uHoff;uniform sampler2D uNoise;uniform vec4 uTintF;uniform vec3 uSunCol,uLift,uGam,uGain;${NOISE_FN}${DEPTH}
// inside of the helmet: distance to the visor opening, positive on the shell
float visor(vec2 p){p.x=abs(p.x);float k=1.-uHelmet,o=k*1.5;float top=p.y-(.93-.05*smoothstep(.62,.0,p.x)+.02*p.x)-o,side=p.x-1.70+.06*p.y-o*1.2,low=dot(p-vec2(1.34,-.80),vec2(.66,-.75))-o,chin=-p.y-(1.03-.075*smoothstep(.34,.10,p.x))-o;
 float r=.10,d=max(max(top,side),max(low,chin));vec4 e=max(vec4(top,side,low,chin)+r,0.);return max(length(e)-r,d-r*.3*step(d,-r));}
vec3 aces(vec3 x){return clamp((x*(2.51*x+.03))/(x*(2.43*x+.59)+.14),0.,1.);}
void main(){
  vec2 uv=vUv,c=uv-.5;float asp=uRes.x/uRes.y;
  if(uTrip>.001){vec2 q=c*vec2(asp,1.);float r=length(q),a=atan(q.y,q.x),e=smoothstep(.16,.75,r)*uTrip;a+=e*(.22*sin(r*11.-uTime*1.7)+.05*sin(a*6.+uTime*2.3));r*=1.+e*.10*sin(a*5.+uTime*1.1);uv=.5+vec2(cos(a),sin(a))*r/vec2(asp,1.);uv=1.-abs(1.-abs(uv));}
  if(uUnder>0.)uv+=vec2(sin(uv.y*22.+uTime*2.4),cos(uv.x*18.+uTime*2.))*.0028*uUnder;
  if(uRainL>0.){vec2 g=uv*vec2(asp,1.)*9.;g.y+=uTime*.35;vec2 id=floor(g);vec3 r=h23(id);vec2 q=fract(g)-.5-(r.xy-.5)*.6;float dr=smoothstep(.12*r.z,.0,length(q*vec2(1.,.8)));
    uv-=q*dr*.35*uRainL*step(.72,r.x);}
  if(uHaze.w>.001){vec2 h=(uv-uHaze.xy)*vec2(asp,1.)/uHaze.z;float q=dot(h,h);if(q<1.){vec2 a=uv*vec2(asp,1.)/uHaze.z;float w1=texture2D(uNoise,a*.11+vec2(0.,uTime*.9)).r,w2=texture2D(uNoise,a*.19+vec2(.4,uTime*1.4)).g;uv+=vec2(w1-.5,w2-.5)*uHaze.z*.10*uHaze.w*(1.-q)*(1.-q);}}
  float r2=dot(c*vec2(asp*.7,1.),c*vec2(asp*.7,1.));
  vec3 col;
  #if BLUR>0
  float z=texture2D(uDepth,uv).r;vec3 wp=worldAt(uv,z);float ld=linD(z);
  vec4 pp=uPrevVP*vec4(wp,1.);vec2 vel=(uv-(pp.xy/pp.w*.5+.5))*uBlur;
  float m=smoothstep(uFocus,uFocus*2.2,ld);float vl=length(vel);vel*=min(1.,.045/max(vl,1e-5))*m;
  vec2 rad=c*uSpeed*.034*m*smoothstep(.02,.3,r2);vel+=rad;
  float j=h21(gl_FragCoord.xy+fract(uTime)*61.);col=vec3(0.);float ws=0.;
  for(int i=0;i<BLUR;i++){vec2 o=vel*((float(i)+j)/float(BLUR)-.5);vec2 su=uv+o;float sd=linD(texture2D(uDepth,su).r);
    float w=i==0?1.:smoothstep(uFocus*.7,uFocus*1.6,sd)*m+(1.-m)*.0+1e-4;col+=min(texture2D(uColor,su).rgb,vec3(40.))*w;ws+=w;}
  col/=ws; if(m<.01)col=texture2D(uColor,uv).rgb;
  #else
  col=texture2D(uColor,uv).rgb;
  #endif
  float ab=(uAb+.0012)*r2*2.;
  #if BLUR>0
  float fk=.8*(1.-min(1.,length(vel)*320.));   // no fringe on smeared pixels
  #else
  float fk=.8;
  #endif
  col.r=mix(col.r,texture2D(uColor,uv+c*ab).r,fk);col.b=mix(col.b,texture2D(uColor,uv-c*ab).b,fk);
  vec3 bl=texture2D(tBloom,uv).rgb;
  col+=bl*.7;
  // lens flare ghosts, only while the sun is actually visible
  if(uSunVis>0.){vec2 a=vec2(asp,1.),s=(uv-uSunUv)*a;float d=length(s);vec3 f=vec3(0.);
    f+=vec3(.5,.7,1.)*.05*smoothstep(.9,0.,abs(s.x))*exp(-abs(s.y)*160.);
    for(int i=1;i<5;i++){float k=float(i)*.42;vec2 g=(uv-mix(uSunUv,vec2(1.)-uSunUv,k))*a;float R=.03+.035*float(i%3);
      f+=vec3(.25,.5,1.-.2*float(i))*.018*smoothstep(R,R*.75,length(g));}
    col+=f*uSunCol*uSunVis;}
  #if BLUR>0
  if(uRays>.004){vec2 dl=(uSunUv-uv)/14.;float ln=length(dl*14.*vec2(asp,1.));dl*=min(1.,1.1/ln);float j=h21(gl_FragCoord.xy+fract(uTime)*37.),ac=0.,w=1.;
   for(int i=0;i<14;i++){vec2 su=uv+dl*(float(i)+j);if(su.x<0.||su.x>1.||su.y>1.){su=clamp(su,.002,.998);}float sk=step(.99999,texture2D(uDepth,su).r);vec3 q=texture2D(uColor,su).rgb;ac+=sk*smoothstep(.35,2.2,max(q.r,q.g))*w;w*=.93;}
   col+=uSunCol*vec3(.92,1.02,1.)*ac/9.*uRays*.085*exp(-ln*1.15);}
  #endif
  if(uTrip>.001){float e=smoothstep(.10,.8,length(c*vec2(asp,1.)))*uTrip,l=dot(col,vec3(.3,.5,.2)),h=sin(uTime*.7+atan(c.y,c.x)*2.+l*3.);vec3 g=mix(vec3(.25,1.25,.45),vec3(1.05,.35,1.35),.5+.5*h)*l*1.5;col=mix(col,g,e*.62);col+=vec3(.05,.22,.08)*e*pow(texture2D(uNoise,uv*.7+vec2(uTime*.02,-uTime*.03)).r,3.)*2.;}
  if(uUnder>0.)col=mix(col,vec3(.01,.09,.13)+col*vec3(.15,.5,.6),uUnder*.8);
  { float a=exp(texture2D(tEye,vec2(.5)).r);col*=uExposure*clamp(pow(.20/max(a,.004),.42),.62,1.75); }
  col=aces(col*.82);
  // grade: cool shadows, warm highlights, slight S-curve
  float l=dot(col,vec3(.2126,.7152,.0722));
  col=mix(vec3(l),col,1.1);
  col=pow(max(col*uGain+uLift*(1.-col),0.),1./uGam);l=dot(col,vec3(.2126,.7152,.0722));
  {float mx=max(col.r,max(col.g,col.b)),mn=min(col.r,min(col.g,col.b));col=max(mix(vec3(l),col,1.+(uSat-1.)*(1.-.6*(mx-mn))),0.);}
  if(uTeal>0.){vec3 g=col*mix(vec3(.82,1.02,1.10),vec3(1.05,1.02,.94),smoothstep(.05,.55,l));g=mix(g,g*g*(3.-2.*g),.16);col=mix(col,g,uTeal);}
  col=mix(col,col*col*(3.-2.*col),uCon);
  col*=1.-smoothstep(.12,.95,r2*1.5)*.42;
  if(uHelmet>.01){vec2 p=(uv-.5)*2.*vec2(1.78,1.)+uHoff*vec2(2.,2.);float d=visor(p);
    // glass: faint tint, smudges that catch the light, interface glow along the rim
    col*=1.-.16*smoothstep(-.42,0.,d)*uHelmet;float sm=texture2D(uNoise,p*vec2(.9,1.3)+.31).r*texture2D(uNoise,p*3.7).g;col+=vec3(.75,.9,1.)*sm*smoothstep(.22,.46,sm)*(.010+.055*dot(texture2D(tBloom,uv).rgb,vec3(.33)))*uHelmet;
    if(d>-.012){vec2 q=vec2(.004,0.);vec2 n=normalize(vec2(visor(p+q.xy)-visor(p-q.xy),visor(p+q.yx)-visor(p-q.yx))+1e-5);
      // the shell picks up blurred light from just inside the opening
      vec2 s0=uv-n*vec2(.56,1.)*(.10+d*.8);vec3 en=vec3(0.);for(int i=0;i<6;i++){float a=float(i)*1.047;en+=min(texture2D(uColor,clamp(s0+vec2(cos(a),sin(a))*.045,.01,.99)).rgb,vec3(3.));}en/=6.;en=en*uExposure;en=en/(1.+en);
      float lip=smoothstep(.0,.010,d)*smoothstep(.052,.040,d),rub=smoothstep(.040,.052,d),nz=texture2D(uNoise,p*5.).b;
      float up=.5+.5*dot(n,vec2(0.,-1.));vec3 m=vec3(.016,.018,.022)*(.7+.6*nz)+en*vec3(.30,.31,.33)*lip*(.30+.9*pow(clamp(1.-abs(d-.018)/.022,0.,1.),2.))*(.45+.8*up);
      vec3 pad=vec3(.008,.0085,.0095)*(.6+.8*nz)+en*.05*exp(-(d-.05)*9.);float seam=smoothstep(.006,.0,abs(fract(p.x*2.2+.5)-.5)/2.2)*step(.08,d);pad*=1.-.6*seam;m=mix(m,pad,rub);
      float led=smoothstep(.0035,.0,abs(d-.056))*(smoothstep(.55,.50,abs(p.x))*step(0.,p.y)+smoothstep(.10,.06,abs(p.y+.12))*step(1.,abs(p.x)));m+=vec3(.10,.42,.62)*led*1.1;
      col=mix(col,m,smoothstep(-.004,.004,d));col*=1.-.55*smoothstep(-.012,.0,d)*smoothstep(.006,.0,d);}
    else col*=1.-.30*smoothstep(-.10,-.012,d);}
  col=mix(col,vec3(.8,.06,.03)*(.35+.65*l),uDamage*smoothstep(.05,.5,r2));
  if(uTintF.a>0.)col=mix(col,1.-(1.-col)*(1.-uTintF.rgb*vec3(1.,1.,1.)*(.55+.45*col)),uTintF.a);
  col=mix(col,vec3(.86,.95,1.),uFlashS);
  col=max(col,0.);
  col=mix(col*12.92,1.055*pow(col,vec3(1./2.4))-.055,step(.0031308,col));
  if(uCrush>0.){ // deep blacks, violet-blue shade and haze, clean warm highlights
    float l2=dot(col,vec3(.2126,.7152,.0722)),mx=max(col.r,max(col.g,col.b)),mn=min(col.r,min(col.g,col.b)),st=(mx-mn)/(mx+.02);
    vec3 k=pow(max((col-.085)/.915,0.),vec3(1.52));float lk=max(l2,1e-3),lc=pow(max((lk-.045)/.955,0.),1.34);k=mix(k,mix(vec3(lk),col,.80)*(lc/lk),.75*(1.-smoothstep(.12,.55,lk)));k*=mix(vec3(1.),mix(vec3(.98,.94,1.17),vec3(1.01,1.,1.),smoothstep(.22,.72,l2)),1.-.55*smoothstep(.25,.75,st));k+=vec3(.010,.007,.024)*(1.-smoothstep(0.,.25,l2));col=mix(col,k,uCrush);}
  col+=(h21(gl_FragCoord.xy+fract(uTime*7.)*113.)-.5)*.018;
  gl_FragColor=vec4(col,1.);}`, {
      ...u, tBloom: { value: null }, uPrevVP: { value: this.prevVP }, uTime: G.uTime, uNight: G.uNight, uSunCol: G.uSunCol, uSpeed: { value: 0 }, uHaze: { value: new THREE.Vector4() }, uDamage: { value: 0 },
      uAb: { value: 0 }, uFlashS: { value: 0 }, tEye: { value: null }, uBlur: { value: 1 }, uHelmet: { value: 0 }, uHoff: { value: new THREE.Vector2() }, uTintF: { value: new THREE.Vector4() }, uView: { value: 0 }, uNoise: G.uNoise, uUnder: { value: 0 }, uTrip: { value: 0 }, uExposure: { value: 1 },
      uSunUv: { value: new THREE.Vector2() }, uSunVis: { value: 0 }, uFocus: { value: 6 }, uRainL: { value: 0 }, uRays: { value: 0 }, uTeal: G.uTeal, ...this.grade,
    }, { defines: { BLUR: 6 } });
  }

  setQuality(name, renderScale = 1) {
    this.quality = name; this.q = QUALITY[name]; this.renderScale = renderScale;
    this.mCloud.defines.STEPS = this.q.cloudSteps; this.mCloud.needsUpdate = true;
    this.mFinal.defines.BLUR = this.q.blur; this.mFinal.needsUpdate = true; if (this.q.ao) { this.mAO.defines.AOS = this.q.ao; this.mAO.needsUpdate = true; } G.uDet.value = this.q.det;
    this.resize();
  }

  setScale(k) { this.renderScale = k; this.resize(); }

  resize(w = innerWidth, h = innerHeight) {
    const q = this.q; if (!q || !w || !h) return;
    const pr = Math.min(devicePixelRatio || 1, q.scale > 1 ? 2 : 1.25) * (q.scale > 1 ? 1 : q.scale) * this.renderScale;
    const W = Math.max(16, Math.round(w * pr)), H = Math.max(16, Math.round(h * pr));
    this.r.setPixelRatio(1); this.r.setSize(W, H, false);
    this.W = W; this.H = H; this.u.uRes.value.set(W, H);
    this.camera.aspect = W / H; this.camera.updateProjectionMatrix();
    for (const t of this.targets || []) { t.depthTexture?.dispose(); t.dispose(); }
    const HF = { type: THREE.HalfFloatType, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, generateMipmaps: false };
    const mk = (samples) => {
      const t = new THREE.WebGLRenderTarget(W, H, { ...HF, samples, depthBuffer: true });
      t.depthTexture = new THREE.DepthTexture(W, H, THREE.UnsignedIntType);
      t.depthTexture.minFilter = t.depthTexture.magFilter = THREE.NearestFilter;
      return t;
    };
    this.rtA = mk(q.msaa); this.rtB = mk(0);
    this.rtC = new THREE.WebGLRenderTarget(W, H, { ...HF, depthBuffer: true });
    const cw = Math.max(8, Math.round(W * q.cloudScale)), ch = Math.max(8, Math.round(H * q.cloudScale));
    this.rtCloud = new THREE.WebGLRenderTarget(cw, ch, { ...HF, depthBuffer: false });
    this.rtCloud2 = this.rtCloud.clone(); this.cu.uHistK.value = 0;
    const aw = Math.max(8, W >> 1), ah = Math.max(8, H >> 1); this.rtAO = q.ao ? new THREE.WebGLRenderTarget(aw, ah, { format: THREE.RGFormat, depthBuffer: false }) : null; this.rtAO2 = this.rtAO?.clone(); if (q.ao) { this.mAOb.uniforms.uLow.value.set(aw, ah); this.mCopyAO.uniforms.uLow.value.set(aw, ah); }
    this.bloom = [];
    for (let i = 0, bw = W, bh = H; i < q.bloom; i++) {
      bw = Math.max(4, bw >> 1); bh = Math.max(4, bh >> 1);
      this.bloom.push(new THREE.WebGLRenderTarget(bw, bh, { ...HF, depthBuffer: false }));
    }
    this.targets = [this.rtA, this.rtB, this.rtC, this.rtCloud, this.rtCloud2, ...this.bloom, ...(q.ao ? [this.rtAO, this.rtAO2] : [])];
  }

  _q(mat, target) { this.qmesh.material = mat; this.r.setRenderTarget(target); this.r.render(this.qscene, this.qcam); }

  render({ water = true, dt = .016 } = {}) {
    const { r, scene, camera, u, q } = this;
    r.info.reset();
    camera.updateMatrixWorld();
    this.vp.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    u.uInvVP.value.copy(this.vp).invert();
    u.uNear.value = camera.near; u.uFar.value = camera.far;
    u.uCam.value.setFromMatrixPosition(camera.matrixWorld);
    scene.updateMatrixWorld();

    // opaque
    camera.layers.set(LAYER.OPAQUE);
    r.shadowMap.needsUpdate = true;
    this.occ?.build(camera); r.setRenderTarget(this.rtA); r.clear(); r.render(scene, camera); if (this.occ) this.occ.live = false;
    if (this.cu.uVol.value && --this.cshT < 0 && G.uCShO.value.w > .01) { this.cshT = 12; const o = G.uCShO.value, s = 9000 / 384; o.x = Math.round(camera.position.x / s) * s; o.y = Math.round(camera.position.z / s) * s; this._q(this.mCSh, this.rtCSh); }
    this.mAO.uniforms.uDay.value = (1 - G.uNight.value) * (1 - G.uRain.value) * (G.uCShO.value.w > 0 ? 1 : .3); let src = this.rtA;
    if (water || q.ao) {
      u.uColor.value = src.texture; u.uDepth.value = src.depthTexture;
      if (q.ao) { this._q(this.mAO, this.rtAO); this.mAOb.uniforms.tAO.value = this.rtAO.texture; this._q(this.mAOb, this.rtAO2); this.mCopyAO.uniforms.tAO.value = this.rtAO2.texture; }
      this._q(q.ao ? this.mCopyAO : this.mCopy, this.rtB);
      if (water) { camera.layers.set(LAYER.WATER); r.render(scene, camera); }
      src = this.rtB;
    }
    u.uColor.value = src.texture; u.uDepth.value = src.depthTexture;
    if (this.cloudsOn && this.cu.uVol.value) {
      this.cu.uFrame.value = (this.cu.uFrame.value + 1) % 64;
      [this.rtCloud, this.rtCloud2] = [this.rtCloud2, this.rtCloud]; this.cu.uHist.value = this.rtCloud2.texture;
      this._q(this.mCloud, this.rtCloud); this.cu.uHistK.value = .8;
      this.mCloudUp.uniforms.uCloud.value = this.rtCloud.texture;
      this.mCloudUp.uniforms.uLow.value.set(this.rtCloud.width, this.rtCloud.height);
      this._q(this.mCloudUp, this.rtC);
    } else this._q(this.mCopy, this.rtC);
    // soft particles read the depth of the previous target, never the bound one
    camera.layers.set(LAYER.FX); r.render(scene, camera);

    // bloom
    const b = this.bloom, d = this.mDown.uniforms, p = this.mUp.uniforms;
    let s = this.rtC;
    for (let i = 0; i < b.length; i++) {
      d.tSrc.value = s.texture; d.uPx.value.set(1 / s.width, 1 / s.height); d.uFirst.value = i ? 0 : 1;
      this._q(this.mDown, b[i]); s = b[i];
    }
    for (let i = b.length - 1; i > 0; i--) {
      p.tSrc.value = b[i].texture; p.uPx.value.set(1 / b[i].width, 1 / b[i].height); p.uK.value = .82;
      this._q(this.mUp, b[i - 1]);
    }
    // final
    const f = this.mFinal.uniforms, x = this.fx;
    u.uColor.value = this.rtC.texture; { const A = this.rtEye[this.eyeI], B = this.rtEye[this.eyeI ^= 1], e = this.mEye.uniforms; e.tOld.value = A.texture; e.uK.value = this.eyeK; this.eyeK = 1 - Math.exp(-(dt || .016) * 1.7); this._q(this.mEye, B); f.tEye.value = B.texture; }
    f.tBloom.value = b[0].texture; f.uSpeed.value = x.speed; { const h = x.haze, C = this.camera, v = f.uHaze.value; v.w = 0; if (h && h.k > .02) { const p = this._hz || (this._hz = new THREE.Vector3()); p.copy(h.p); const d = p.distanceTo(C.position); p.project(C); if (p.z < 1 && d > 1.5) v.set(p.x * .5 + .5, p.y * .5 + .5, h.r / (d * Math.tan(C.fov * Math.PI / 360) * 2), h.k * Math.min(1, d / 4)); } } f.uDamage.value = x.damage; f.uAb.value = x.aberration;
    f.uTrip.value = x.trip || 0; f.uFlashS.value = x.flash; f.uBlur.value = x.blurScale; f.uHelmet.value = x.helmet; f.uHoff.value.copy(x.helmOff); f.uTintF.value.set(x.tint.x, x.tint.y, x.tint.z, x.tintK); f.uView.value = x.view; f.uUnder.value = x.water; f.uFocus.value = x.focus;
    this._q(this.mFinal, null);
    this.prevVP.copy(this.vp);
    camera.layers.enableAll();
  }
}

/** 64^3 tiling Perlin-Worley volume for the clouds. R: base shape, G/B: erosion detail. */
export function makeCloudVolume(N = 64) {
  const data = new Uint8Array(N * N * N * 4);
  const mkW = (c) => { const p = new Float32Array(c * c * c * 3); for (let i = 0; i < p.length; i++) p[i] = Math.random(); return p; };
  const worley = (p, c, x, y, z) => {
    x *= c; y *= c; z *= c; const xi = x | 0, yi = y | 0, zi = z | 0; let m = 9;
    for (let k = -1; k < 2; k++) for (let j = -1; j < 2; j++) for (let i = -1; i < 2; i++) {
      const X = xi + i, Y = yi + j, Z = zi + k, o = (((Z + c) % c) * c * c + ((Y + c) % c) * c + ((X + c) % c)) * 3;
      const a = X + p[o] - x, b = Y + p[o + 1] - y, d = Z + p[o + 2] - z, q = a * a + b * b + d * d; if (q < m) m = q;
    }
    return 1 - Math.min(1, Math.sqrt(m));
  };
  const mkV = (c) => { const p = new Float32Array(c * c * c); for (let i = 0; i < p.length; i++) p[i] = Math.random(); return p; };
  const val = (p, c, x, y, z) => {
    x *= c; y *= c; z *= c; const xi = x | 0, yi = y | 0, zi = z | 0; let u = x - xi, v = y - yi, w = z - zi;
    u = u * u * (3 - 2 * u); v = v * v * (3 - 2 * v); w = w * w * (3 - 2 * w);
    const g = (i, j, k) => p[((zi + k) % c) * c * c + ((yi + j) % c) * c + ((xi + i) % c)];
    const L = (a, b, t) => a + (b - a) * t;
    return L(L(L(g(0, 0, 0), g(1, 0, 0), u), L(g(0, 1, 0), g(1, 1, 0), u), v), L(L(g(0, 0, 1), g(1, 0, 1), u), L(g(0, 1, 1), g(1, 1, 1), u), v), w);
  };
  const w1 = mkW(4), w2 = mkW(8), w3 = mkW(14), v1 = mkV(4), v2 = mkV(8), v3 = mkV(16);
  let o = 0;
  for (let k = 0; k < N; k++) for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
    const x = i / N, y = j / N, z = k / N;
    const a = worley(w1, 4, x, y, z), b = worley(w2, 8, x, y, z), c = worley(w3, 14, x, y, z);
    const p = val(v1, 4, x, y, z) * .55 + val(v2, 8, x, y, z) * .3 + val(v3, 16, x, y, z) * .15;
    const base = Math.min(1, Math.max(0, (p * .55 + a * .55 + b * .2) * 1.25 - .28));
    data[o++] = base * 255; data[o++] = b * 255; data[o++] = c * 255; data[o++] = 255;
  }
  const t = new THREE.Data3DTexture(data, N, N, N);
  t.wrapS = t.wrapT = t.wrapR = THREE.RepeatWrapping; t.minFilter = t.magFilter = THREE.LinearFilter; t.needsUpdate = true;
  return t;
}
