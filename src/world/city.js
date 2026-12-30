// Procedural city: every building is composed from instanced parts sharing one facade shader.
import * as THREE from 'three';
import { rng, noise, weld, V, clamp, smooth, mergeGeos, TAU } from '../util.js';
import { patch, NOISE_FN, LAYER, fxMat, G } from '../glsl.js';
import { oak, sharedLeaf } from './foliage.js';
import { CITY, SOUTH, DISTRICTS, PITCH, ROAD, height, BRIDGE } from './terrain.js';
import { Tower, TOWER } from './tower.js';

const box = (() => { const g = new THREE.BoxGeometry(1, 1, 1); g.translate(0, .5, 0); g.deleteAttribute('uv'); return g; })();
const cyl = (() => { const g = new THREE.CylinderGeometry(.5, .5, 1, 28, 1); g.translate(0, .5, 0); g.deleteAttribute('uv'); return g; })();

export function facadeMaterial(round) {
  const m = new THREE.MeshStandardMaterial({ roughness: .8, metalness: 0 });
  return patch(m, sh => {
    sh.vertexShader = sh.vertexShader.replace('#include <common>', `#include <common>
attribute vec4 aS;attribute vec3 aC;varying vec3 vL,vON,vSc,vCol,vW;varying vec4 vS;`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>
vSc=vec3(length(instanceMatrix[0].xyz),length(instanceMatrix[1].xyz),length(instanceMatrix[2].xyz));
vL=position*vSc;vON=normal;vS=aS;vCol=aC;vW=(modelMatrix*instanceMatrix*vec4(position,1.)).xyz;`);
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', `#include <common>
varying vec3 vL,vON,vSc,vCol,vW;varying vec4 vS;uniform sampler2D uNoise;${NOISE_FN}
float fR,fM;vec3 fE;vec3 fTilt;`)
      .replace('#include <color_fragment>', `#include <color_fragment>
{ float dist=length(cameraPosition-vW);vec3 col=vCol;fR=.85;fM=0.;fE=vec3(0.);fTilt=vec3(0.);
  float kind=floor(vS.x+.5),seed=vS.y,lit=vS.z;
  vec4 nz=texture2D(uNoise,vec2(vL.x+vL.z,vL.y)*.021+seed);
  if(kind>8.5&&!(vON.y>.5&&min(vSc.x,vSc.z)>7.)){ // plain structure: x=9 painted metal, 10 emissive trim, 11 dark plant, 12 beacon
    col*=.75+.5*nz.r;fR=.55;fM=kind<9.5?.55:.1;
    if(kind>9.5&&kind<10.5){fE=vCol*(.35+3.6*uNight);col*=.2;}
    if(kind>11.5){fE=vCol*7.*(uNight*.8+.2)*step(.5,fract(uTime*.5+seed));}
  } else if(abs(vON.y)>.5||kind>8.5){ // roofs
    vec2 e=vSc.xz*.5-abs(vL.xz);float rim=1.-smoothstep(.5,.7,min(e.x,e.y));
    vec4 g=texture2D(uNoise,vW.xz*.07);
    col=mix(mix(vec3(.10),vec3(.20),g.r)*(.8+.4*g.b),vCol*.8,rim);fR=mix(.9,.35,uWet*smoothstep(.5,.6,g.g));
  } else {
    ${round ? 'float an=atan(vL.z,vL.x);float W=6.2832*vSc.x*.5;float u=(an/6.2832+.5)*W;' : 'float W=abs(vON.x)>.5?vSc.z:vSc.x;float u=(abs(vON.x)>.5?vL.z:vL.x)+W*.5;'}
    float y=vL.y+vS.w;                               // metres above the building base
    float fh=kind<.5?4.0:kind<1.5?3.5:kind<2.5?3.8:4.2,bw=kind<.5?1.8:kind<1.5?3.1:kind<2.5?7.5:2.6;
    float nb=max(1.,floor(W/bw+.5));float U=u/W*nb,Vv=y/fh;
    vec2 c=vec2(floor(U),floor(Vv)),f=vec2(fract(U),fract(Vv));
    float fu=fwidth(U),fv=fwidth(Vv);float far=smoothstep(.35,1.1,max(fu,fv));
    vec2 lo=kind<.5?vec2(.045,.05):kind<1.5?vec2(.22,.24):kind<2.5?vec2(.02,.34):vec2(.17,.09);
    vec2 hi=vec2(1.)-(kind<1.5&&kind>.5?vec2(.22,.16):kind<2.5&&kind>1.5?vec2(.02,.10):lo);
    vec2 sA=smoothstep(lo-vec2(fu,fv),lo+vec2(fu,fv),f),sB=smoothstep(hi+vec2(fu,fv),hi-vec2(fu,fv),f);
    float win=sA.x*sA.y*sB.x*sB.y;float area=(hi.x-lo.x)*(hi.y-lo.y);win=mix(win,area,far);
    float hq=h21(c+seed*61.),fl=h21(vec2(c.y,seed*17.));
    // spandrel band on curtain walls
    float span=kind<.5?step(f.y,.24)*(1.-far):0.;
    vec3 wall=vCol*(.72+.42*nz.r)*(1.-.22*nz.b);wall*=.75+.25*smoothstep(0.,14.,y);
    vec3 glass=mix(vec3(.030,.045,.060),vCol*.35,kind<.5?.55:.15)*(.7+.6*hq*(1.-far)+.3*far);
    glass=mix(glass,glass*.45,span);
    col=mix(wall,glass,win);
    fR=mix(.82,.09+.05*hq,win);fM=mix(kind<.5?.6:.02,.72,win);
    float ti=(1.-far)*.022*win;fTilt=vec3(hq-.5,h21(c.yx+seed*7.)-.5,fract(hq*13.)-.5)*ti;
    // interior light
    float on=step(1.-lit,mix(hq,fl,.35));on=max(on,step(.955,fl)*.85);
    on=mix(on,lit*.9,smoothstep(.6,1.6,max(fu,fv)));
    vec3 lc=mix(vec3(1.,.66,.34),vec3(.78,.9,1.),step(.62,fract(hq*7.3+seed)));
    float room=.55+.65*fract(hq*31.);
    room*=mix(.55+.45*smoothstep(1.,.2,f.y)+.35*step(.5,fract(U*2.+hq)),1.,far);   // ceiling falloff / blinds
    fE=lc*on*win*room*uNight*.8*(1.-span);
    // retail base
    if(y<5.2&&kind<8.){float s=step(.8,y)*step(y,4.4);float su=u/6.5;float sf=fract(su);float g=s*smoothstep(.04,.06,sf)*smoothstep(.96,.94,sf);
      float sh1=h21(vec2(floor(su),seed*33.));vec3 sc=mix(vec3(.62),.5+.45*cos(6.283*(sh1+vec3(0.,.33,.67))),.5);
      col=mix(vCol*.35,vec3(.03,.035,.04),g);fR=mix(.6,.08,g);fM=mix(0.,.6,g);
      float near=1.-smoothstep(.02,.09,fwidth(su));
      // fascia with raised lettering, mullions, door and a lit interior with shelving behind the glass
      float band=step(4.5,y)*step(y,5.05);float lx=(sf-.5)*6.5;float word=1.4+1.3*fract(sh1*9.);
      float let=step(abs(lx),word)*step(4.62,y)*step(y,4.93)*step(.28,fract(lx*3.2+sh1))*step(.25,h21(vec2(floor(lx*3.2+sh1),floor(y*9.)+sh1*40.)));
      let=mix(step(abs(lx),word)*.45,let,near);col=mix(col,sc*.16+.02,band);fR=mix(fR,.5,band);
      float mul=step(.965,fract(lx*.62+.5))+step(3.5,y)*step(y,3.6);mul*=near;
      float shelf=smoothstep(.30,.36,abs(fract(y*1.45)-.5));float prod=h21(vec2(floor(lx*4.5),floor(y*1.45)+sh1*90.));
      float inside=mix(.6,.35+.65*smoothstep(.8,4.2,y),near)*mix(1.,mix(.35+.9*prod,.18,shelf),near*step(y,3.0)*step(.3,sh1));
      vec3 warm=mix(vec3(1.,.74,.46),vec3(.82,.9,1.),step(.7,fract(sh1*5.)));
      col=mix(col,vec3(.05),mul*g);fE=(warm*inside*g*(1.-clamp(mul,0.,1.))*(.10+.85*uNight)*(.4+sh1*.8)+sc*let*step(.2,sh1)*(.45+2.2*uNight));}
    else if(kind>.5&&kind<2.5){ // floor ledges
      col*=1.-.35*(1.-smoothstep(0.,.05+fv,f.y))*(1.-far);}
    fE+=vCol*vec3(1.,.6,.32)*.10*uNight*exp(-y*.045);     // street glow climbing the walls
  }
  diffuseColor.rgb=col; }`)
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor=fR;')
      .replace('#include <metalnessmap_fragment>', 'float metalnessFactor=fM;')
      .replace('#include <normal_fragment_maps>', 'normal=normalize(normal+fTilt);')
      .replace('#include <emissivemap_fragment>', 'totalEmissiveRadiance+=fE;');
  }, 'facade' + (round ? 'R' : 'B'));
}

/** Accumulates parts and emits instanced meshes per map section. */
export class PartBuilder {
  constructor(scene, mats, cell = 520) { this.scene = scene; this.mats = mats; this.cell = cell; this.cells = new Map(); this.meshes = []; }
  add(shape, x, y, z, sx, sy, sz, col, s, detail = false, yaw = 0) {
    const k = `${Math.floor(x / this.cell)},${Math.floor(z / this.cell)},${shape}${detail ? 'd' : ''}`;
    let c = this.cells.get(k); if (!c) this.cells.set(k, c = { shape, detail, list: [] });
    c.list.push([x, y, z, sx, sy, sz, col, s, yaw]);
  }
  build() {
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), up = V(0, 1, 0);
    for (const c of this.cells.values()) {
      const n = c.list.length, g = (c.shape === 'c' ? cyl : box).clone();
      const S = new Float32Array(n * 4), C = new Float32Array(n * 3);
      const mesh = new THREE.InstancedMesh(g, this.mats[c.shape], n);
      const bb = new THREE.Box3();
      c.list.forEach((p, i) => {
        q.setFromAxisAngle(up, p[8]); m.compose(V(p[0], p[1], p[2]), q, V(p[3], p[4], p[5])); mesh.setMatrixAt(i, m);
        S.set(p[7], i * 4); C.set(p[6], i * 3);
        bb.expandByPoint(V(p[0] - p[3] * .7, p[1], p[2] - p[5] * .7)); bb.expandByPoint(V(p[0] + p[3] * .7, p[1] + p[4], p[2] + p[5] * .7));
      });
      g.setAttribute('aS', new THREE.InstancedBufferAttribute(S, 4)); g.setAttribute('aC', new THREE.InstancedBufferAttribute(C, 3));
      mesh.boundingSphere = bb.getBoundingSphere(new THREE.Sphere()); mesh.castShadow = mesh.receiveShadow = true;
      mesh.matrixAutoUpdate = false; mesh.userData = { detail: c.detail, c: mesh.boundingSphere.center, r: mesh.boundingSphere.radius };
      this.scene.add(mesh); this.meshes.push(mesh);
    }
    // far version: every 4 x 4 cells of plain masses joined into one instanced mesh per shape, so a distant district is a handful of draw calls
    this.super = []; const S = new Map(), K = 4; for (const m of this.meshes) { const u = m.userData, k = `${Math.floor(u.c.x / this.cell / K)},${Math.floor(u.c.z / this.cell / K)}`; let s = S.get(k); if (!s) S.set(k, s = { near: [], shape: { b: [], c: [] } }); s.near.push(m); if (!u.detail) s.shape[m.material === this.mats.c ? 'c' : 'b'].push(m); }
    for (const s of S.values()) { const bb = new THREE.Box3(); for (const m of s.near) bb.expandByPoint(V(u3(m, -1, 0), 0, u3(m, -1, 2))).expandByPoint(V(u3(m, 1, 0), u3(m, 1, 1), u3(m, 1, 2))); s.c = bb.getBoundingSphere(new THREE.Sphere()); s.bb = bb; s.far = [];
      for (const h of ['b', 'c']) { const l = s.shape[h]; if (!l.length) continue; const n = l.reduce((a, m) => a + m.count, 0), g = (h === 'c' ? cyl : box).clone(), A = new Float32Array(n * 16), a4 = new Float32Array(n * 4), a3 = new Float32Array(n * 3); let o = 0; for (const m of l) { A.set(m.instanceMatrix.array, o * 16); a4.set(m.geometry.attributes.aS.array, o * 4); a3.set(m.geometry.attributes.aC.array, o * 3); o += m.count; }
        // keep what still shows from two kilometres away
        const keep = []; for (let i = 0; i < n; i++) { const w = Math.abs(A[i * 16]), y = A[i * 16 + 5], d = Math.abs(A[i * 16 + 10]); if (Math.max(w, d) > 8 && y > 2 || y > 26) keep.push(i); } const N = keep.length; if (!N) continue; const f = new THREE.InstancedMesh(g, this.mats[h], N), F4 = new Float32Array(N * 4), F3 = new Float32Array(N * 3); keep.forEach((i, q) => { f.instanceMatrix.array.set(A.subarray(i * 16, i * 16 + 16), q * 16); F4.set(a4.subarray(i * 4, i * 4 + 4), q * 4); F3.set(a3.subarray(i * 3, i * 3 + 3), q * 3); });
        g.setAttribute('aS', new THREE.InstancedBufferAttribute(F4, 4)); g.setAttribute('aC', new THREE.InstancedBufferAttribute(F3, 3)); f.boundingSphere = s.c.clone(); f.matrixAutoUpdate = false; f.visible = false; f.receiveShadow = true; this.scene.add(f); s.far.push(f); }
      this.super.push(s); }
    this.cells.clear();
  }
  cull(p, detailDist) {
    for (const s of this.super) { const d = s.bb.distanceToPoint(p); s.isFar = s.isFar ? d > 1850 : d > 2000; for (const m of s.far) m.visible = s.isFar; for (const m of s.near) m.visible = !s.isFar && (!m.userData.detail || m.userData.c.distanceTo(p) - m.userData.r < detailDist); }
  }
}

const u3 = (m, s, a) => m.userData.c.getComponent(a) + s * m.userData.r;
const GLASS = [[.20, .34, .46], [.13, .20, .27], [.30, .40, .45], [.36, .30, .22], [.12, .28, .30], [.24, .28, .40], [.42, .46, .50]];
const STONE = [[.52, .49, .44], [.40, .37, .34], [.60, .58, .55], [.46, .34, .26], [.36, .20, .15], [.33, .33, .35], [.56, .50, .40]];

export const LANDMARKS = {};

export class City {
  constructor(scene, col) {
    this.scene = scene; this.col = col;
    this.mats = { b: facadeMaterial(false), c: facadeMaterial(true) };
    this.parts = new PartBuilder(scene, this.mats);
    this.roofs = [];                         // rooftop spawn points
    const r = this.r = rng(1977);
    for (const D of DISTRICTS) for (let i = D.x0; i < D.x1; i++) for (let j = D.z0; j < D.z1; j++) this._block(i, j, r);
    this._bridge(); this.tower = new Tower(scene, col); LANDMARKS.stark = V(TOWER.x, TOWER.y + 562, TOWER.z);
    this.parts.build();
    this._props();
    this._ads();
  }
  // solid part with a collider
  P(shape, x, y, z, sx, sy, sz, col, s, detail, solid = true) {
    this.parts.add(shape, x, y, z, sx, sy, sz, col, s, detail);
    if (solid) this.col.add(x, y, z, shape === 'c' ? sx * .9 : sx, sy, shape === 'c' ? sz * .9 : sz, 'building');
  }
  _hmax(x, z) {
    const g = (cx, cz, s, h) => h * Math.exp(-((x - cx) ** 2 + (z - cz) ** 2) / (s * s));
    return 34 + g(60, -180, 540, 300) + g(-65, 325, 260, 70) + g(-1060, 420, 360, 185) + g(1050, -900, 360, 230) + g(980, 560, 320, 150) + g(-950, -1050, 380, 165) + g(2000, -260, 400, 270) + g(1750, -1550, 400, 185) + g(250, -1650, 440, 210) + g(-1500, -1650, 340, 120) + g(1950, 750, 300, 120)
      + g(300, 3480, 420, 290) + g(-820, 3780, 330, 170) + g(1150, 3900, 330, 160);
  }
  _block(i, j, r) {
    const cx = (i + .5) * PITCH, cz = (j + .5) * PITCH, in_ = PITCH - ROAD - 9;
    const f = Math.sin(((i + 3) * 127.1 + (j + 3) * 311.7)) * 43758.5453; void f;
    if (i >= -3 && i <= 0 && j >= 3 && j <= 4) return;                                   // central park
    if (this._isPark(i, j)) return;
    if (i === 0 && j === -2) return this._spire(cx, cz);
    if (i === -2 && j === -3) return this._twin(cx, cz, r);
    if (i === 3 && j === 0) return this._terrace(cx, cz, r); if (i === 13 && j === -5) return this._terrace(cx, cz, r); if (i === 17 && j === -2) return this._twin(cx, cz, r, 1); if (i === 2 && j === 26) return this._spire(cx, cz, .74);
    if (Math.abs(cx - TOWER.x) < 5 && Math.abs(cz - TOWER.z) < 5) return;                 // Stark Industries stands here
    const H = this._hmax(cx, cz);
    const n = H > 190 ? (r() < .55 ? 1 : 2) : H > 80 ? 2 : (r() < .5 ? 2 : 3);
    const s = in_ / n;
    for (let a = 0; a < n; a++) for (let b = 0; b < n; b++) {
      if (n > 1 && r() < .07) continue;
      const x = cx - in_ / 2 + (a + .5) * s, z = cz - in_ / 2 + (b + .5) * s;
      let h = H * (.42 + r() * r() * 1.05) + r() * 8; if (n === 1) h = Math.max(h, H * .8);
      const w = s * (n === 1 ? .8 + r() * .14 : .8 + r() * .13), d = s * (n === 1 ? .8 + r() * .14 : .8 + r() * .13);
      this._tower(x, CITY.y, z, w, h, d, r);
    }
  }
  _isPark(i, j) { // must match h21() in the terrain shader so greenery lines up with empty lots
    const fr = v => v - Math.floor(v); const px = i + 3, py = j + 3;
    let a = fr(px * .1031), b = fr(py * .1031), c = fr(px * .1031); const d = a * (b + 33.33) + b * (c + 33.33) + c * (a + 33.33); a += d; b += d; c += d;
    return fr((a + b) * c) > .955;
  }
  _tower(x, y, z, w, h, d, r) {
    const seed = r(), glassy = h > 90 ? r() < .72 : r() < .22;
    const kind = glassy ? (r() < .75 ? 0 : 2) : (r() < .6 ? 1 : r() < .5 ? 2 : 3);
    const pal = glassy ? GLASS : STONE, c0 = pal[(r() * pal.length) | 0], v = .85 + r() * .3, col = c0.map(q => q * v);
    const lit = .12 + r() * .3, S = (yy, k = kind) => [k, seed, lit, yy], metal = [.32, .34, .37], dark = [.10, .11, .12];
    let top = y, tw = w, td = d;
    if (h > 70) { // podium + tiers
      const ph = 9 + r() * 12; this.P('b', x, y, z, w, ph, d, col, S(0)); top = y + ph;
      this.P('b', x, top, z, w * 1.01, .9, d * 1.01, metal, [9, seed, 0, 0], true, false);
      const style = r(), tiers = style < .35 ? 1 : style < .75 ? 2 + (r() * 2 | 0) : 3; tw *= .82; td *= .82;
      const round = glassy && r() < .16; if (round) tw = td = Math.min(tw, td);
      let left = h - ph;
      for (let t = 0; t < tiers; t++) {
        const th = t === tiers - 1 ? left : left * (.42 + r() * .2); left -= th;
        this.P(round ? 'c' : 'b', x, top, z, tw, th, td, col, S(top - y));
        if (!round) this._skin(x, top, z, tw, th, td, metal, seed, r, kind);
        top += th;
        if (t < tiers - 1) { const k = .72 + r() * .16; this.parts.add(round ? 'c' : 'b', x, top - .2, z, tw * 1.015, 1.1, td * 1.015, metal, [9, seed, 0, 0], true); tw *= k; td *= round ? k : (.72 + r() * .16); if (round) td = tw; }
      }
      // crown
      const cr = r();
      if (cr < .3) { this.P('b', x, top, z, tw * .7, 7 + r() * 9, td * .7, col.map(q => q * .8), S(top - y, 3)); this.parts.add('b', x, top, z, tw * .72, .5, td * .72, G2, [10, seed, 0, 0], true); }
      else if (cr < .55 && !round) for (const [dx, dz, sx, sz] of [[0, .5, 1, 0], [0, -.5, 1, 0], [.5, 0, 0, 1], [-.5, 0, 0, 1]]) this.parts.add('b', x + dx * tw, top, z + dz * td, sx ? tw : .5, 4.5, sz ? td : .5, metal, [9, seed, 0, 0]);
      if (h > 150 && r() < .75) {
        const ah = h * (.12 + r() * .14); this.P('b', x, top, z, 2.2, ah * .55, 2.2, metal, [9, seed, 0, 0]);
        this.parts.add('c', x, top + ah * .55, z, .7, ah * .45, .7, metal, [9, seed, 0, 0]); this.parts.add('b', x, top + ah, z, 1.1, 1.1, 1.1, [1, .08, .04], [12, seed, 0, 0]);
      } else if (h > 110 && Math.min(tw, td) > 22 && r() < .5) { // helipad
        this.P('c', x, top, z, 19, 2.4, 19, metal, [9, seed, 0, 0]); this.parts.add('c', x, top + 2.4, z, 19.6, .25, 19.6, [.25, .6, 1], [10, seed, 0, 0], true); this.roofs.push(V(x, top + 2.65, z));
      }
    } else {
      this.P('b', x, y, z, w, h, d, col, S(0)); top = y + h;
      if (h > 30 && r() < .4) { this.P('b', x + w * .1, top, z, w * .55, h * .25, d * .6, col, S(h)); }
      this.parts.add('b', x, top - .3, z, w * 1.025, .9, d * 1.025, col.map(q => q * .8), [9, seed, 0, 0], true);
    }
    // roof plant
    const nR = 2 + (r() * 4 | 0);
    for (let k = 0; k < nR; k++) {
      const a = 2 + r() * 4, b = 2 + r() * 4;
      const px = x + (r() - .5) * (tw - a - 2) * .9, pz = z + (r() - .5) * (td - b - 2) * .9;
      if (r() < .25) { this.parts.add('c', px, top, pz, 3, 3.6, 3, [.30, .24, .19], [9, r(), 0, 0], true); }
      else this.parts.add('b', px, top, pz, a, 1.2 + r() * 2, b, r() < .5 ? metal : dark, [11, r(), 0, 0], true);
    }
    if (h > 45) this.roofs.push(V(x + tw * .28, top, z + td * .28));
  }
  // applied relief: corner columns, vertical fins and belt courses break up the flat glass
  _skin(x, y, z, w, h, d, metal, seed, r, kind) {
    const t = r(); if (h < 18) return;
    if (t < .4) { const n = 3 + (r() * 4 | 0), e = .55;
      for (let k = 0; k <= n; k++) { const u = k / n - .5;
        for (const s of [-1, 1]) { this.parts.add('b', x + u * w, y, z + s * (d / 2 + e / 2 - .05), .7, h, e, metal, [9, seed, 0, 0], true); this.parts.add('b', x + s * (w / 2 + e / 2 - .05), y, z + u * d, e, h, .7, metal, [9, seed, 0, 0], true); } } }
    else if (t < .7) { const st = 16 + r() * 22; for (let q = st; q < h; q += st) this.parts.add('b', x, y + q, z, w + .9, .8, d + .9, metal, [9, seed, 0, 0], true); }
    if (t > .55) for (const a of [-1, 1]) for (const b of [-1, 1]) this.parts.add('b', x + a * w / 2, y, z + b * d / 2, 1.5, h, 1.5, metal, [9, seed, 0, 0]);
    if (r() < .13) this.parts.add('b', x, y + h - 1.4, z, w + .5, .5, d + .5, r() < .5 ? [.2, .55, 1] : [1, .45, .15], [10, seed, 0, 0]);
  }
  _spire(x, z, K = 1) { // Meridian Spire: 520 m landmark
    const y = CITY.y, m = [.42, .45, .50], g = [.24, .36, .50]; let w = 74, top = y;
    this.P('b', x, y, z, 92, 14, 92, m, [3, .2, .5, 0]); top += 14;
    const H = [95, 80, 70, 58, 44].map(h => h * K);
    H.forEach((h, k) => {
      this.P('b', x, top, z, w, h, w * .62, g, [0, .31, .42, top - y]); this.P('b', x, top, z, w * .62, h * 1.06, w, g, [0, .37, .42, top - y]);
      for (const a of [-1, 1]) for (const b of [-1, 1]) this.parts.add('b', x + a * w * .31, top, z + b * w * .31, 3, h * 1.1, 3, m, [9, 0, 0, 0]);
      this.parts.add('b', x, top + h, z, w * .64, .7, w * 1.01, [.3, .7, 1], [10, 0, 0, 0]); this.parts.add('b', x, top + h, z, w * 1.01, .7, w * .64, [.3, .7, 1], [10, 0, 0, 0]);
      top += h; w *= .78;
    });
    this.P('c', x, top, z, 12, 40, 12, m, [9, 0, 0, 0]); this.P('c', x, top + 40, z, 4, 62, 4, m, [9, 0, 0, 0]); this.parts.add('c', x, top + 102, z, 1.2, 30, 1.2, m, [9, 0, 0, 0]);
    this.parts.add('b', x, top + 131, z, 2, 2, 2, [1, .1, .05], [12, .1, 0, 0]); this.parts.add('c', x, top + 38, z, 14, 1, 14, [.3, .7, 1], [10, 0, 0, 0]);
    if (K === 1) LANDMARKS.spire = V(x, top + 134, z);
  }
  _twin(x, z, r, again) { // twin towers joined by a sky bridge
    const m = [.4, .42, .46], g = [.16, .30, .36];
    this.P('b', x, CITY.y, z, 96, 12, 60, m, [3, .5, .5, 0]);
    for (const s of [-1, 1]) { this.P('c', x + s * 29, CITY.y + 12, z, 36, 285, 36, g, [0, .6 + s * .1, .4, 12]); this.P('c', x + s * 29, CITY.y + 297, z, 28, 16, 28, g, [0, .6, .5, 297]);
      for (let k = 1; k < 8; k++) this.parts.add('c', x + s * 29, CITY.y + 12 + k * 36, z, 37.4, 1, 37.4, m, [9, 0, 0, 0]);
      this.parts.add('c', x + s * 29, CITY.y + 313, z, 29, .8, 29, [.3, 1, .85], [10, 0, 0, 0]); }
    this.P('b', x, CITY.y + 178, z, 40, 9, 12, m, [2, .4, .8, 178]); this.P('b', x, CITY.y + 262, z, 40, 9, 12, m, [2, .4, .8, 262]);
    if (!again) LANDMARKS.twin = V(x, CITY.y + 200, z);
  }
  _terrace(x, z, r) { // stepped green tower
    const m = [.62, .60, .56];
    for (let k = 0; k < 11; k++) { const w = 90 - k * 6.4, h = 19; this.P('b', x + k * 2.2, CITY.y + k * h, z - k * 1.6, w, h, w * .82, k % 2 ? m : [.55, .54, .52], [2, .8, .45, k * h]);
      this.parts.add('b', x + k * 2.2, CITY.y + k * h + h - .1, z - k * 1.6, w * .985, .9, w * .8, [.10, .20, .06], [9, .3, 0, 0]); }
    LANDMARKS.terrace = V(x + 22, CITY.y + 11 * 19, z - 16);
  }
  _bridge() {
    const { x, z0, z1, deck } = BRIDGE, steel = [.50, .17, .11], con = [.42, .42, .42];
    const L = z1 - z0; this.deckAt = z => CITY.y + (deck - CITY.y) * smooth(z0, z0 + 330, z) - (deck - CITY.y) * smooth(z1 - 300, z1, z);
    for (let z = z0; z < z1; z += 10) { const y = this.deckAt(z + 5); this.parts.add('b', x, y - 2.4, z + 5, 26, 2.4, 10.05, [.09, .09, .1], [9, .5, 0, 0]); this.col.add(x, y - 2.4, z + 5, 26, 2.4, 10.1, 'bridge');
      for (const s of [-1, 1]) { this.parts.add('b', x + s * 13, y - 2.6, z + 5, 1, 3.9, 10.05, steel, [9, .5, 0, 0]); this.parts.add('b', x + s * 4.4, y + .02, z + 3, .22, .03, 4, [.8, .8, .8], [9, .5, 0, 0], true); }
      this.parts.add('b', x, y + .02, z + 5, .25, .03, 10, [.8, .55, .1], [9, .5, 0, 0], true);
      if ((z - z0) % 40 < 10) for (const s of [-1, 1]) { this.parts.add('b', x + s * 12.4, y, z, .3, 9, .3, con, [9, .5, 0, 0], true); this.parts.add('b', x + s * 11.4, y + 9, z, 2.4, .25, .5, [1, .75, .45], [10, .5, 0, 0]); } }
    const T = [z0 + 560, z1 - 480], top = 190;
    for (const z of T) { for (const s of [-1, 1]) this.P('b', x + s * 15, -40, z, 6, top + 40, 9, steel, [9, .5, 0, 0]);
      for (const y of [22, 88, 134, 178]) this.P('b', x, y, z, 26, 7, 6, steel, [9, .5, 0, 0]);
      for (const s of [-1, 1]) this.parts.add('b', x + s * 15, top, z, 1.4, 1.4, 1.4, [1, .1, .05], [12, .2, 0, 0]); this.P('b', x, -60, z, 50, 64, 26, con, [9, .5, 0, 0]); }
    this.bridgeTowers = T.map(z => V(x, top, z));
    // main cables as thin instanced segments, hangers as boxes
    const cab = []; const cy = z => { const a = T[0], b = T[1], dk = this.deckAt(z); if (z < a) { const t = (z - (z0 + 200)) / (a - z0 - 200); return lerp2(this.deckAt(z0 + 200) + 2, top, t ** 1.5); } if (z > b) { const t = (z1 - 200 - z) / (z1 - 200 - b); return lerp2(this.deckAt(z1 - 200) + 2, top, Math.max(0, t) ** 1.5); } const t = (z - a) / (b - a) * 2 - 1; return dk + 8 + (top - dk - 8) * t * t; };
    for (const s of [-1, 1]) for (let z = z0 + 200; z < z1 - 200; z += 10) { cab.push([x + s * 13.4, cy(z), z, x + s * 13.4, cy(z + 10), z + 10, .9]); if (cy(z) > this.deckAt(z) + 3) cab.push([x + s * 13.4, cy(z), z, x + s * 13.4, this.deckAt(z), z, .22]); }
    const mesh = new THREE.InstancedMesh(new THREE.CylinderGeometry(.5, .5, 1, 6).translate(0, .5, 0), patch(new THREE.MeshStandardMaterial({ color: 0x8f3a26, roughness: .6, metalness: .3 })), cab.length);
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), up = V(0, 1, 0); const bb = new THREE.Box3();
    cab.forEach((c, i) => { const a = V(c[0], c[1], c[2]), b = V(c[3], c[4], c[5]), d = b.clone().sub(a), l = d.length(); q.setFromUnitVectors(up, d.divideScalar(l)); mesh.setMatrixAt(i, m.compose(a, q, V(c[6], l, c[6]))); bb.expandByPoint(a); });
    mesh.boundingSphere = bb.getBoundingSphere(new THREE.Sphere()); mesh.castShadow = true; this.scene.add(mesh);
  }

  // street furniture: lamps, traffic lights and street trees, instanced per section and only shown up close
  _props() {
    const M = 3, sec = new Map(), r = rng(44);
    const put = (t, x, z, yaw, s = 1) => { const k = Math.floor(x / 390) + ',' + Math.floor(z / 390); let c = sec.get(k); if (!c) sec.set(k, c = { lamp: [], sig: [], tree: [] }); c[t].push([x, z, yaw, s]); };
    const sp = PITCH / M; this.lamps = [];
    for (const D of DISTRICTS) {
    for (let i = D.x0; i <= D.x1; i++) for (let j = D.z0; j < D.z1; j++) for (let k = 0; k < M; k++) { const x = i * PITCH, z = j * PITCH + (k + .5) * sp;
      put('lamp', x + 13.4, z, Math.PI, 1); put('lamp', x - 13.4, z, 0, 1); if (r() < .7) put('tree', x + 15.2, z + sp / 2 - 8 + 4, r() * 6, .8 + r() * .5); if (r() < .7) put('tree', x - 15.2, z + sp / 2 - 6, r() * 6, .8 + r() * .5); }
    for (let j = D.z0; j <= D.z1; j++) for (let i = D.x0; i < D.x1; i++) for (let k = 0; k < M; k++) { const z = j * PITCH, x = i * PITCH + (k + .5) * sp;
      put('lamp', x, z + 13.4, Math.PI / 2, 1); put('lamp', x, z - 13.4, -Math.PI / 2, 1); if (r() < .6) put('tree', x + sp / 2 - 6, z + 15.2, r() * 6, .8 + r() * .5); }
    for (let i = D.x0; i <= D.x1; i++) for (let j = D.z0; j <= D.z1; j++) { const x = i * PITCH, z = j * PITCH; put('sig', x + 13, z + 13, Math.PI, 1); put('sig', x - 13, z - 13, 0, 1); put('sig', x + 13, z - 13, Math.PI / 2, 1); put('sig', x - 13, z + 13, -Math.PI / 2, 1); }
    // parks get dense trees
    for (let i = D.x0; i < D.x1; i++) for (let j = D.z0; j < D.z1; j++) if (!(i === -1 && j === 2) && ((i >= -3 && i <= 0 && j >= 3 && j <= 4) || this._isPark(i, j))) for (let k = 0; k < 26; k++) put('tree', (i + .5) * PITCH + (r() - .5) * 92, (j + .5) * PITCH + (r() - .5) * 92, r() * 6, 1 + r() * .9);
    }
    const part = (g, c, e = 0) => { const n = g.attributes.position.count, a = new Float32Array(n * 4); for (let i = 0; i < n; i++) a.set([...c, e], i * 4); g.deleteAttribute('uv'); g.setAttribute('aV', new THREE.BufferAttribute(a, 4)); return g; };
    const cy = (a, b, h, x, y, z, s = 8) => new THREE.CylinderGeometry(a, b, h, s).translate(x, y + h / 2, z), bx = (a, b, c, x, y, z) => new THREE.BoxGeometry(a, b, c).translate(x, y, z);
    const gm = [.10, .11, .12];
    const lamp = mergeGeos([part(cy(.09, .16, 8.4, 0, 0, 0), gm), part(cy(.24, .28, .9, 0, 0, 0), gm), part(bx(3.0, .12, .14, 1.4, 8.35, 0), gm), part(bx(1.1, .14, .34, 2.6, 8.27, 0), gm), part(bx(.95, .05, .26, 2.6, 8.18, 0), [1, .8, .55], 1)]);
    const sig = mergeGeos([part(cy(.11, .15, 6.4, 0, 0, 0), gm), part(bx(7, .14, .14, 3.4, 6.2, 0), gm), part(bx(.42, 1.2, .36, 6.2, 5.7, 0), [.05, .05, .05]), part(bx(.42, 1.2, .36, 3.4, 5.7, 0), [.05, .05, .05]), part(bx(.24, .26, .4, 6.2, 6.08, 0), [1, .1, .05], 2), part(bx(.24, .26, .4, 6.2, 5.32, 0), [.1, 1, .4], 3), part(bx(.24, .26, .4, 3.4, 6.08, 0), [1, .1, .05], 2), part(bx(.24, .26, .4, 3.4, 5.32, 0), [.1, 1, .4], 3)]);
    const tree = oak(true).scale(.62, .62, .62), treeLo = oak(false).scale(.62, .62, .62), leafMat = sharedLeaf();
    const mat = patch(new THREE.MeshStandardMaterial({ roughness: .7, metalness: .1 }), sh => {
      sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nattribute vec4 aV;varying vec4 vV;varying float vAx;varying vec3 vLp;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvLp=(instanceMatrix*vec4(position,0.)).xyz+instanceMatrix[3].xyz*.37;vV=aV;vAx=step(.5,abs(instanceMatrix[0].x));');
      sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec4 vV;varying float vAx;').replace('#include <color_fragment>', 'diffuseColor.rgb=vV.rgb;')
        .replace('#include <emissivemap_fragment>', `float ph=fract(uTime/24.);float go=vAx>.5?step(ph,.46):step(.5,ph)*step(ph,.96);
if(vV.a>2.5)totalEmissiveRadiance+=vV.rgb*3.*go;else if(vV.a>1.5)totalEmissiveRadiance+=vV.rgb*3.*(1.-go);else if(vV.a>.5)totalEmissiveRadiance+=vV.rgb*(.1+9.*uNight);`);
    }, 'props');
    const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), up = V(0, 1, 0);
    this.props = [];
    for (const c of sec.values()) for (const [t, g] of [['lamp', lamp], ['sig', sig], ['tree', tree]]) {
      if (!c[t].length) continue; const im = new THREE.InstancedMesh(g, t === 'tree' ? leafMat : mat, c[t].length); if (t === 'tree') { im.customDepthMaterial = leafMat.userData.depth; im.userData.lod = [tree, treeLo]; const tint = new THREE.Color(); for (let i = 0; i < c[t].length; i++) { const v = .8 + r() * .4; im.setColorAt(i, tint.setRGB(v * .95, v, v * .9)); } }
      c[t].forEach(([x, z, a, s], i) => { im.setMatrixAt(i, m4.compose(V(x, CITY.y, z), q.setFromAxisAngle(up, a), V(s, s, s))); });
      im.computeBoundingSphere(); im.castShadow = true; im.receiveShadow = t === 'tree'; im.matrixAutoUpdate = false; im.userData.k = t === 'tree' ? 1.25 : 1; this.scene.add(im); this.props.push(im);
    }
  }
  // animated hoardings with invented brands
  _ads() {
    const W = 1024, cv = document.createElement('canvas'); cv.width = W; cv.height = W; const c = cv.getContext('2d');
    const A = [['HALCYON', 'fly further', '#0b2a55', '#8fd0ff'], ['NOVA COLA', 'zero gravity', '#7a0f2b', '#ffd2c2'], ['ORBITAL', 'the city line', '#0d3b36', '#9affdf'], ['KESTREL AIR', '42 cities daily', '#3a2468', '#e6d2ff'],
      ['LUMEN', 'light, lighter', '#5a3a08', '#ffe2a0'], ['PULSE FM 98', 'all night', '#0a0a12', '#ff5fa2'], ['TIDE BANK', 'since 1911', '#10314a', '#e9f6ff'], ['SAIREN', 'new season', '#3b0d0d', '#ffffff']];
    A.forEach(([t, s, bg, fg], i) => { const x = (i % 2) * 512, y = (i >> 1) * 256; const g = c.createLinearGradient(x, y, x + 512, y + 256); g.addColorStop(0, bg); g.addColorStop(1, '#05070c'); c.fillStyle = g; c.fillRect(x, y, 512, 256);
      c.save(); c.beginPath(); c.rect(x, y, 512, 256); c.clip(); c.globalAlpha = .28; c.strokeStyle = fg; c.lineWidth = 14; for (let k = 0; k < 7; k++) { c.beginPath(); c.arc(x + 420, y + 210, 40 + k * 44, 0, TAU); c.stroke(); } c.globalAlpha = 1; c.restore();
      c.fillStyle = fg; c.font = '800 74px Saira, sans-serif'; c.fillText(t, x + 30, y + 128, 450); c.font = '500 36px Saira, sans-serif'; c.fillText(s, x + 32, y + 182, 440); });
    const tex = new THREE.CanvasTexture(cv); tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 4;
    const r = rng(7), towers = this.col.boxes.filter(b => b.tag === 'building' && b.y1 - b.y0 > 34 && b.x1 - b.x0 > 20 && b.y0 < 40 && b.y1 - b.y0 < 330 && !(Math.abs((b.x0 + b.x1) / 2 - TOWER.x) < 52 && Math.abs((b.z0 + b.z1) / 2 - TOWER.z) < 52) && this._hmax((b.x0 + b.x1) / 2, (b.z0 + b.z1) / 2) > 110);
    const n = Math.min(150, towers.length), g = new THREE.InstancedBufferGeometry(), pl = new THREE.PlaneGeometry(1, 1); g.index = pl.index; g.attributes.position = pl.attributes.position; g.attributes.uv = pl.attributes.uv;
    const M = new Float32Array(n * 4), D = new Float32Array(n * 4);
    for (let i = 0; i < n; i++) { const b = towers[(r() * towers.length) | 0], s = r() < .5 ? 1 : -1, w = Math.min(26, (b.x1 - b.x0) * .8); M.set([(b.x0 + b.x1) / 2, b.y0 + 10 + r() * Math.min(40, b.y1 - b.y0 - 26), s > 0 ? b.z1 + 1.1 : b.z0 - 1.1, w], i * 4); D.set([s, (r() * 8) | 0, r(), 0], i * 4); }
    g.setAttribute('aM', new THREE.InstancedBufferAttribute(M, 4)); g.setAttribute('aD', new THREE.InstancedBufferAttribute(D, 4)); g.instanceCount = n;
    const mat = new THREE.ShaderMaterial({ uniforms: { ...G, tAd: { value: tex } }, side: THREE.DoubleSide,
      vertexShader: 'attribute vec4 aM,aD;varying vec2 vUv;varying vec4 vD;varying vec3 vP;void main(){vUv=uv;vD=aD;vec3 p=aM.xyz+vec3(position.x*aM.w*aD.x,position.y*aM.w*.5,0.);vP=p;gl_Position=projectionMatrix*viewMatrix*vec4(p,1.);}',
      fragmentShader: `uniform sampler2D tAd;uniform float uTime,uNight;varying vec2 vUv;varying vec4 vD;varying vec3 vP;void main(){float k=mod(vD.y+floor(uTime/9.+vD.z),8.);float f=fract(uTime/9.+vD.z);
vec2 q=vUv;float wipe=smoothstep(0.,.06,f);vec2 a=vec2(mod(k,2.)*.5,.75-floor(k/2.)*.25);vec3 c=texture2D(tAd,a+vec2(q.x*.5,q.y*.25)).rgb;c*=step(q.x,wipe*1.02);
float d=length(cameraPosition-vP);float px=mix(.72+.28*sin(q.x*560.)*sin(q.y*280.),.75,smoothstep(20.,90.,d));gl_FragColor=vec4(c*px*(1.1+2.2*uNight),1.);}` });
    const mesh = new THREE.Mesh(g, mat); mesh.frustumCulled = false; this.scene.add(mesh); this.ads = mesh;
  }
  update(p, detail) {
    this.parts.cull(p, detail);
    for (const m of this.props) { const d = m.boundingSphere.center.distanceTo(p) - m.boundingSphere.radius; m.visible = d < detail * .75 * m.userData.k; if (m.userData.lod) { m.geometry = m.userData.lod[d < 90 ? 0 : 1]; m.castShadow = d < 260; } }
    this.ads.visible = Math.hypot(p.x - 300, p.z - 700) < 5200;
  }
}
const G2 = [.35, .75, 1];
const lerp2 = (a, b, t) => a + (b - a) * t;
void LAYER; void fxMat; void clamp; void height;
