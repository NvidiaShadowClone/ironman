// Every human in the game, drawn in one instanced call per detail level. Bone matrices and outfit live in a float texture (one row per person);
// the vertex shader skins each instance from its row, so eighty people cost the same number of draw calls as one.
import * as THREE from 'three';
import { V, clamp, TAU } from '../util.js';
import { patch } from '../glsl.js';
import { CLIPS, sample } from '../player/clips.js';

// joints: index, parent and place in the standing body (metres, feet at 0, facing +Z, left = +X, arms hanging)
export const J = { pelvis: 0, chest: 1, head: 2, shoulderL: 3, elbowL: 4, shoulderR: 5, elbowR: 6, hipL: 7, kneeL: 8, ankleL: 9, hipR: 10, kneeR: 11, ankleR: 12 };
const NAMES = Object.keys(J), NB = NAMES.length, PAR = [-1, 0, 1, 1, 3, 1, 5, 0, 7, 8, 0, 10, 11];
const AT = [[0, .95, 0], [0, 1.10, 0], [0, 1.51, .005], [.178, 1.425, 0], [.205, 1.145, -.005], [-.178, 1.425, 0], [-.205, 1.145, -.005], [.092, .92, 0], [.10, .50, .012], [.10, .085, -.012], [-.092, .92, 0], [-.10, .50, .012], [-.10, .085, -.012]];
const FAT = [.13, .13, .11, .07, .06, .07, .06, .1, .065, .085, .1, .065, .085];     // clearance of each joint above the floor
export const W = NB * 3 + 5, ROWS = 224;
/** Outfit bits. */
export const FIT = { short: 1, long: 2, cap: 3, hood: 4, sun: 5, gas: 6, diver: 7, robe: 8, skirt: 9, vest: 10, pack: 11, phone: 12, brief: 13, cup: 14, brolly: 15, rifle: 16, launcher: 17, staff: 18, harpoon: 19, glasses: 20, jet: 21, bun: 22, tie: 23 };
export const fit = (...n) => n.reduce((a, k) => a + 2 ** FIT[k], 0);
const SKIN = 0, TOP = 1, LEG = 2, SHOE = 3, HAIR = 4, METAL = 5, GLOW = 6, BRASS = 7, DARK = 8, EYE = 9, LIP = 10, BONE = 11;

class Mesher {
  constructor(d) { this.d = d; this.p = []; this.b = []; this.a = []; this.i = []; }
  n(v) { return Math.max(3, Math.round(v * this.d)); }
  vert(x, y, z, A, B, w, m, acc) { this.p.push(x, y, z); this.b.push(A, B, w, m); this.a.push(acc); return this.p.length / 3 - 1; }
  /** rings: [cx, cy, cz, rx, rz, boneA, boneB, weightB, squareness]. A bone may be a function of x. */
  loft(rings, mat, acc = 0, seg = 14, axis = 'y') {
    const S = this.n(seg), f = (b, x) => typeof b === 'function' ? b(x) : b, id = []; for (const [cx, cy, cz, rx, rz, A, B = A, w = 0, q = 2] of rings) { const row = []; for (let k = 0; k < S; k++) { const t = k / S * TAU, c = Math.cos(t), s = Math.sin(t), u = Math.sign(c) * Math.abs(c) ** (2 / q) * rx, v = Math.sign(s) * Math.abs(s) ** (2 / q) * rz; const p = axis === 'y' ? [cx + u, cy, cz + v] : axis === 'z' ? [cx + u, cy - v, cz] : [cx, cy + u, cz + v]; row.push(this.vert(...p, f(A, p[0]), f(B, p[0]), w, mat, acc)); } id.push(row); }
    const dir = axis === 'y' ? rings[rings.length - 1][1] > rings[0][1] : axis === 'z' ? rings[rings.length - 1][2] > rings[0][2] : rings[rings.length - 1][0] > rings[0][0];
    const tri = (a, b, c) => dir ? this.i.push(a, b, c) : this.i.push(a, c, b); for (let r = 0; r < id.length - 1; r++) for (let k = 0; k < S; k++) { const a = id[r][k], b = id[r][(k + 1) % S], c = id[r + 1][k], d = id[r + 1][(k + 1) % S]; tri(a, c, b); tri(b, c, d); }
    for (const [row, up] of [[id[0], false], [id[id.length - 1], true]]) { const g = rings[up ? rings.length - 1 : 0], c = this.vert(g[0], g[1], g[2], f(g[5], g[0]), f(g[6] ?? g[5], g[0]), g[7] || 0, mat, acc); for (let k = 0; k < S; k++) up ? tri(row[k], c, row[(k + 1) % S]) : tri(row[(k + 1) % S], c, row[k]); }
    return this;
  }
  add(g, pos, bone, mat, acc = 0, rot) { if (rot) g.applyMatrix4(new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(...rot))); g.translate(...pos); const o = this.p.length / 3, P = g.attributes.position; for (let i = 0; i < P.count; i++) this.vert(P.getX(i), P.getY(i), P.getZ(i), bone, bone, 0, mat, acc); if (g.index) for (const i of g.index.array) this.i.push(i + o); else for (let i = 0; i < P.count; i++) this.i.push(i + o); return this; }
  box(s, pos, bone, mat, acc, rot) { return this.add(new THREE.BoxGeometry(...s), pos, bone, mat, acc, rot); }
  sph(r, pos, bone, mat, acc, sc = [1, 1, 1], seg = 12) { return this.add(new THREE.SphereGeometry(r, this.n(seg), this.n(seg * .7)).scale(...sc), pos, bone, mat, acc); }
  cyl(a, b, h, pos, bone, mat, acc, rot, seg = 10) { return this.add(new THREE.CylinderGeometry(a, b, h, this.n(seg)), pos, bone, mat, acc, rot); }
  geo() { const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(this.p, 3)); g.setAttribute('aB', new THREE.Float32BufferAttribute(this.b, 4)); g.setAttribute('aAcc', new THREE.Float32BufferAttribute(this.a, 1)); g.setIndex(this.i); g.computeVertexNormals(); return g; }
}
function body(d) {
  const m = new Mesher(d), P = J.pelvis, C = J.chest, H = J.head, F = FIT, hi = d > .6;
  // trunk
  m.loft([[0, .845, -.004, .105, .085, P], [0, .88, -.006, .158, .108, P, P, 0, 2.3], [0, .95, -.006, .164, .112, P, P, 0, 2.3], [0, 1.0, -.002, .152, .104, P, C, .15, 2.2]], LEG, 0, 18);
  m.loft([[0, .925, -.004, .172, .120, P, P, 0, 2.3], [0, .97, -.004, .168, .118, P, P, 0, 2.3], [0, 1.06, 0, .150, .108, P, C, .4, 2.2], [0, 1.15, .002, .150, .108, P, C, .8, 2.2], [0, 1.25, .006, .168, .118, C, C, 0, 2.4], [0, 1.35, .004, .182, .120, C, C, 0, 2.5], [0, 1.41, -.003, .168, .104, C, C, 0, 2.3], [0, 1.455, -.010, .134, .080, C, C, 0, 2.1], [0, 1.492, -.012, .074, .066, C, H, .2]], TOP, 0, 20);
  m.loft([[0, 1.45, -.012, .058, .060, C], [0, 1.52, -.004, .053, .056, C, H, .5], [0, 1.575, .006, .054, .060, H]], SKIN, 0, 12);
  // head and face
  m.loft([[0, 1.548, .036, .026, .030, H], [0, 1.563, .026, .046, .056, H], [0, 1.592, .014, .060, .078, H, H, 0, 2.2], [0, 1.632, .006, .070, .090, H, H, 0, 2.2], [0, 1.675, .000, .075, .096, H], [0, 1.715, -.004, .076, .097, H], [0, 1.752, -.008, .066, .085, H], [0, 1.778, -.010, .044, .058, H], [0, 1.789, -.010, .016, .022, H]], SKIN, 0, 16);
  m.loft([[0, 1.683, .092, .008, .008, H], [0, 1.655, .102, .011, .014, H], [0, 1.638, .099, .015, .015, H], [0, 1.631, .090, .010, .010, H]], SKIN, 0, 8);
  for (const s of [1, -1]) { m.sph(.016, [s * .075, 1.655, -.004], H, SKIN, 0, [.5, 1.3, .9], 8); if (hi) { m.sph(.0125, [s * .029, 1.677, .0835], H, BONE, 0, [1.25, .8, .7], 8); m.sph(.0068, [s * .029, 1.677, .0915], H, EYE, 0, [1, 1, .6], 7); m.box([.032, .006, .012], [s * .030, 1.697, .088], H, HAIR, 0, [0, s * .25, s * -.1]); } else m.box([.022, .012, .012], [s * .029, 1.678, .088], H, EYE, 0); }
  m.box([.040, .008, .012], [0, 1.604, .086], H, LIP, 0);
  // arms and hands
  for (const [s, U, L] of [[1, J.shoulderL, J.elbowL], [-1, J.shoulderR, J.elbowR]]) {
    m.loft([[s * .140, 1.468, -.008, .012, .030, C], [s * .152, 1.458, -.006, .034, .048, C, U, .35], [s * .172, 1.436, -.003, .046, .056, C, U, .75], [s * .188, 1.395, 0, .050, .058, U], [s * .200, 1.30, 0, .048, .054, U], [s * .204, 1.19, -.002, .043, .048, U], [s * .205, 1.145, -.004, .042, .047, U, L, .5], [s * .207, 1.10, 0, .041, .045, L], [s * .211, .99, .006, .036, .039, L], [s * .214, .912, .010, .033, .036, L], [s * .214, .905, .010, .027, .030, L]], TOP, 0, 12);
    m.loft([[s * .214, .925, .010, .022, .028, L], [s * .214, .885, .012, .020, .034, L], [s * .213, .850, .014, .019, .042, L], [s * .211, .812, .016, .017, .041, L], [s * .207, .775, .020, .014, .034, L], [s * .203, .748, .022, .008, .022, L]], SKIN, 0, 10); m.loft([[s * .208, .865, .045, .010, .012, L], [s * .204, .832, .064, .011, .011, L], [s * .200, .803, .070, .007, .008, L]], SKIN, 0, 6);
  }
  // legs and shoes
  for (const [s, U, K, A] of [[1, J.hipL, J.kneeL, J.ankleL], [-1, J.hipR, J.kneeR, J.ankleR]]) {
    m.loft([[s * .080, .945, -.004, .078, .098, P, U, .35], [s * .088, .87, -.002, .086, .098, P, U, .75], [s * .093, .77, .002, .080, .090, U], [s * .097, .64, .008, .066, .074, U], [s * .100, .54, .012, .057, .064, U, K, .25], [s * .100, .48, .012, .054, .061, U, K, .75], [s * .101, .38, .000, .054, .062, K], [s * .101, .24, -.006, .048, .055, K], [s * .101, .10, -.010, .048, .056, K], [s * .101, .085, -.010, .040, .048, K]], LEG, 0, 12);
    m.loft([[s * .102, .004, -.070, .034, .008, A], [s * .102, .045, -.078, .038, .044, A, A, 0, 2.5], [s * .102, .055, -.02, .043, .052, A, A, 0, 2.5], [s * .104, .045, .05, .046, .042, A, A, 0, 2.6], [s * .105, .032, .11, .044, .030, A, A, 0, 2.6], [s * .104, .024, .150, .024, .018, A]], SHOE, 0, 10, 'z'); m.cyl(.040, .042, .06, [s * .101, .085, -.012], A, SHOE, 0, null, 8);
  }
  // hair
  const cap = (acc, mat, y, k = 1) => m.loft([[0, y, -.030, .083 * k, .092 * k, H], [0, 1.700, -.024, .0845 * k, .095 * k, H], [0, 1.745, -.014, .080 * k, .097 * k, H], [0, 1.780, -.012, .062 * k, .078 * k, H], [0, 1.802, -.012, .026 * k, .034 * k, H]], mat, acc, 14);
  cap(F.short, HAIR, 1.665); m.box([.12, .016, .02], [0, 1.737, .078], H, HAIR, F.short, [-.45, 0, 0]);
  cap(F.long, HAIR, 1.655, 1.03); m.loft([[0, 1.70, -.055, .084, .055, H], [0, 1.60, -.062, .086, .048, H, H, 0, 2.4], [0, 1.50, -.070, .082, .040, H, C, .5, 2.6], [0, 1.39, -.090, .070, .026, H, C, .85, 2.6], [0, 1.36, -.092, .040, .012, H, C, .9]], HAIR, F.long, 12);
  cap(F.bun, HAIR, 1.665); m.sph(.038, [0, 1.755, -.105], H, HAIR, F.bun);
  cap(F.cap, TOP, 1.695, 1.04); m.box([.13, .012, .10], [0, 1.722, .115], H, TOP, F.cap, [.14, 0, 0]);
  for (const s of [1, -1]) { m.add(new THREE.TorusGeometry(.021, .0035, 4, m.n(12)), [s * .030, 1.677, .097], H, METAL, F.glasses); m.box([.004, .004, .09], [s * .066, 1.68, .05], H, METAL, F.glasses, [0, s * .2, 0]); }
  // skirt, robe, hood
  const hp = x => x > 0 ? J.hipL : J.hipR, kn = x => x > 0 ? J.kneeL : J.kneeR;
  m.loft([[0, 1.02, 0, .158, .114, P, C, .2], [0, .92, 0, .186, .136, P], [0, .78, 0, .200, .150, P, hp, .55], [0, .62, .004, .212, .168, P, hp, .7], [0, .605, .004, .190, .150, P, hp, .7]], TOP, F.skirt, 18);
  m.loft([[0, 1.14, 0, .162, .120, P, C, .7], [0, .97, 0, .188, .142, P], [0, .72, 0, .218, .176, P, hp, .55], [0, .45, .004, .250, .208, hp, kn, .55], [0, .16, .006, .285, .246, hp, kn, .85], [0, .055, .006, .295, .255, hp, kn, .9], [0, .055, .006, .20, .17, hp, kn, .9]], TOP, F.robe, 22); m.loft([[0, 1.05, 0, .168, .126, P, C, .4], [0, 1.09, 0, .170, .128, P, C, .5]], BRASS, F.robe, 18);
  m.loft([[0, 1.485, -.02, .205, .135, C, C, 0, 2.2], [0, 1.47, -.018, .215, .145, C, C, 0, 2.2], [0, 1.335, -.004, .232, .160, C, C, 0, 2.3], [0, 1.32, -.004, .215, .15, C, C, 0, 2.3]], TOP, F.robe, 20);
  for (const [s, L] of [[1, J.elbowL], [-1, J.elbowR]]) m.loft([[s * .206, 1.13, 0, .050, .056, L], [s * .211, .98, .004, .066, .080, L], [s * .214, .89, .006, .080, .104, L], [s * .214, .89, .006, .04, .05, L]], TOP, F.robe, 12);
  m.loft([[0, 1.47, -.02, .12, .11, C, H, .3], [0, 1.54, -.022, .098, .108, H], [0, 1.64, -.030, .102, .116, H], [0, 1.73, -.032, .100, .116, H], [0, 1.79, -.036, .078, .094, H], [0, 1.83, -.055, .035, .046, H], [0, 1.845, -.075, .008, .01, H]], TOP, F.hood, 16); m.loft([[0, 1.565, .066, .052, .02, H], [0, 1.64, .072, .070, .028, H], [0, 1.72, .070, .068, .028, H], [0, 1.765, .056, .040, .02, H]], DARK, F.hood, 12);
  // sun-disc mask: a blank porcelain face ringed by copper rays
  m.add(new THREE.CylinderGeometry(.088, .096, .018, m.n(26)), [0, 1.665, .110], H, BONE, F.sun, [Math.PI / 2, 0, 0]); for (let i = 0; i < 12; i++) { const a = i / 12 * TAU, r = i % 2 ? .128 : .148; m.add(new THREE.ConeGeometry(.017, i % 2 ? .06 : .10, 4), [Math.sin(a) * r, 1.665 + Math.cos(a) * r, .106], H, BRASS, F.sun, [0, 0, -a]); } for (const s of [1, -1]) m.box([.034, .008, .008], [s * .032, 1.678, .122], H, EYE, F.sun, [0, 0, s * .22]); m.sph(.011, [0, 1.722, .120], H, GLOW, F.sun, [1, 1, .5], 8);
  // respirator, diving helmet
  m.loft([[0, 1.55, .058, .040, .036, H], [0, 1.585, .070, .062, .050, H], [0, 1.625, .070, .060, .052, H], [0, 1.65, .066, .046, .040, H]], DARK, F.gas, 12); for (const s of [1, -1]) { m.cyl(.027, .030, .045, [s * .048, 1.572, .112], H, METAL, F.gas, [Math.PI / 2 - .3, 0, s * -.5], 12); m.cyl(.026, .029, .022, [s * .032, 1.678, .094], H, METAL, F.gas, [Math.PI / 2, 0, 0], 14); m.cyl(.020, .020, .026, [s * .032, 1.678, .096], H, GLOW, F.gas, [Math.PI / 2, 0, 0], 14); } cap(F.gas, DARK, 1.655, 1.05);
  m.sph(.158, [0, 1.675, -.004], H, BRASS, F.diver, [1, 1.05, 1], 18); m.cyl(.150, .205, .07, [0, 1.50, -.006], C, BRASS, F.diver, null, 18); for (const [x, y, z, a, b] of [[0, 1.68, .150, 0, 0], [.150, 1.69, .0, 0, 1.57], [-.150, 1.69, .0, 0, -1.57]]) { m.add(new THREE.TorusGeometry(.062, .014, 6, m.n(18)), [x, y, z], H, METAL, F.diver, [a, b, 0]); m.add(new THREE.SphereGeometry(.060, m.n(12), 6).scale(1, 1, .3), [x, y, z], H, GLOW, F.diver, [a, b, 0]); } m.box([.012, .13, .012], [0, 1.68, .172], H, METAL, F.diver).box([.13, .012, .012], [0, 1.68, .172], H, METAL, F.diver); m.cyl(.03, .03, .05, [0, 1.845, -.03], H, BRASS, F.diver);
  // vest, packs, tie
  m.loft([[0, 1.06, 0, .166, .124, P, C, .5, 2.6], [0, 1.20, .004, .178, .134, C, C, 0, 2.8], [0, 1.36, .002, .188, .138, C, C, 0, 2.8], [0, 1.43, -.004, .150, .112, C, C, 0, 2.5]], DARK, F.vest, 16); for (const x of [-.095, -.03, .035, .10]) m.box([.052, .085, .035], [x, 1.14, .138], C, DARK, F.vest); m.box([.11, .06, .02], [.03, 1.33, .143], C, DARK, F.vest); m.box([.02, .05, .012], [-.09, 1.35, .146], C, GLOW, F.vest);
  m.box([.27, .36, .13], [0, 1.27, -.175], C, DARK, F.pack).box([.20, .15, .05], [0, 1.20, -.255], C, DARK, F.pack); for (const s of [1, -1]) m.box([.035, .30, .012], [s * .10, 1.32, .122], C, DARK, F.pack, [-.06, 0, 0]);
  m.loft([[0, 1.468, .060, .016, .010, C], [0, 1.44, .092, .013, .008, C], [0, 1.35, .121, .018, .007, C], [0, 1.18, .118, .024, .006, C], [0, 1.15, .115, .003, .004, C]], LIP, F.tie, 8);
  for (const s of [1, -1]) { m.cyl(.062, .075, .40, [s * .095, 1.25, -.19], C, METAL, F.jet, null, 12).cyl(.02, .062, .05, [s * .095, 1.475, -.19], C, METAL, F.jet, null, 12); m.cyl(.055, .04, .08, [s * .095, 1.01, -.19], C, DARK, F.jet, null, 12).cyl(.038, .038, .02, [s * .095, .968, -.19], C, GLOW, F.jet, null, 12); m.box([.20, .02, .12], [s * .25, 1.36, -.19], C, DARK, F.jet, [0, 0, s * .35]); }
  // things in the right hand. The forearm hangs along -Y, so "forward" with a bent arm is -Y and "up" is +Z.
  const R = J.elbowR, x = -.208;
  m.box([.074, .010, .150], [x + .03, .785, .075], R, DARK, F.phone).box([.066, .004, .138], [x + .03, .7915, .075], R, GLOW, F.phone);
  m.box([.09, .30, .42], [x, .62, .012], R, DARK, F.brief).box([.02, .05, .12], [x, .785, .012], R, METAL, F.brief);
  m.add(new THREE.CylinderGeometry(.036, .027, .12, m.n(12)), [x + .01, .79, .072], R, BONE, F.cup, [Math.PI / 2, 0, 0]).add(new THREE.CylinderGeometry(.038, .038, .012, m.n(12)), [x + .01, .79, .135], R, DARK, F.cup, [Math.PI / 2, 0, 0]);
  m.cyl(.008, .008, .90, [x + .02, .80, .36], R, METAL, F.brolly, [Math.PI / 2, 0, 0], 6); m.add(new THREE.SphereGeometry(.62, m.n(16), m.n(6), 0, TAU, 0, 1.05).scale(1, .55, 1), [x + .02, .80, .50], R, TOP, F.brolly, [Math.PI / 2, 0, 0]);
  m.box([.045, .46, .085], [x + .02, .66, .055], R, METAL, F.rifle).cyl(.012, .012, .34, [x + .02, .29, .065], R, METAL, F.rifle, null, 8).box([.035, .22, .10], [x + .02, .97, .04], R, DARK, F.rifle).box([.03, .07, .17], [x + .02, .58, -.05], R, DARK, F.rifle, [.25, 0, 0]).box([.03, .13, .03], [x + .02, .68, .12], R, DARK, F.rifle).box([.014, .014, .01], [x + .02, .60, .13], R, GLOW, F.rifle);
  m.cyl(.055, .055, 1.05, [x + .05, .74, .12], R, DARK, F.launcher, null, 12).cyl(.075, .055, .12, [x + .05, 1.30, .12], R, METAL, F.launcher, null, 12).cyl(.02, .07, .24, [x + .05, .10, .12], R, BRASS, F.launcher, [Math.PI, 0, 0], 10).box([.03, .05, .12], [x + .05, .78, .04], R, METAL, F.launcher);
  m.cyl(.016, .018, 2.0, [x + .02, .80, .18], R, METAL, F.staff, [Math.PI / 2, 0, 0], 8).add(new THREE.TorusGeometry(.13, .016, 6, m.n(24)), [x + .02, .80, 1.30], R, BRASS, F.staff, [0, Math.PI / 2, 0]).sph(.055, [x + .02, .80, 1.30], R, GLOW, F.staff); for (let i = 0; i < 8; i++) { const a = i / 8 * TAU; m.add(new THREE.ConeGeometry(.012, .09, 4), [x + .02, .80 + Math.cos(a) * .18, 1.30 + Math.sin(a) * .18], R, BRASS, F.staff, [a, 0, 0]); }
  m.cyl(.022, .026, 1.3, [x + .02, .55, .05], R, METAL, F.harpoon, null, 10).add(new THREE.ConeGeometry(.045, .20, 4), [x + .02, -.20, .05], R, BRASS, F.harpoon, [Math.PI, 0, 0]).cyl(.05, .05, .28, [x + .02, .95, .05], R, BRASS, F.harpoon, null, 12).sph(.03, [x + .02, 1.10, .05], R, GLOW, F.harpoon, [1, 1, 1], 8);
  return m.geo();
}

// --- pose library: only the joints that differ from standing. Arrays are [x, y, z] in YXZ order.
export const POSE = {
  stand: { shoulderL: [.03, 0, .10], elbowL: [-.22, 0, 0], shoulderR: [.03, 0, -.10], elbowR: [-.22, 0, 0], hipL: [0, .08, .04], hipR: [0, -.08, -.04] },
  phone: { shoulderR: [-.55, .30, -.10], elbowR: [-1.35, 0, 0], shoulderL: [.03, 0, .12], elbowL: [-.25, 0, 0], head: [.38, -.12, 0] }, call: { shoulderR: [-.70, -.35, -.45], elbowR: [-2.35, 0, 0], shoulderL: [.05, .5, .15], elbowL: [-1.2, 0, 0], head: [.02, .1, -.08] },
  photo: { shoulderR: [-1.15, .20, -.05], elbowR: [-1.05, 0, 0], shoulderL: [-1.10, -.35, .05], elbowL: [-1.15, 0, 0], head: [-.05, 0, 0], chest: [-.05, 0, 0] }, cup: { shoulderR: [-.30, .1, -.10], elbowR: [-1.30, 0, 0] }, brolly: { shoulderR: [-.35, .25, -.05], elbowR: [-1.45, 0, 0] },
  point: { shoulderR: [-2.1, 0, -.25], elbowR: [-.12, 0, 0], head: [-.55, 0, 0], chest: [-.12, -.12, 0] }, gawk: { head: [-.60, 0, 0], chest: [-.10, 0, 0], shoulderL: [-.25, 0, .2], elbowL: [-.5, 0, 0] }, shade: { shoulderR: [-1.35, .2, -.75], elbowR: [-1.95, 0, 0], head: [-.45, 0, 0] },
  up: { shoulderL: [-2.75, 0, .35], elbowL: [-.45, 0, 0], shoulderR: [-2.75, 0, -.35], elbowR: [-.45, 0, 0] }, clap: { shoulderL: [-.85, -.30, .10], elbowL: [-1.15, 0, 0], shoulderR: [-.85, .30, -.10], elbowR: [-1.15, 0, 0] }, arms: { shoulderL: [-.62, -.62, .20], elbowL: [-1.62, 0, 0], shoulderR: [-.50, .62, -.20], elbowR: [-1.62, 0, 0] },
  sit: { hipL: [-1.52, .08, .06], hipR: [-1.52, -.08, -.06], kneeL: [1.50, 0, 0], kneeR: [1.42, 0, 0], shoulderL: [-.55, 0, .10], elbowL: [-.75, 0, 0], shoulderR: [-.55, 0, -.10], elbowR: [-.75, 0, 0], chest: [.10, 0, 0] }, lawn: { hipL: [-1.85, .55, .15], hipR: [-1.85, -.55, -.15], kneeL: [2.25, 0, 0], kneeR: [2.25, 0, 0], shoulderL: [-.45, 0, .18], elbowL: [-.75, 0, 0], shoulderR: [-.45, 0, -.18], elbowR: [-.75, 0, 0], chest: [.15, 0, 0], ankleL: [.5, 0, 0], ankleR: [.5, 0, 0] },
  cower: { hipL: [-1.75, .15, .12], hipR: [-1.05, -.1, -.12], kneeL: [2.15, 0, 0], kneeR: [2.25, 0, 0], ankleR: [-.6, 0, 0], ankleL: [-.35, 0, 0], chest: [.75, 0, 0], head: [.45, 0, 0], shoulderL: [-2.35, 0, .55], elbowL: [-2.15, 0, 0], shoulderR: [-2.35, 0, -.55], elbowR: [-2.15, 0, 0] }, duck: { hipL: [-.95, 0, .1], kneeL: [1.45, 0, 0], ankleL: [-.5, 0, 0], hipR: [-.75, 0, -.1], kneeR: [1.35, 0, 0], ankleR: [-.6, 0, 0], chest: [.50, 0, 0], shoulderL: [-1.9, 0, .6], elbowL: [-2.0, 0, 0], shoulderR: [-1.9, 0, -.6], elbowR: [-2.0, 0, 0] },
  held: { hipL: [-1.15, .05, .03], hipR: [-1.0, -.05, -.03], kneeL: [1.15, 0, 0], kneeR: [1.3, 0, 0], chest: [.35, 0, 0], head: [.25, -.25, 0], shoulderL: [-1.35, -.4, .15], elbowL: [-1.0, 0, 0], shoulderR: [-1.75, .5, -.25], elbowR: [-1.15, 0, 0] }, lying: { hipL: [-.25, .1, .12], kneeL: [.5, 0, 0], hipR: [.05, -.1, -.1], shoulderL: [-.3, 0, .95], elbowL: [-.6, 0, 0], shoulderR: [.05, 0, -.6], elbowR: [-.35, 0, 0] },
  fall: { shoulderL: [-1.9, 0, .9], elbowL: [-.5, 0, 0], shoulderR: [-2.2, 0, -.8], elbowR: [-.6, 0, 0], hipL: [-.7, 0, .25], kneeL: [.9, 0, 0], hipR: [.35, 0, -.2], kneeR: [.8, 0, 0], chest: [-.2, 0, 0], head: [-.3, 0, 0] },
  aim: { shoulderR: [-1.05, .28, .06], elbowR: [-.50, 0, 0], shoulderL: [-1.22, -.62, -.05], elbowL: [-.55, 0, 0], chest: [.12, .22, 0], head: [.02, -.18, .06], hipL: [-.32, .1, .06], kneeL: [.45, 0, 0], hipR: [.16, -.25, -.1], kneeR: [.30, 0, 0] }, port: { shoulderR: [-.25, .35, -.10], elbowR: [-1.05, 0, 0], shoulderL: [-.65, -.65, .10], elbowL: [-1.15, 0, 0] }, tube: { shoulderR: [-.95, 0, -.35], elbowR: [-.62, 0, 0], shoulderL: [-1.35, -.55, .05], elbowL: [-1.0, 0, 0], chest: [.05, .1, 0], hipL: [-1.3, 0, .1], kneeL: [1.35, 0, 0], hipR: [.12, 0, -.08], kneeR: [1.5, 0, 0], ankleR: [.4, 0, 0] },
  staff: { shoulderR: [-.35, 0, -.28], elbowR: [-1.22, 0, 0], shoulderL: [.03, 0, .10], elbowL: [-.25, 0, 0] }, cast: { shoulderR: [-1.55, 0, -.25], elbowR: [-.15, 0, 0], shoulderL: [-1.25, 0, .60], elbowL: [-.45, 0, 0], chest: [-.08, -.15, 0], head: [-.05, .1, 0] }, chant: { shoulderL: [-2.35, 0, .75], elbowL: [-.45, 0, 0], shoulderR: [-1.05, 0, -.35], elbowR: [-1.05, 0, 0], head: [-.40, 0, 0], chest: [-.18, 0, 0] }, float: { hipL: [.12, 0, .05], kneeL: [.35, 0, 0], ankleL: [.7, 0, 0], hipR: [-.15, 0, -.05], kneeR: [.45, 0, 0], ankleR: [.7, 0, 0] }, kneel: { hipL: [-.15, .05, .08], hipR: [-.15, -.05, -.08], kneeL: [1.85, 0, 0], kneeR: [1.85, 0, 0], ankleL: [.6, 0, 0], ankleR: [.6, 0, 0], chest: [.25, 0, 0], head: [.25, 0, 0], shoulderL: [.35, .3, .1], elbowL: [-.55, 0, 0], shoulderR: [.35, -.3, -.1], elbowR: [-.55, 0, 0] }, swing: { shoulderR: [-2.7, 0, -.2], elbowR: [-.9, 0, 0], chest: [-.2, -.5, 0] },
};
const MAP = { spine: 'chest', neck: 'head' };

const T9 = new Float32Array(9), tmp = [0, 0, 0, 0]; let uid = 0;
const mul = (o, a, b) => { for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++) o[r * 3 + c] = a[r * 3] * b[c] + a[r * 3 + 1] * b[3 + c] + a[r * 3 + 2] * b[6 + c]; };
const eul = (o, x, y, z) => { const a = Math.cos(x), b = Math.sin(x), c = Math.cos(y), d = Math.sin(y), e = Math.cos(z), f = Math.sin(z); o[0] = c * e + d * f * b; o[1] = d * e * b - c * f; o[2] = a * d; o[3] = a * f; o[4] = a * e; o[5] = -b; o[6] = c * f * b - d * e; o[7] = d * f + c * e * b; o[8] = a * c; };

/** One posable person. Set `pos` (feet), `yaw`, then call pose() and Crowd.put() each frame. */
export class Human {
  constructor(look = {}) { this.id = uid++; this.pos = V(); this.yaw = 0; this.cur = new Float32Array(NB * 3); this.tgt = new Float32Array(NB * 3); this.R = Array.from({ length: NB }, () => new Float32Array(9)); this.T = Array.from({ length: NB }, () => new Float32Array(3)); this.root = [0, 0]; this.ph = Math.random() * 6; this.t = Math.random() * 99; this.clip = null; this.lift = 0; this.q = null; this.hit = 0; this.glow = 1; this.look = { skin: [.55, .36, .26], top: [.2, .3, .5], leg: [.06, .07, .1], hair: [.05, .03, .02], glowC: [.4, .8, 1.2], bits: fit('short'), h: 1, ...look }; }
  play(name, speed = 1) { this.clip = { c: CLIPS[name], t: 0, speed, name }; }
  set(p, w = 1) { const t = this.tgt; for (const n in p) { const i = J[n] * 3, a = p[n]; t[i] += (a[0] - t[i]) * w; t[i + 1] += (a[1] - t[i + 1]) * w; t[i + 2] += (a[2] - t[i + 2]) * w; } return this; }
  add(n, x, y = 0, z = 0) { const i = J[n] * 3, t = this.tgt; t[i] += x; t[i + 1] += y; t[i + 2] += z; return this; }
  /** Start a frame: standing pose with breathing, or a stride matched to ground speed (m/s). */
  begin(dt, speed = 0) {
    this.t += dt; const t = this.tgt; t.fill(0); this.set(POSE.stand); const br = Math.sin(this.t * 1.8) * .014, sw = Math.sin(this.t * .7 + this.id) * .03; this.add('chest', br, 0, sw * .5).add('pelvis', 0, 0, -sw * .5).add('hipL', 0, 0, sw * .5).add('hipR', 0, 0, sw * .5).add('head', 0, Math.sin(this.t * .37 + this.id) * .12); this.bob = 0;
    if (speed > .15) { const h = this.look.h, f = clamp((speed - 1.8) / 2.6), g = Math.min(1, speed / .9); this.ph += dt * (speed / h) * (3.95 - f * 1.85); const p = this.ph, A = (.40 + f * .42) * g, K = (.75 + f * .95) * g; for (const [s, o] of [['L', 0], ['R', Math.PI]]) { const a = p + o, sn = Math.sin(a), c = Math.cos(a); this.add('hip' + s, -A * sn - .16 * f).add('knee' + s, K * Math.max(0, c) + .12 * f + .06).add('ankle' + s, -.22 * sn * g + .3 * f * Math.max(0, -sn)).add('shoulder' + s, A * (.75 + f * .3) * sn).add('elbow' + s, -.12 - f * 1.25 - .15 * Math.max(0, -sn)); } this.add('chest', .03 + .20 * f, -Math.sin(p) * .12 * g, 0).add('pelvis', 0, Math.sin(p) * .08 * g, Math.cos(p) * .03 * g).add('head', -.12 * f, Math.sin(p) * .08 * g); this.bob = f * Math.abs(Math.cos(p)) * .05; }
    return this;
  }
  /** Finish the frame: overlay any clip, ease toward the target and work out the bones. */
  solve(dt, rate = 11) {
    const t = this.tgt, c = this.cur, k = 1 - Math.exp(-(this.clip ? 18 : rate) * dt); let lift = this.lift; const C = this.clip; let ry = 0; if (C) { C.t += dt * C.speed; const w = Math.min(1, C.t / .15, (C.c.d - C.t) / .25); if (C.t >= C.c.d) this.clip = null; else for (const tr of [C.c.tr, C.c.legs]) if (tr) for (const n in tr) { const p = sample(tr[n], C.t, tmp); if (n === 'root') { lift += p[0] * w; ry = p[2] * w; continue; } const q = MAP[n], i = J[q || n]; if (i === undefined) continue; if (q) { t[i * 3] += p[0] * w; t[i * 3 + 1] += p[1] * w; } else for (let a = 0; a < 3; a++) t[i * 3 + a] += (p[a] - t[i * 3 + a]) * w; } }
    for (let i = 0; i < c.length; i++) c[i] += (t[i] - c[i]) * k;
    const { R, T, look: { h } } = this, M0 = this.M0 || (this.M0 = new Float32Array(9)); if (this.q) { const e = this._e || (this._e = new THREE.Matrix4()); e.makeRotationFromQuaternion(this.q); const m = e.elements; for (let r = 0; r < 3; r++) for (let q = 0; q < 3; q++) M0[r * 3 + q] = m[q * 4 + r]; } else eul(M0, this.root[0], this.yaw + ry, this.root[1]);
    let lo = 1e9; for (let b = 0; b < NB; b++) { eul(T9, c[b * 3], c[b * 3 + 1], c[b * 3 + 2]); const p = PAR[b]; mul(R[b], p < 0 ? M0 : R[p], T9); const o = T[b]; if (p < 0) { o[0] = o[2] = 0; o[1] = 0; } else { const a = AT[b], q = AT[p], r = R[p], x = (a[0] - q[0]) * h, y = (a[1] - q[1]) * h, z = (a[2] - q[2]) * h; o[0] = T[p][0] + r[0] * x + r[1] * y + r[2] * z; o[1] = T[p][1] + r[3] * x + r[4] * y + r[5] * z; o[2] = T[p][2] + r[6] * x + r[7] * y + r[8] * z; } let y = o[1] - FAT[b] * h; if (b === 9 || b === 12) { const f = Math.min(R[b][5] * .14, R[b][5] * -.07); y = o[1] - .085 * h * Math.max(.35, R[b][4]) + f * h; } if (y < lo) lo = y; }
    // pelvis height follows from whatever touches the ground, so nobody floats or sinks
    const base = this.q ? 0 : -lo + lift + this.bob; this.oy = this.oy === undefined || this.q ? base : this.oy + (base - this.oy) * Math.min(1, dt * 24); const x = this.pos.x, y = this.pos.y + this.oy, z = this.pos.z; for (let b = 0; b < NB; b++) { const o = T[b]; o[0] += x; o[1] += y; o[2] += z; } return this;
  }
  /** World position of a point given in standing-body coordinates and carried by joint n. */
  point(n, p, o = V()) { const b = J[n], r = this.R[b], t = this.T[b], a = AT[b], h = this.look.h, x = (p[0] - a[0]) * h, y = (p[1] - a[1]) * h, z = (p[2] - a[2]) * h; return o.set(t[0] + r[0] * x + r[1] * y + r[2] * z, t[1] + r[3] * x + r[4] * y + r[5] * z, t[2] + r[6] * x + r[7] * y + r[8] * z); }
}

export class Crowd {
  constructor(scene) {
    this.data = new Float32Array(W * ROWS * 4); const tex = this.tex = new THREE.DataTexture(this.data, W, ROWS, THREE.RGBAFormat, THREE.FloatType); tex.needsUpdate = true; const U = { value: tex };
    const head = 'attribute vec4 aB;attribute float aAcc,aSlot;uniform highp sampler2D uBones;\nvec4 bt(int i){return texelFetch(uBones,ivec2(i,int(aSlot)),0);}\n', skin = `int bA=int(aB.x+.5)*3,bB=int(aB.y+.5)*3;vec4 r0=mix(bt(bA),bt(bB),aB.z),r1=mix(bt(bA+1),bt(bB+1),aB.z),r2=mix(bt(bA+2),bt(bB+2),aB.z);float shw=aAcc<.5?1.:mod(floor(bt(${NB * 3}).w/exp2(aAcc)),2.);`;
    const mat = patch(new THREE.MeshStandardMaterial({ roughness: .85 }), sh => {
      sh.uniforms.uBones = U; sh.vertexShader = sh.vertexShader.replace('#include <common>', `#include <common>\n${head}varying vec3 vCol,vEm,vLo;varying vec2 vSu;`)
        .replace('#include <beginnormal_vertex>', `${skin}\nvec3 objectNormal=normalize(vec3(dot(r0.xyz,normal),dot(r1.xyz,normal),dot(r2.xyz,normal)));`)
        .replace('#include <begin_vertex>', `vec3 transformed=shw>.5?vec3(dot(r0,vec4(position,1.)),dot(r1,vec4(position,1.)),dot(r2,vec4(position,1.))):vec3(0.,-9e3,0.);vLo=position;{int m=int(aB.w+.5);vec4 sk=bt(${NB * 3}),tp=bt(${NB * 3 + 1}),lg=bt(${NB * 3 + 2}),hr=bt(${NB * 3 + 3}),gl=bt(${NB * 3 + 4});vEm=vec3(0.);vSu=vec2(.86,0.);
if(m==0){vCol=sk.rgb;vSu.x=.58;}else if(m==1){vCol=tp.rgb;vSu.x=tp.w;}else if(m==2)vCol=lg.rgb;else if(m==3){vCol=lg.rgb*.25+.012;vSu.x=.45;}else if(m==4){vCol=hr.rgb;vSu.x=.55;}else if(m==5){vCol=vec3(.10,.105,.115);vSu=vec2(.38,.8);}else if(m==6){vCol=gl.rgb*.12;vEm=gl.rgb*gl.w;vSu.x=.3;}else if(m==7){vCol=vec3(.62,.30,.12);vSu=vec2(.32,.9);}else if(m==8){vCol=vec3(.040,.043,.050);}else if(m==9){vCol=vec3(.010);vSu.x=.12;}else if(m==10){vCol=sk.rgb*vec3(.72,.48,.46);vSu.x=.5;}else{vCol=vec3(.74,.72,.68);vSu.x=.30;}vEm+=lg.w*vec3(1.6,.5,.2);}`);
      sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vCol,vEm,vLo;varying vec2 vSu;').replace('#include <color_fragment>', 'diffuseColor.rgb=vCol*(.94+.10*sin(vLo.y*900.)*sin(vLo.x*900.+vLo.z*700.)*(1.-smoothstep(.0004,.0015,fwidth(vLo.y))));').replace('#include <roughnessmap_fragment>', 'float roughnessFactor=vSu.x;').replace('#include <metalnessmap_fragment>', 'float metalnessFactor=vSu.y;').replace('#include <emissivemap_fragment>', 'totalEmissiveRadiance+=vEm;');
    }, 'crowd');
    const dep = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking }); dep.onBeforeCompile = sh => { sh.uniforms.uBones = U; sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\n' + head).replace('#include <begin_vertex>', skin + 'vec3 transformed=shw>.5?vec3(dot(r0,vec4(position,1.)),dot(r1,vec4(position,1.)),dot(r2,vec4(position,1.))):vec3(0.,-9e3,0.);'); }; dep.customProgramCacheKey = () => 'crowdD';
    this.lod = [1, .5].map(d => { const g0 = body(d), g = new THREE.InstancedBufferGeometry(); g.index = g0.index; for (const k in g0.attributes) g.setAttribute(k, g0.attributes[k]); const s = new THREE.InstancedBufferAttribute(new Float32Array(ROWS), 1); s.setUsage(THREE.DynamicDrawUsage); g.setAttribute('aSlot', s); g.instanceCount = 0; const m = new THREE.Mesh(g, mat); m.customDepthMaterial = dep; m.castShadow = m.receiveShadow = true; m.frustumCulled = false; m.occ = false; m.matrixAutoUpdate = false; scene.add(m); return { m, s, n: 0 }; }); this.n = 0; this.eye = V();
  }
  begin(eye) { this.n = 0; this.eye.copy(eye); for (const l of this.lod) l.n = 0; }
  /** Queue a solved human for this frame. */
  put(h) {
    if (this.n >= ROWS) return; const s = this.n++, D = this.data, k = h.look; let o = s * W * 4; for (let b = 0; b < NB; b++) { const r = h.R[b], t = h.T[b], a = AT[b], H = k.h; for (let i = 0; i < 3; i++) { const x = r[i * 3] * H, y = r[i * 3 + 1] * H, z = r[i * 3 + 2] * H; D[o++] = x; D[o++] = y; D[o++] = z; D[o++] = t[i] - x * a[0] - y * a[1] - z * a[2]; } }
    const w = (c, v) => { D[o++] = c[0]; D[o++] = c[1]; D[o++] = c[2]; D[o++] = v; }; w(k.skin, k.bits + (h.bits || 0)); w(k.top, k.sheen ?? .86); w(k.leg, h.hit); w(k.hair, 0); w(k.glowC, 2.4 * h.glow); const l = this.lod[h.pos.distanceToSquared(this.eye) < 420 ? 0 : 1]; l.s.array[l.n++] = s;
  }
  end() { for (const l of this.lod) { l.m.geometry.instanceCount = l.n; l.m.visible = l.n > 0; l.s.needsUpdate = true; } if (this.n) this.tex.needsUpdate = true; }
}
