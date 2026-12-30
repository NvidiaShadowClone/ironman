// The ARC armour: lofted body surfaces carrying bevelled plates, on an articulated rigid-joint rig.
// Convention: the figure faces +Z, its left is +X, limbs hang along -Y. u=0 outer side, .25 front, .5 inner, .75 back.
import * as THREE from 'three';
import { V, TAU, clamp, mergeGeos, rng, easeOut, smooth, lerp } from '../util.js';
import { patch, NOISE_FN } from '../glsl.js';
import { MODELS, loadModel, modelMaterial, modelMesh, bakeModel, lockedPlates } from './model.js';
import { lathe, chamfer, wing } from '../kit.js';

export const PART = { PRIMARY: 0, SECOND: 1, ACCENT: 2, DARK: 3, GLOW: 4, STEEL: 5, VISOR: 6, CLOTH: 7, SKIN: 8, HAIR: 9 };
const { PRIMARY, SECOND, ACCENT, DARK, GLOW, STEEL, VISOR, CLOTH, SKIN, HAIR } = PART;

export const DESIGNS = [
  { id: 'strider', wide: .17, model: 'strider', entry: 'back', name: 'Ochre Strider', blurb: 'Pathfinder frame. Exposed servos, woven undersuit, twin back thrusters. Turn rate +10%.', cost: 0, helmet: 0, shoulder: 0, wings: 0, bulk: 1, coat: 0, heft: .52, cols: ['#bd8620', '#2b2d31', '#8b8a86', '#ff8b2e'], tail: '#6a52ff', hue: [.44, .44], mod: { turn: 1.1 } },
  { id: 'crimson7', iron: true, model: 'crimson7', name: 'Crimson Seven', blurb: 'Three hundred interlocking plates in red and gold. Blasts +10%.', cost: 0, helmet: 0, shoulder: 0, wings: 0, bulk: 1, coat: .28, cols: ['#a81712', '#c8a064', '#8f959c', '#8fdcff'], hue: [.03, .36, .60, .62], mod: { weapon: 1.1 } },
  { id: 'crimson3', iron: true, model: 'crimson3', face: [.012, .078], name: 'Crimson Three', blurb: 'Broad shoulders and a hard right cross. Armour +12%, melee +30%.', cost: 0, helmet: 0, shoulder: 0, wings: 0, bulk: 1.06, coat: .32, cols: ['#941510', '#d6a54e', '#a3a5a8', '#9be2ff'], hue: [.04, .26, .57, .65], mod: { armor: 1.12, melee: 1.3 } },
  { id: 'gilded42', iron: true, model: 'gilded42', name: 'Gilded Forty-Two', blurb: 'Gold over red, cut into clean split shells. Top speed +8%.', cost: 0, helmet: 0, shoulder: 0, wings: 0, bulk: 1, coat: .3, cols: ['#8f1510', '#d9a75c', '#8f959c', '#a6e4ff'], hue: [.034, .14, .495, .42], mod: { speed: 1.08 } },
  { id: 'crimson7b', iron: true, model: 'crimson7b', name: 'Crimson Ordnance', blurb: 'Deep red heavy variant with thigh racks. Blasts +6%, armour +6%.', cost: 0, helmet: 0, shoulder: 0, wings: 0, bulk: 1.03, coat: .3, cols: ['#8c1210', '#c9a566', '#9aa6b8', '#c4ecff'], hue: [.007, .11, .597, .36], mod: { weapon: 1.06, armor: 1.06 } },
  { id: 'vanguard', name: 'ARC-1 Vanguard', blurb: 'The original field frame. Balanced in every regime.', cost: 0, helmet: 0, shoulder: 0, wings: 0, bulk: 1, cols: ['#78828d', '#e4e8ec', '#2a6df0', '#4fb8ff'], mod: {} },
  { id: 'kestrel', name: 'ARC-2 Kestrel', blurb: 'Stripped plates and a six-vane back. Top speed +12%, armour -10%.', cost: 1800, helmet: 1, shoulder: 1, wings: 1, bulk: .92, cols: ['#4d5864', '#b9c8d6', '#12a5bd', '#59f0ff'], mod: { speed: 1.12, armor: .9 } },
  { id: 'bastion', name: 'ARC-3 Bastion', blurb: 'Siege plating over reinforced joints. Armour +45%, turn rate -12%.', cost: 3200, helmet: 2, shoulder: 2, wings: 0, bulk: 1.16, cols: ['#77796f', '#cfc7ae', '#e0861c', '#ffb347'], mod: { armor: 1.45, turn: .88, melee: 1.5 } },
  { id: 'nocturne', name: 'ARC-4 Nocturne', blurb: 'Radar-soaking black composite. Enemies lock 40% slower.', cost: 4500, helmet: 1, shoulder: 0, wings: 2, bulk: .96, cols: ['#23252d', '#454a57', '#6a3be0', '#a06bff'], mod: { stealth: .6, energy: 1.1 } },
  { id: 'tempest', name: 'ARC-5 Tempest', blurb: 'Storm-grade capacitors. Energy +40%, blasts +15%.', cost: 6500, helmet: 0, shoulder: 1, wings: 2, bulk: 1, cols: ['#eef1f4', '#7d8995', '#2450c0', '#7fd8ff'], mod: { energy: 1.4, weapon: 1.15 } },
  { id: 'zenith', name: 'ARC-6 Zenith', blurb: 'The final frame. Every system over-driven.', cost: 12000, helmet: 2, shoulder: 1, wings: 1, bulk: 1.04, cols: ['#3b434d', '#f4f6f8', '#1fae74', '#8dffcf'], mod: { speed: 1.15, armor: 1.25, energy: 1.25, weapon: 1.2 } },
];

// ---------- surfaces ----------
/** rings: [t, ra, rb, ca, cb, n] ordered along the axis; axis 'y' -> (x,z), axis 'z' -> (x,y) */
function surf(rings, axis = 'y') {
  const R = rings.map(r => [r[0], r[1], r[2], r[3] || 0, r[4] || 0, r[5] || 2.3]).sort((a, b) => a[0] - b[0]), n = R.length;
  const at = t => {
    let i = 0; while (i < n - 2 && t > R[i + 1][0]) i++;
    const a = R[i], b = R[i + 1], p = R[Math.max(0, i - 1)], q = R[Math.min(n - 1, i + 2)], h = b[0] - a[0], s = clamp((t - a[0]) / h, -.3, 1.3), s2 = s * s, s3 = s2 * s, o = [];
    for (let k = 1; k < 6; k++) { const m0 = (b[k] - p[k]) / (b[0] - p[0] || 1) * h, m1 = (q[k] - a[k]) / (q[0] - a[0] || 1) * h; o.push((2 * s3 - 3 * s2 + 1) * a[k] + (s3 - 2 * s2 + s) * m0 + (-2 * s3 + 3 * s2) * b[k] + (s3 - s2) * m1); }
    return o;
  };
  const S = (u, t, out = V()) => {
    const [ra, rb, ca, cb, e] = at(t), c = Math.cos(u * TAU), s = Math.sin(u * TAU), k = 2 / e;
    const a = ca + Math.max(ra, .001) * Math.sign(c) * Math.pow(Math.abs(c), k), b = cb + Math.max(rb, .001) * Math.sign(s) * Math.pow(Math.abs(s), k);
    return axis === 'y' ? out.set(a, t, b) : out.set(a, b, t);
  };
  S.lo = R[0][0]; S.hi = R[n - 1][0]; S.axis = axis;
  S.normal = (u, t) => { const e = .004, a = S(u - e, t), b = S(u + e, t), c = S(u, t - e), d = S(u, t + e), n = b.sub(a).cross(d.sub(c)).normalize(), k = at(t), cc = axis === 'y' ? V(k[2], t, k[3]) : V(k[2], k[3], t); if (n.dot(S(u, t).sub(cc)) < 0) n.negate(); return n; };
  return S;
}
function finish(pos, idx, uv, part, outward) {
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(idx);
  // orient consistently using the first non-degenerate triangle
  const P = i => V(pos[i * 3], pos[i * 3 + 1], pos[i * 3 + 2]); let sum = 0;
  for (let i = 0; i < idx.length; i += 3) { const a = P(idx[i]), b = P(idx[i + 1]), c = P(idx[i + 2]); sum += b.sub(a).cross(c.sub(a)).dot(outward(idx[i])); }
  if (sum < 0) for (let i = 0; i < idx.length; i += 3) { const t = idx[i]; idx[i] = idx[i + 1]; idx[i + 1] = t; }
  g.setIndex(idx); g.computeVertexNormals(); return label(g, part);
}
function label(g, part) { const n = g.attributes.position.count; g.setAttribute('aP', new THREE.BufferAttribute(new Float32Array(n).fill(part), 1)); if (!g.attributes.uv) g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(n * 2), 2)); for (const k of Object.keys(g.attributes)) if (!['position', 'normal', 'uv', 'aP'].includes(k)) g.deleteAttribute(k); return g; }
/** full closed shell */
function shell(S, part, { seg = 26, rows = 14, lo = S.lo, hi = S.hi, k = 1, off = 0 } = {}) {
  const pos = [], uv = [], idx = [], N = [];
  for (let j = 0; j <= rows; j++) { const t = lo + (hi - lo) * j / rows; for (let i = 0; i <= seg; i++) { const u = i / seg, p = S(u, t), n = S.normal(u, t); if (k !== 1) S.axis === 'y' ? (p.x *= k, p.z *= k) : p.multiplyScalar(k); p.addScaledVector(n, off); pos.push(p.x, p.y, p.z); uv.push(u * .5, t); N.push(n); } }
  const w = seg + 1; for (let j = 0; j < rows; j++) for (let i = 0; i < seg; i++) { const a = j * w + i; idx.push(a, a + 1, a + w, a + 1, a + w + 1, a + w); }
  for (const j of [0, rows]) { const c = V(); for (let i = 0; i < seg; i++) c.add(V(...pos.slice((j * w + i) * 3, (j * w + i) * 3 + 3))); c.divideScalar(seg); const o = pos.length / 3, dn = S.axis === 'y' ? V(0, j ? 1 : -1, 0) : V(0, 0, j ? 1 : -1); pos.push(c.x, c.y, c.z); uv.push(0, 0); N.push(dn); for (let i = 0; i < seg; i++) j ? idx.push(o, j * w + i, j * w + i + 1) : idx.push(o, i + 1, i); }
  // caps share winding with the wall, so orient with the wall only
  const g = finish(pos, idx, uv, part, i => N[i]);
  const p = g.attributes.normal; for (let j = 0; j <= rows; j++) { const a = j * w, b = a + seg, n = V(p.getX(a) + p.getX(b), p.getY(a) + p.getY(b), p.getZ(a) + p.getZ(b)).normalize(); p.setXYZ(a, n.x, n.y, n.z); p.setXYZ(b, n.x, n.y, n.z); }
  return g;
}
/** raised plate over a surface. q = 4 corners [u,t] (TL,TR,BR,BL); h = thickness; crisp chamfered rim */
function plate(S, q, part, h = .015, { nu = 9, nv = 7, bev = .10, puff = 0 } = {}) {
  const out = [], map = (s, t) => { const a = (1 - s) * (1 - t), b = s * (1 - t), c = s * t, d = (1 - s) * t; return [q[0][0] * a + q[1][0] * b + q[2][0] * c + q[3][0] * d, q[0][1] * a + q[1][1] * b + q[2][1] * c + q[3][1] * d]; };
  const pt = (s, t, k) => { const [u, v] = map(s, t); return S(u, v).addScaledVector(S.normal(u, v), k + (puff ? puff * 16 * s * (1 - s) * t * (1 - t) : 0)); };
  const wid = pt(0, .5, 0).distanceTo(pt(.5, .5, 0)) * 2, hei = pt(.5, 0, 0).distanceTo(pt(.5, 1, 0)), bs = Math.min(.3, bev * .06 / Math.max(wid, .01)), bt = Math.min(.3, bev * .06 / Math.max(hei, .01));
  { const pos = [], uv = [], idx = [], N = []; for (let j = 0; j <= nv; j++) for (let i = 0; i <= nu; i++) { const s = bs + (1 - 2 * bs) * i / nu, t = bt + (1 - 2 * bt) * j / nv, p = pt(s, t, h); pos.push(p.x, p.y, p.z); uv.push(s * wid + q[0][0], t * hei + q[0][1]); const m = map(s, t); N.push(S.normal(m[0], m[1])); }
    for (let j = 0; j < nv; j++) for (let i = 0; i < nu; i++) { const a = j * (nu + 1) + i; idx.push(a, a + 1, a + nu + 1, a + 1, a + nu + 2, a + nu + 1); } out.push(finish(pos, idx, uv, part, i => N[i])); }
  const rim = []; for (let i = 0; i < nu; i++) rim.push([i / nu, 0]); for (let j = 0; j < nv; j++) rim.push([1, j / nv]); for (let i = nu; i > 0; i--) rim.push([i / nu, 1]); for (let j = nv; j > 0; j--) rim.push([0, j / nv]); rim.push(rim[0]);
  const cen = pt(.5, .5, h * .5), strip = (f0, f1) => { const pos = [], uv = [], idx = []; rim.forEach((r, i) => { const a = f0(r), b = f1(r); pos.push(a.x, a.y, a.z, b.x, b.y, b.z); uv.push(.01, .01, .01, .01); if (i) { const o = i * 2; idx.push(o - 2, o - 1, o, o - 1, o + 1, o); } }); out.push(finish(pos, idx, uv, part, i => V(pos[i * 3], pos[i * 3 + 1], pos[i * 3 + 2]).sub(cen))); };
  const ins = ([s, t]) => [bs + (1 - 2 * bs) * s, bt + (1 - 2 * bt) * t];
  strip(r => pt(...ins(r), h), r => pt(...r, h * .62)); strip(r => pt(...r, h * .62), r => pt(...r, -.006));
  return mergeGeos(out);
}
const place = (g, part, [x, y, z], rot = [0, 0, 0], s = 1) => { if (g.index === null) { g.setIndex([...Array(g.attributes.position.count).keys()]); } const m = new THREE.Matrix4().compose(V(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(...rot)), typeof s === 'number' ? V(s, s, s) : V(...s)); g.applyMatrix4(m); if (m.determinant() < 0) { const a = g.index.array; for (let i = 0; i < a.length; i += 3) { const t = a[i]; a[i] = a[i + 1]; a[i + 1] = t; } } return label(g, part); };
const mirrorX = g => { const m = g.clone(); m.applyMatrix4(new THREE.Matrix4().makeScale(-1, 1, 1)); const a = m.index.array.slice(); for (let i = 0; i < a.length; i += 3) { const t = a[i]; a[i] = a[i + 1]; a[i + 1] = t; } m.setIndex(new THREE.BufferAttribute(a, 1)); return m; };
const nozzle = (r, l) => lathe([[r * .55, 0], [r * .8, -l * .15], [r, -l * .55], [r * .96, -l], [r * .84, -l], [r * .8, -l * .5], [r * .5, -l * .2]], 18);
const disc = r => new THREE.CircleGeometry(r, 20).rotateX(Math.PI / 2);        // faces -Y

// ---------- shared detail normal map ----------
let detailTex = null;
function detailMap() {
  if (detailTex) return detailTex;
  const N = 512, H = new Float32Array(N * N).fill(1), r = rng(31);
  const line = (x0, y0, x1, y1, w, d) => { const n = Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0)) | 0; for (let i = 0; i <= n; i++) { const x = x0 + (x1 - x0) * i / n, y = y0 + (y1 - y0) * i / n; for (let b = -w; b <= w; b++) for (let a = -w; a <= w; a++) { const o = ((y + b + N) & (N - 1)) * N + ((x + a + N) & (N - 1)); H[o] = Math.min(H[o], 1 - d * (1 - Math.max(Math.abs(a), Math.abs(b)) / (w + 1))); } } };
  const split = (x, y, w, h, d) => { if (d === 0 || w < 60 || h < 60) { const k = r(); if (k < .22) for (let i = 0; i < 4; i++) line(x + w * .3, y + h * .35 + i * 9, x + w * .7, y + h * .35 + i * 9, 2, .9); if (k > .5) for (const [a, b] of [[.12, .12], [.88, .12], [.12, .88], [.88, .88]]) for (let q = 0; q < 14; q++) line(x + w * a, y + h * b, x + w * a, y + h * b, 3, .55); return; }
    if (w > h) { const c = x + w * (.3 + r() * .4) | 0; line(c, y, c, y + h, 1, .8); split(x, y, c - x, h, d - 1); split(c, y, x + w - c, h, d - 1); } else { const c = y + h * (.3 + r() * .4) | 0, k = (r() - .5) * 30 | 0; void k; line(x, c, x + w, c, 1, .8); split(x, y, w, c - y, d - 1); split(x, c, w, y + h - c, d - 1); } };
  split(0, 0, N, N, 5);
  const D = new Uint8Array(N * N * 4);
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) { const g = (a, b) => H[((y + b + N) & (N - 1)) * N + ((x + a + N) & (N - 1))], dx = (g(-1, 0) - g(1, 0)) * 1.3, dy = (g(0, -1) - g(0, 1)) * 1.3, l = 1 / Math.hypot(dx, dy, 1), o = (y * N + x) * 4; D[o] = (dx * l * .5 + .5) * 255; D[o + 1] = (dy * l * .5 + .5) * 255; D[o + 2] = (l * .5 + .5) * 255; D[o + 3] = 255; }
  const t = new THREE.DataTexture(D, N, N); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter; t.generateMipmaps = true; t.anisotropy = 8; t.repeat.set(2.4, 2.4); t.needsUpdate = true;
  return (detailTex = t);
}

export function suitMaterial(cols, physical) {
  const M = physical ? THREE.MeshPhysicalMaterial : THREE.MeshStandardMaterial;
  const m = new M({ roughness: 1, metalness: 1, normalMap: detailMap(), normalScale: new THREE.Vector2(.4, .4) });
  if (physical) { m.clearcoat = .55; m.clearcoatRoughness = .16; }
  const u = m.userData.u = {
    uC: { value: Array.from({ length: 10 }, () => new THREE.Color()) }, uGlowI: { value: 1 }, uDmg: { value: 0 }, uHeat: { value: 0 }, uFill: { value: .06 },
    uMR: { value: [[.92, .34], [.55, .26], [.9, .24], [.45, .55], [0, .5], [1, .2], [0, .2], [0, .8], [0, .6], [0, .7]].map(a => new THREE.Vector2(...a)) },
  };
  m.userData.setCols = c => { const k = u.uC.value; k[0].set(c[0]); k[1].set(c[1]); k[2].set(c[2]); k[3].set('#15181c'); k[4].set(c[3]); k[5].set('#a9b0b8'); k[6].set(c[3]); k[7].set('#1a222c'); k[8].set('#9c6a4c'); k[9].set('#1c130d'); };
  m.userData.setCols(cols);
  patch(m, sh => {
    Object.assign(sh.uniforms, u);
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nattribute float aP;varying float vPt;varying vec3 vOb;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvPt=aP;vOb=position;');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', `#include <common>\nvarying float vPt;varying vec3 vOb;uniform vec3 uC[10];uniform vec2 uMR[10];uniform float uGlowI,uDmg,uHeat,uFill;uniform sampler2D uNoise;${NOISE_FN}int pI;float sN,sW;`)
      .replace('#include <color_fragment>', `pI=int(vPt+.5);vec4 n1=texture2D(uNoise,vOb.xy*1.7+vOb.z),n2=texture2D(uNoise,vOb.zy*5.3+vOb.x*3.);sN=n2.b;sW=n1.r*.5+n2.r*.5;diffuseColor.rgb=uC[pI];
float scorch=smoothstep(.72-uDmg*.38,.80-uDmg*.3,n1.r*.6+n2.g*.5)*step(.02,uDmg);if(pI<4||pI==5){diffuseColor.rgb*=(.90+.2*n1.g);diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.018),scorch*.85);}`)
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor=clamp(uMR[pI].y+(sN-.5)*.22+(sW-.5)*.18+scorch*.4+uWet*-.08,.06,1.);')
      .replace('#include <metalnessmap_fragment>', 'float metalnessFactor=uMR[pI].x*(1.-scorch*.6);')
      .replace('#include <emissivemap_fragment>', `if(pI==4||pI==6)totalEmissiveRadiance+=mix(uC[pI],vec3(1.),.28)*(pI==4?2.6:2.9)*uGlowI;else totalEmissiveRadiance+=vec3(1.,.25,.05)*scorch*uHeat*2.*step(.55,n2.b);
totalEmissiveRadiance+=diffuseColor.rgb*uFill;`);
  }, 'suit' + (physical ? 'P' : 'S'));
  return m;
}

// ---------- geometry ----------
const geoCache = new Map();
/** Returns { joint: { front:[geo], back:[geo], under:[geo] } } for a design. */
function buildGeometry(d) {
  const key = [d.helmet, d.shoulder, d.wings, d.bulk].join(); if (geoCache.has(key)) return geoCache.get(key);
  const out = {}, B = d.bulk;
  const J = n => out[n] || (out[n] = { f: [], b: [], u: [] });
  const add = (j, g, side) => { if (!side) { g.computeBoundingBox(); side = g.boundingBox.min.z + g.boundingBox.max.z > -.004 ? 'f' : 'b'; } J(j)[side].push(g); };
  const mq = q => [q[1], q[0], q[3], q[2]].map(([u, t]) => [.5 - u, t]);
  const k = (r, s = B) => r.map(a => { const c = [...a]; c[1] *= s; c[2] *= s; return c; });
  const under = (j, S, s = .88, part = CLOTH) => J(j).u.push(shell(S, part, { k: s, seg: 18, rows: 9 }));

  // --- torso ---
  const chest = surf(k([[-.13, .135, .100, 0, 0, 2.5], [-.05, .152, .110, 0, .002, 2.6], [.05, .188, .130, 0, .006, 2.7], [.14, .214, .142, 0, .008, 2.8], [.22, .222, .136, 0, .002, 2.7], [.285, .188, .118, 0, -.008, 2.4], [.340, .104, .092, 0, -.006, 2.1]], (B + 1) / 2));
  add('chest', shell(chest, DARK, { rows: 18, seg: 34 }), 'b'); under('chest', chest, .86);
  const cp = (q, p, h, o) => { add('chest', plate(chest, q, p, h, o)); add('chest', plate(chest, mq(q), p, h, o)); };
  cp([[.222, .232], [.055, .262], [.015, .135], [.196, .098]], SECOND, .024, { nu: 12, nv: 9, puff: .012 });          // pectorals
  cp([[.232, .300], [.075, .292], [.055, .272], [.226, .246]], PRIMARY, .020);                                        // clavicle
  cp([[.192, .084], [.045, .118], [.075, .030], [.185, .012]], ACCENT, .018, { puff: .004 });                          // under-pec
  cp([[.030, .118], [-.085, .130], [-.07, .010], [.058, .018]], PRIMARY, .020);                                       // ribs
  cp([[.180, -.002], [.075, .014], [.09, -.075], [.175, -.085]], PRIMARY, .014);
  cp([[.060, .002], [-.07, -.004], [-.06, -.095], [.078, -.090]], STEEL, .010);
  cp([[-.035, .262], [-.225, .292], [-.225, .120], [-.075, .100]], SECOND, .022, { nu: 11, nv: 8, puff: .006 });      // scapula
  cp([[-.085, .090], [-.222, .106], [-.215, -.030], [-.09, -.045]], PRIMARY, .018);
  cp([[-.10, -.052], [-.222, -.040], [-.215, -.112], [-.10, -.112]], ACCENT, .012);
  add('chest', plate(chest, [[.768, .312], [.732, .312], [.736, -.10], [.764, -.10]], STEEL, .026, { nv: 14, nu: 3 }));
  for (let i = 0; i < 6; i++) add('chest', plate(chest, [[.757, .24 - i * .055], [.743, .24 - i * .055], [.743, .215 - i * .055], [.757, .215 - i * .055]], GLOW, .030, { nu: 2, nv: 2 }));
  add('chest', plate(chest, [[.345, .325], [.155, .325], [.17, .300], [.33, .300]], ACCENT, .024));                    // collar
  // energy core: tapered hexagon housing with a triple-bar lens
  { const z = chest(.25, .165).z, c = [0, .168, z + .010], hx = (r0, r1, h) => new THREE.CylinderGeometry(r0, r1, h, 6, 1), R = Math.PI / 2;
    add('chest', place(hx(.066, .080, .045), PRIMARY, [c[0], c[1], c[2] - .002], [R, 0, 0], [1, 1, 1.12]), 'f'); add('chest', place(hx(.055, .058, .014), STEEL, [c[0], c[1], c[2] + .026], [R, 0, 0], [1, 1, 1.12]), 'f');
    add('chest', place(hx(.043, .046, .012), DARK, [c[0], c[1], c[2] + .031], [R, 0, 0], [1, 1, 1.12]), 'f'); add('chest', place(hx(.024, .026, .012), GLOW, [c[0], c[1], c[2] + .036], [R, 0, 0], [1, 1, 1.12]), 'f');
    for (let i = 0; i < 6; i++) { const a = i * TAU / 6 + TAU / 12; add('chest', place(chamfer(.022, .006, .008, .002), GLOW, [Math.cos(a) * .0345, c[1] + Math.sin(a) * .0386, c[2] + .036], [0, 0, a + Math.PI / 2]), 'f'); }
    for (const s of [-1, 1]) add('chest', place(chamfer(.006, .07, .01, .002), GLOW, [s * .088, c[1] - .055, chest(.25 - s * .07, .11).z + .020], [-.12, s * .25, s * .42]), 'f'); }
  // back thruster pods
  { const pod = surf(k([[-.125, .034, .032], [-.06, .044, .042], [.05, .050, .046], [.12, .040, .034], [.15, .016, .014]]));
    for (const s of [-1, 1]) { const at = [s * .088, .135, chest(.75, .13).z - .030], rot = [.20, 0, s * .10]; const g = [shell(pod, PRIMARY, { seg: 16, rows: 9 }), plate(pod, [[.98, .10], [.52, .10], [.56, -.02], [.94, -.02]], ACCENT, .008), plate(pod, [[.98, -.035], [.52, -.035], [.55, -.09], [.95, -.09]], SECOND, .008)];
      for (const q of g) { q.applyMatrix4(new THREE.Matrix4().compose(V(...at), new THREE.Quaternion().setFromEuler(new THREE.Euler(...rot)), V(1, 1, 1))); add('chest', q, 'b'); }
      add('chest', place(nozzle(.036, .06), STEEL, [at[0] + s * .012, at[1] - .115, at[2] - .024], rot), 'b'); add('chest', place(disc(.025), GLOW, [at[0] + s * .014, at[1] - .138, at[2] - .029], rot), 'b'); } }

  // --- abdomen & pelvis ---
  const abd = surf(k([[-.09, .140, .098, 0, 0, 2.5], [0, .128, .094, 0, .002, 2.5], [.07, .132, .098, 0, .002, 2.5], [.16, .145, .105, 0, .002, 2.5]], (B + 1) / 2));
  add('spine', shell(abd, DARK, { rows: 8 }), 'b'); under('spine', abd, .9);
  const ap = (q, p, h) => { add('spine', plate(abd, q, p, h, { nu: 6, nv: 4 })); add('spine', plate(abd, mq(q), p, h, { nu: 6, nv: 4 })); };
  ap([[.243, .098], [.135, .104], [.142, .050], [.243, .040]], PRIMARY, .014); ap([[.243, .032], [.146, .042], [.155, -.012], [.243, -.024]], PRIMARY, .014); ap([[.243, -.032], [.160, -.020], [.175, -.064], [.243, -.074]], ACCENT, .014);
  ap([[.120, .100], [.000, .100], [.02, .030], [.130, .040]], STEEL, .010); ap([[.130, .030], [.010, .022], [.03, -.055], [.145, -.045]], PRIMARY, .012); ap([[-.03, .095], [-.21, .095], [-.20, .02], [-.02, .02]], PRIMARY, .012); ap([[-.02, .012], [-.20, .012], [-.19, -.06], [-.01, -.06]], STEEL, .010);
  const pel = surf(k([[.09, .134, .096, 0, 0, 2.5], [.03, .152, .112, 0, 0, 2.6], [-.05, .160, .118, 0, -.004, 2.5], [-.11, .128, .100, 0, 0, 2.2], [-.155, .055, .062, 0, 0, 2]], (B + 1) / 2));
  add('pelvis', shell(pel, DARK, { rows: 11 }), 'b'); under('pelvis', pel, .9);
  const pp = (q, p, h, o) => { add('pelvis', plate(pel, q, p, h, o)); add('pelvis', plate(pel, mq(q), p, h, o)); };
  add('pelvis', plate(pel, [[.335, .042], [.165, .042], [.215, -.125], [.285, -.125]], SECOND, .020, { puff: .006 })); pp([[.150, .052], [-.09, .052], [-.05, -.040], [.120, -.070]], PRIMARY, .024, { puff: .006 }); pp([[.10, .020], [-.03, .020], [-.02, -.018], [.085, -.024]], ACCENT, .034);
  pp([[-.105, .045], [-.235, .045], [-.225, -.09], [-.08, -.06]], PRIMARY, .018); add('pelvis', plate(pel, [[.79, .06], [.71, .06], [.725, -.06], [.775, -.06]], STEEL, .024));

  // --- neck & head ---
  const neck = surf([[-.03, .062, .066], [.03, .056, .060], [.09, .054, .060, 0, .006]]); add('neck', shell(neck, DARK, { rows: 6, seg: 18 }), 'b'); for (let i = 0; i < 3; i++) add('neck', plate(neck, [[.98, .062 - i * .026], [.52, .062 - i * .026], [.52, .046 - i * .026], [.98, .046 - i * .026]], STEEL, .006, { nv: 2 })); under('neck', surf([[-.04, .058, .060], [.09, .050, .054, 0, .004]]), 1, SKIN);
  const hd = surf([[-.030, .040, .050, 0, .026, 2.2], [-.005, .057, .078, 0, .018, 2.4], [.045, .073, .099, 0, .008, 2.5], [.105, .080, .108, 0, 0, 2.4], [.160, .079, .106, 0, -.004, 2.3], [.210, .062, .084, 0, -.008, 2.1], [.243, .026, .034, 0, -.010, 2]]);
  add('head', shell(hd, DARK, { rows: 18, seg: 30 }), 'b');
  const hp = (q, p, h, o) => { add('head', plate(hd, q, p, h, o)); add('head', plate(hd, mq(q), p, h, o)); };
  const hv = d.helmet;
  if (hv === 0) { // swept visor band with split faceplate
    hp([[.247, .112], [.085, .126], [.075, .108], [.247, .086]], VISOR, .010, { nu: 9, nv: 3 }); hp([[.249, .168], [.09, .170], [.070, .134], [.249, .121]], SECOND, .018, { nu: 9 }); hp([[.247, .078], [.10, .098], [.125, .018], [.247, -.004]], SECOND, .016, { nu: 8 }); hp([[.095, .094], [-.03, .100], [.00, .030], [.115, .018]], PRIMARY, .016);
    hp([[.247, -.010], [.13, .010], [.15, -.022], [.247, -.028]], PRIMARY, .016);
  } else if (hv === 1) { // twin slits, sharp muzzle
    hp([[.226, .100], [.110, .128], [.105, .110], [.222, .088]], VISOR, .010, { nu: 8, nv: 2 }); hp([[.249, .176], [.09, .176], [.085, .138], [.249, .106]], SECOND, .020, { nu: 9 }); hp([[.249, .098], [.235, .086], [.225, -.012], [.249, -.022]], ACCENT, .028, { nu: 3 }); hp([[.222, .080], [.095, .100], [.120, .010], [.215, -.010]], SECOND, .014); hp([[.09, .100], [-.03, .108], [.00, .02], [.11, .010]], PRIMARY, .016);
  } else { // heavy T-visor
    hp([[.248, .126], [.10, .126], [.10, .100], [.248, .100]], VISOR, .008, { nu: 8, nv: 2 }); hp([[.249, .097], [.228, .097], [.232, .040], [.249, .036]], VISOR, .008, { nu: 2 }); hp([[.249, .180], [.07, .176], [.065, .136], [.249, .134]], PRIMARY, .026); hp([[.220, .092], [.08, .092], [.105, -.004], [.226, -.018]], SECOND, .024, { puff: .004 }); hp([[.07, .120], [-.04, .120], [-.01, .02], [.09, .01]], PRIMARY, .022);
  }
  hp([[.232, .214], [.02, .206], [.035, .176], [.232, .182]], PRIMARY, .014, { nu: 9 }); hp([[-.01, .206], [-.225, .214], [-.225, .125], [-.045, .130]], PRIMARY, .015, { nu: 9 }); hp([[-.06, .115], [-.225, .115], [-.20, .025], [-.05, .035]], SECOND, .013);
  add('head', plate(hd, [[.268, .238], [.232, .238], [.236, .176], [.264, .176]], ACCENT, .024, { nu: 3 })); add('head', plate(hd, [[.735, .236], [.765, .236], [.760, .10], [.740, .10]], ACCENT, .022, { nu: 3, nv: 10 }));
  for (const s of [-1, 1]) { const x = s * .087; add('head', place(new THREE.CylinderGeometry(.024, .029, .018, 14), STEEL, [x, .098, -.012], [0, 0, s * -Math.PI / 2]), 'b'); add('head', place(new THREE.CylinderGeometry(.012, .012, .021, 12), GLOW, [x, .098, -.012], [0, 0, s * -Math.PI / 2]), 'b');
    if (hv !== 2) { const f = wing([[-.012, .02], [.012, .02], [.004, -.075], [-.008, -.095]], .007); add('head', place(f, ACCENT, [s * .092, .128, -.028], [-.45, 0, s * Math.PI / 2 - s * .12]), 'b'); } }
  // pilot's bare head
  { const h2 = surf([[-.035, .030, .036, 0, .034, 2.2], [-.010, .047, .062, 0, .020, 2.3], [.035, .060, .078, 0, .008, 2.3], [.085, .066, .088, 0, 0, 2.3], [.140, .067, .090, 0, -.004, 2.2], [.185, .052, .070, 0, -.006, 2.1], [.212, .020, .028, 0, -.008, 2]]); const U = J('head').u;
    U.push(shell(h2, SKIN, { rows: 16, seg: 26 })); U.push(plate(h2, [[.262, .10], [.238, .10], [.228, .045], [.272, .045]], SKIN, .017, { nu: 4 })); U.push(plate(h2, [[.95, .15], [.55, .15], [.60, .02], [.90, .02]], HAIR, .009, { nu: 12 })); U.push(plate(h2, [[1.06, .206], [.44, .206], [.44, .130], [1.06, .130]], HAIR, .012, { nu: 18 })); U.push(plate(h2, [[.40, .214], [.10, .214], [.10, .165], [.40, .165]], HAIR, .013, { nu: 12 }));
    for (const s of [-1, 1]) { const u = .25 + s * .052; U.push(plate(h2, [[u + .024, .104], [u - .024, .104], [u - .022, .090], [u + .022, .090]], DARK, .002, { nu: 4, nv: 2 })); U.push(plate(h2, [[u + .030, .122], [u - .030, .122], [u - .028, .113], [u + .028, .113]], HAIR, .006, { nu: 4, nv: 2 })); U.push(place(new THREE.SphereGeometry(.016, 8, 8), SKIN, [s * .067, .08, -.005], [0, 0, 0], [.5, 1.4, 1])); } U.push(plate(h2, [[.285, .022], [.215, .022], [.222, .012], [.278, .012]], HAIR, .001, { nu: 4, nv: 2 })); }

  // --- arms (left side, then mirrored) ---
  const L = {}, l = (j, g) => (L[j] || (L[j] = { f: [], b: [], u: [] })) && (g.computeBoundingBox(), L[j][g.boundingBox.min.z + g.boundingBox.max.z > -.004 ? 'f' : 'b'].push(g)), lu = (j, g) => (L[j] || (L[j] = { f: [], b: [], u: [] })).u.push(g);
  const arm = surf(k([[.035, .046, .048], [-.04, .060, .063], [-.13, .058, .062], [-.23, .047, .050], [-.295, .044, .046]]));
  l('shoulder', shell(arm, DARK, { rows: 9, seg: 18 })); lu('shoulder', shell(arm, CLOTH, { k: .85, rows: 7, seg: 14 }));
  l('shoulder', plate(arm, [[.20, -.085], [-.18, -.085], [-.14, -.215], [.16, -.215]], PRIMARY, .016, { puff: .003 })); l('shoulder', plate(arm, [[.44, -.085], [.215, -.085], [.18, -.20], [.42, -.205]], SECOND, .013)); l('shoulder', plate(arm, [[.80, -.09], [.58, -.09], [.60, -.21], [.80, -.21]], STEEL, .010)); l('shoulder', plate(arm, [[.99, -.232], [.01, -.232], [.01, -.255], [.99, -.255]], ACCENT, .010, { nu: 20, nv: 2 }));
  l('shoulder', place(new THREE.CylinderGeometry(.034, .034, .104, 16), STEEL, [0, -.29, 0], [0, 0, Math.PI / 2]));
  const big = d.shoulder === 2 ? 1.28 : d.shoulder === 1 ? 1.0 : 1.12;
  const paul = surf(k([[-.105, .076, .084, .014], [-.055, .088, .098, .018], [0, .092, .100, .016], [.045, .080, .088, .010], [.078, .052, .058, .004], [.092, .016, .018, 0]], big));
  l('pauldron', plate(paul, [[.36, .084], [-.36, .084], [-.33, .030], [.33, .030]], SECOND, .014, { nu: 18, puff: .003 })); l('pauldron', plate(paul, [[.31, .022], [-.31, .022], [-.27, -.036], [.27, -.036]], PRIMARY, .012, { nu: 18 })); l('pauldron', plate(paul, [[.25, -.042], [-.25, -.042], [-.18, -.092], [.18, -.092]], d.shoulder === 1 ? SECOND : ACCENT, .010, { nu: 16 })); l('pauldron', shell(paul, DARK, { rows: 8, seg: 20, off: -.008 }));
  l('pauldron', plate(paul, [[.055, .012], [-.055, .012], [-.045, -.022], [.045, -.022]], GLOW, .017, { nu: 4, nv: 2 }));
  if (d.shoulder === 2) l('pauldron', plate(paul, [[.20, .090], [-.20, .090], [-.17, .045], [.17, .045]], PRIMARY, .034, { nu: 12 }));
  if (d.shoulder === 1) l('pauldron', place(wing([[0, .05], [.10, .0], [.13, -.09], [.02, -.06]], .012), ACCENT, [.065 * big, .035, 0], [0, 0, .5]));
  const fore = surf(k([[.030, .044, .046], [-.045, .058, .058], [-.12, .058, .056], [-.20, .046, .045], [-.255, .038, .040]]));
  l('elbow', shell(fore, DARK, { rows: 9, seg: 18 })); lu('elbow', shell(fore, CLOTH, { k: .82, rows: 7, seg: 14 }));
  l('elbow', plate(fore, [[.19, .004], [-.19, .004], [-.15, -.175], [.15, -.175]], SECOND, .022, { nu: 11, puff: .006 })); l('elbow', plate(fore, [[.46, -.020], [.21, -.012], [.17, -.175], [.44, -.180]], PRIMARY, .015)); l('elbow', plate(fore, [[.79, -.012], [.54, -.020], [.56, -.180], [.83, -.175]], PRIMARY, .015)); l('elbow', plate(fore, [[.99, -.190], [.01, -.190], [.01, -.222], [.99, -.222]], ACCENT, .016, { nu: 22, nv: 2 })); l('elbow', plate(fore, [[.12, .040], [-.12, .040], [-.10, .012], [.10, .012]], ACCENT, .020));
  for (const z of [-.020, .020]) { l('elbow', place(chamfer(.020, .115, .022, .005), PRIMARY, [.078 * B, -.095, z], [0, 0, .07])); l('elbow', place(nozzle(.0105, .02), STEEL, [.0745 * B, -.148, z])); l('elbow', place(disc(.008), GLOW, [.0745 * B, -.158, z])); }
  l('elbow', plate(fore, [[.035, -.060], [-.035, -.060], [-.03, -.150], [.03, -.150]], GLOW, .0245, { nu: 2, nv: 4 }));
  // hands
  const palm = surf([[.012, .030, .032], [-.030, .023, .043], [-.075, .021, .045], [-.100, .017, .042]]); l('wrist', shell(palm, DARK, { rows: 6, seg: 16 })); lu('wrist', shell(palm, SKIN, { k: .92, rows: 5, seg: 12 })); l('wrist', plate(palm, [[.17, -.008], [-.17, -.008], [-.17, -.085], [.17, -.085]], PRIMARY, .010)); l('wrist', plate(palm, [[.10, -.02], [-.10, -.02], [-.10, -.06], [.10, -.06]], SECOND, .015));
  l('wrist', place(new THREE.CylinderGeometry(.022, .026, .008, 18), STEEL, [-.023, -.050, 0], [0, 0, Math.PI / 2])); l('wrist', place(new THREE.CylinderGeometry(.016, .016, .010, 18), GLOW, [-.025, -.050, 0], [0, 0, Math.PI / 2]));
  for (const [z, y, r] of [[.036, -.018, .6], [.040, -.048, .5]]) { const g = () => new THREE.CapsuleGeometry(.0105, .026, 3, 8); l('wrist', place(g(), DARK, [-.012, y - .012, z + (y < -.03 ? .016 : .004)], [r, 0, 0])); lu('wrist', place(g(), SKIN, [-.012, y - .012, z + (y < -.03 ? .012 : 0)], [r, 0, 0], .85)); }
  for (let i = 0; i < 4; i++) { const z = -.0315 + i * .0210, len = [.030, .036, .040, .034][i]; for (const [j, y0, ln] of [['fingA', 0, len + .008], ['fingB', 0, len]]) { l(j, place(new THREE.CapsuleGeometry(.0092, ln * .75, 3, 8), DARK, [0, y0 - ln * .55, z])); l(j, place(chamfer(.012, ln * .78, .0165, .003), j === 'fingA' ? PRIMARY : STEEL, [.0058, y0 - ln * .52, z])); lu(j, place(new THREE.CapsuleGeometry(.0085, ln * .75, 3, 8), SKIN, [0, y0 - ln * .55, z])); } }

  // --- legs ---
  const th = surf(k([[.045, .078, .088, .004, 0, 2.3], [-.05, .096, .104, .004, 0, 2.4], [-.17, .092, .100, 0, 0, 2.4], [-.30, .072, .080, 0, .002, 2.3], [-.41, .060, .066, 0, .004, 2.2], [-.44, .056, .062, 0, .004, 2.2]]));
  l('hip', shell(th, DARK, { rows: 13, seg: 22 })); lu('hip', shell(th, CLOTH, { k: .86, rows: 9, seg: 16 }));
  l('hip', plate(th, [[.375, -.055], [.115, -.030], [.145, -.275], [.340, -.285]], SECOND, .021, { nu: 11, nv: 10, puff: .008 })); l('hip', plate(th, [[.095, -.005], [-.145, -.005], [-.10, -.265], [.120, -.280]], PRIMARY, .021, { nu: 10, nv: 9, puff: .004 })); l('hip', plate(th, [[.060, -.060], [-.060, -.060], [-.045, -.180], [.045, -.180]], ACCENT, .029, { nu: 5 })); l('hip', plate(th, [[.835, -.050], [.590, -.070], [.62, -.250], [.88, -.255]], PRIMARY, .015)); l('hip', plate(th, [[.565, -.080], [.400, -.080], [.37, -.270], [.59, -.260]], STEEL, .010)); l('hip', plate(th, [[.380, -.302], [.09, -.300], [.130, -.375], [.350, -.375]], ACCENT, .018)); l('hip', plate(th, [[.94, -.290], [.56, -.280], [.58, -.350], [.92, -.350]], PRIMARY, .012));
  l('hip', place(new THREE.CylinderGeometry(.044, .044, .142 * B, 18), STEEL, [0, -.43, 0], [0, 0, Math.PI / 2])); for (const s of [-1, 1]) l('hip', place(new THREE.CylinderGeometry(.018, .018, .148 * B, 14), ACCENT, [0, -.43, 0], [0, 0, Math.PI / 2]));
  const sh = surf(k([[.03, .058, .062, 0, .004], [-.05, .066, .074, 0, -.006], [-.13, .070, .080, .002, -.016], [-.22, .062, .070, 0, -.014], [-.32, .050, .056, 0, -.006], [-.41, .046, .052, 0, 0]]));
  l('knee', shell(sh, DARK, { rows: 13, seg: 22 })); lu('knee', shell(sh, CLOTH, { k: .84, rows: 9, seg: 16 }));
  l('knee', plate(sh, [[.375, .062], [.125, .062], [.165, -.045], [.335, -.045]], ACCENT, .034, { nu: 8, puff: .010 })); l('knee', plate(sh, [[.385, -.058], [.115, -.058], [.175, -.335], [.325, -.335]], SECOND, .024, { nu: 9, nv: 10, puff: .006 })); l('knee', plate(sh, [[.095, -.045], [-.130, -.045], [-.090, -.260], [.140, -.290]], PRIMARY, .022, { nv: 9, puff: .005 })); l('knee', plate(sh, [[.630, -.045], [.405, -.045], [.360, -.290], [.590, -.260]], PRIMARY, .018, { nv: 9 })); l('knee', plate(sh, [[.835, -.050], [.665, -.050], [.68, -.170], [.82, -.170]], STEEL, .014)); l('knee', plate(sh, [[1.0, -.350], [0, -.350], [0, -.382], [1.0, -.382]], ACCENT, .016, { nu: 24, nv: 2 }));
  l('knee', plate(sh, [[.262, -.10], [.238, -.10], [.242, -.25], [.258, -.25]], GLOW, .0325, { nu: 2, nv: 4 }));
  l('knee', place(nozzle(.030, .055), STEEL, [0, -.185, -.092 * B], [.32, 0, 0])); l('knee', place(disc(.021), GLOW, [0, -.205, -.099 * B], [.32, 0, 0]));
  // boots
  const ft = surf([[-.098, .030, .036, 0, -.046, 2.4], [-.070, .050, .056, 0, -.034, 2.7], [-.010, .056, .060, 0, -.034, 2.8], [.060, .058, .044, 0, -.052, 2.8], [.120, .055, .031, 0, -.066, 2.7], [.165, .040, .021, 0, -.076, 2.5], [.182, .018, .011, 0, -.084, 2.2]].map(r => { r[1] *= (B + 1) / 2; return r; }), 'z');
  l('ankle', shell(ft, PRIMARY, { rows: 16, seg: 22 })); lu('ankle', shell(ft, DARK, { k: .93, rows: 9, seg: 14 })); l('ankle', plate(ft, [[.44, .155], [.06, .155], [.05, .085], [.45, .085]], SECOND, .009)); l('ankle', plate(ft, [[.42, .075], [.08, .075], [.10, .020], [.40, .020]], ACCENT, .010)); l('ankle', plate(ft, [[.10, .010], [-.02, .010], [-.02, -.075], [.14, -.075]], SECOND, .010)); l('ankle', plate(ft, [[.52, .010], [.40, .010], [.36, -.075], [.52, -.075]], SECOND, .010));
  l('ankle', place(chamfer(.108 * B, .016, .150, .006), DARK, [0, -.092, .085])); l('ankle', place(chamfer(.098 * B, .018, .080, .006), DARK, [0, -.090, -.055])); for (const [z, r] of [[-.052, .030], [.075, .027]]) { l('ankle', place(new THREE.TorusGeometry(r, .006, 6, 18), STEEL, [0, -.099, z], [Math.PI / 2, 0, 0])); l('ankle', place(disc(r * .85), GLOW, [0, -.1005, z])); }
  l('ankle', place(new THREE.TorusGeometry(.052 * B, .012, 8, 22), STEEL, [0, .012, -.004], [Math.PI / 2, 0, 0]));
  for (const [j, o] of Object.entries(L)) for (const [side, m] of [['L', g => g], ['R', mirrorX]]) { const t = J(j + side); for (const q of ['f', 'b', 'u']) for (const g of o[q]) t[q].push(m(g.clone())); }

  // --- moving parts: flaps, pods, wings (geometry at hinge origin) ---
  const mv = (n, gs) => { out[n] = { f: gs, b: [], u: [], moving: true }; };
  const flap = (w, h, p, tip = ACCENT) => [place(chamfer(w, h, .012, .004), p, [0, -h / 2, 0]), place(chamfer(w * .8, h * .22, .015, .004), tip, [0, -h * .88, 0])];
  for (const s of ['L', 'R']) {
    mv('flapUp' + s, flap(.062, .105, PRIMARY)); mv('flapLo' + s, flap(.055, .085, SECOND)); mv('calfFlapO' + s, flap(.050, .110, PRIMARY)); mv('calfFlapI' + s, flap(.044, .100, PRIMARY)); mv('foreFlap' + s, flap(.040, .080, STEEL));
    const pod = [place(chamfer(.078, .050, .13, .010), PRIMARY, [0, 0, 0]), place(chamfer(.084, .018, .10, .006), ACCENT, [0, .027, -.005])]; for (const [a, b] of [[-.022, .010], [.022, .010], [-.022, -.011], [.022, -.011], [0, 0]]) { pod.push(place(new THREE.CylinderGeometry(.0095, .0095, .012, 10), DARK, [a, b, .064], [Math.PI / 2, 0, 0])); pod.push(place(new THREE.ConeGeometry(.007, .016, 8), GLOW, [a, b, .070], [Math.PI / 2, 0, 0])); } mv('pod' + s, pod);
    const m = s === 'L' ? g => g : mirrorX;
    if (d.wings === 1) mv('wing' + s, [0, 1, 2].flatMap(i => [m(place(wing([[0, .035], [.24 - i * .04, -.01], [.30 - i * .05, -.075], [.02, -.045]], .010), i ? PRIMARY : SECOND, [0, .06 - i * .075, 0], [-1.35, .1 + i * .1, -.15 - i * .35])), m(place(wing([[.10, .005], [.23 - i * .04, -.022], [.24 - i * .04, -.032], [.10, -.008]], .013), GLOW, [0, .06 - i * .075, 0], [-1.35, .1 + i * .1, -.15 - i * .35]))]));
    if (d.wings === 2) mv('wing' + s, [m(place(wing([[0, .06], [.22, .04], [.42, -.06], [.44, -.10], [.20, -.075], [.03, -.08]], .013), PRIMARY, [0, .03, 0], [-1.4, .15, .25])), m(place(wing([[.05, -.02], [.22, -.03], [.40, -.085], [.20, -.06]], .017), ACCENT, [0, .03, 0], [-1.4, .15, .25])), m(place(wing([[0, .04], [.16, .0], [.24, -.08], [.03, -.06]], .011), SECOND, [0, -.07, 0], [-1.4, .1, -.5]))]);
  }
  const res = {}; for (const [n, o] of Object.entries(out)) { res[n] = { moving: o.moving }; for (const q of ['f', 'b', 'u']) if (o[q].length) res[n][q] = mergeGeos(o[q].map(g => { if (!g.index) g.setIndex([...Array(g.attributes.position.count).keys()]); return g; })); }
  geoCache.set(key, res); return res;
}

// joint: [parent, x, y, z] (left side; right mirrored)
const TREE = [
  ['pelvis', 'root', 0, 0, 0], ['spine', 'pelvis', 0, .10, 0], ['chest', 'spine', 0, .13, 0], ['neck', 'chest', 0, .312, -.004], ['head', 'neck', 0, .060, .014],
  ['pauldronL', 'chest', .236, .218, -.004], ['shoulderL', 'chest', .236, .211, -.004], ['elbowL', 'shoulderL', 0, -.292, 0], ['wristL', 'elbowL', 0, -.258, 0], ['fingAL', 'wristL', 0, -.098, 0], ['fingBL', 'fingAL', 0, -.040, 0],
  ['hipL', 'pelvis', .092, -.055, 0], ['kneeL', 'hipL', 0, -.43, 0], ['ankleL', 'kneeL', 0, -.415, 0],
  ['flapUpL', 'chest', .060, .285, -.128], ['flapLoL', 'chest', .110, -.010, -.128], ['podL', 'pauldronL', -.020, .098, -.030], ['wingL', 'chest', .065, .20, -.165],
  ['calfFlapOL', 'kneeL', .060, -.060, -.052], ['calfFlapIL', 'kneeL', -.058, -.060, -.052], ['foreFlapL', 'elbowL', .030, -.010, -.060],
];
export const JOINTS = []; for (const t of TREE) { JOINTS.push(t[0]); if (t[0].endsWith('L')) JOINTS.push(t[0].slice(0, -1) + 'R'); }

const REST = {}; for (const [n, p, x, y, z] of TREE) for (const k of n.endsWith('L') ? [1, -1] : [0]) { const f = q => (k < 0 && q.endsWith('L') ? q.slice(0, -1) + 'R' : q); REST[f(n)] = { p: f(p), o: V(k < 0 ? -x : x, y, z), s: n === 'head' ? 1.07 : n === 'wristL' ? 1.14 : n === 'ankleL' ? 1.16 : 1 }; }
/** Where flames, beams and shots leave the built-in frames, in joint space (left side). */
const ANCHORS = { boots: [[0, -.098, -.052, .034], [0, -.098, .072, .028]], palm: [-.030, -.050, 0, .019], back: [.105, -.008, -.205, .036], backRot: [.20, 0, .10], calf: [0, -.21, -.103, .026], core: [0, .168, .20], hand: [-.05, -.05, 0], eye: .08 };

export class SuitRig {
  constructor(design, { physical = true, cols = design.cols } = {}) {
    this.root = new THREE.Group(); this.j = { root: this.root }; this.physical = physical; this.pmat = suitMaterial(cols, physical); this.glow = new THREE.Color(); this.tail = new THREE.Color(); this.onChange = null;
    for (const [n, r] of Object.entries(REST)) { const g = new THREE.Group(); g.position.copy(r.o); g.rotation.order = 'YXZ'; this.j[r.p].add(g); this.j[n] = g; }
    this.armor = []; this.under = []; this.asm = 1; this.setDesign(design, cols);
  }
  /** Sculpted suits stream in: until one is ready (or if it is missing) the built-in frame stands in. */
  setDesign(design, cols = design.cols) {
    for (const m of [...this.armor, ...this.under]) m.parent?.remove(m); if (this.skin) { this.root.remove(this.skin); this.skin.skeleton.dispose(); this.mmat.dispose(); this.mmat.userData.depth.dispose(); this.skin = null; }
    this.armor = []; this.under = []; this.vk = -1; this.design = design; this.M = null; const PM = MODELS.pilot?.state === 'ready' ? MODELS.pilot : null; this.pmat.userData.setCols(cols); const M = design.model && MODELS[design.model]; let G;
    if (M?.state === 'ready') { this.M = M; this.mmat = modelMaterial(M, design, cols, this.physical); this.mmat.envMap = this.env || null; this.skin = modelMesh(M, this.mmat, this.j); this.root.add(this.skin); const f = buildGeometry(DESIGNS.find(d => d.id === 'vanguard')); G = {}; for (const n in f) if (n.startsWith('pod')) G[n] = f[n]; else if (f[n].u) G[n] = { u: f[n].u }; }
    else { G = buildGeometry(design); if (design.model && M?.state !== 'missing') loadModel(design.model).then(m => { if (m && this.design === design) this.setDesign(design, this.cols || cols); }); }
    this.cols = cols; this.mat = this.M ? this.mmat : this.pmat; const r = rng(12); this._layout();
    for (const [n, o] of Object.entries(G)) { const j = this.j[n]; if (!j) continue;
      for (const q of ['f', 'b']) if (o[q]) { const m = new THREE.Mesh(o[q], this.pmat); m.castShadow = true; m.receiveShadow = true; const a = r() * TAU, e = r() * 1.2 - .3; m.userData = { d: V(Math.cos(a) * Math.cos(e), Math.sin(e), Math.sin(a) * Math.cos(e)), rx: r() * 8 - 4, ry: r() * 8 - 4, order: { ankle: 0, knee: .1, hip: .2, pelvis: .3, spine: .36, chest: .42, pauldron: .52, shoulder: .55, elbow: .62, wrist: .68, neck: .78, head: .85 }[n.replace(/[LR]$/, '')] ?? .7, moving: o.moving, q }; j.add(m); this.armor.push(m); }
      if (o.u) { const m = new THREE.Mesh(o.u, this.pmat); m.castShadow = true; m.visible = false; j.add(m); this.under.push(m); } }
    if (PM) { for (const m of this.under) m.parent.remove(m); if (!this.pilot) { this.bmat = modelMaterial(PM, { cols: ['#fff', '#fff', '#fff', '#fff'] }, ['#fff', '#fff', '#fff', '#fff'], false); this.bmat.envMap = this.env || null; this.pilot = modelMesh(PM, this.bmat, this.j); this.PJ = PM.H.joints; } this.root.add(this.pilot); this.under = [this.pilot]; }
    this.setCols(cols); this.setAssembly(this.asm); this.setOpen(this.open || 0, this.face || 0); this.onChange?.();
  }
  /** Mid-air change: the shin and foot plates of the worn suit stay behind, burning, while everything else goes. */
  holdBoots() { if (!this.M) return; const u = this.mmat.userData.u; u.uPart.value = 1; u.uOpen.value = u.uFace.value = u.uVent.value = 0; u.uAsm.value = 2; this.old = { skin: this.skin, mat: this.mmat }; this.skin = null; }
  dropBoots() { const o = this.old; if (!o) return; this.old = null; this.root.remove(o.skin); o.skin.skeleton.dispose(); o.mat.dispose(); o.mat.userData.depth.dispose(); }
  setCols(cols) { this.cols = cols; this.pmat.userData.setCols(cols); this.mat.userData.setCols(cols); this.glow.set(cols[3]); this.tail.set(this.design.tail || cols[3]); }
  setEnv(e) { this.env = e; if (this.pmat.envMap !== e) this.pmat.envMap = e; if (this.M && this.mmat.envMap !== e) this.mmat.envMap = e; if (this.bmat && this.bmat.envMap !== e) this.bmat.envMap = e; }
  /** Joint offsets for the worn suit, plus its flame and weapon anchors. */
  _layout() {
    const L = this.layout = {}, J = this.M?.H.joints; for (const [n, r] of Object.entries(REST)) L[n] = J && J[n] ? { o: V(...J[n]).sub(J[r.p] ? V(...J[r.p]) : V()), s: 1 } : { o: r.o.clone(), s: 1 * r.s };
    this.anchors = ANCHORS; if (!J) return; L.pelvis.o.set(...J.pelvis); const A = this.M.H.anchors, rel = (p, j) => [p[0] - J[j][0], p[1] - J[j][1], p[2] - J[j][2]], jav = this.design.id === 'strider';
    this.anchors = { boots: [[...rel(A.heel, 'ankleL'), .034], [...rel(A.toe, 'ankleL'), .030]], palm: [...rel(A.palm, 'wristL'), jav ? .012 : .020], back: [...rel(A.back, 'chest'), jav ? .044 : .034], backRot: jav ? [.42, 0, .08] : [.25, 0, .10], calf: [...rel(A.calf, 'kneeL'), jav ? .024 : .022], core: rel(A.core || [0, J.chest[1] + .15, A.chestZ], 'chest'), hand: rel(A.palm, 'wristL'), eye: A.eye[1] - J.head[1] };
    for (const s of ['L', 'R']) { L['pod' + s].o.set(s === 'L' ? -.02 : .02, .15, -.05); }
  }
  /** Joint offsets of the pilot out of armour. */
  _pl(n) { const c = this.PL || (this.PL = {}); if (c[n]) return c[n]; const J = this.PJ, r = REST[n]; return c[n] = J[n] ? { o: V(...J[n]).sub(J[r.p] ? V(...J[r.p]) : V()), s: 1 } : r; }
  /** 0 = pilot only, 1 = fully armoured. `spread` = how far away the plates start. */
  setAssembly(t, spread = 5) {
    this.asm = t; const done = t >= 1, w = Math.max(this.fit || 0, this.M || this.pilot ? smooth(0, .4, t) : 0); this.bmat?.userData.u.uHd.value.set(0, this.design.face?.[0] || 0, this.design.face?.[1] || 0).multiplyScalar(w); for (const m of this.under) m.visible = !done; let locked = 0;
    for (const n in REST) { const g = this.j[n], l = this.layout[n], r = this.pilot ? this._pl(n) : REST[n]; if (n.startsWith('pod')) { g.position.x = l.o.x; g.position.z = l.o.z; continue; } g.position.lerpVectors(r.o, l.o, w); g.scale.setScalar(lerp(r.s, l.s, w)); }
    if (this.bmat) { const b = this.bmat.userData.u; b.uMaskZ.value = -9; b.uThin.value = t > 0 && t < 1 ? .016 * smooth(0, .08, t) : 0; }
    if (this.bmat) this.bmat.userData.u.uMaskY.value = done ? -9 : this.M ? this.M.cover(t) * .93 : -9; if (this.old && !done) this.bmat && (this.bmat.userData.u.uMaskY.value = Math.max(this.bmat.userData.u.uMaskY.value, this.PJ.kneeL[1] - .10));
    if (this.M) { const u = this.mmat.userData.u; u.uAsm.value = done ? 2 : t; u.uSpread.value = spread; this.skin.visible = t > 0; for (const m of this.armor) m.visible = false; return lockedPlates(this.M, t); }
    for (const m of this.armor) { const u = m.userData, s = u.order * .72 + (u.q === 'b' ? 0 : .05), k = clamp((t - s) / .22); m.visible = t > 0 && k > 0; if (k >= 1) locked++;
      if (k >= 1) { m.position.set(0, 0, 0); m.rotation.set(0, 0, 0); m.scale.setScalar(1); } else { const e = 1 - easeOut(k), hang = smooth(0, .75, k); m.position.copy(u.d).multiplyScalar(e * spread * (1 - hang * .3)).add(V(0, 0, u.q === 'f' ? .12 : -.12).multiplyScalar(1 - smooth(.85, 1, k))); m.rotation.set(u.rx * e, u.ry * e, 0); m.scale.setScalar(.3 + .7 * Math.min(1, k * 3)); } }
    return locked;
  }
  /** Swing the plates on their hinges: open 0..1 = whole suit, face = faceplate only, vent = air brakes. */
  setOpen(open, face = 0, vent = 0) { this.open = open; this.face = face; if (!this.M) return; const u = this.mmat.userData.u; u.uOpen.value = open; u.uFace.value = face; u.uVent.value = vent; if (this.asm >= 1) { for (const m of this.under) m.visible = open > .001 || face > .001; if (this.bmat) { const b = this.bmat.userData.u; b.uMaskY.value = open > .001 ? -9 : this.PJ.neck[1] - .06; b.uMaskZ.value = open > .001 ? -9 : this.PJ.head[2] + (this.design.maskZ ?? .015); b.uThin.value = open > .001 ? .010 : 0; } } }   // only the faceplate up: nothing below the collar can be seen
  /** Sculpted suits keep their missile racks stowed until a salvo. */
  showPods(k) { if (this.M) for (const m of this.armor) m.visible = this.asm >= 1 && k > .04; }
  /** Helmet view: hide what the pilot's own eyes would be inside. */
  setView(head, chest) {
    const h = head ? 1 : 0, c = chest ? 1 : 0; if (this.M) this.mmat.userData.u.uHide.value.set(h, c); this.bmat?.userData.u.uHide.value.set(h, c); const key = h * 2 + c + (this.M ? 4 : 0); if (key === this.vk) return; this.vk = key;
    for (const m of [...this.armor, ...this.under]) { const n = Object.keys(this.j).find(k => this.j[k] === m.parent) || ''; if (m === this.pilot) continue; m.layers.mask = (h && /^(head|neck)/.test(n)) || (c && /^(chest|spine|pauldron|flap|wing)/.test(n)) ? 0 : 1; }
  }
  thumb(S, k) { for (const m of [this.M && this.mmat, this.bmat]) if (m) m.userData.u.uThumb.value[S === 'L' ? 'x' : 'y'] = k; }
  setVisible(v) { this.root.visible = v; }
  dispose() { this.pmat.dispose(); this.mmat?.dispose(); }
}
/** One static merged mesh of a posed suit, for the display bays. */
export function bakeSuit(design, physical) {
  const rig = new SuitRig(design, { physical }); for (const [s, k] of [['L', 1], ['R', -1]]) { rig.j['shoulder' + s].rotation.z = k * .16; rig.j['elbow' + s].rotation.x = -.18; rig.j['hip' + s].rotation.z = k * .07; rig.j['ankle' + s].rotation.z = -k * .07; rig.j['fingA' + s].rotation.z = -k * .3; rig.j['fingB' + s].rotation.z = -k * .4; restMoving(rig, s, k); }
  rig.root.updateMatrixWorld(true); let g; if (rig.M) g = bakeModel(rig.M, rig.j); else g = mergeGeos(rig.armor.map(m => { const q = m.geometry.clone(); q.applyMatrix4(m.matrixWorld); return q; })); rig.design = null;
  const mesh = new THREE.Mesh(g, rig.mat); mesh.userData.sculpted = !!rig.M; mesh.castShadow = true; mesh.receiveShadow = true; return mesh;
}
export function restMoving(rig, s, k) { rig.j['flapUp' + s].rotation.set(.12, 0, 0); rig.j['flapLo' + s].rotation.set(.1, k * -.5, 0); rig.j['calfFlapO' + s].rotation.set(.1, k * 1.0, 0); rig.j['calfFlapI' + s].rotation.set(.1, k * -1.0, 0); rig.j['foreFlap' + s].rotation.set(.1, 0, 0); rig.j['pod' + s].scale.setScalar(.75); rig.j['pod' + s].position.y = .07; }
