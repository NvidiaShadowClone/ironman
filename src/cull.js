// Occlusion culling on the CPU. Every frame a horizon is built around the camera: for each direction and each of a
// few distances, how high the solid things nearer than that reach (hills, buildings, the hangar's walls).
// Anything that lies completely below that line is skipped before it costs a draw call.
import * as THREE from 'three';
import { G } from './glsl.js';
import { height, HANGAR } from './world/terrain.js';

const AZ = 360, CELL = 64, W = 256, OFF = W / 2, D = [90, 140, 200, 280, 380, 520, 700, 950, 1300, 1800, 2500, 3500, 5000], ND = D.length, NONE = -1e6, TAU = Math.PI * 2;
export class Occluder {
  constructor(col) {
    this.col = col; this.on = false; this.live = false; this.enabled = true; this.h = new Float32Array(AZ * ND); this.cell = new Float32Array(W * W).fill(NaN); this.want = []; this.cut = 0; this.seen = 0; this.eye = new THREE.Vector3(); this.old = 0; this.box = null;
    const self = this, F = THREE.Frustum.prototype, base = F.intersectsObject; if (F._arc) { F._arc.o = this; return; } F._arc = { o: this };
    F.intersectsObject = function (m) { const o = F._arc.o; if (o.warp && !this.shadow) { const b = m.geometry.boundingSphere, n = m.matrixWorld.elements, c = m.isInstancedMesh ? m.boundingSphere : b; return !c || Math.hypot(c.center.x + (m.isInstancedMesh ? 0 : n[12]) - o.eye.x, c.center.z + (m.isInstancedMesh ? 0 : n[14]) - o.eye.z) - c.radius < 1500 || base.call(this, m); } if (!base.call(this, m)) return false; if (!o.live || this.shadow || m.isInstancedMesh && !m.boundingSphere) return true; const r = !o.hidden(m); r ? o.seen++ : o.cut++; return r; }; void self;
  }
  _min(i, j) { const k = (j + OFF) * W + i + OFF; if (i < -OFF || j < -OFF || i >= OFF || j >= OFF) return NONE; const v = this.cell[k]; if (v === v) return v; if (this.want.length < 4000) { this.want.push(i, j); this.cell[k] = NONE; } return NONE; }
  /** Lowest ground in a cell, found a few cells per frame and then kept. */
  _fill(ms) { const t = performance.now(); while (this.want.length && performance.now() - t < ms) { const j = this.want.pop(), i = this.want.pop(); let m = 1e9; for (let a = 0; a <= 4; a++) for (let b = 0; b <= 4; b++) m = Math.min(m, height((i + a / 4) * CELL, (j + b / 4) * CELL)); this.cell[(j + OFF) * W + i + OFF] = m - 4; } }
  build(cam) {
    const e = this.eye.setFromMatrixPosition(cam.matrixWorld), H = this.h; this.cut = this.seen = 0; this.live = false; { const w = G.uWarp.value, d = G.uWarpD.value; this.warp = w.z + d.z + d.w > .001; } if (this.warp || !this.enabled || e.y < height(e.x, e.z) + .2) return; this.live = true; this._fill(.35); H.fill(NONE);
    const put = (a, d, s) => { for (let k = 0; k < ND; k++) if (D[k] >= d) { const q = a * ND + k; if (s > H[q]) H[q] = s; return; } };
    // terrain
    for (let a = 0; a < AZ; a++) { const t = (a + .5) / AZ * TAU, x = Math.sin(t), z = Math.cos(t), wx = z * TAU / AZ * .5, wz = -x * TAU / AZ * .5; for (let d = 96; d < 3600; d += d < 1200 ? 56 : 112) { let m = 1e9; for (let s = d < 1000 ? 0 : -1; s <= 1; s += 2) m = Math.min(m, this._min(Math.floor((e.x + x * d + wx * d * s) / CELL), Math.floor((e.z + z * d + wz * d * s) / CELL))); if (m < -1e5) continue; const y = m - e.y; put(a, d + 46, y > 0 ? y / (d + 46) : y / (d - 46)); } }
    // buildings
    if (!this.box) this.box = this.col.boxes.filter(b => b.tag === 'building' && b.y1 - b.y0 > 16 && b.y0 < height((b.x0 + b.x1) / 2, (b.z0 + b.z1) / 2) + 4).map(b => ({ b, x: (b.x0 + b.x1) / 2, z: (b.z0 + b.z1) / 2, w: (b.x1 - b.x0) * .43, l: (b.z1 - b.z0) * .43, y: b.y1 - 1.5 }));
    if (Math.hypot(e.x - 300, e.z - 700) < 6000) for (const o of this.box) {
      const dx = o.x - e.x, dz = o.z - e.z, d2 = dx * dx + dz * dz; if (o.b.off || d2 > 1.7e6) continue; const ax = Math.abs(dx), az = Math.abs(dz); if (ax < o.w + 1 && az < o.l + 1) { this.live = false; return; }
      const c = Math.atan2(dx, dz); let lo = 9, hi = -9; for (let k = 0; k < 4; k++) { let q = Math.atan2(dx + (k & 1 ? o.w : -o.w), dz + (k & 2 ? o.l : -o.l)) - c; if (q > Math.PI) q -= TAU; else if (q < -Math.PI) q += TAU; if (q < lo) lo = q; if (q > hi) hi = q; }
      const a0 = Math.ceil((lo + c) / TAU * AZ), a1 = Math.floor((hi + c) / TAU * AZ); if (a1 <= a0) continue; const far = Math.hypot(ax + o.w, az + o.l), near = Math.hypot(Math.max(0, ax - o.w), Math.max(0, az - o.l)), y = o.y - e.y, s = y > 0 ? y / far : y / Math.max(1, near); for (let a = a0; a < a1; a++) put(((a % AZ) + AZ) % AZ, far, s);
    }
    // inside the hangar only the door looks out
    const hx = e.x - HANGAR.x, hz = e.z - HANGAR.z; if (hx > -29 && hx < 18 && Math.abs(hz) < 17 && e.y > HANGAR.y - 1 && e.y < HANGAR.y + 13) { const a = Math.atan2(24 - hx, -20 - hz), b = Math.atan2(24 - hx, 20 - hz), l = Math.min(a, b) - .03, h = Math.max(a, b) + .03; for (let k = 0; k < AZ; k++) { const t = (k + .5) / AZ * TAU, w = t > Math.PI ? t - TAU : t; if ((t < l || t > h) && !(hx > -8 && w > Math.atan2(-6 - hx, 17.5 - hz) - .03 && w < Math.atan2(21 - hx, 17.5 - hz) + .03)) put(k, 85, 1e6); } }
    for (let a = 0; a < AZ; a++) for (let k = 1; k < ND; k++) { const q = a * ND + k; if (H[q - 1] > H[q]) H[q] = H[q - 1]; }
  }
  /** World box of a mesh, kept until its geometry, instances or position change. */
  _bounds(m) {
    const g = m.geometry, e = m.matrixWorld.elements, v = m.isInstancedMesh ? m.instanceMatrix.version * 4096 + m.count : 0, pv = g.attributes.position.version ?? g.attributes.position.data?.version ?? 0; let c = m._occ; if (c && c.g === g && c.pv === pv && c.v === v && c.x === e[12] && c.y === e[13] && c.z === e[14] && c.r === e[0]) return c;
    if (!c) c = m._occ = {}; c.g = g; c.v = v; c.pv = pv; if (g._bv !== pv) { g._bv = pv; g.boundingBox = null; } c.x = e[12]; c.y = e[13]; c.z = e[14]; c.r = e[0]; if (!g.boundingBox) g.computeBoundingBox(); const b = g.boundingBox; c.ok = b && b.max.x >= b.min.x; if (!c.ok) return c;
    const cx = (b.min.x + b.max.x) / 2, cy = (b.min.y + b.max.y) / 2, cz = (b.min.z + b.max.z) / 2, hx = b.max.x - cx, hy = b.max.y - cy, hz = b.max.z - cz; c.x0 = c.z0 = 1e9; c.x1 = c.z1 = c.top = -1e9;
    const add = (n, o) => { const x = n[o] * cx + n[o + 4] * cy + n[o + 8] * cz + n[o + 12], y = n[o + 1] * cx + n[o + 5] * cy + n[o + 9] * cz + n[o + 13], z = n[o + 2] * cx + n[o + 6] * cy + n[o + 10] * cz + n[o + 14], X = Math.abs(n[o]) * hx + Math.abs(n[o + 4]) * hy + Math.abs(n[o + 8]) * hz, Y = Math.abs(n[o + 1]) * hx + Math.abs(n[o + 5]) * hy + Math.abs(n[o + 9]) * hz, Z = Math.abs(n[o + 2]) * hx + Math.abs(n[o + 6]) * hy + Math.abs(n[o + 10]) * hz; c.x0 = Math.min(c.x0, x - X); c.x1 = Math.max(c.x1, x + X); c.z0 = Math.min(c.z0, z - Z); c.z1 = Math.max(c.z1, z + Z); c.top = Math.max(c.top, y + Y); };
    if (m.isInstancedMesh) { const q = m.matrixWorld, id = q.elements[0] === 1 && q.elements[5] === 1 && !e[12] && !e[13] && !e[14], A = m.instanceMatrix.array; if (id) for (let i = 0; i < m.count; i++) add(A, i * 16); else for (let i = 0; i < m.count; i++) add(_m.fromArray(A, i * 16).premultiply(q).elements, 0); } else add(e, 0);
    c.top += 1; return c;
  }
  hidden(m) {
    if (m.occ === false || m.isSkinnedMesh) return false; const b = m.geometry.boundingSphere, e = this.eye; if (b && !m.isInstancedMesh) { const n = m.matrixWorld.elements; if (Math.hypot(b.center.x + n[12] - e.x, b.center.z + n[14] - e.z) < D[0]) return false; }
    const c = this._bounds(m); if (!c.ok || c.x1 - c.x0 > 1600 || c.z1 - c.z0 > 1600) return false; const x0 = c.x0 - e.x, x1 = c.x1 - e.x, z0 = c.z0 - e.z, z1 = c.z1 - e.z, near = Math.hypot(Math.max(0, x0, -x1), Math.max(0, z0, -z1)); if (near < D[0]) return false;
    let k = ND - 1; while (k >= 0 && D[k] > near) k--; if (k < 0) return false; const y = c.top - e.y, top = y > 0 ? y / near : y / Math.hypot(Math.max(-x0, x1), Math.max(-z0, z1)), mid = Math.atan2(x0 + x1, z0 + z1); let lo = 9, hi = -9;
    for (let i = 0; i < 4; i++) { let q = Math.atan2(i & 1 ? x0 : x1, i & 2 ? z0 : z1) - mid; if (q > Math.PI) q -= TAU; else if (q < -Math.PI) q += TAU; if (q < lo) lo = q; if (q > hi) hi = q; } const H = this.h; for (let a = Math.floor((lo + mid) / TAU * AZ), a1 = Math.floor((hi + mid) / TAU * AZ); a <= a1; a++) if (H[(((a % AZ) + AZ) % AZ) * ND + k] < top) return false; return true;
  }
}
const _m = new THREE.Matrix4();
