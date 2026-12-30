// Jungle foliage: a leaf atlas painted at start-up, card-based crowns with rounded normals, and the backlit leaf material.
import * as THREE from 'three';
import { V, rng, mergeGeos, TAU, lerp, smooth } from '../util.js';
import { patch } from '../glsl.js';
import { PBR, AO_FRAG } from './pbr.js';

const N = 512;      // one atlas tile; 2 x 2: broad leaves, fine leaves, frond, hanging vines
let atlas = null, detail = null;
export function leafAtlas() {
  if (atlas) return atlas;
  const cv = document.createElement('canvas'); cv.width = cv.height = N * 2; const c = cv.getContext('2d', { willReadFrequently: true }), r = rng(77), rq = rng(78);
  // painted alongside the colour: tangent-space normal in RG with roughness in B, and an occlusion plate where every leaf shades what lies under it
  const mk = f => { const e = document.createElement('canvas'); e.width = e.height = N * 2; const x = e.getContext('2d', { willReadFrequently: true }); x.fillStyle = f; x.fillRect(0, 0, N * 2, N * 2); return x; }, cn = mk('rgb(128,128,170)'), co = mk('#fff');
  const leaf = (x, y, a, l, w, k, hue = 0) => {
    c.save(); c.translate(x, y); c.rotate(a); const g = c.createLinearGradient(0, -w, 0, w), q = v => Math.round(v * k * 255);
    g.addColorStop(0, `rgb(${q(.50 + hue)},${q(.66)},${q(.20)})`); g.addColorStop(.5, `rgb(${q(.40 + hue)},${q(.56)},${q(.17)})`); g.addColorStop(1, `rgb(${q(.24 + hue)},${q(.38)},${q(.11)})`);
    c.fillStyle = g; c.beginPath(); c.moveTo(0, 0); c.bezierCurveTo(l * .25, -w * 1.25, l * .7, -w, l, 0); c.bezierCurveTo(l * .7, w, l * .25, w * 1.25, 0, 0); c.fill();
    c.strokeStyle = `rgba(${q(.72)},${q(.80)},${q(.42)},.55)`; c.lineWidth = Math.max(1, w * .10); c.beginPath(); c.moveTo(0, 0); c.lineTo(l * .92, 0); c.stroke(); c.restore();
    const ca = Math.cos(a), sa = Math.sin(a), roll = (rq() - .5) * .5, pitch = (rq() - .5) * .5, ro = Math.round((.40 + rq() * .28) * 255), nq = t => { const nx = -sa * (t + roll) + ca * pitch, ny = ca * (t + roll) + sa * pitch, q = 1 / Math.hypot(nx, ny, 1); return `rgb(${Math.round((nx * q * .5 + .5) * 255)},${Math.round((ny * q * .5 + .5) * 255)},${ro})`; };
    const shape = x => { x.beginPath(); x.moveTo(0, 0); x.bezierCurveTo(l * .25, -w * 1.25, l * .7, -w, l, 0); x.bezierCurveTo(l * .7, w, l * .25, w * 1.25, 0, 0); };
    cn.save(); cn.translate(x, y); cn.rotate(a); const gn = cn.createLinearGradient(0, -w, 0, w); gn.addColorStop(0, nq(-.85)); gn.addColorStop(.30, nq(-.10)); gn.addColorStop(.48, nq(.55)); gn.addColorStop(.52, nq(-.55)); gn.addColorStop(.70, nq(.10)); gn.addColorStop(1, nq(.85)); cn.fillStyle = gn; shape(cn); cn.fill();
    for (let i = 1; i < 6; i++) for (const s of [-1, 1]) { cn.strokeStyle = nq(s * .5); cn.lineWidth = Math.max(.6, w * .05); cn.beginPath(); cn.moveTo(l * i * .15, 0); cn.lineTo(l * (i * .15 + .12), s * w * .72); cn.stroke(); } cn.restore();
    co.save(); co.shadowColor = 'rgba(0,0,0,.62)'; co.shadowBlur = Math.max(5, w * .8); co.translate(x, y); co.rotate(a); const v = Math.round(255 * Math.min(1, .62 + k * .42)), go = co.createLinearGradient(0, 0, l, 0); go.addColorStop(0, `rgb(${v * .55 | 0},0,0)`); go.addColorStop(.45, `rgb(${v},0,0)`); co.fillStyle = go; shape(co); co.fill(); co.restore();
  };
  const tile = (i, j, f) => { const A = [c, cn, co]; for (const x of A) { x.save(); x.beginPath(); x.rect(i * N, j * N, N, N); x.clip(); x.translate(i * N, j * N); } f(); for (const x of A) x.restore(); };
  const cluster = (n, l, w) => () => { for (let i = 0; i < n; i++) { const t = i / n, a = r() * TAU, d = (1 - t * .75) * Math.sqrt(r()) * (N * .5 - l * .9), k = .42 + .62 * t; leaf(N / 2 + Math.cos(a) * d, N / 2 + Math.sin(a) * d, a + (r() - .5) * 1.7, l * (.7 + r() * .5), w * (.7 + r() * .5), k * (.85 + r() * .3), (r() - .4) * .14); } };
  tile(0, 0, cluster(150, 92, 21)); tile(1, 0, cluster(420, 46, 11));
  tile(0, 1, () => { // frond, base at the bottom centre
    c.strokeStyle = 'rgb(96,104,42)'; c.lineWidth = 7; c.beginPath(); c.moveTo(N / 2, N); c.lineTo(N / 2, 14); c.stroke();
    for (let i = 0; i < 46; i++) { const t = i / 45, y = N - 26 - t * (N - 48), l = Math.sin(Math.min(1, t * 1.15 + .12) * Math.PI) * 205 + 26; for (const s of [-1, 1]) leaf(N / 2, y, s > 0 ? -.52 : Math.PI + .52, l * (.92 + r() * .12), 9.5, .72 + r() * .4, (r() - .5) * .08); }
  });
  tile(1, 1, () => { // hanging vines
    for (let i = 0; i < 30; i++) { let x = 24 + r() * (N - 48); const L = N * (.35 + r() * .65), k = .5 + r() * .5; c.strokeStyle = 'rgb(70,72,36)'; c.lineWidth = 2.5; c.beginPath(); c.moveTo(x, 0); c.lineTo(x, L); c.stroke();
      for (let y = 4; y < L; y += 9 + r() * 9) { x += Math.sin(y * .03 + i) * .8; const f = 1 - .6 * y / L; leaf(x, y, .6 + r() * 1.9, 25 * f + 9, 8 * f + 3, k * (.8 + r() * .4), (r() - .5) * .1); } }
  });
  c.fillStyle = '#fff'; c.fillRect(N - 14, N - 14, 28, 28);      // solid patch for bark
  // keep green under the transparent texels, otherwise mip levels grow dark fringes
  const d = c.getImageData(0, 0, N * 2, N * 2).data, o = new Uint8Array(d.length);
  for (let i = 0; i < d.length; i += 4) { const a = d[i + 3]; if (a > 8) { o[i] = d[i]; o[i + 1] = d[i + 1]; o[i + 2] = d[i + 2]; } else { o[i] = 74; o[i + 1] = 100; o[i + 2] = 32; } o[i + 3] = a; }
  atlas = new THREE.DataTexture(o, N * 2, N * 2); atlas.colorSpace = THREE.SRGBColorSpace; atlas.flipY = false; atlas.minFilter = THREE.LinearMipmapLinearFilter; atlas.magFilter = THREE.LinearFilter; atlas.generateMipmaps = true; atlas.anisotropy = 4; atlas.needsUpdate = true;
  const dn = cn.getImageData(0, 0, N * 2, N * 2).data, dOc = co.getImageData(0, 0, N * 2, N * 2).data; for (let i = 0; i < dn.length; i += 4) dn[i + 3] = dOc[i];
  detail = new THREE.DataTexture(new Uint8Array(dn.buffer), N * 2, N * 2); detail.flipY = false; detail.minFilter = THREE.LinearMipmapLinearFilter; detail.magFilter = THREE.LinearFilter; detail.generateMipmaps = true; detail.anisotropy = 4; detail.needsUpdate = true;
  return atlas;
}
const TILE = [[0, 0], [.5, 0], [0, .5], [.5, .5]], P = .004;
class Cards {
  constructor() { this.p = []; this.n = []; this.u = []; this.c = []; this.i = []; }
  quad(a, b, c, d, nrm, tile, col, v0 = 0, v1 = 1) { // a,b bottom; c,d top
    const o = this.p.length / 3, [tu, tv] = TILE[tile], U = x => tu + P + x * (.5 - 2 * P), W = y => tv + P + (1 - y) * (.5 - 2 * P);
    [a, b, c, d].forEach((q, k) => { this.p.push(q.x, q.y, q.z); const m = nrm(q); this.n.push(m.x, m.y, m.z); const cc = col(q); this.c.push(cc[0], cc[1], cc[2]); });
    this.u.push(U(0), W(v0), U(1), W(v0), U(0), W(v1), U(1), W(v1)); this.i.push(o, o + 1, o + 2, o + 1, o + 3, o + 2);
  }
  solid(g, f, u = .492) { const o = this.p.length / 3, p = g.attributes.position, n = g.attributes.normal; for (let k = 0; k < p.count; k++) { this.p.push(p.getX(k), p.getY(k), p.getZ(k)); this.n.push(n.getX(k), n.getY(k), n.getZ(k)); this.u.push(u, .5); this.c.push(...f(p.getX(k), p.getY(k), p.getZ(k))); } if (g.index) for (const k of g.index.array) this.i.push(k + o); else for (let k = 0; k < p.count; k++) this.i.push(k + o); }
  geo() { const g = new THREE.BufferGeometry(), F = (a, n) => new THREE.Float32BufferAttribute(a, n); g.setAttribute('position', F(this.p, 3)); g.setAttribute('normal', F(this.n, 3)); g.setAttribute('uv', F(this.u, 2)); g.setAttribute('color', F(this.c, 3)); g.setIndex(this.i); return g; }
}
const BARK = () => [.120, .100, .072];
/** Crown pad: cards scattered over a squashed dome, lit as one rounded mass. */
function pad(C, r, o, R, H, n, size, tile, root) {
  for (let i = 0; i < n; i++) {
    const a = r() * TAU, e = Math.asin(lerp(-.72, 1, r() ** .62)), q = .72 + r() * .32, p = V(Math.cos(a) * Math.cos(e) * R * q, Math.sin(e) * H * q, Math.sin(a) * Math.cos(e) * R * q).add(o);
    const s = size * (.75 + r() * .5), out = V().copy(p).sub(o).normalize(), nn = out.clone().add(V(r() - .5, .25 + r() * .5, r() - .5)).normalize(), tw = r() * TAU, x = V(Math.cos(tw), 0, Math.sin(tw)).cross(nn).normalize().multiplyScalar(s * .5), y = nn.clone().cross(x).normalize().multiplyScalar(s * .5);
    const at = (i, j) => p.clone().addScaledVector(x, i).addScaledVector(y, j);
    C.quad(at(-1, -1), at(1, -1), at(-1, 1), at(1, 1), v => V().copy(v).sub(o).divide(V(R, H * .8, R)).add(V(0, .35, 0)).normalize(), tile, v => { const k = (.66 + .52 * smooth(o.y - H * .5, o.y + H, v.y)) * (.72 + .34 * smooth(.2, 1, V().copy(v).sub(root).length() / (R * 2))); return [k, k, k]; });
  }
}
const trunk = (C, r0, r1, h, bend, seg, flare = 0) => { const g = new THREE.CylinderGeometry(r1, r0, h, seg, 4, true).translate(0, h / 2, 0), p = g.attributes.position; for (let i = 0; i < p.count; i++) { const y = p.getY(i) / h, a = Math.atan2(p.getZ(i), p.getX(i)), f = 1 + flare * Math.pow(1 - y, 6) * (1.2 + Math.cos(a * 4)); p.setXYZ(i, p.getX(i) * f + bend * y * y, p.getY(i) - .8 * (1 - y), p.getZ(i) * f); } g.computeVertexNormals(); C.solid(g, BARK); };
const core = (C, x, y, z, R, H, d = 1) => { const g = new THREE.IcosahedronGeometry(1, d), n = g.attributes.normal, p = g.attributes.position; for (let i = 0; i < p.count; i++) { const v = V(p.getX(i), p.getY(i) * .6 + .55, p.getZ(i)).normalize(); n.setXYZ(i, v.x, v.y, v.z); } g.applyMatrix4(new THREE.Matrix4().makeScale(R, H, R).setPosition(x, y, z)); for (let i = 0; i < p.count; i++) { const v = V(p.getX(i) - x, (p.getY(i) - y) * .6 + H * .55, p.getZ(i) - z).normalize(); n.setXYZ(i, v.x, v.y, v.z); } C.solid(g, (a, b) => { const k = .55 + .5 * smooth(y - H, y + H, b); return [.052 * k, .086 * k, .022 * k]; }, .508); };

/** Tall emergent with a layered umbrella crown (about 24 m). */
export function emergent(hi) {
  const C = new Cards(), r = rng(3), root = V(1, 15, 0);
  if (hi) { trunk(C, .75, .32, 16, 1, 8, .9); for (let i = 0; i < 4; i++) { const a = i * 1.7 + .4, g = new THREE.CylinderGeometry(.09, .22, 7.5, 5, 1, true).translate(0, 3.7, 0).rotateZ(-.85).rotateY(-a).translate(.8, 13.2, 0); C.solid(g, BARK); } }
  const pads = [[1, 21, 0, 5.6, 3], [6, 18.6, 1.6, 4.6, 2.4], [-3.8, 18.2, 3.4, 4.6, 2.3], [.2, 17.6, -5.4, 4.8, 2.4], [-4.6, 16.6, -2.4, 3.8, 2]];
  for (const [x, y, z, R, H] of pads) { if (hi) core(C, x, y, z, R * .46, H * .42, 1); else if (R > 4.7) core(C, x, y - .6, z, R * 1.05, H * .9, 0); pad(C, r, V(x, y, z), R, H, hi ? 17 : 4, hi ? 4.3 : 7.2, r() < .5 ? 0 : 1, root); }
  return C.geo();
}
/** Rounded understorey tree (about 9 m); also used small, as shrubs on ledges. */
export function understorey(hi) {
  const C = new Cards(), r = rng(9), root = V(0, 4, 0);
  if (hi) trunk(C, .26, .12, 5.2, .4, 6, .4);
  for (const [x, y, z, R, H] of [[.4, 7, 0, 3, 2.3], [-1.9, 5, 1.2, 2.3, 1.7], [1.9, 4.8, -1.4, 2.3, 1.7]]) { if (hi || R > 2.5) core(C, x, y, z, R * .46, H * .44, hi ? 1 : 0); pad(C, r, V(x, y, z), R, H, hi ? 15 : 4, hi ? 2.7 : 4.4, 1, root); }
  return C.geo();
}
function fronds(C, r, y0, n, len, w, up, k = 1) {
  for (let i = 0; i < n; i++) {
    const a = i / n * TAU + r() * .6, dx = Math.cos(a), dz = Math.sin(a), e0 = up + r() * .5, S = 4, L = len * (.8 + r() * .35); let x = 0, y = y0, e = e0; const pt = [[0, y0]];
    for (let j = 0; j < S; j++) { x += Math.cos(e) * L / S; y += Math.sin(e) * L / S; pt.push([x, y]); e -= .55; }
    for (let j = 0; j < S; j++) { const A = pt[j], B = pt[j + 1], q = (p, s) => V(dx * p[0] - dz * s * w / 2, p[1] - Math.abs(s) * w * .10, dz * p[0] + dx * s * w / 2); C.quad(q(A, -1), q(A, 1), q(B, -1), q(B, 1), v => V(v.x * .35, len * .5, v.z * .35).normalize(), 2, v => { const m = k * (.55 + .5 * smooth(0, len * .7, Math.hypot(v.x, v.z))); return [m, m, m]; }, j / S, (j + 1) / S); }
  }
}
/** Tree fern / palm (about 8 m). */
export function palm(hi) { const C = new Cards(), r = rng(21); trunk(C, .24, .17, 6.4, 1.1, hi ? 6 : 3, .3); const g = new Cards(); fronds(g, r, 6.4, hi ? 13 : 6, 4.6, hi ? 1.9 : 2.6, .75); const G2 = g.geo(); G2.translate(1.1, 0, 0); return mergeGeos([C.geo(), G2]); }
/** Temperate broadleaf (about 10 m): three to five pads on a forked trunk. */
export function oak(hi) {
  const C = new Cards(), r = rng(57), root = V(0, 5, 0);
  if (hi) { trunk(C, .42, .20, 6, .2, 7, .8); for (let i = 0; i < 3; i++) { const g = new THREE.CylinderGeometry(.06, .15, 3.6, 5, 1, true).translate(0, 1.8, 0).rotateZ(-.8).rotateY(-i * 2.1).translate(.1, 4.6, 0); C.solid(g, BARK); } }
  for (const [x, y, z, R, H] of [[0, 8, 0, 3.1, 2.5], [2.1, 6.2, .8, 2.4, 1.9], [-1.7, 6.4, -1.4, 2.5, 1.9], [-.8, 5.9, 2, 2.1, 1.6]]) { if (hi || R > 2.4) core(C, x, y, z, R * .46, H * .45, hi ? 1 : 0); pad(C, r, V(x, y, z), R, H, hi ? 15 : 4, hi ? 2.7 : 4.6, 1, root); }
  return C.geo();
}
/** Fir (about 13 m): whorls of drooping boughs that shorten towards the tip. */
export function fir(hi) {
  const C = new Cards(), g = new Cards(), r = rng(63), T = hi ? 10 : 5; trunk(C, .28, .05, 12.6, 0, hi ? 7 : 4, .4);
  for (let i = 0; i < T; i++) { const t = i / (T - 1), L = lerp(3.5, .75, t ** .85), y = 1.7 + t * 10.4, n = hi ? 8 - (t * 3 | 0) : 5; for (let j = 0; j < n; j++) { const a = (j + i * .37) / n * TAU + r() * .35, dx = Math.cos(a), dz = Math.sin(a), w = (hi ? .62 : .95) * L, e0 = lerp(-.12, .55, t), S = 2; let x = 0, yy = y, e = e0 + r() * .2; const pt = [[0, y]]; for (let q = 0; q < S; q++) { x += Math.cos(e) * L / S; yy += Math.sin(e) * L / S; pt.push([x, yy]); e -= .38; }
    for (let q = 0; q < S; q++) { const A = pt[q], B = pt[q + 1], at = (p, s) => V(dx * p[0] - dz * s * w / 2, p[1] - Math.abs(s) * w * .16, dz * p[0] + dx * s * w / 2); g.quad(at(A, -1), at(A, 1), at(B, -1), at(B, 1), v => V(v.x, 1.6 + (v.y - y) * .4, v.z).normalize(), 2, v => { const d = Math.min(1, Math.hypot(v.x, v.z) / L), m = .30 + .55 * d * (.75 + .25 * t); return [m * .56, m * .78, m * .95]; }, q / S, (q + 1) / S); } } }
  { const m = .7; for (const a of [0, Math.PI / 2]) { const c = Math.cos(a) * .55, s = Math.sin(a) * .55; g.quad(V(-c, 11.4, -s), V(c, 11.4, s), V(-c, 13.6, -s), V(c, 13.6, s), () => V(0, 1, 0), 2, () => [m * .56, m * .78, m * .95]); } }
  return mergeGeos([C.geo(), g.geo()]);
}
/** Knee-high ferns and broad ground leaves. */
export function fern(kind) { const C = new Cards(), r = rng(30 + kind); if (kind === 0) fronds(C, r, 0, 9, 1.7, .62, .95); else if (kind === 1) { fronds(C, r, 0, 7, 1.1, .5, 1.15); for (let i = 0; i < 5; i++) { const a = r() * TAU, d = .5 + r() * .5, h = .55 + r() * .5, x = Math.cos(a) * d, z = Math.sin(a) * d, s = .55; C.quad(V(x - s, 0, z), V(x + s, 0, z), V(x - s, h * 1.6, z), V(x + s, h * 1.6, z), () => V(0, 1, 0), 0, v => { const k = .5 + v.y * .5; return [k, k, k]; }); } } else for (let i = 0; i < 9; i++) { const a = r() * TAU, b = r() * TAU, d = r() * 1.1, x = Math.cos(a) * d, z = Math.sin(a) * d, sx = Math.cos(b) * .7, sz = Math.sin(b) * .7, h = .8 + r() * .7; C.quad(V(x - sx, -.1, z - sz), V(x + sx, -.1, z + sz), V(x - sx * 1.2, h, z - sz * 1.2), V(x + sx * 1.2, h, z + sz * 1.2), () => V(0, 1, 0), i % 3 ? 1 : 0, v => { const k = .4 + v.y * .6; return [k, k, k]; }); } return C.geo(); }
/** Curtain of vines hanging from +Y down, facing +Z. */
export function vines() { const C = new Cards(), r = rng(44); for (let i = 0; i < 5; i++) { const x = (i - 2) * 2.1, z = Math.sin(i * 2.2) * .7, h = 9 + r() * 7, w = 1.7, y = r() * 2; C.quad(V(x - w, y - h, z + .7), V(x + w, y - h, z + .3), V(x - w, y, z), V(x + w, y, z - .3), v => V(v.x * .12, .7, 1).normalize(), 3, v => { const k = .75 + .3 * smooth(-12, 0, v.y); return [k, k, k]; }, 0, 1); } return C.geo(); }

/** Trees and trailing vines for a round ledge: one static mesh set. */
export function ledgeTrees(mat, s, seed) {
  const r = rng(seed * 31 + 7), out = [], up = V(0, 1, 0), mk = (g, n, f) => { const m = new THREE.InstancedMesh(g, mat, n), M = new THREE.Matrix4(), c = new THREE.Color(); for (let i = 0; i < n; i++) { f(M, i); m.setMatrixAt(i, M); const v = .8 + r() * .45; c.setRGB(v, v, v * .9); m.setColorAt(i, c); } m.castShadow = m.receiveShadow = true; m.customDepthMaterial = mat.userData.depth; m.matrixAutoUpdate = false; m.computeBoundingSphere(); out.push(m); }, q = new THREE.Quaternion();
  const at = (a, d) => V(s.x + Math.cos(a) * d, s.y - .6, s.z + Math.sin(a) * d);
  mk(LG.e || (LG.e = emergent(true)), 5 + (s.R / 12 | 0), M => { const k = .4 + r() * .45; M.compose(at(r() * TAU, Math.sqrt(r()) * s.R * .68), q.setFromAxisAngle(up, r() * TAU), V(k, k, k)); });
  mk(LG.u || (LG.u = understorey(true)), 16 + (s.R / 5 | 0), M => { const k = .45 + r() * .7; M.compose(at(r() * TAU, (.35 + .5 * Math.sqrt(r())) * s.R), q.setFromAxisAngle(up, r() * TAU), V(k, k, k)); });
  mk(LG.v || (LG.v = vines()), 14 + (s.R / 7 | 0), (M, i) => { const a = r() * TAU, d = s.rim(a) - .5, k = .7 + r() * .8, o = at(a, d); o.y = s.y - 3 - r() * 4; M.compose(o, q.setFromAxisAngle(up, Math.PI / 2 - a), V(k, k * (.8 + r()), k)); });
  return out;
}
const LG = {};

/** Leaf card material: crisp alpha at any distance, light through the leaves, wind. */
let shared = null;
export const sharedLeaf = () => shared || (shared = leafMaterial());
export function leafMaterial() {
  const map = leafAtlas(), m = new THREE.MeshStandardMaterial({ map, vertexColors: true, roughness: .78, side: THREE.DoubleSide, alphaToCoverage: true });
  patch(m, sh => {
    sh.uniforms.uLeaf = { value: detail };
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nuniform float uTime,uRain;varying vec3 vWn,vWp;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\n{float s=instanceMatrix[3].x+instanceMatrix[3].z;float k=clamp(abs(position.y),0.,14.)*.012*(1.+uRain*1.8);transformed.x+=(sin(uTime*1.3+s)+sin(uTime*3.1+position.x*1.3+s)*.35)*k;transformed.z+=(cos(uTime*1.1+s*1.3)+cos(uTime*2.7+position.z*1.4)*.35)*k;vWn=mat3(instanceMatrix)*normal;vWp=(instanceMatrix*vec4(transformed,1.)).xyz;}');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vWn,vWp;uniform sampler2D uNoise,uLeaf;float gAO=1.,gR=.78,lv=1.;vec3 gN=vec3(0.);' + PBR)
      .replace('#include <map_fragment>', `{vec4 t=texture2D(map,vMapUv);vec2 px=vMapUv*${(N * 2).toFixed(1)};float mip=max(0.,.5*log2(max(dot(dFdx(px),dFdx(px)),dot(dFdy(px),dFdy(px)))));float a=t.a*(1.+mip*.30);a=(a-.45)/max(fwidth(a),.0001)+.5;if(a<.12)discard;diffuseColor.a=clamp(a,0.,1.);
diffuseColor.rgb*=t.rgb;float dist=length(vWp-cameraPosition);vec3 gn=normalize(vWn);
bool solid=vMapUv.x>.485&&vMapUv.x<.515&&vMapUv.y>.485&&vMapUv.y<.515;
bool leafy=!solid||vMapUv.x>.5;if(solid&&leafy){vec4 q=texture2D(uNoise,vWp.xz*.31+vWp.y*.17);vec3 w=gn*gn;vec2 u=(w.y>.5?vWp.xz:w.x>w.z?vWp.zy:vWp.xy)*.30,dx=dFdx(vWp.xz+vWp.y)*.14,dy=dFdy(vWp.xz+vWp.y)*.14;vec2 at=vec2(.504,.004)+(.06+.88*abs(fract(u*.5)*2.-1.))*.492;
 vec4 lf=textureGrad(map,at,dx,dy),ln=textureGrad(uLeaf,at,dx,dy);float lk=smoothstep(.2,.6,lf.a);if(lf.a<.30&&dist<140.)discard;diffuseColor.rgb*=1.5*mix(vec3(.55),lf.rgb*vec3(6.2,4.4,8.)*.62,lk)*(.6+.8*q.b);gAO=mix(.45,ln.a,lk)*.9;gR=mix(.9,ln.b,lk);gN=vec3(ln.r-.5,0.,ln.g-.5)*1.2*lk;}
else if(solid){Srf S=srf0();if(dist<uDet*.5)walls(S,1.,7,vWp,gn,.62);finish(S,dist*2.);diffuseColor.rgb*=S.a;gN=S.g;gAO=S.o.r;gR=S.o.g;}
else{vec4 L=texture2D(uLeaf,vMapUv);float f=1.-smoothstep(uDet*.12,uDet*.45,dist);vec2 e=(L.rg*2.-1.)*f;
 vec3 px_=dFdx(vWp),py_=dFdy(vWp);vec2 ux=dFdx(vMapUv),uy=dFdy(vMapUv);float dt=ux.x*uy.y-ux.y*uy.x;vec3 T=(px_*uy.y-py_*ux.y)*sign(dt),B=(py_*ux.x-px_*uy.x)*sign(dt);
 float tl=length(T),bl_=length(B);if(tl>1e-9&&bl_>1e-9)gN=(T/tl*e.x+B/bl_*e.y);
 gR=mix(.86,L.b,f*.85);gAO=mix(.80,L.a,.35+.65*f)*clamp(.45+.60*vColor.g/.95,.5,1.);}float big=texture2D(uNoise,vWp.xz*.0043).r;lv=leafy?1.:0.;if(leafy){diffuseColor.rgb*=mix(vec3(.66,.80,.68),vec3(1.12,.98,.78),smoothstep(.35,.65,big));diffuseColor.rgb=mix(vec3(dot(diffuseColor.rgb,vec3(.3,.6,.1))),diffuseColor.rgb,.80)*vec3(1.03,.93,1.);}}`)
      .replace('#include <normal_fragment_begin>', 'vec3 normal=normalize(vNormal);vec3 nonPerturbedNormal=normal;')
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor=gR;').replace('#include <normal_fragment_maps>', 'normal=bumpN(normal,gN,1.);').replace('#include <aomap_fragment>', AO_FRAG)
      .replace('#include <emissivemap_fragment>', '{vec3 v=normalize(vWp-cameraPosition);float th=lv*pow(max(dot(v,uKeyDir),0.),4.)*.6+lv*.05*max(dot(normalize(vWn),uKeyDir),0.);totalEmissiveRadiance+=diffuseColor.rgb*vec3(1.05,1.12,.42)*uKeyCol*th*.55*gAO;if(lv>.5)totalEmissiveRadiance+=diffuseColor.rgb*gAO*(uZenith*.30+uHorizon*.34+uKeyCol*.035)*vec3(1.,1.02,.62);}');
  }, 'leaf');
  m.userData.depth = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking, map, alphaTest: .4, side: THREE.DoubleSide });
  return m;
}
