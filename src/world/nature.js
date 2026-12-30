// Streamed vegetation and boulders, waterfalls.
import * as THREE from 'three';
import { noise, V, rng, weld, mergeGeos, TAU, smooth } from '../util.js';
import { patch, LAYER, fxMat } from '../glsl.js';
import { PBR, AO_FRAG } from './pbr.js';
import { height, inCity, LAKE, PADS, CITY, PITCH, karst, riverZ, RIVER_Y } from './terrain.js';
import { emergent, understorey, palm, vines, fern, oak, fir, sharedLeaf } from './foliage.js';

const CELL = 220, CAP = 120;
const paint = (g, f) => { const p = g.attributes.position, n = g.attributes.normal, a = new Float32Array(p.count * 3); for (let i = 0; i < p.count; i++) a.set(f(p.getX(i), p.getY(i), p.getZ(i), n.getY(i)), i * 3); g.setAttribute('color', new THREE.BufferAttribute(a, 3)); g.deleteAttribute('uv'); return g.index ? g.toNonIndexed() : g; };

function boulder(hi) {
  const g = weld(new THREE.IcosahedronGeometry(1.5, hi ? 4 : 2)), p = g.attributes.position;
  for (let i = 0; i < p.count; i++) { const x = p.getX(i), y = p.getY(i), z = p.getZ(i), q = 1 + noise(x * .7 + 3, z * .7 + y) * .55; p.setXYZ(i, Math.round(x * q * 2.4) / 2.4 * .4 + x * q * .6, Math.max(-.6, y * q * .8), z * q); }
  g.computeVertexNormals(); return mergeGeos([paint(g, (x, y) => { const k = .7 + .3 * Math.sin(y * 5); return [.36 * k, .2 * k, .12 * k]; })]);
}

export class Nature {
  constructor(scene) {
    this.scene = scene; this.cells = new Map(); this.pool = []; this.radius = 1800; this.shadowR = 330;
    // boulders: triplanar sandstone, sand settled on top
    this.rock = patch(new THREE.MeshStandardMaterial({ roughness: .9 }), sh => {
      sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vW,vN2;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvW=(modelMatrix*instanceMatrix*vec4(position,1.)).xyz;vN2=mat3(instanceMatrix)*normal;');
      sh.fragmentShader = sh.fragmentShader.replace('#include <common>', `#include <common>\nvarying vec3 vW,vN2;uniform sampler2D uNoise;float gAO=1.,gR=.9;vec3 gN=vec3(0.);${PBR}`)
        .replace('#include <color_fragment>', `{vec3 p=vW,n=normalize(vN2);float dist=length(cameraPosition-p),top=smoothstep(.62,.86,n.y+(texture2D(uNoise,p.xz*.09).r-.5)*.5);vec4 m=texture2D(uNoise,vec2(p.y*.05,(p.x+p.z)*.011));vec3 l=mix(mix(vec3(.27,.105,.048),vec3(.50,.28,.155),m.r),vec3(.43,.235,.125),top)*(.75+.5*m.g)*mix(vec3(1.),vColor,.5);
 Srf S=srf0();if(dist<uDet){if(top<.97)walls(S,1.-top,5,p,n,.20);if(top>.03)ground(S,top,6,p,.3);}finish(S,dist);diffuseColor.rgb=l*S.a;gN=S.g;gAO=S.o.r*smoothstep(-1.2,.3,n.y);gR=S.o.g;}`)
        .replace('#include <roughnessmap_fragment>', 'float roughnessFactor=gR;').replace('#include <normal_fragment_maps>', 'normal=bumpN(normal,gN,.9);').replace('#include <aomap_fragment>', AO_FRAG);
    }, 'boulder');
    this.geo = [[fir(true), fir(false)], [oak(true), oak(false)], [boulder(true), boulder(false)]];
    // jungle: 3 emergent, 4 understorey, 5 palm, 6 vines, 7+ ground ferns
    this.leaf = sharedLeaf(); this.geo.push([emergent(true), emergent(false)], [understorey(true), understorey(false)], [palm(true), palm(false)], [vines(), vines()], [fern(0)], [fern(1)], [fern(2)]);
    this.floor = new Map(); this.floorPool = []; this.floorR = 150; this._falls();
  }
  _kind(x, z) { return x > 2900 && z > -3000 && z < 1500 ? 2 : (z < -1900 || x < -3000) && noise(x / 700, z / 700) > -.35 ? 0 : 1; }
  _make(i, j) {
    const x0 = i * CELL, z0 = j * CELL, k = this._kind(x0, z0), r = rng(i * 7919 + j * 104729 + 17);
    const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), up = V(0, 1, 0), c = new THREE.Color(); let mesh = null, n = 0, lo = 1e9, hi = -1e9;
    if (karst(x0 + CELL / 2, z0 + CELL / 2) > .3) return this._jungle(x0, z0, r);
    const max = k === 2 ? 26 : CAP;
    for (let a = 0; a < max; a++) {
      const x = x0 + r() * CELL, z = z0 + r() * CELL;
      if (Math.abs(x) < CITY.x1 * PITCH + 60 && z > CITY.z0 * PITCH - 60 && z < CITY.z1 * PITCH + 250) continue;
      if (k !== 2 && noise(x / 210 + 5, z / 210) + noise(x / 800, z / 800) * .8 < -.12 + r() * .2) continue;
      const h = height(x, z); if (h < 9 || h > 830 + r() * 60 || (h < LAKE.y + 2.5 && Math.hypot(x - LAKE.x, z - LAKE.z) < LAKE.r + 60)) continue;
      if (Math.abs(height(x + 3, z) - h) + Math.abs(height(x, z + 3) - h) > 4.2) continue;
      if (PADS.some(p => Math.hypot(x - p.x, z - p.z) < p.r + 22)) continue;
      if (!mesh) { mesh = this.pool.pop() || this._mesh(); mesh.material = k === 2 ? this.rock : this.leaf; mesh.customDepthMaterial = k === 2 ? undefined : this.leaf.userData.depth; }
      const s = k === 2 ? .5 + r() * r() * 5 : (.75 + r() * .85) * (h > 600 ? .7 : 1.25); q.setFromAxisAngle(up, r() * TAU);
      mesh.setMatrixAt(n, m4.compose(V(x, h - .3, z), q, V(s, s * (.85 + r() * .4), s))); c.setRGB(.8 + r() * .55, .8 + r() * .45, .75 + r() * .4); mesh.setColorAt(n, c); n++;
      if (h < lo) lo = h; if (h > hi) hi = h;
    }
    if (!mesh) return { mesh: null };
    mesh.count = n; mesh.instanceMatrix.needsUpdate = true; mesh.instanceColor.needsUpdate = true; mesh.visible = true;
    mesh.boundingSphere = new THREE.Sphere(V(x0 + CELL / 2, (lo + hi) / 2 + 6, z0 + CELL / 2), Math.hypot(CELL * .72, (hi - lo) / 2 + 14));
    return { mesh, k };
  }
  _leafMesh(cap, pool) { const m = pool.pop() || new THREE.InstancedMesh(this.geo[3][0], this.leaf, cap); if (!m.parent) { m.setColorAt(0, new THREE.Color(1, 1, 1)); m.matrixAutoUpdate = false; m.receiveShadow = true; m.customDepthMaterial = this.leaf.userData.depth; m.pool = pool; this.scene.add(m); } m.count = 0; m.visible = true; return m; }
  _free(m) { m.visible = false; m.pool.push(m); }
  _jungle(x0, z0, r) {
    const pools = this.jp || (this.jp = [[], [], []]), set = [], m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), q2 = new THREE.Quaternion(), up = V(0, 1, 0), c = new THREE.Color(); let lo = 1e9, hi = -1e9;
    const put = (k, cap, pool, p, s, sy, rot) => { let m = set[k]; if (!m) { m = set[k] = this._leafMesh(cap, pools[pool]); m.k = k; } if (m.count >= cap) return; m.setMatrixAt(m.count, m4.compose(p, rot, V(s, sy, s))); const v = .8 + r() * .5; c.setRGB(v * (.9 + r() * .3), v, v * (.8 + r() * .3)); m.setColorAt(m.count++, c); lo = Math.min(lo, p.y); hi = Math.max(hi, p.y); };
    for (let a = 0; a < 430; a++) {
      const x = x0 + r() * CELL, z = z0 + r() * CELL, h = height(x, z); if (h < 9 || h > 760) continue;
      const water = Math.hypot(x - LAKE.x, z - LAKE.z) < LAKE.r + 60 ? LAKE.y : Math.abs(z - riverZ(x)) < 130 ? RIVER_Y : 0; if (h < water + 1.5) continue;
      if (Math.abs(x) < CITY.x1 * PITCH + 60 && z > CITY.z0 * PITCH - 60 && z < CITY.z1 * PITCH + 250) continue;
      if (PADS.some(p => Math.hypot(x - p.x, z - p.z) < p.r + 26)) continue;
      const gx = height(x + 3, z) - h, gz = height(x, z + 3) - h, sl = Math.hypot(gx, gz) / 3; q.setFromAxisAngle(up, r() * TAU);
      if (sl > 1.25) { // cliffs: vines where it is steep, shrubs clinging to the rest
        const l = Math.hypot(gx, gz), rim = Math.abs(height(x + gx / l * 9, z + gz / l * 9) - h) < 14; if (rim && r() < .8) { q2.setFromAxisAngle(up, Math.atan2(-gx / l, -gz / l)); const s = .8 + r() * 1.2; put(6, 130, 2, V(x - gx / l * .8, h + 1, z - gz / l * .8), s, s * (.8 + r() * .9), q2); }
        else if (r() < (rim ? .9 : .55)) { const s = .25 + r() * .45; put(4, 220, 1, V(x, h - 1.2 * s, z), s, s, q); }
        continue;
      }
      const den = noise(x / 150 + 5, z / 150) * .6 + noise(x / 50, z / 50 + 8) * .3; if (den < -.34 + r() * .16) continue;
      const near = h - water < 7; if (near && r() < .5) { const s = .7 + r() * .7; put(5, 220, 1, V(x, h - .3, z), s, s, q); continue; }
      const t = r(), hs = h > 560 ? .7 : 1;
      if (t < .30) { const s = (.62 + r() * .62) * hs; put(3, 150, 0, V(x, h - .5, z), s, s * (.85 + r() * .4), q); }
      else if (t < .80) { const s = (.6 + r() * .8) * hs; put(4, 220, 1, V(x, h - .3, z), s, s * (.85 + r() * .4), q); }
      else { const s = .55 + r() * .75; put(5, 220, 1, V(x, h - .3, z), s, s * (.8 + r() * .7), q); }
    }
    const ms = set.filter(Boolean); if (!ms.length) return { mesh: null };
    const sp = new THREE.Sphere(V(x0 + CELL / 2, (lo + hi) / 2 + 8, z0 + CELL / 2), Math.hypot(CELL * .74, (hi - lo) / 2 + 26));
    for (const m of ms) { m.instanceMatrix.needsUpdate = m.instanceColor.needsUpdate = true; m.boundingSphere = sp; }
    return { mesh: null, set: ms, sp };
  }
  /** Ferns and ground leaves in a small ring around the player. */
  _floor(p, budget) {
    const C = 30, R = this.floorR, n = Math.ceil(R / C), ci = Math.floor(p.x / C), cj = Math.floor(p.z / C), t0 = performance.now(), low = p.y < 700 && karst(p.x, p.z) > .15;
    if (low) outer: for (let k = 0; k <= n; k++) for (let j = -k; j <= k; j++) for (let i = -k; i <= k; i += (Math.abs(j) === k ? 1 : Math.max(1, 2 * k))) {
      const id = (ci + i) + ',' + (cj + j); if (this.floor.has(id) || Math.hypot(i, j) * C > R) continue; const x0 = (ci + i) * C, z0 = (cj + j) * C, r = rng((ci + i) * 6151 + (cj + j) * 12289 + 5); let m = null, lo = 1e9, hi = -1e9;
      const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), up = V(0, 1, 0), c = new THREE.Color();
      if (karst(x0, z0) > .25) for (let a = 0; a < 64; a++) {
        const x = x0 + r() * C, z = z0 + r() * C, h = height(x, z), dx = height(x + 1.5, z) - h, dz = height(x, z + 1.5) - h; if (Math.abs(dx) + Math.abs(dz) > 2.2 || h < 12) continue;
        if ((Math.abs(z - riverZ(x)) < 130 && h < RIVER_Y + .8) || PADS.some(p => Math.hypot(x - p.x, z - p.z) < p.r + 6)) continue;
        if (noise(x / 26, z / 26) < -.25 + r() * .2) continue; if (!m) { m = this._leafMesh(64, this.floorPool); m.geometry = this.geo[7 + ((r() * 3) | 0)][0]; m.castShadow = false; }
        const s = .7 + r() * 1.1; q.setFromUnitVectors(up, V(-dx, 1.5, -dz).normalize()).multiply(new THREE.Quaternion().setFromAxisAngle(up, r() * TAU)); m.setMatrixAt(m.count, m4.compose(V(x, h - .06, z), q, V(s, s, s))); const v = .75 + r() * .55; c.setRGB(v, v, v * .85); m.setColorAt(m.count++, c); lo = Math.min(lo, h); hi = Math.max(hi, h);
      }
      if (m) { m.instanceMatrix.needsUpdate = m.instanceColor.needsUpdate = true; m.boundingSphere = new THREE.Sphere(V(x0 + C / 2, (lo + hi) / 2, z0 + C / 2), Math.hypot(C * .8, (hi - lo) / 2 + 3)); }
      this.floor.set(id, { m, i: ci + i, j: cj + j }); if (performance.now() - t0 > budget) break outer;
    }
    for (const [k, c] of this.floor) if (!low || Math.hypot((c.i + .5) * C - p.x, (c.j + .5) * C - p.z) > R + C * 2) { if (c.m) this._free(c.m); this.floor.delete(k); } else if (c.m) c.m.visible = p.y - c.m.boundingSphere.center.y < 120;
  }
  _mesh() { const m = new THREE.InstancedMesh(this.geo[0][0], this.leaf, CAP); m.setColorAt(0, new THREE.Color(1, 1, 1)); m.matrixAutoUpdate = false; m.receiveShadow = true; this.scene.add(m); return m; }
  update(p, budget = 1.4) {
    const R = this.radius, n = Math.ceil(R / CELL), ci = Math.floor(p.x / CELL), cj = Math.floor(p.z / CELL), t0 = performance.now();
    if (p.y < 2200) outer: for (let r = 0; r <= n; r++) for (let j = -r; j <= r; j++) for (let i = -r; i <= r; i += (Math.abs(j) === r ? 1 : Math.max(1, 2 * r))) {
      const k = (ci + i) + ',' + (cj + j); if (this.cells.has(k)) continue;
      if (Math.hypot(i, j) * CELL > R) continue;
      const c = this._make(ci + i, cj + j); c.i = ci + i; c.j = cj + j; this.cells.set(k, c); if (performance.now() - t0 > budget) break outer;
    }
    if (this.radius > 1000) this._floor(p, budget * .6);
    for (const [k, c] of this.cells) {
      const dx = (c.i + .5) * CELL - p.x, dz = (c.j + .5) * CELL - p.z, d = Math.hypot(dx, dz);
      if (d > R + CELL * 2) { if (c.set) for (const m of c.set) this._free(m); if (c.mesh) { c.mesh.visible = false; this.pool.push(c.mesh); } this.cells.delete(k); continue; }
      if (c.set) { const e = Math.hypot(d, p.y - c.sp.center.y); for (const m of c.set) { m.visible = m.k === 3 || e < (m.k === 6 ? R * .20 : R * .52); m.geometry = this.geo[m.k][e < (this.shadowR < 200 ? 130 : 230) ? 0 : 1]; m.castShadow = e < this.shadowR; } }
      if (c.mesh) { const e = Math.hypot(d, p.y - c.mesh.boundingSphere.center.y); c.mesh.geometry = this.geo[c.k][e < 260 ? 0 : 1]; c.mesh.castShadow = e < this.shadowR; }
    }
  }
  prime(p) { this.update(p, 1e9); }
  _falls() {
    this.falls = [];
    const mat = fxMat({
      vertexShader: 'varying vec2 vUv;varying vec3 vW;void main(){vUv=uv;vW=(modelMatrix*vec4(position,1.)).xyz;gl_Position=projectionMatrix*viewMatrix*vec4(vW,1.);}',
      fragmentShader: `uniform sampler2D uNoise;uniform float uTime,uNight;uniform vec3 uKeyCol,uZenith,uHorizon;varying vec2 vUv;varying vec3 vW;
void main(){float y=vUv.y;float wob=texture2D(uNoise,vec2(vUv.x*.6,y*.12+uTime*.05)).g-.5;float x=vUv.x+wob*.10;float a=texture2D(uNoise,vec2(x*1.6,y*.13+uTime*.085)).b,b=texture2D(uNoise,vec2(x*3.7+.3,y*.24+uTime*.15)).r;float cl=texture2D(uNoise,vec2(x*.45,y*.42+uTime*.24)).g;
float n=a*.6+b*.5;float ed=min(vUv.x,1.-vUv.x);float e=smoothstep(.02,.24,ed+(b-.5)*.34+(cl-.5)*.2);n=n*.8+(cl-.5)*.55+.08;vec3 L=uKeyCol*.32+uZenith*.6+uHorizon*.35;
vec3 c=mix(vec3(.25,.42,.48),vec3(.95,.98,1.),smoothstep(.28,.66,n))*L*.82;gl_FragColor=vec4(c,e*(.30+.68*smoothstep(.26,.56,n)));}`, side: THREE.DoubleSide,
    });
    for (const [ang, w] of [[-1.57, 78], [-2.05, 34], [-1.05, 44]]) {
      const dx = Math.cos(ang), dz = Math.sin(ang), pos = [], uv = [], idx = [], N = 34; let dist = 0, py = null;
      for (let i = 0; i <= N; i++) {
        const r = LAKE.r + 150 - i * (175 / N), cx = LAKE.x + dx * r, cz = LAKE.z + dz * r; let y = -1e9;
        for (let k = -2; k <= 2; k++) y = Math.max(y, height(cx - dz * k * w * .2, cz + dx * k * w * .2)); y = Math.max(y + 1.2, LAKE.y); if (py !== null) { y = Math.min(y, py); dist += Math.hypot(175 / N, py - y); } py = y;
        for (const s of [-1, 1]) { pos.push(cx - dz * s * w / 2 * (.7 + i / N * .5), y, cz + dx * s * w / 2 * (.7 + i / N * .5)); uv.push((s + 1) / 2, -dist / 60); }
        if (i) { const o = i * 2; idx.push(o - 2, o - 1, o, o - 1, o + 1, o); }
        if (i === N) this.falls.push(V(cx, LAKE.y, cz));
      }
      const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(idx); g.computeBoundingSphere();
      const m = new THREE.Mesh(g, mat); m.layers.set(LAYER.FX); m.renderOrder = -5; this.scene.add(m);
    }
  }
}
void inCity;
