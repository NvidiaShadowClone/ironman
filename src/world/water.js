// Ocean and lake surface: refraction from the opaque pass, screen-space reflections, shoreline foam and interactive ripples.
import * as THREE from 'three';
import { G, SKY_FN, NOISE_FN, LAYER } from '../glsl.js';
import { LAKE, riverZ, RIVER_Y } from './terrain.js';
import { V } from '../util.js';

const RIP = 14;
export class Water {
  constructor(scene, pipe) {
    this.pipe = pipe; this.rip = Array.from({ length: RIP }, () => new THREE.Vector4(0, 0, -99, 0)); this.ri = 0;
    const u = this.u = { ...G, ...pipe.u, uRip: { value: this.rip }, uAmp: { value: 1 }, uWakeP: { value: new THREE.Vector4() }, uWakeD: { value: V(0, 0, 1) } };
    const mk = amp => new THREE.ShaderMaterial({
      uniforms: { ...u, uAmp: { value: amp } }, defines: { SSR: 18 }, side: THREE.DoubleSide,
      vertexShader: `uniform float uTime,uAmp,uRain;varying vec3 vW;varying float vH;
vec4 wv(vec2 p,vec2 d,float l,float a,float s){float k=6.2832/l,f=k*(dot(d,p)-s*uTime);return vec4(d.x*a*cos(f)*.6,a*sin(f),d.y*a*cos(f)*.6,0.);}
void main(){vec4 w=modelMatrix*vec4(position,1.);float dist=length(w.xyz-cameraPosition);float A=uAmp*(1.+uRain*1.3)*smoothstep(2600.,200.,dist);
 vec4 o=wv(w.xz,vec2(.8,.6),74.,.62,9.)+wv(w.xz,vec2(-.35,.94),43.,.38,7.)+wv(w.xz,vec2(.98,-.17),23.,.17,5.2)+wv(w.xz,vec2(.2,.98),12.5,.08,4.);
 w.xyz+=o.xyz*A;vH=o.y*A;vW=w.xyz;gl_Position=projectionMatrix*viewMatrix*w;}`,
      fragmentShader: `${SKY_FN}${NOISE_FN}
uniform sampler2D uNoise,uColor,uDepth;uniform mat4 uVP;uniform vec2 uRes;uniform float uNear,uFar,uAmp;uniform vec4 uRip[${RIP}];uniform vec4 uWakeP;uniform vec3 uWakeD;varying vec3 vW;varying float vH;
float linD(float z){return uNear*uFar/(uFar-z*(uFar-uNear));}
void main(){
 vec3 V=vW-cameraPosition;float dist=length(V);V/=dist;vec2 p=vW.xz;float t=uTime;
 vec2 a=texture2D(uNoise,p*.0043+t*vec2(.006,.004)).rg-.5,b=texture2D(uNoise,p*.017+t*vec2(-.011,.013)).gr-.5,c=texture2D(uNoise,p*.071+t*vec2(.031,-.022)).rg-.5,d=texture2D(uNoise,p*.27+t*vec2(-.06,.05)).gr-.5;
 float n1=smoothstep(1400.,150.,dist),n2=smoothstep(240.,20.,dist);
 vec2 s=a*.34+b*.30+c*.26*n1+d*.22*n2;s*=(.55+.45*uAmp)*(1.+uRain*.5);
 float foam=0.;
 for(int i=0;i<${RIP};i++){vec4 r=uRip[i];float age=t-r.z;if(age>7.||r.w<=0.)continue;vec2 q=p-r.xy;float l=length(q);float R=age*(9.+r.w*3.);
  float env=exp(-age*.75)*r.w*exp(-pow((l-R)*.16,2.));s+=q/max(l,.1)*cos((l-R)*1.15)*env*.55;foam+=env*smoothstep(.55,1.,cos((l-R)*1.15))*.4*exp(-age*1.4);}
 if(uWakeP.w>0.){vec2 q=p-uWakeP.xz;float al=dot(q,-uWakeD.xz),sd=abs(dot(q,vec2(-uWakeD.z,uWakeD.x)));     // downwash trench + V wake
  float tr=exp(-sd*sd*.05)*smoothstep(-6.,2.,al)*exp(-max(al,0.)*.012);float vw=exp(-pow((sd-max(al,0.)*.17-1.5)*.55,2.))*step(0.,al)*exp(-al*.009);
  float nn=texture2D(uNoise,p*.09+t*.05).b;foam+=(tr*.55+vw*.9)*uWakeP.w*smoothstep(.32,.62,nn);s+=vec2(-uWakeD.z,uWakeD.x)*sign(dot(q,vec2(-uWakeD.z,uWakeD.x)))*vw*.5*uWakeP.w;}
 if(uRain>.02&&dist<60.){vec2 g=p*1.3;vec2 id=floor(g);vec3 r=h23(id+floor(t*1.6+h21(id)*3.)*7.);float ph=fract(t*1.6+h21(id)*3.);vec2 q=fract(g)-r.xy;float l=length(q);s+=q/max(l,.02)*sin((l-ph*.6)*42.)*smoothstep(.09,0.,abs(l-ph*.6))*(1.-ph)*.5*uRain;}
 vec3 N=normalize(vec3(-s.x,1.,-s.y));bool under=cameraPosition.y<vW.y;if(under)N=-N;
 vec2 uv=gl_FragCoord.xy/uRes;float zv=gl_FragCoord.z;float me=linD(zv);
 float d0=linD(texture2D(uDepth,uv).r)-me;
 vec2 ru=uv+N.xz*vec2(.045,.06)*clamp(d0*.12,0.,1.)*clamp(20./dist,.1,1.);float dz=texture2D(uDepth,ru).r;float dd=linD(dz)-me;if(dd<0.){ru=uv;dd=d0;}
 vec3 refr=texture2D(uColor,ru).rgb;float path=max(dd,0.);
 float light=dot(uKeyCol,vec3(.3,.5,.2))*max(uKeyDir.y,.08)+dot(uZenith,vec3(.7));
 vec3 deep=vec3(.006,.050,.068)*light*1.15+vec3(.0,.05,.045)*light*max(vH,0.)*.5;
 vec3 body=mix(deep,refr,exp(-path*vec3(.42,.12,.085)));
 vec3 R=reflect(V,N);R.y=abs(R.y);vec3 sky=skyColor(R);
 #if SSR>0
 if(!under&&dist<5200.){float st=max(1.5,dist*.02),q=st*(.5+h21(gl_FragCoord.xy));vec3 rr=normalize(R*vec3(1.,1.,1.));
  for(int i=0;i<SSR;i++){vec4 cp=uVP*vec4(vW+rr*q,1.);if(cp.w<=0.)break;vec2 su=cp.xy/cp.w*.5+.5;if(su.x<0.||su.x>1.||su.y>1.||su.y<0.)break;
   float z=texture2D(uDepth,su).r;float df=cp.w-linD(z);
   if(z<1.&&df>0.&&df<st*2.6+q*.12){vec3 hc=min(texture2D(uColor,su).rgb,vec3(8.));float e=smoothstep(0.,.08,su.x)*smoothstep(1.,.92,su.x)*smoothstep(1.,.88,su.y);sky=mix(sky,hc,e*.92);break;}
   q+=st;st*=1.22;}}
 #endif
 float F=.02+.98*pow(1.-max(dot(-V,N),0.),5.);F=min(F,.85);if(under)F=.05;
 vec3 col=mix(body,sky,F);
 // sun / moon glitter
 vec3 H=normalize(uKeyDir-V);float nh=max(dot(N,H),0.);float gl=mix(900.,120.,smoothstep(50.,2500.,dist));col+=uKeyCol*pow(nh,gl)*gl*.012*(1.-uCover*.55);
 // foam
 float fn=texture2D(uNoise,p*.05+t*.012).r*.6+texture2D(uNoise,p*.21-t*.02).b*.5;
 float shore=smoothstep(3.2,0.,d0*max(-V.y,.12)*2.2)*smoothstep(.38,.62,fn+.12*sin(t*.9+d0*1.7));
 float crest=smoothstep(.62,1.15,vH*.8+fn*.55)*smoothstep(900.,60.,dist);
 foam=clamp(foam+shore*.85+crest*.4,0.,1.);
 col=mix(col,vec3(.75,.82,.86)*(light*.62+.012),foam);
 gl_FragColor=vec4(applyFog(col,cameraPosition,vW),1.);}`,
    });
    // radial grid: dense by the camera, reaching the horizon
    const R = 90, S = 120, pos = [], idx = [];
    for (let i = 0; i <= R; i++) { const r = i === 0 ? 0 : 3 * Math.pow(26000 / 3, (i - 1) / (R - 1)); for (let j = 0; j < S; j++) { const a = (j / S) * Math.PI * 2; pos.push(Math.cos(a) * r, 0, Math.sin(a) * r); } }
    for (let i = 0; i < R; i++) for (let j = 0; j < S; j++) { const a = i * S + j, b = i * S + (j + 1) % S; idx.push(a, b, a + S, b, b + S, a + S); }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx);
    this.sea = new THREE.Mesh(g, mk(1)); this.sea.frustumCulled = false; this.sea.layers.set(LAYER.WATER); scene.add(this.sea);
    this.lake = new THREE.Mesh(new THREE.CircleGeometry(LAKE.r + 55, 64).rotateX(-Math.PI / 2), mk(.12)); this.lake.position.set(LAKE.x, LAKE.y, LAKE.z); this.lake.layers.set(LAYER.WATER); scene.add(this.lake);
    { const p = [], ix = []; let k = 0; for (let x = -7130; x <= -2880; x += 10, k += 5) { for (let j = -2; j <= 2; j++) p.push(x, 0, riverZ(x) + j * 42); if (k) for (let j = 0; j < 4; j++) { const a = k - 5 + j; ix.push(a, a + 1, a + 5, a + 1, a + 6, a + 5); } }
      const rg = new THREE.BufferGeometry(); rg.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); rg.setIndex(ix); rg.computeBoundingSphere(); this.river = new THREE.Mesh(rg, this.lake.material); this.river.position.y = RIVER_Y; this.river.layers.set(LAYER.WATER); scene.add(this.river); }
  }
  setSSR(n) { for (const m of [this.sea.material, this.lake.material]) { m.defines.SSR = n; m.needsUpdate = true; } }
  ripple(x, z, k = 1) { this.rip[this.ri].set(x, z, G.uTime.value, k); this.ri = (this.ri + 1) % RIP; }
  wake(p, dir, k) { this.u.uWakeP.value.set(p.x, p.y, p.z, k); if (dir) this.u.uWakeD.value.copy(dir); }
  update(cam) { this.sea.position.set(Math.round(cam.x / 4) * 4, 0, Math.round(cam.z / 4) * 4); }
}
