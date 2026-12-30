// Streamed vegetation and boulders, waterfalls.
import * as THREE from 'three';
import { noise, V, rng, weld, mergeGeos, TAU, smooth } from '../util.js';
import { patch, LAYER, fxMat, LEAF_PARS, LEAF_COLOR } from '../glsl.js';
import { height, inCity, LAKE, PADS, CITY, PITCH } from './terrain.js';

const CELL = 220, CAP = 120;
const paint = (g, f) => { const p = g.attributes.position, n = g.attributes.normal, a = new Float32Array(p.count * 3); for (let i = 0; i < p.count; i++) a.set(f(p.getX(i), p.getY(i), p.getZ(i), n.getY(i)), i * 3); g.setAttribute('color', new THREE.BufferAttribute(a, 3)); g.deleteAttribute('uv'); return g.index ? g.toNonIndexed() : g; };

function conifer(hi) {
  const L = [], n = hi ? 7 : 3, seg = hi ? 11 : 5;
  if (hi) L.push(paint(new THREE.CylinderGeometry(.09, .26, 4, 6).translate(0, 2, 0), () => [.10, .065, .04]));
  for (let i = 0; i < n; i++) {
    const t = i / n, r = (1 - t) * 2.5 + .3, y = 1.6 + t * 9.6, h = hi ? 2.9 : 5;
    const g = new THREE.ConeGeometry(r, h, seg, hi ? 2 : 1, true).translate(0, y + h * .35, 0), p = g.attributes.position;
    for (let k = 0; k < p.count; k++) { // drooping, jagged skirts
      const x = p.getX(k), z = p.getZ(k), yy = p.getY(k), a = Math.atan2(z, x), low = 1 - (yy - (y - h * .15)) / h;
      const j = hi ? 1 + (Math.sin(a * 5 + i * 2.4) * .2 + Math.sin(a * 11 + i) * .12) * low : 1; p.setXYZ(k, x * j, yy - low * low * (hi ? .5 : 0) * (1 + Math.sin(a * 5 + i * 2.4)), z * j);
    }
    g.computeVertexNormals(); L.push(paint(g, (x, yy, z) => { const e = Math.hypot(x, z) / r; const k = .45 + .75 * e; return [.030 * k, .066 * k, .030 * k]; }));
  }
  return mergeGeos(L);
}
function broadleaf(hi) {
  const L = [], blob = (r, x, y, z, k) => { const g = weld(new THREE.IcosahedronGeometry(r, hi ? 3 : 1)), p = g.attributes.position; for (let i = 0; i < p.count; i++) { const q = 1 + noise(p.getX(i) * .8 + k, p.getZ(i) * .8 + p.getY(i) * .7) * (hi ? .5 : .2) + (hi ? noise(p.getX(i) * 2.6 + k, p.getZ(i) * 2.6 - p.getY(i) * 2.2) * .26 : 0); p.setXYZ(i, p.getX(i) * q, p.getY(i) * q * .8, p.getZ(i) * q); } g.computeVertexNormals(); g.translate(x, y, z); L.push(paint(g, (a, b) => { const s = .5 + .75 * smooth(y - r, y + r, b); return [.060 * s, .098 * s, .022 * s]; })); };
  if (hi) L.push(paint(new THREE.CylinderGeometry(.16, .38, 5, 6).translate(0, 2.5, 0), () => [.11, .08, .055]));
  blob(3, 0, 6.4, 0, 1); if (hi) { blob(2.2, 1.8, 5.4, .8, 3); blob(2.1, -1.6, 5.6, -1, 7); } blob(hi ? 1.9 : 2.2, .3, 8.6, .2, 11);
  return mergeGeos(L);
}
function boulder(hi) {
  const g = new THREE.IcosahedronGeometry(1.5, hi ? 3 : 1), p = g.attributes.position;
  for (let i = 0; i < p.count; i++) { const x = p.getX(i), y = p.getY(i), z = p.getZ(i), q = 1 + noise(x * .7 + 3, z * .7 + y) * .55; p.setXYZ(i, Math.round(x * q * 2.4) / 2.4 * .4 + x * q * .6, Math.max(-.6, y * q * .8), z * q); }
  g.computeVertexNormals(); return mergeGeos([paint(g, (x, y) => { const k = .7 + .3 * Math.sin(y * 5); return [.36 * k, .2 * k, .12 * k]; })]);
}

export class Nature {
  constructor(scene) {
    this.scene = scene; this.cells = new Map(); this.pool = []; this.radius = 1800;
    this.mat = patch(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: .92, side: THREE.DoubleSide }), sh => {
      sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nuniform float uTime,uRain;varying vec3 vLp;')
        .replace('#include <begin_vertex>', '#include <begin_vertex>\n{float s=instanceMatrix[3].x+instanceMatrix[3].z;float k=max(position.y-2.,0.)*.018*(1.+uRain*1.6);transformed.x+=sin(uTime*1.7+s)*k;transformed.z+=cos(uTime*1.3+s*1.3)*k;vLp=(instanceMatrix*vec4(position,0.)).xyz+instanceMatrix[3].xyz*.37;}');
      sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\n' + LEAF_PARS).replace('#include <color_fragment>', '#include <color_fragment>\n' + LEAF_COLOR).replace('#include <normal_fragment_maps>', 'normal=normalize(normal+leafN);');
    }, 'tree');
    this.geo = [[conifer(true), conifer(false)], [broadleaf(true), broadleaf(false)], [boulder(true), boulder(false)]];
    this._falls();
  }
  _kind(x, z) { return x > 2900 && z > -3000 && z < 1500 ? 2 : (z < -1900 || x < -3000) && noise(x / 700, z / 700) > -.35 ? 0 : 1; }
  _make(i, j) {
    const x0 = i * CELL, z0 = j * CELL, k = this._kind(x0, z0), r = rng(i * 7919 + j * 104729 + 17);
    const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), up = V(0, 1, 0), c = new THREE.Color(); let mesh = null, n = 0, lo = 1e9, hi = -1e9;
    const max = k === 2 ? 26 : CAP;
    for (let a = 0; a < max; a++) {
      const x = x0 + r() * CELL, z = z0 + r() * CELL;
      if (Math.abs(x) < CITY.x1 * PITCH + 60 && z > CITY.z0 * PITCH - 60 && z < CITY.z1 * PITCH + 250) continue;
      if (k !== 2 && noise(x / 210 + 5, z / 210) + noise(x / 800, z / 800) * .8 < -.12 + r() * .2) continue;
      const h = height(x, z); if (h < 9 || h > 830 + r() * 60 || (h < LAKE.y + 2.5 && Math.hypot(x - LAKE.x, z - LAKE.z) < LAKE.r + 60)) continue;
      if (Math.abs(height(x + 3, z) - h) + Math.abs(height(x, z + 3) - h) > 4.2) continue;
      if (PADS.some(p => Math.hypot(x - p.x, z - p.z) < p.r + 22)) continue;
      if (!mesh) mesh = this.pool.pop() || this._mesh();
      const s = k === 2 ? .5 + r() * r() * 5 : (.75 + r() * .85) * (h > 600 ? .7 : 1.25); q.setFromAxisAngle(up, r() * TAU);
      mesh.setMatrixAt(n, m4.compose(V(x, h - .3, z), q, V(s, s * (.85 + r() * .4), s))); c.setRGB(.8 + r() * .55, .8 + r() * .45, .75 + r() * .4); mesh.setColorAt(n, c); n++;
      if (h < lo) lo = h; if (h > hi) hi = h;
    }
    if (!mesh) return { mesh: null };
    mesh.count = n; mesh.instanceMatrix.needsUpdate = true; mesh.instanceColor.needsUpdate = true; mesh.visible = true;
    mesh.boundingSphere = new THREE.Sphere(V(x0 + CELL / 2, (lo + hi) / 2 + 6, z0 + CELL / 2), Math.hypot(CELL * .72, (hi - lo) / 2 + 14));
    return { mesh, k };
  }
  _mesh() { const m = new THREE.InstancedMesh(this.geo[0][0], this.mat, CAP); m.setColorAt(0, new THREE.Color(1, 1, 1)); m.matrixAutoUpdate = false; m.receiveShadow = true; this.scene.add(m); return m; }
  update(p, budget = 1.4) {
    const R = this.radius, n = Math.ceil(R / CELL), ci = Math.floor(p.x / CELL), cj = Math.floor(p.z / CELL), t0 = performance.now();
    if (p.y < 2200) outer: for (let r = 0; r <= n; r++) for (let j = -r; j <= r; j++) for (let i = -r; i <= r; i += (Math.abs(j) === r ? 1 : Math.max(1, 2 * r))) {
      const k = (ci + i) + ',' + (cj + j); if (this.cells.has(k)) continue;
      if (Math.hypot(i, j) * CELL > R) continue;
      const c = this._make(ci + i, cj + j); c.i = ci + i; c.j = cj + j; this.cells.set(k, c); if (performance.now() - t0 > budget) break outer;
    }
    for (const [k, c] of this.cells) {
      const dx = (c.i + .5) * CELL - p.x, dz = (c.j + .5) * CELL - p.z, d = Math.hypot(dx, dz);
      if (d > R + CELL * 2) { if (c.mesh) { c.mesh.visible = false; this.pool.push(c.mesh); } this.cells.delete(k); continue; }
      if (c.mesh) { const near = Math.hypot(d, p.y - c.mesh.boundingSphere.center.y) < 330; c.mesh.geometry = this.geo[c.k][near ? 0 : 1]; c.mesh.castShadow = near; }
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
