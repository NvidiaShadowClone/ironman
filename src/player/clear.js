// Keeps armour from passing through itself. Each suit's own geometry is measured once into radius tables
// (torso, thighs, shins, head); every frame the arms and legs are swung clear of whatever they would enter.
import * as THREE from 'three';
import { V, clamp, TAU } from '../util.js';

const NY = 14, NA = 28, cache = new Map(), TORSO = ['pelvis', 'spine', 'chest'], PAD = .006;
const _i = new THREE.Matrix4(), _a = V(), _b = V(), _c = V(), _q = new THREE.Quaternion(), _w = new THREE.Quaternion(), _s = V();
/** Vertices of every joint in that joint's space, without internal mechanisms. */
export function parts(rig) {
  const o = {}, put = (n, x, y, z) => (o[n] || (o[n] = [])).push(x, y, z);
  if (rig.M) { const { H, geo } = rig.M, P = geo.attributes.position.array, I = geo.attributes.skinIndex.array, W = geo.attributes.skinWeight.array, C = geo.attributes.aC?.array; for (let i = 0; i < H.v; i++) { if (C && C[i * 4 + 3] > .5 && C[i * 4 + 3] < 1.5) continue; let k = 0; for (let n = 1; n < 4; n++) if (W[i * 4 + n] > W[i * 4 + k]) k = n; if (W[i * 4 + k] < 150) continue; const n = H.bones[I[i * 4 + k]], J = H.joints[n]; put(n, P[i * 3] - J[0], P[i * 3 + 1] - J[1], P[i * 3 + 2] - J[2]); } }
  else for (const m of rig.armor) { const n = Object.keys(rig.j).find(k => rig.j[k] === m.parent); if (!n || /^(pod|flap|wing|calf|fore)/.test(n)) continue; const P = m.geometry.attributes.position.array; for (let i = 0; i < P.length; i += 3) put(n, P[i], P[i + 1], P[i + 2]); }
  return o;
}
function table(p) {
  let y0 = 1e9, y1 = -1e9; for (let i = 1; i < p.length; i += 3) { y0 = Math.min(y0, p[i]); y1 = Math.max(y1, p[i]); } const T = { y0, y1, cx: new Float32Array(NY), cz: new Float32Array(NY), r: new Float32Array(NY * NA) }, lo = [], hi = [], by = y => clamp(Math.floor((y - y0) / (y1 - y0 + 1e-6) * NY), 0, NY - 1);
  for (let b = 0; b < NY; b++) { lo[b] = [1e9, 1e9]; hi[b] = [-1e9, -1e9]; } for (let i = 0; i < p.length; i += 3) { const b = by(p[i + 1]); lo[b][0] = Math.min(lo[b][0], p[i]); hi[b][0] = Math.max(hi[b][0], p[i]); lo[b][1] = Math.min(lo[b][1], p[i + 2]); hi[b][1] = Math.max(hi[b][1], p[i + 2]); }
  for (let b = 0; b < NY; b++) if (lo[b][0] < 1e8) { T.cx[b] = (lo[b][0] + hi[b][0]) / 2; T.cz[b] = (lo[b][1] + hi[b][1]) / 2; }
  for (let i = 0; i < p.length; i += 3) { const b = by(p[i + 1]), x = p[i] - T.cx[b], z = p[i + 2] - T.cz[b], a = Math.floor((Math.atan2(z, x) / TAU + 1) * NA) % NA, r = Math.hypot(x, z); if (r > T.r[b * NA + a]) T.r[b * NA + a] = r; }
  for (let b = 0; b < NY; b++) for (let k = 0; k < 3; k++) for (let a = 0; a < NA; a++) if (!T.r[b * NA + a]) T.r[b * NA + a] = Math.min(T.r[b * NA + (a + 1) % NA], T.r[b * NA + (a + NA - 1) % NA]);
  return T;
}
/** How far (x, y, z) lies inside the table's surface; the outward direction goes to n. */
export function depth(T, x, y, z, n) {
  const f = (y - T.y0) / (T.y1 - T.y0) * NY; if (f < 0 || f >= NY) return -1; const g = clamp(f - .5, 0, NY - 1), b = Math.floor(g), c = Math.min(b + 1, NY - 1), t = g - b, dx = x - T.cx[b] * (1 - t) - T.cx[c] * t, dz = z - T.cz[b] * (1 - t) - T.cz[c] * t, r = Math.hypot(dx, dz), a = (Math.atan2(dz, dx) / TAU + 1) * NA - .5, a0 = Math.floor(a), u = a - a0, A = (a0 + NA) % NA, B = (a0 + 1) % NA;
  const R = (T.r[b * NA + A] * (1 - u) + T.r[b * NA + B] * u) * (1 - t) + (T.r[c * NA + A] * (1 - u) + T.r[c * NA + B] * u) * t; if (n) n.set(dx / (r + 1e-6), 0, dz / (r + 1e-6)); return R - r;
}
/** Outline points of one part: the farthest vertex in each height and direction. */
function outline(p, ny, na) { const T = {}; let y0 = 1e9, y1 = -1e9; for (let i = 1; i < p.length; i += 3) { y0 = Math.min(y0, p[i]); y1 = Math.max(y1, p[i]); } for (let i = 0; i < p.length; i += 3) { const k = Math.floor((p[i + 1] - y0) / (y1 - y0 + 1e-6) * ny) * na + Math.floor((Math.atan2(p[i + 2], p[i]) / TAU + 1) * na) % na, r = p[i] ** 2 + p[i + 2] ** 2; if (!T[k] || r > T[k][3]) T[k] = [p[i], p[i + 1], p[i + 2], r]; } 
  const out = Object.values(T).flatMap(q => q.slice(0, 3)); for (let x = -1; x <= 1; x++) for (let y = -1; y <= 1; y++) for (let z = -1; z <= 1; z++) { if (!x && !y && !z) continue; let b = -1e9, k = 0; for (let i = 0; i < p.length; i += 3) { const d = p[i] * x + p[i + 1] * y + p[i + 2] * z; if (d > b) { b = d; k = i; } } out.push(p[k], p[k + 1], p[k + 2]); } return out; }

/** Lowest vertices along the length of a boot. */
function sole(p) { let z0 = 1e9, z1 = -1e9; for (let i = 2; i < p.length; i += 3) { z0 = Math.min(z0, p[i]); z1 = Math.max(z1, p[i]); } const T = {}; for (let i = 0; i < p.length; i += 3) { const k = Math.floor((p[i + 2] - z0) / (z1 - z0 + 1e-6) * 7) * 2 + (p[i] > 0 ? 1 : 0); if (!T[k] || p[i + 1] < T[k][1]) T[k] = [p[i], p[i + 1], p[i + 2]]; } return Object.values(T).flat(); }

export function shapes(rig) {
  const key = rig.design.id + (rig.M ? 'm' : 'b'); if (cache.has(key)) return cache.get(key); const p = parts(rig), S = { t: {}, o: {} };
  for (const n of [...TORSO, 'hipL', 'hipR', 'kneeL', 'kneeR', 'head']) if (p[n]?.length > 30) S.t[n] = table(p[n]);
  for (const s of ['L', 'R']) { for (const [n, a, b] of [['elbow', 7, 10], ['wrist', 4, 8], ['fingA', 3, 8], ['fingB', 3, 8], ['knee', 7, 10], ['ankle', 4, 10]]) if (p[n + s]) S.o[n + s] = outline(p[n + s], a, b); if (p['ankle' + s]) S.o['sole' + s] = sole(p['ankle' + s]); }
  cache.set(key, S); return S;
}
/** Deepest entry of the given parts into the given obstacles. */
function deepest(rig, S, who, into, out) {
  let best = PAD * -1; out.d = 0; for (const w of who) { const P = S.o[w]; if (!P) continue; const M = rig.j[w].matrixWorld; for (const o of into) { const T = S.t[o]; if (!T) continue; const m = _i.copy(rig.j[o].matrixWorld).invert().multiply(M).elements; for (let i = 0; i < P.length; i += 3) { const x = P[i], y = P[i + 1], z = P[i + 2], d = depth(T, m[0] * x + m[4] * y + m[8] * z + m[12], m[1] * x + m[5] * y + m[9] * z + m[13], m[2] * x + m[6] * y + m[10] * z + m[14], _a); if (d > best) { best = d; out.d = d + PAD; out.p.set(x, y, z).applyMatrix4(M); out.n.copy(_a).transformDirection(rig.j[o].matrixWorld); out.o = o; } } } }
  return out.d;
}
/** Swing joint j so that world point p moves by d along n. */
function swing(j, p, n, d, max) { _b.setFromMatrixPosition(j.matrixWorld); _c.copy(p).sub(_b); const L = _c.length(); _s.crossVectors(_c, n); const k = _s.length(); if (k < 1e-5) return; _s.divideScalar(k); const a = Math.min(max, d / Math.max(.08, k)); _q.setFromAxisAngle(_s, a); j.parent.getWorldQuaternion(_w); j.quaternion.premultiply(_w).premultiply(_q).premultiply(_w.invert()); j.updateWorldMatrix(false, true); void L; }
const _o = new THREE.Quaternion(), IDQ = new THREE.Quaternion(), H = { d: 0, p: V(), n: V(), o: '' }, BODY = [...TORSO, 'hipL', 'hipR', 'head'], P0 = V(), N0 = V(), _k = new THREE.Quaternion(), _out = V(), _n1 = V(), TRY = [[0, 1.5], [0, 5], [0, 0], [1, 1.5], [1, 0]], TRY2 = [[0, 0], [1, 0]];
export function clear(rig) {
  const S = shapes(rig), j = rig.j; rig.root.updateWorldMatrix(true, true);
  // legs first, because hands rest beside the thighs
  for (let k = 0; k < 4; k++) { let any = 0; for (const [s, o] of [['L', 'R'], ['R', 'L']]) if (deepest(rig, S, ['knee' + s, 'ankle' + s], ['hip' + o, 'knee' + o], H) > .001) { any = 1; swing(j['hip' + s], H.p, H.n, H.d * .5, .2); swing(j['hip' + o], H.p, H.n, -H.d * .5, .2); } if (!any) break; }
  for (const s of ['L', 'R']) { for (let k = 0; k < 2; k++) if (deepest(rig, S, ['knee' + s, 'ankle' + s], ['hip' + s, 'pelvis'], H) > .02 && j['knee' + s].rotation.x > 1.6) j['knee' + s].rotation.x -= Math.min(.25, (H.d - .02) * 2.6), j['knee' + s].updateWorldMatrix(false, true);
    const arm = ['elbow' + s, 'wrist' + s, 'fingA' + s, 'fingB' + s], sh = j['shoulder' + s], el = j['elbow' + s], mem = rig.swung || (rig.swung = { L: new THREE.Quaternion(), R: new THREE.Quaternion() }), was = _o.copy(sh.quaternion); sh.quaternion.premultiply(mem[s].slerp(IDQ, .16)); sh.updateWorldMatrix(false, true); let d = deepest(rig, S, arm, BODY, H), k = 0;
    while (d > .001 && k++ < 14) { P0.copy(H.p); N0.copy(H.n); let ok = false; const low = /^(hip|pel)/.test(H.o) || H.o === 'spine'; _out.set(s === 'L' ? 1 : -1, 0, 0).transformDirection(j.pelvis.matrixWorld); for (const [q, side] of low ? TRY : TRY2) { const J = q ? el : sh, nn = side ? _n1.copy(N0).addScaledVector(_out, side).normalize() : N0, dd = d * 1.15 / Math.max(.45, nn.dot(N0)) + .002; _k.copy(J.quaternion); swing(J, P0, nn, dd, .25); const e = deepest(rig, S, arm, BODY, H); if (e < d - .0015) { d = e; ok = true; break; } J.quaternion.copy(_k); J.updateWorldMatrix(false, true); } if (!ok) break; } mem[s].copy(sh.quaternion).multiply(was.invert()); }
}

/** Lowest point of a boot (and of knees and hands, if asked) in world space. */
export function lowest(rig, names, out) { const S = shapes(rig); let lo = 1e9; for (const w of names) { const P = S.o[w]; if (!P) continue; const n = w.startsWith('sole') ? 'ankle' + w.slice(4) : w, e = rig.j[n].matrixWorld.elements; for (let i = 0; i < P.length; i += 3) { const y = e[1] * P[i] + e[5] * P[i + 1] + e[9] * P[i + 2] + e[13]; if (y < lo) { lo = y; if (out) out.set(P[i], P[i + 1], P[i + 2]).applyMatrix4(rig.j[n].matrixWorld); } } } return lo; }
const F = V(), UPW = V(0, 1, 0);
/** Stand the suit on height y: a boot that points into the floor bends at the ankle, and only the rest lifts the body. Returns that lift. */
export function plant(rig, y, all) {
  let a = 1e9; for (const s of ['L', 'R']) a = Math.min(a, lowest(rig, ['sole' + s])); let lift = y - a; const heel = []; for (const s of ['L', 'R']) { const b = rig.j['ankle' + s], h = V().setFromMatrixPosition(b.matrixWorld).y; heel.push([s, b, h]); }
  // height at which the ankles would sit if both boots were level
  const S = shapes(rig), lv = s => { let m = 1e9; const P = S.o['sole' + s]; for (let i = 1; i < P.length; i += 3) m = Math.min(m, P[i]); return -m; }; const flat = Math.max(...heel.map(([s, , h]) => y - (h - lv(s)))); const want = Math.min(lift, Math.max(flat, lift - .10));
  if (want < lift - .001) { for (const [s, b] of heel) for (let k = 0; k < 3; k++) { const d = y - want - lowest(rig, ['sole' + s], F); if (d < .001) break; swing(b, F, UPW, d * 1.1, .35); } a = Math.min(lowest(rig, ['soleL']), lowest(rig, ['soleR'])); lift = y - a; }
  if (all) lift = Math.max(lift, y - lowest(rig, ['ankleL', 'ankleR', 'kneeL', 'kneeR', 'wristL', 'wristR', 'fingAL', 'fingAR'])); return lift;
}
