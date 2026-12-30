// Jungle landmarks: overhanging rock shelves with thin falls, natural arches, a broken viaduct, light steles and valley mist.
import * as THREE from 'three';
import { noise, fbm, V, rng, smooth, lerp, mergeGeos, TAU } from '../util.js';
import { height, karst, waterAt, riverZ, RIVER_Y, PADS, LIMESTONE, HANGAR } from './terrain.js';
import { ledgeTrees } from './foliage.js';
import { patch, LAYER, fxMat } from '../glsl.js';
import { PBR, AO_FRAG } from './pbr.js';

/** Same limestone as the terrain, in world space, with grass and moss on upward faces. aK = 1 marks cut masonry, 2 marks lit seams. */
export function rockMaterial() {
  return patch(new THREE.MeshStandardMaterial({ roughness: .95 }), sh => {
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nattribute float aK;varying float vK;varying vec3 vW,vN2;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvK=aK;vW=(modelMatrix*vec4(position,1.)).xyz;vN2=mat3(modelMatrix)*normal;');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', `#include <common>\nvarying float vK;varying vec3 vW,vN2;uniform sampler2D uNoise;float gAO=1.,gR=.92;vec3 gN=vec3(0.);${PBR}${LIMESTONE}`)
      .replace('#include <color_fragment>', `vec3 gE=vec3(0.);{vec3 p=vW,n=normalize(vN2);float sl=1.-n.y;vec4 b=texture2D(uNoise,p.xz*.013),c=texture2D(uNoise,p.xz*.11);vec3 bl=abs(n);bl/=bl.x+bl.y+bl.z;vec4 r2=texture2D(uNoise,p.zy*.14)*bl.x+texture2D(uNoise,p.xy*.14)*bl.z+c*bl.y;
 vec3 l=limestone(p,n,min(sl,1.),b,c,r2);
 if(vK>.5){vec2 q=(abs(n.x)>abs(n.z)?p.zy:p.xy)/vec2(3.4,1.7);q.x+=step(1.,mod(q.y,2.))*.5;vec2 f=abs(fract(q)-.5);float j=max(smoothstep(.470,.488,f.x),smoothstep(.44,.476,f.y))*(1.-smoothstep(120.,320.,length(cameraPosition-p)));float hs=fract(sin(dot(floor(q),vec2(12.99,78.2)))*43758.5);
  l=mix(l,l*vec3(.92,.86,.74)*(.72+.42*hs),.8);l*=1.-.62*j;}
 l*=mix(1.,.55,smoothstep(.2,-.6,n.y));
 float g=smoothstep(.30,.16,sl+(b.r-.5)*.3);l=mix(l,mix(vec3(.040,.085,.020),vec3(.150,.225,.045),smoothstep(.3,.7,c.b*.6+c.r*.4)),g*(vK>.5?.75:1.));
 if(vK>1.5){float pu=.72+.28*sin(uTime*.9+p.y*.05);gE=vec3(.16,.85,1.)*3.4*pu;l=vec3(.02);}
 float dist=length(cameraPosition-p),top=g*(vK>.5?.75:1.);Srf S=srf0();if(dist<uDet){if(top<.97)walls(S,1.-top,0,p,n,vK>.5?.16:.105);if(top>.03||n.y<-.75)ground(S,max(top,.4),n.y<0.?0:c.r>.5?1:3,p,.32);}finish(S,dist);if(vK<1.5){l*=S.a;gN=S.g;gAO=S.o.r*mix(1.,.5,smoothstep(.1,-.7,n.y));gR=S.o.g;}
 diffuseColor.rgb=l;}`)
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor=gR;').replace('#include <normal_fragment_maps>', 'normal=bumpN(normal,gN,.85);').replace('#include <aomap_fragment>', AO_FRAG)
      .replace('#include <emissivemap_fragment>', 'totalEmissiveRadiance+=gE;');
  }, 'karst');
}
const tag = (g, k) => { g = g.index ? g : g; g.deleteAttribute('uv'); const n = g.attributes.position.count; g.setAttribute('aK', new THREE.BufferAttribute(new Float32Array(n).fill(k), 1)); return g; };

/** Overhanging table of rock: flat green top, thick lip, undercut root. */
const rimAt = (R, seed, a) => R * (1 + noise(Math.cos(a) * 1.3 + seed, Math.sin(a) * 1.3) * .30 + noise(Math.cos(a) * 4 + seed, Math.sin(a) * 4) * .10);
function shelfGeo(R, th, seed, dir) {
  const pos = [], idx = [], S = 56, prof = [[0, 0], [.35, .01], [.7, .0], [.9, -.03], [.985, -.10], [1, -.22], [.97, -.40], [.86, -.62], [.70, -.86], [.52, -1.2], [.36, -1.9], [.2, -2.8], [0, -3]];
  for (const [r, y] of prof) for (let j = 0; j <= S; j++) { const a = j / S * TAU, c = Math.cos(a), s = Math.sin(a), e = 1 + noise(c * 1.3 + seed, s * 1.3) * .30 + noise(c * 4 + seed, s * 4 + y * 3) * .10, q = r * R * e * (y < -.3 ? 1 + noise(c * 6 + seed, y * 9) * .22 : 1); const back = y < -.4 ? Math.pow(Math.min(1, (-y - .4) / 1.2), .8) * R * .72 : 0; pos.push(c * q - dir.x * back, y * th + (y > -.05 ? fbm(c * q / 26 + seed, s * q / 26, 3) * 5 : noise(c * 5 + seed, s * 5 + y * 4) * th * .10), s * q - dir.z * back); }
  for (let i = 0; i < prof.length - 1; i++) for (let j = 0; j < S; j++) { const a = i * (S + 1) + j, b = a + S + 1; idx.push(a, a + 1, b, a + 1, b + 1, b); }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx); g.computeVertexNormals(); return tag(g, 0);
}
/** Swept natural arch from a to b rising by rise, thickness th; returns the geometry and its centre line. */
function archGeo(a, b, rise, th, seed) {
  const N = 46, M = 16, pos = [], idx = [], line = [], dir = V().copy(b).sub(a), side = V(-dir.z, 0, dir.x).normalize();
  for (let i = 0; i <= N; i++) { const t = i / N, p = V().lerpVectors(a, b, t); p.y += Math.sin(t * Math.PI) ** .72 * rise; p.addScaledVector(side, noise(t * 3 + seed, 2) * th * .8); line.push(p); }
  for (let i = 0; i <= N; i++) {
    const t = line[Math.min(N, i + 1)].clone().sub(line[Math.max(0, i - 1)]).normalize(), up = V().crossVectors(side, t).normalize(); if (up.y < 0) up.negate();
    const e = Math.abs(i / N * 2 - 1), w = th * (.62 + .9 * e ** 3);
    for (let j = 0; j <= M; j++) { const q = j / M * TAU, c = Math.cos(q), s = Math.sin(q), k = 1 + noise(i * .35 + seed, c * 1.4 + s) * .32 + noise(i * .9, s * 2.4 + c + seed) * .14, p = line[i].clone().addScaledVector(side, c * w * k * 1.15).addScaledVector(up, (s > 0 ? s * .62 : s * .9) * w * k); pos.push(p.x, p.y, p.z); }
  }
  for (let i = 0; i < N; i++) for (let j = 0; j < M; j++) { const o = i * (M + 1) + j, u = o + M + 1; idx.push(o, u, o + 1, o + 1, u, u + 1); }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx); g.computeVertexNormals();
  const n = g.attributes.normal, p0 = V(pos[0], pos[1], pos[2]).sub(line[0]); if (n.getX(0) * p0.x + n.getY(0) * p0.y + n.getZ(0) * p0.z < 0) { for (let k = 0; k < idx.length; k += 3) { const z = idx[k + 1]; idx[k + 1] = idx[k + 2]; idx[k + 2] = z; } g.setIndex(idx); g.computeVertexNormals(); }
  return [tag(g, 0), line];
}

export class Karst {
  constructor(scene, col, nature, pipe) {
    this.scene = scene; this.col = col; this.nature = nature; this.pipe = pipe; this.mat = rockMaterial(); this.shelves = []; this.arches = []; this.steles = [];
    this.fallMat = fxMat({
      vertexShader: 'attribute float aW;varying vec2 vUv;varying float vT;varying vec3 vW;void main(){vUv=uv;vT=aW;vW=(modelMatrix*vec4(position,1.)).xyz;gl_Position=projectionMatrix*viewMatrix*vec4(vW,1.);}',
      fragmentShader: `uniform sampler2D uNoise;uniform float uTime;uniform vec3 uKeyCol,uZenith,uHorizon;varying vec2 vUv;varying float vT;varying vec3 vW;
void main(){float y=vUv.y,x=vUv.x;float s=texture2D(uNoise,vec2(x*.35+vW.x*.002,y*.9+uTime*.33)).r,f=texture2D(uNoise,vec2(x*1.3,y*1.7+uTime*.52)).b,g=texture2D(uNoise,vec2(x*.15,y*.35+uTime*.17)).g;
 float ed=min(x,1.-x)*2.;float body=smoothstep(0.,.55+vT*.4,ed+(f-.5)*.7);float gap=smoothstep(.34,.60,texture2D(uNoise,vec2(x*.22+vW.z*.003,y*.5+uTime*.24)).r+(1.-vT)*.22);float a=body*(.30+.75*smoothstep(.30,.65,s*.6+g*.5))*mix(.92,.42,vT)*(.25+.75*gap);a*=smoothstep(0.,.03,vT)*smoothstep(1.,.90,vT);
 vec3 L=uKeyCol*.34+uZenith*.6+uHorizon*.45;gl_FragColor=vec4(mix(vec3(.62,.80,.86),vec3(1.),smoothstep(.3,.7,f))*L*.72,clamp(a,0.,.95));}`, side: THREE.DoubleSide });
    this._falls(); this._arches(); this._viaduct(); this._steles(); this._mist();
  }
  _solid(g, shadow = true) { const m = new THREE.Mesh(g, this.mat); m.castShadow = shadow; m.receiveShadow = true; m.matrixAutoUpdate = false; m.renderOrder = 1; this.scene.add(m); return m; }
  _fall(top, dir, w) {
    const side = V(-dir.z, 0, dir.x), pos = [], uv = [], ws = [], idx = []; const pts = [], vx = 7.5;
    for (let t = 0; t < 14; t += .16) { const tt = Math.min(t, 3.2), d = vx * tt + (t - tt) * .5, p = V(top.x + dir.x * d, top.y - 4.9 * t * t * .55 - .4 * t, top.z + dir.z * d), g = Math.max(height(p.x, p.z), waterAt(p.x, p.z)); pts.push(p); if (p.y < g) { p.y = g; break; } }
    const H = pts[0].y - pts[pts.length - 1].y; if (H < 45) return false; let run = 0;
    for (const cr of [0, 1]) { const b = pos.length / 3; run = 0; pts.forEach((p, i) => { const k = i / (pts.length - 1), W = w * (.75 + k * 1.7) * .5; if (i) run += p.distanceTo(pts[i - 1]); for (const s of [-1, 1]) { const ox = cr ? dir.x * s * W * .6 : side.x * s * W, oz = cr ? dir.z * s * W * .6 : side.z * s * W; pos.push(p.x + ox, p.y, p.z + oz); uv.push((s + 1) / 2, -run / 130); ws.push(k); } if (i) { const o = b + i * 2; idx.push(o - 2, o - 1, o, o - 1, o + 1, o); } }); }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setAttribute('aW', new THREE.Float32BufferAttribute(ws, 1)); g.setIndex(idx); g.computeBoundingSphere();
    const m = new THREE.Mesh(g, this.fallMat); m.layers.set(LAYER.FX); m.renderOrder = -5; m.matrixAutoUpdate = false; this.scene.add(m); this.nature.falls.push(pts[pts.length - 1].clone()); return true;
  }
  _falls() {
    // rims with a long clear drop, best first, well spread
    const C = [], D = Array.from({ length: 8 }, (_, i) => [Math.cos(i * TAU / 8), Math.sin(i * TAU / 8)]);
    for (let x = -7600; x < 900; x += 55) for (let z = -4300; z < 900; z += 55) {
      if (karst(x, z) < .6 || Math.hypot(x - HANGAR.x, z - HANGAR.z) < 420 || PADS.some(p => Math.hypot(x - p.x, z - p.z) < p.r + p.f)) continue;
      const h = height(x, z); if (h < 170 || h > 620) continue;
      for (const [a, b] of D) { const lo = height(x + a * 62, z + b * 62); if (h - lo < 105) continue; const back = height(x - a * 34, z - b * 34); if (Math.abs(back - h) > 14) continue; const far = height(x + a * 150, z + b * 150); if (h - far < 105) continue; C.push({ x, z, h, a, b, s: h - Math.max(lo, far) + (Math.abs(z - riverZ(x)) < 700 ? 60 : 0) - Math.max(0, -x - 5600) * .02 }); }
    }
    C.sort((p, q) => q.s - p.s); const used = [];
    for (const c of C) {
      if (used.length >= 34) break; if (used.some(u => Math.hypot(u.x - c.x, u.z - c.z) < 330)) continue;
      const i = used.length, dir = V(c.a, 0, c.b); let e = 0; while (e < 62 && height(c.x + c.a * e, c.z + c.b * e) > c.h - 6) e += 2;
      if (i % 2 === 0) { // overhanging shelf
        const R = 46 + (i * 37 % 5) * 9, cx = c.x + c.a * (e + R * .30), cz = c.z + c.b * (e + R * .30), top = c.h + 3, seed = i * 7.3 + 1, g = shelfGeo(R, 14 + R * .17, seed, dir).translate(cx, top, cz);
        this._solid(g); const S = { x: cx, y: top, z: cz, R, rim: a => rimAt(R, seed, a) }; S.trees = ledgeTrees(this.nature.leaf, S, i + 1); for (const m of S.trees) this.scene.add(m); this.shelves.push(S);
        for (let u = -3; u <= 3; u++) for (let v = -3; v <= 3; v++) if (Math.hypot(u, v) < 3.3) { const s = R / 3.6, th = (u * u + v * v < 4 ? 18 : 10); this.col.add(cx + u * s, top - th, cz + v * s, s + .1, th + .5, s + .1, 'rock'); }
        const S0 = rimAt(R, seed, Math.atan2(c.b, c.a)); this._fall(V(cx + c.a * S0 * .97, top + .6, cz + c.b * S0 * .97), dir, 9 + i % 4 * 3);
      } else this._fall(V(c.x + c.a * e, c.h + .5, c.z + c.b * e), dir, 8 + i % 5 * 3);
      used.push(c);
    }
  }
  _arches() {
    const R = (x, d) => riverZ(x) + d;
    for (const [x0, z0, x1, z1, rise, th, s] of [[-3560, R(-3600, 235), -3650, R(-3600, -240), 170, 26, 1], [-5000, R(-4980, 190), -4960, R(-4980, -200), 150, 21, 5], [-2360, -2560, -2020, -2800, 130, 20, 9], [-6120, R(-6150, 215), -6180, R(-6150, -230), 165, 25, 13]]) {
      const a = V(x0, height(x0, z0) - 14, z0), b = V(x1, height(x1, z1) - 14, z1), up = Math.max(rise, Math.abs(a.y - b.y) * .4 + rise * .6), [g, line] = archGeo(a, b, up, th, s); this._solid(g); this.arches.push({ mid: line[23].clone(), a, b });
      for (let i = 1; i < line.length - 1; i += 2) { const p = line[i], e = Math.abs(i / 46 * 2 - 1), w = th * (.62 + .9 * e ** 3); this.col.add(p.x, p.y - w * .8, p.z, w * 1.7, w * 1.35, w * 1.7, 'rock'); }
    }
  }
  /** Broken aqueduct striding down the valley. */
  _viaduct() {
    const L = [], y = 128, A = [-4345, -120], B = [-4215, -720], n = 13, w = 15, gap = new Set([5, 6, 9]), dx = (B[0] - A[0]) / n, dz = (B[1] - A[1]) / n, span = Math.hypot(dx, dz), ang = -Math.atan2(dz, dx), X = i => A[0] + dx * i, Z = i => A[1] + dz * i;
    const box = (sx, sy, sz, x, yy, z, r = [0, 0, 0]) => L.push(tag(new THREE.BoxGeometry(sx, sy, sz, Math.ceil(sx / 6), Math.ceil(sy / 6), Math.ceil(sz / 6)).applyMatrix4(new THREE.Matrix4().compose(V(x, yy, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(...r)), V(1, 1, 1))), 1));
    for (let i = 0; i <= n; i++) { const x = X(i), z = Z(i), g = Math.min(height(x, z), height(x - 8, z), height(x + 8, z)) - 6, tp = gap.has(i) && gap.has(i - 1) ? g + 34 : y - 14; if (g > y - 24) continue; box(12, tp - g, w, x, (tp + g) / 2, z, [0, ang, 0]); box(15, 3, w + 3, x, tp - 1.5, z, [0, ang, 0]); this.col.add(x, g, z, 15, tp - g, 15, 'rock'); }
    for (let i = 0; i < n; i++) {
      const xc = X(i + .5), zc = Z(i + .5), len = span + .5; if (gap.has(i)) { const gy = height(xc, zc); box(len * .6, 7, w, xc + 10, gy + 3, zc, [.25, ang + .3, .32]); this.col.add(xc + 10, gy, zc, w, 6, len * .5, 'rock'); continue; }
      const s = new THREE.Shape(), h = len / 2, r = h - 6; s.moveTo(-h, 10); s.lineTo(h, 10); s.lineTo(h, -14); s.lineTo(r, -14); s.absellipse(0, -14, r, 17, 0, Math.PI, false); s.lineTo(-h, -14); s.closePath();
      const g = new THREE.ExtrudeGeometry(s, { depth: w, bevelEnabled: false, curveSegments: 14 }).translate(0, 0, -w / 2); g.applyMatrix4(new THREE.Matrix4().makeRotationY(ang).setPosition(xc, y, zc)); L.push(tag(g, 1));
      for (const sd of [-1, 1]) box(len, 3.4, 1.6, xc + Math.sin(ang) * sd * w * .46, y + 11.6, zc + Math.cos(ang) * sd * w * .46, [0, ang, 0]);
      for (let q = 0; q < 3; q++) this.col.add(X(i + (q + .5) / 3), y + 2, Z(i + (q + .5) / 3), 15, 8, 17, 'rock');
    }
    this._solid(mergeGeos(L.map(g => (g.index ? g.toNonIndexed() : g))));
  }
  /** Tall eight-sided steles of unknown make; the seams still carry light. */
  _steles() {
    const r = rng(8), L = [], P = [[-3060, -120, 74], [-3350, 420, 58], [-4010, -1020, 82], [-4860, -300, 66], [-5480, -1150, 90], [-2350, -1450, 62], [-1330, -2750, 70], [-3700, 560, 52]];
    for (const [x, z, H] of P) {
      const g = height(x, z) - 5, R = H * .085, tx = (r() - .5) * .14, tz = (r() - .5) * .14, M = new THREE.Matrix4().compose(V(x, g, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(tx, r() * 3, tz)), V(1, 1, 1)), add = (q, k) => { q.applyMatrix4(M); L.push(tag(q.index ? q.toNonIndexed() : q, k)); };
      add(new THREE.CylinderGeometry(R * 1.75, R * 2, 9, 8), 1); let y = 4;
      for (let i = 0; i < 4; i++) { const h = H * [.36, .27, .2, .13][i], a = R * (1 - i * .13), b = R * (1 - i * .13 - .10); add(new THREE.CylinderGeometry(b, a, h, 8, 3).translate(0, y + h / 2, 0), 1); y += h; if (i < 3) { add(new THREE.CylinderGeometry(b * .86, b * .86, 1.1, 8).translate(0, y + .5, 0), 2); y += 1; } }
      for (let i = 0; i < 4; i++) add(new THREE.BoxGeometry(.5, H * .28, .5).translate(R * .955, 4 + H * .19, 0).rotateY(i * Math.PI / 2 + Math.PI / 8), 2);
      this.col.add(x, g, z, R * 2, H, R * 2, 'rock'); this.steles.push(V(x, g + H * .6, z));
    }
    this._solid(mergeGeos(L));
  }
  /** Drifting sheets of mist over the river, at the foot of the falls and against the cliffs. */
  _mist() {
    const r = rng(12), P = []; for (const f of this.nature.falls) P.push([f.x, f.y + 14, f.z, 70 + r() * 40, .55]); for (let x = -7000; x < -2900; x += 95) P.push([x, RIVER_Y + 14 + r() * 22, riverZ(x) + (r() - .5) * 160, 130 + r() * 90, .34]);
    for (let i = 0; i < 90; i++) { const x = -7200 + r() * 7600, z = -3900 + r() * 4400; if (karst(x, z) < .7) continue; const h = height(x, z); if (h < 250) P.push([x, h + 26 + r() * 30, z, 150 + r() * 120, .26]); }
    const g = new THREE.InstancedBufferGeometry(), b = new THREE.PlaneGeometry(2, 1); g.index = b.index; g.attributes.position = b.attributes.position; g.attributes.uv = b.attributes.uv; g.instanceCount = P.length;
    const a = new Float32Array(P.length * 4), c = new Float32Array(P.length); P.forEach((p, i) => { a.set(p.slice(0, 4), i * 4); c[i] = p[4]; }); g.setAttribute('aP', new THREE.InstancedBufferAttribute(a, 4)); g.setAttribute('aA', new THREE.InstancedBufferAttribute(c, 1));
    const u = this.pipe.u; const m = this.mist = new THREE.Mesh(g, fxMat({ uniforms: { uDepth: u.uDepth, uNear: u.uNear, uFar: u.uFar, uRes: u.uRes },
      vertexShader: 'attribute vec4 aP;attribute float aA;varying vec2 vUv;varying vec4 vI;varying float vA,vD;uniform float uTime;void main(){vUv=uv;vec3 c=aP.xyz;c.x+=sin(uTime*.013+aP.z)*30.;vec3 r=normalize(vec3(viewMatrix[0][0],0.,viewMatrix[2][0]));vec3 w=c+r*position.x*aP.w+vec3(0.,1.,0.)*position.y*aP.w*.62;vec4 v=viewMatrix*vec4(w,1.);vD=-v.z;float d=distance(c,cameraPosition);vA=aA*smoothstep(aP.w*.35,aP.w*1.3,d)*smoothstep(5200.,2600.,d);vI=vec4(aP.xz*.0031,aP.w,0.);gl_Position=vA<.004?vec4(2.,2.,2.,1.):projectionMatrix*v;}',
      fragmentShader: `uniform sampler2D uNoise,uDepth;uniform vec2 uRes;uniform float uNear,uFar,uTime,uNight,uMist;uniform vec3 uKeyCol,uZenith,uHorizon,uSunDir;varying vec2 vUv;varying vec4 vI;varying float vA,vD;
void main(){vec2 q=vUv*2.-1.;float r=1.-dot(q,q);if(r<=0.)discard;float n=texture2D(uNoise,vUv*vec2(.42,.2)+vI.xy+uTime*vec2(.0021,.0008)).r*.6+texture2D(uNoise,vUv*vec2(1.1,.55)-vI.yx+uTime*vec2(-.004,.0015)).g*.4;
 float z=texture2D(uDepth,gl_FragCoord.xy/uRes).r;float l=uNear*uFar/(uFar-z*(uFar-uNear));float a=vA*r*smoothstep(.36,.70,n+r*.12)*clamp((l-vD)/(vI.z*.32),0.,1.);
 vec3 L=(uKeyCol*.17+uZenith*.55+uHorizon*.62)*vec3(.88,1.,1.04);gl_FragColor=vec4(L,a);}` })); m.frustumCulled = false; m.layers.set(LAYER.FX); m.renderOrder = -4; this.scene.add(m);
  }
  update(cam) {
    for (const s of this.shelves) { const d = Math.hypot(s.x - cam.x, s.y - cam.y, s.z - cam.z); for (const m of s.trees) { m.visible = d < this.nature.radius * 1.15; m.castShadow = d < 420; } }
    this.mist.visible = karst(cam.x, cam.z) > .01 || (cam.x < 3000 && cam.y > 150); }
}
void smooth; void lerp;
