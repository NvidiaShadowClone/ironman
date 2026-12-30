// Ground, rock and bark PBR sets (albedo, normal, AO + roughness + height), kept in three texture arrays.
import * as THREE from 'three';
import { G } from '../glsl.js';

const SETS = ['lime', 'moss', 'litter', 'grass', 'gravel', 'sandst', 'sand', 'bark'], S = 512;
/** Mean linear albedo of each set: the shader multiplies by albedo / mean, so the large-scale colouring stays in charge. */
const MEAN = [[.363, .347, .300], [.199, .222, .120], [.164, .134, .054], [.120, .170, .049], [.270, .253, .220], [.405, .216, .118], [.497, .392, .255], [.166, .137, .093]];
const url = f => globalThis.ARC_ASSETS?.[f] || new URL(`../../assets/env/${f}`, import.meta.url).href;
const array = (data, size, srgb) => { const t = new THREE.DataArrayTexture(data, size, size, SETS.length); t.format = THREE.RGBAFormat; t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.magFilter = THREE.LinearFilter; t.minFilter = size > 1 ? THREE.LinearMipmapLinearFilter : THREE.LinearFilter; t.generateMipmaps = size > 1; t.anisotropy = 8; t.needsUpdate = true; return t; };
const enc = v => Math.round(255 * (v < .0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - .055));
const flat = f => new Uint8Array(SETS.flatMap((_, i) => f(i)));
// neutral stand-ins, used until the maps arrive (or for good, if they cannot be read)
G.uPA = { value: array(flat(i => [...MEAN[i].map(enc), 255]), 1, true) };
G.uPN = { value: array(flat(() => [128, 128, 255, 255]), 1) };
G.uPO = { value: array(flat(() => [255, 220, 128, 255]), 1) };
G.uDet = { value: 700 };

export async function loadPBR() {
  const cv = document.createElement('canvas'); cv.width = cv.height = S; const c = cv.getContext('2d', { willReadFrequently: true }), out = {};
  const img = f => new Promise((ok, no) => { const i = new Image(); i.onload = () => ok(i); i.onerror = () => no(new Error('missing ' + f)); i.src = url(f); });
  try {
    for (const [k, u] of [['a', 'uPA'], ['n', 'uPN'], ['o', 'uPO']]) {
      const im = await Promise.all(SETS.map(s => img(`${s}_${k}.jpg`))), d = new Uint8Array(S * S * 4 * SETS.length);
      im.forEach((m, i) => { c.drawImage(m, 0, 0, S, S); d.set(c.getImageData(0, 0, S, S).data, i * S * S * 4); }); out[u] = array(d, S, k === 'a');
    }
  } catch (e) { console.warn('surface maps not loaded, using flat colour', e.message); return false; }
  for (const u in out) { G[u].value.dispose(); G[u].value = out[u]; } return true;
}

export const SET = { lime: 0, moss: 1, litter: 2, grass: 3, gravel: 4, sandst: 5, sand: 6, bark: 7 };
/** Srf accumulates weighted layers; higher texels win where two layers meet. finish() fades everything out with distance. */
export const PBR = /* glsl */`
uniform highp sampler2DArray uPA,uPN,uPO;uniform float uDet;
const vec3 PM[8]=vec3[8](${MEAN.map(m => `vec3(${m.map(v => v.toFixed(3))})`).join(',')});
struct Srf{vec3 a;vec3 g;vec2 o;float w;};
Srf srf0(){return Srf(vec3(0.),vec3(0.),vec2(0.),0.);}
void lay(inout Srf s,float w,int L,vec2 uv,vec2 dx,vec2 dy,vec3 U,vec3 V){
 vec3 q=vec3(uv,float(L));vec3 a=textureGrad(uPA,q,dx,dy).rgb/PM[L],n=textureGrad(uPN,q,dx,dy).xyz*2.-1.,o=textureGrad(uPO,q,dx,dy).rgb;vec2 g=vec2(n.x,-n.y)/max(n.z,.35);
 if(uDet>300.){vec3 q2=vec3(uv*.187+vec2(.37,.61),float(L));vec2 ex=dx*.187,ey=dy*.187;vec3 n2=textureGrad(uPN,q2,ex,ey).xyz*2.-1.,o2=textureGrad(uPO,q2,ex,ey).rgb;a*=mix(vec3(1.),textureGrad(uPA,q2,ex,ey).rgb/PM[L],.50);g=g*.8+vec2(n2.x,-n2.y)/max(n2.z,.35)*.55;o.r*=mix(1.,o2.r,.6);}
 float k=w*(.12+o.b*o.b);s.a+=a*k;s.g+=(U*g.x+V*g.y)*k;s.o+=o.rg*k;s.w+=k;}
/* side projections for anything steep; stays upright so strata and flutes read correctly */
void walls(inout Srf s,float w,int L,vec3 p,vec3 n,float sc){
 p.y+=(texture2D(uNoise,p.xz*.0017).g-.5)*26.*smoothstep(.3,.08,sc);vec2 b=n.xz*n.xz;b/=max(b.x+b.y,1e-4);vec3 dx=dFdx(p)*sc,dy=dFdy(p)*sc;p*=sc;
 if(b.x>.03)lay(s,w*b.x,L,p.zy,dx.zy,dy.zy,vec3(0.,0.,1.),vec3(0.,1.,0.));
 if(b.y>.03)lay(s,w*b.y,L,p.xy+.43,dx.xy,dy.xy,vec3(1.,0.,0.),vec3(0.,1.,0.));}
void ground(inout Srf s,float w,int L,vec3 p,float sc){lay(s,w,L,p.xz*sc,dFdx(p.xz)*sc,dFdy(p.xz)*sc,vec3(1.,0.,0.),vec3(0.,0.,1.));}
void finish(inout Srf s,float d){float f=1.-smoothstep(uDet*.45,uDet,d);if(s.w<1e-5)f=0.;float i=1./max(s.w,1e-5);s.a=mix(vec3(1.),s.a*i,f);s.g*=i*f;s.o=mix(vec2(1.,.92),s.o*i,f);}
vec3 bumpN(vec3 n,vec3 g,float k){vec3 v=(viewMatrix*vec4(g,0.)).xyz;return normalize(n+(v-n*dot(v,n))*k);}
`;
/** Lighting side of the AO map: full strength on ambient and reflections, a touch on direct light in deep crevices. */
export const AO_FRAG = '#include <aomap_fragment>\nreflectedLight.indirectDiffuse*=mix(1.,gAO,.85);reflectedLight.indirectSpecular*=gAO*gAO*.45;reflectedLight.directDiffuse*=mix(1.,gAO,.35);reflectedLight.directSpecular*=gAO;';
