// Analytic world height field + quadtree-streamed terrain mesh.
// Layout (metres): city at the origin, ocean to +Z, mountains to -Z, canyons to +X, forest to -X.
import * as THREE from 'three';
import { noise, fbm, ridged, smooth, lerp, clamp, V } from '../util.js';
import { patch, NOISE_FN } from '../glsl.js';

export const PITCH = 130, ROAD = 24;
export const CITY = { x0: -14, x1: 14, z0: -14, z1: 9, y: 8 };      // block index range and street level
export const HANGAR = { x: -2620, z: 1180, y: 142 };
export const LAKE = { x: -1500, z: -3350, r: 300, y: 62 };
export const BRIDGE = { x: 2 * PITCH, z0: 1000, z1: 2900, deck: 40 };
/** Flattened building pads: outposts and landmarks. */
export const PADS = [
  { id: 'hangar', x: HANGAR.x, z: HANGAR.z, r: 88, f: 22, h: HANGAR.y },
  { id: 'canyon', x: 4700, z: -900, r: 230, f: 160, h: 34 },
  { id: 'peak', x: 1500, z: -5200, r: 170, f: 220, h: 780 },
  { id: 'island', x: 3300, z: 4300, r: 430, f: 260, h: 16 },
  { id: 'forest', x: -4600, z: -1100, r: 150, f: 140, h: 120 },
  { id: 'isle', x: BRIDGE.x, z: 3080, r: 170, f: 200, h: 20 },
];

/** Canyon-run gorge: a fixed winding course carved through the mesas, stored as a coarse distance field. */
const GORGE_PTS = [[3180, 330], [3560, 90], [3820, -260], [3700, -640], [3880, -1060], [4060, -1480], [4480, -1740], [4960, -1600], [5340, -1760], [5640, -1420], [5480, -1000], [5580, -560], [5310, -200], [4900, -20], [4480, 40], [4210, 330], [4420, 640]];
const gorgeCurve = new THREE.CatmullRomCurve3(GORGE_PTS.map(p => V(p[0], 0, p[1])), false, 'centripetal');
/** n evenly spaced points along the gorge floor centre line. */
export const gorgePath = n => gorgeCurve.getSpacedPoints(n - 1);
const GF = { x0: 2700, z0: -2240, s: 20, nx: 176, nz: 170 };
{
  const L = gorgeCurve.getSpacedPoints(150), n = GF.nx * GF.nz; GF.d = new Float32Array(n); GF.u = new Float32Array(n);
  for (let j = 0, k = 0; j < GF.nz; j++) for (let i = 0; i < GF.nx; i++, k++) {
    const x = GF.x0 + i * GF.s, z = GF.z0 + j * GF.s; let b = 1e18, u = 0;
    for (let q = 0; q < 150; q++) { const A = L[q], dx = L[q + 1].x - A.x, dz = L[q + 1].z - A.z, t = clamp(((x - A.x) * dx + (z - A.z) * dz) / (dx * dx + dz * dz)), ex = x - A.x - dx * t, ez = z - A.z - dz * t, e = ex * ex + ez * ez; if (e < b) { b = e; u = (q + t) / 150; } }
    GF.d[k] = Math.sqrt(b); GF.u[k] = u;
  }
}
const gorgeAt = (A, x, z) => { const fx = (x - GF.x0) / GF.s, fz = (z - GF.z0) / GF.s, i = Math.floor(fx), j = Math.floor(fz); if (i < 0 || j < 0 || i >= GF.nx - 1 || j >= GF.nz - 1) return A === GF.d ? 1e9 : 0; const a = fx - i, b = fz - j, k = j * GF.nx + i; return lerp(lerp(A[k], A[k + 1], a), lerp(A[k + GF.nx], A[k + GF.nx + 1], a), b); };

const shoreAt = x => 1420 + noise(x / 900, 3.3) * 170 + noise(x / 260, 9.1) * 40;
const ANY = V();

/** Terrain height without the building colliders. */
export function height(x, z) {
  const cityD = Math.max(Math.abs(x) - 1960, Math.abs(z + 320) - 1640);     // <0 inside the city slab
  if (cityD < -20) return CITY.y;
  const d = shoreAt(x) - z;                                                 // inland distance
  let h = d < 0 ? Math.max(-75, d * .16 - 2) : lerp(-2, 9, smooth(0, 90, d));
  if (d > 0) {
    const inland = smooth(40, 900, d);
    h += (fbm(x / 1300, z / 1300, 5) * 120 + 42) * inland;
    // western forest hills
    const w = smooth(2000, 4200, -x);
    if (w > 0) h += w * inland * (90 + fbm(x / 900 + 7, z / 900, 5) * 230);
    // northern mountain range
    const m = smooth(2500, 5600, -z + noise(x / 1700, z / 1700) * 900);
    if (m > 0) h += m * (ridged(x / 2600 + 3.1, z / 2600, 8) * 1700 - 150 + ridged(x / 420, z / 420, 4) * 150 - 70 + fbm(x / 90, z / 90, 3) * 18);
    // eastern canyon lands: terraced mesas cut by winding gorges
    const c = smooth(2500, 3500, x + noise(z / 800, 4) * 300) * (1 - smooth(2600, 3900, -z)) * smooth(0, 700, d);
    if (c > 0) {
      const wx = x + fbm(x / 700, z / 700, 3) * 420, wz = z + fbm(x / 700 + 40, z / 700, 3) * 420;
      const g = Math.min(Math.abs(noise(wx / 1150, wz / 1150)), Math.abs(noise(wx / 1500 + 20, wz / 800 + 9)) * 1.25);
      const e = smooth(.05, .24, g + fbm(x / 120, z / 120, 3) * .03);
      let H = 330 + fbm(x / 1500, z / 1500, 3) * 260; H *= e;
      const step = 46, k = H / step, fl = Math.floor(k); H = (fl + smooth(.55, 1, k - fl)) * step;       // strata
      h = lerp(h, 22 + H + fbm(x / 60, z / 60, 3) * 7, c);
      const gd = gorgeAt(GF.d, x, z);
      if (gd < 420) {
        const w = lerp(74, 34, gorgeAt(GF.u, x, z)), q = gd + fbm(x / 70, z / 70, 3) * 20;
        const rim = 150 + noise(x / 340, z / 340) * 46 + fbm(x / 60, z / 60, 3) * 8, raised = lerp(Math.max(h, rim), h, smooth(190, 420, gd));
        const t = clamp((q - w) / 74) * 4, f = Math.min(3, Math.floor(t)), cut = (f + smooth(.5, 1, t - f)) / 4;     // stepped strata walls
        h = lerp(h, lerp(24 + fbm(x / 60, z / 60, 3) * 5, raised, cut), Math.min(1, c * 1.6));
      }
    }
  }
  // offshore islands
  const isl = (ix, iz, r, top) => {
    const q = 1 - Math.hypot(x - ix, z - iz) / (r * (1 + noise(x / 420, z / 420) * .4));
    if (q > -.6) h = Math.max(h, lerp(-60, top * (1 + fbm(x / 300, z / 300, 4)), smooth(-.6, .75, q)));
  };
  if (d < 100) { isl(260, 3250, 620, 95); isl(3300, 4300, 1050, 60); isl(-2100, 4200, 700, 300); isl(-4300, 3300, 420, 160); }
  // headland that carries the hangar
  const hd = Math.hypot((x - HANGAR.x) * .8, z - HANGAR.z);
  if (hd < 620) h = lerp(h, 142 + fbm(x / 90, z / 90, 4) * 34, smooth(210, 120, hd + noise(x / 50, z / 50) * 34));
  // waterfall basin: steep cirque with a lake
  const ld = Math.hypot(x - LAKE.x, z - LAKE.z);
  if (ld < 900) {
    const rim = smooth(LAKE.r - 25, LAKE.r + 40, ld + noise(x / 60, z / 60) * 26);
    const wall = lerp(260, 88, smooth(-240, 160, z - LAKE.z)) + fbm(x / 110, z / 110, 4) * 40;
    h = lerp(lerp(LAKE.y - 22 * smooth(LAKE.r, 80, ld) - 2, wall, rim), h, smooth(430, 880, ld));
  }
  for (const p of PADS) {
    const q = Math.hypot(x - p.x, z - p.z);
    if (q < p.r + p.f) h = lerp(p.h, h, smooth(p.r, p.r + p.f, q));
  }
  if (cityD < 420) h = lerp(CITY.y, h, smooth(-20, 420, cityD) * (d < 260 ? smooth(-20, 60, cityD) : 1));
  if (d < 60 && cityD < 0) h = CITY.y;
  return h;
}

/** Surface water level under a point (ocean = 0, mountain lake). */
export const waterAt = (x, z) => (Math.hypot(x - LAKE.x, z - LAKE.z) < LAKE.r + 40 ? LAKE.y : 0);
export function normalAt(x, z, out = ANY, e = 2) {
  return out.set(height(x - e, z) - height(x + e, z), 2 * e, height(x, z - e) - height(x, z + e)).normalize();
}
export const inCity = (x, z) => x > CITY.x0 * PITCH && x < CITY.x1 * PITCH && z > CITY.z0 * PITCH && z < CITY.z1 * PITCH;

const RES = 32;     // quads per chunk side
const MIN = 256, ROOT = 8192;

export function terrainMaterial() {
  const m = new THREE.MeshStandardMaterial({ roughness: .95, metalness: 0 });
  return patch(m, sh => {
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vW;varying vec3 vN2;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvW=(modelMatrix*vec4(position,1.)).xyz;vN2=normal;');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', `#include <common>
varying vec3 vW;varying vec3 vN2;uniform sampler2D uNoise;${NOISE_FN}
float aal(float d,float w){float f=fwidth(d);return 1.-smoothstep(w-f,w+f,d);}
float gRough;vec3 gEmit;float gBump;`)
      .replace('#include <color_fragment>', `#include <color_fragment>
{ vec3 n=normalize(vN2);float sl=1.-n.y;vec3 p=vW;float dist=length(cameraPosition-p);
  vec4 a=texture2D(uNoise,p.xz*.0011),b=texture2D(uNoise,p.xz*.013),c=texture2D(uNoise,p.xz*.11);
  vec3 bl=abs(n);bl/=bl.x+bl.y+bl.z;
  vec4 r1=texture2D(uNoise,p.zy*vec2(.02,.035))*bl.x+texture2D(uNoise,p.xy*vec2(.02,.035))*bl.z+b*bl.y;
  vec4 r2=texture2D(uNoise,p.zy*.14)*bl.x+texture2D(uNoise,p.xy*.14)*bl.z+c*bl.y;
  float mid=b.r*.6+a.g*.4;float fine=mix(c.b,.5,smoothstep(120.,900.,dist));
  float desert=smoothstep(2500.,3400.,p.x+(a.r-.5)*900.)*(1.-smoothstep(2700.,3900.,-p.z));
  // ground cover
  vec3 grass=mix(vec3(.050,.082,.022),vec3(.115,.125,.040),mid)*(.65+.7*fine);
  vec3 floorC=mix(vec3(.030,.042,.016),vec3(.075,.062,.034),c.r);
  float woods=smoothstep(.42,.58,a.r*.7+b.g*.3);
  vec3 col=mix(grass,floorC,woods*.75);
  vec3 rock=mix(vec3(.105,.098,.092),vec3(.245,.232,.215),r1.r)*(.55+.9*r2.b);
  float strat=sin(p.y*.42+r1.g*5.)*.5+.5;float st2=texture2D(uNoise,vec2(p.y*.011,.3)).r;
  vec3 red=mix(vec3(.30,.115,.050),vec3(.52,.29,.155),strat*.6+st2*.5)*(.6+.75*r2.b);
  vec3 sand=mix(vec3(.40,.30,.185),vec3(.52,.42,.28),mid)*(.8+.4*fine);
  rock=mix(rock,red,desert);col=mix(col,mix(sand*vec3(.95,.66,.48),vec3(.24,.2,.11),smoothstep(.55,.7,b.g)*.6),desert);
  float rk=smoothstep(.20,.38,sl+(r1.b-.5)*.22);
  float alt=p.y+(a.g-.5)*260.+(b.r-.5)*90.;
  col=mix(col,rock*.9,smoothstep(420.,760.,alt)*(1.-desert)*.85);
  col=mix(col,rock,rk);
  float snow=smoothstep(760.,1020.,alt)*(1.-smoothstep(.34,.6,sl))*(1.-desert);
  col=mix(col,vec3(.80,.85,.93)*(.85+.2*fine),snow);
  // shoreline
  float beach=(1.-smoothstep(4.,9.,p.y+(b.r-.5)*4.))*(1.-smoothstep(.12,.3,sl));
  float wetS=1.-smoothstep(.2,1.8,p.y);
  col=mix(col,sand*mix(1.,.5,wetS),beach);
  if(p.y<0.)col*=.7;
  gRough=mix(.96,.55,snow*.6);gEmit=vec3(0.);{float fp=length(fwidth(p));gBump=r2.b*.55*(1.-smoothstep(.015,.12,fp))+r1.r*1.5*(1.-smoothstep(.12,.9,fp));}
  // --- city streets, drawn analytically so they stay crisp at any altitude ---
  float ex=max(abs(p.x)-${(CITY.x1 * PITCH + ROAD / 2).toFixed(1)},max(p.z-${(CITY.z1 * PITCH + ROAD / 2).toFixed(1)},${(CITY.z0 * PITCH - ROAD / 2).toFixed(1)}-p.z));
  if(ex<0.&&p.y<12.&&sl<.02){
    vec2 g=p.xz/${PITCH}.;vec2 id=floor(g+.5);vec2 q=(g-id)*${PITCH}.;vec2 aq=abs(q);     // distance to road centre lines
    float road=max(aal(aq.x,12.),aal(aq.y,12.));
    float inter=aal(aq.x,12.)*aal(aq.y,12.);
    vec2 cell=floor(g);vec2 cq=fract(g)*${PITCH}.;float hh=h21(cell+3.);
    // block interior: paving, plazas, parks
    vec2 slab=fract(cq/2.5);float lod=1.-smoothstep(60.,260.,dist);
    float joint=max(step(.97,slab.x),step(.97,slab.y))*lod;
    vec3 pave=mix(vec3(.21,.205,.20),vec3(.30,.29,.28),b.r)*(.85+.3*fine)*(1.-.35*joint);
    bool park=(cell.x>=-3.&&cell.x<=0.&&cell.y>=3.&&cell.y<=4.)||hh>.955;
    if(park){vec3 gr=mix(vec3(.045,.085,.022),vec3(.085,.125,.035),b.g)*(.7+.6*fine);
      float e=min(min(cq.x,${PITCH}.-cq.x),min(cq.y,${PITCH}.-cq.y));
      float path=smoothstep(.05,.03,abs(b.r-.5+sin(p.x*.04)*.04));pave=mix(gr,vec3(.32,.28,.22),path);pave=mix(vec3(.25),pave,smoothstep(16.,17.,e));}
    vec3 asp=mix(vec3(.056,.057,.060),vec3(.092,.092,.094),b.g)*(.75+.5*fine);
    asp*=1.-.25*smoothstep(.6,.75,b.r);
    // markings
    float along=aq.x<12.?p.z:p.x,ac=aq.x<12.?aq.x:aq.y;float mk=0.;
    float nearI=min(aq.x<12.?aq.y:aq.x,999.);
    if(inter<.5){
      float yl=aal(abs(ac-.28),.09)*step(18.,nearI);
      float dash=aal(abs(ac-4.4),.10)*step(.5,fract(along/9.))*step(20.,nearI);
      float edge=aal(abs(ac-8.8),.07)*step(18.,nearI);
      float cw=step(13.4,nearI)*step(nearI,16.6)*step(.5,fract(ac/1.3))*step(ac,10.6);
      float stop=step(17.4,nearI)*step(nearI,17.9)*step(ac,8.8);
      mk=max(max(dash,edge*.7),max(cw,stop));
      asp=mix(asp,vec3(.62,.43,.06)*(.7+.4*fine),yl);}
    asp=mix(asp,vec3(.58)*(.65+.5*fine),mk);
    float curb=(aal(abs(min(aq.x,aq.y)-12.),.16))*(1.-inter)*step(12.-.3,max(aq.x,aq.y));
    col=mix(pave,asp,road);col=mix(col,vec3(.36),curb*.7);
    float ao=1.;
    gRough=mix(.85,mix(.82,.7,b.r),road);gBump=mix(fine*.15,fine*.3,road);
    // puddles + wet sheen
    float pud=smoothstep(.50,.62,b.r*.6+a.g*.45)*uWet;
    gRough=mix(gRough,mix(.38,.05,pud),uWet);col*=mix(1.,.55,uWet);gBump*=1.-pud;
    // street-lamp pools (lamps sit every ${PITCH / 3 | 0} m, 13.5 m off the centre line)
    if(uNight>.01){
      vec2 lp=vec2(${(PITCH / 3).toFixed(3)});
      vec2 dA=vec2(aq.x-10.5,abs(fract(p.z/lp.y)-.5)*lp.y);vec2 dB=vec2(aq.y-10.5,abs(fract(p.x/lp.x)-.5)*lp.x);
      float gl=1./(1.+dot(dA,dA)*.018)+1./(1.+dot(dB,dB)*.018);
      gl=mix(gl,.62,smoothstep(500.,2600.,dist)*(1.-road*.4));
      vec3 lc=mix(vec3(1.,.62,.28),vec3(.75,.85,1.),step(.72,h21(id+9.)));
      gEmit=col*lc*gl*1.5*uNight+lc*pud*gl*.02*uNight;}
  } else { gRough=mix(gRough,gRough*.72,uWet);col*=mix(1.,.7,uWet); }
  diffuseColor.rgb=col; }`)
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor=gRough;')
      .replace('#include <normal_fragment_maps>', `{ float fd=length(vFogV);float k=1.1;float hB=gBump*k;
  vec3 dpx=dFdx(-vViewPosition),dpy=dFdy(-vViewPosition);float hx=dFdx(hB),hy=dFdy(hB);
  vec3 R1=cross(dpy,normal),R2=cross(normal,dpx);float dt=dot(dpx,R1);
  vec3 gr=sign(dt)*(hx*R1+hy*R2);vec3 nb=abs(dt)*normal-gr*(1.-smoothstep(900.,4500.,fd))*.6;float nl=dot(nb,nb);if(nl>1e-20&&abs(dt)>1e-10)normal=nb/sqrt(nl); }`)
      .replace('#include <emissivemap_fragment>', 'totalEmissiveRadiance+=gEmit;');
  }, 'terrain');
}

export class Terrain {
  constructor(scene) {
    this.scene = scene; this.mat = terrainMaterial(); this.live = new Map(); this.queue = []; this.lod = 1.3; this.pool = [];
    const idx = [], n = RES + 3;         // +skirt ring
    for (let j = 0; j < n - 1; j++) for (let i = 0; i < n - 1; i++) { const a = j * n + i; idx.push(a, a + n, a + 1, a + 1, a + n, a + n + 1); }
    this.index = new THREE.BufferAttribute(new Uint16Array(idx), 1);
    this.H = new Float32Array((RES + 5) * (RES + 5));
    this.built = 0;
  }
  _build(x, z, size) {
    const s = size / RES, m = RES + 5, H = this.H;
    for (let j = 0; j < m; j++) for (let i = 0; i < m; i++) H[j * m + i] = height(x + (i - 2) * s, z + (j - 2) * s);
    const n = RES + 3, mesh = this.pool.pop() || this._mesh(n);
    const P = mesh.geometry.attributes.position, N = mesh.geometry.attributes.normal; let lo = 1e9, hi = -1e9;
    const skirt = size * .035 + 3;
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
      const sk = i === 0 || j === 0 || i === n - 1 || j === n - 1;
      const ii = clamp(i, 1, n - 2), jj = clamp(j, 1, n - 2), k = (jj + 1) * m + ii + 1;
      const h = H[k], y = sk ? h - skirt : h, o = j * n + i;
      P.setXYZ(o, (ii - 1) * s, y, (jj - 1) * s);
      const nx = H[k - 1] - H[k + 1], nz = H[k - m] - H[k + m], l = 1 / Math.hypot(nx, 2 * s, nz);
      N.setXYZ(o, nx * l, 2 * s * l, nz * l);
      if (h < lo) lo = h; if (h > hi) hi = h;
    }
    P.needsUpdate = N.needsUpdate = true;
    mesh.geometry.boundingSphere = new THREE.Sphere(V(size / 2, (lo + hi) / 2, size / 2), Math.hypot(size * .71, (hi - lo) / 2 + skirt));
    mesh.position.set(x, 0, z); mesh.visible = true; mesh.updateMatrix(); mesh.updateMatrixWorld(true);
    return mesh;
  }
  _mesh(n) {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(n * n * 3), 3));
    g.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(n * n * 3), 3));
    g.setIndex(this.index);
    const m = new THREE.Mesh(g, this.mat); m.receiveShadow = true; m.castShadow = true; m.matrixAutoUpdate = false; this.scene.add(m); return m;
  }
  _want(x, z, size, cx, cy, cz, out) {
    const dx = Math.max(Math.abs(cx - x - size / 2) - size / 2, 0), dz = Math.max(Math.abs(cz - z - size / 2) - size / 2, 0);
    const d = Math.hypot(dx, dz, Math.max(0, cy - 400) * .8);
    if (size > MIN && d < size * this.lod) {
      const h = size / 2; for (let j = 0; j < 2; j++) for (let i = 0; i < 2; i++) this._want(x + i * h, z + j * h, h, cx, cy, cz, out);
    } else out.push([x, z, size, d]);
  }
  /** Budgeted streaming: builds at most `budget` ms of chunks per frame. */
  update(p, budget = 2.2) {
    const want = []; const R = 2, rx = Math.floor(p.x / ROOT), rz = Math.floor(p.z / ROOT);
    for (let j = -R; j <= R; j++) for (let i = -R; i <= R; i++) this._want((rx + i) * ROOT, (rz + j) * ROOT, ROOT, p.x, p.y, p.z, want);
    want.sort((a, b) => a[3] - b[3]);
    const keep = new Set(), t0 = performance.now(); let missing = 0;
    for (const w of want) {
      const k = w[0] + ',' + w[1] + ',' + w[2]; keep.add(k);
      if (!this.live.has(k)) {
        if (performance.now() - t0 < budget) { const m = this._build(w[0], w[1], w[2]); this.live.set(k, { m, w }); this.built++; }
        else missing++;
      }
    }
    // keep a stale chunk on screen until everything that replaces it exists
    if (!missing) for (const [k, c] of this.live) if (!keep.has(k)) { c.m.visible = false; this.pool.push(c.m); this.live.delete(k); }
    else c.m.position.y = 0;
    this.missing = missing;
  }
  prime(p) { this.update(p, 1e9); }
}
