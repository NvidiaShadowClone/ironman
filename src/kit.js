// Small hard-surface modelling kit: accumulate primitives, merge into one mesh with per-vertex PBR parameters.
import * as THREE from 'three';
import { mergeGeos, V } from './util.js';
import { patch, NOISE_FN } from './glsl.js';

export const chamfer = (w, h, d, c = Math.min(w, h, d) * .12) => {
  const s = new THREE.Shape(), a = w / 2 - c, b = h / 2 - c; s.moveTo(-a, -b); s.lineTo(a, -b); s.lineTo(a, b); s.lineTo(-a, b); s.closePath();
  const g = new THREE.ExtrudeGeometry(s, { depth: d - 2 * c, bevelEnabled: true, bevelSize: c, bevelThickness: c, bevelSegments: 1, steps: 1 }); g.translate(0, 0, -(d - 2 * c) / 2); return g;
};
export const lathe = (pts, seg = 20) => new THREE.LatheGeometry(pts.map(p => new THREE.Vector2(p[0], p[1])), seg);
/** Superellipse loft along Z. rings: [z, rx, ry, cy, power] */
export function loftZ(rings, seg = 20) {
  const pos = [], idx = [];
  rings.forEach(([z, rx, ry, cy = 0, n = 2]) => { for (let j = 0; j <= seg; j++) { const a = (j / seg) * Math.PI * 2, c = Math.cos(a), s = Math.sin(a); pos.push(Math.sign(c) * Math.pow(Math.abs(c), 2 / n) * rx, cy + Math.sign(s) * Math.pow(Math.abs(s), 2 / n) * ry, z); } });
  const w = seg + 1; for (let i = 0; i < rings.length - 1; i++) for (let j = 0; j < seg; j++) { const a = i * w + j; idx.push(a, a + 1, a + w, a + 1, a + w + 1, a + w); }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx); g.computeVertexNormals(); return g;
}
/** Flat wing-like plate from a 2D outline (x,z) with thickness. */
export const wing = (pts, th, c = th * .4) => {
  const s = new THREE.Shape(pts.map(p => new THREE.Vector2(p[0], p[1])));
  const g = new THREE.ExtrudeGeometry(s, { depth: th - 2 * c, bevelEnabled: true, bevelSize: c, bevelThickness: c, bevelSegments: 1 }); g.rotateX(Math.PI / 2); g.translate(0, th / 2 - c, 0); return g;
};

const M4 = new THREE.Matrix4(), Q = new THREE.Quaternion(), E = new THREE.Euler();
export class Kit {
  constructor() { this.l = []; }
  add(g, [x, y, z], col, { m = .3, r = .55, e = 0, rot, s } = {}) {
    if (g.index) g = g.toNonIndexed(); else g = g.clone();
    for (const k of Object.keys(g.attributes)) if (k !== 'position' && k !== 'normal') g.deleteAttribute(k);
    if (!g.attributes.normal) g.computeVertexNormals();
    Q.setFromEuler(E.set(...(rot || [0, 0, 0]))); g.applyMatrix4(M4.compose(V(x, y, z), Q, V(...(s || [1, 1, 1]))));
    const n = g.attributes.position.count, c = new Float32Array(n * 3), p = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) { c.set(col, i * 3); p[i * 3] = m; p[i * 3 + 1] = r; p[i * 3 + 2] = e; }
    g.setAttribute('color', new THREE.BufferAttribute(c, 3)); g.setAttribute('aM', new THREE.BufferAttribute(p, 3)); this.l.push(g); return this;
  }
  box(w, h, d, p, col, o = {}) { return this.add(o.c === 0 ? new THREE.BoxGeometry(w, h, d) : chamfer(w, h, d, o.c), p, col, o); }
  cyl(a, b, h, p, col, o = {}) { return this.add(new THREE.CylinderGeometry(a, b, h, o.seg || 18), p, col, o); }
  sph(r, p, col, o = {}) { return this.add(new THREE.SphereGeometry(r, o.seg || 18, 12), p, col, o); }
  geo() { return mergeGeos(this.l); }
  mesh(mat) { const m = new THREE.Mesh(this.geo(), mat); m.castShadow = m.receiveShadow = true; return m; }
}
export function kitMaterial({ env = null, key = '', wear = 1 } = {}) {
  const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1, metalness: 1 }); if (env) { mat.envMap = env; mat.envMapIntensity = 1; }
  mat.userData.hit = { value: 0 }; mat.userData.glow = { value: 1 };
  patch(mat, sh => {
    sh.uniforms.uHit = mat.userData.hit; sh.uniforms.uGlowK = mat.userData.glow;
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nattribute vec3 aM;varying vec3 vM,vP3;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvM=aM;vP3=position;');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', `#include <common>\nvarying vec3 vM,vP3;uniform float uHit,uGlowK;uniform sampler2D uNoise;${NOISE_FN}float wN;`)
      .replace('#include <color_fragment>', `#include <color_fragment>\n{vec4 a=texture2D(uNoise,vP3.xy*.13+vP3.z*.07),b=texture2D(uNoise,vP3.zy*.41+vP3.x*.19);wN=a.r*.6+b.b*.4;diffuseColor.rgb*=1.-${wear.toFixed(2)}*.35*smoothstep(.45,.75,wN);}`)
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor=clamp(vM.y+(wN-.5)*.3,.05,1.);')
      .replace('#include <metalnessmap_fragment>', 'float metalnessFactor=vM.x;')
      .replace('#include <emissivemap_fragment>', 'totalEmissiveRadiance+=diffuseColor.rgb*vM.z*uGlowK+vec3(1.,.55,.3)*uHit;');
  }, 'kit' + key + wear);
  return mat;
}
/** Clone a kit material so one object can flash independently. */
export const ownMat = () => kitMaterial();
