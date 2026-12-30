// Stark Industries headquarters: a swept glass tower on the park, with a landing deck, an arc-reactor crest and its name in lights.
import * as THREE from 'three';
import { V, lerp, smooth, TAU, clamp } from '../util.js';
import { patch, NOISE_FN } from '../glsl.js';
import { Kit, kitMaterial, lathe } from '../kit.js';
import { CITY, PITCH } from './terrain.js';

export const TOWER = { x: -.5 * PITCH, z: 2.5 * PITCH, y: CITY.y, deck: 306, pad: V(-.5 * PITCH, CITY.y + 306, 2.5 * PITCH + 33) };
const ST = [.46, .48, .52], DK = [.045, .05, .06], CY = [.30, .72, 1], GO = [1, .78, .42];
// height above the street, centre z, half width, half depth, squareness
const PROF = [[14, 0, 37, 33, 5], [60, -1, 34.5, 30, 4.4], [120, -3, 32, 27.5, 4], [190, -5, 30, 25, 3.8], [250, -7, 29, 22.5, 3.6], [296, -9, 28.5, 20, 3.6], [312, -11, 28, 16.5, 3.6], [350, -13, 26, 13.5, 3.4], [400, -15, 22, 10.5, 3.2], [440, -16, 16, 7.5, 3], [462, -16.5, 9, 4.5, 2.6]];
export const towerAt = y => { let i = 0; while (i < PROF.length - 2 && y > PROF[i + 1][0]) i++; const a = PROF[i], b = PROF[i + 1], t = clamp((y - a[0]) / (b[0] - a[0])), s = t * t * (3 - 2 * t) * .35 + t * .65; return a.map((v, k) => k ? lerp(v, b[k], s) : y); };

function glassMat() {
  return patch(new THREE.MeshStandardMaterial({ roughness: .1, metalness: .8 }), sh => {
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nattribute vec2 aU;varying vec2 vG;varying vec3 vWp;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvG=aU;vWp=(modelMatrix*vec4(position,1.)).xyz;');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', `#include <common>\nvarying vec2 vG;varying vec3 vWp;uniform sampler2D uNoise;${NOISE_FN}float tR,tM;vec3 tE,tT;`)
      .replace('#include <color_fragment>', `{float U=vG.x/2.1,Y=vG.y/4.2;vec2 c=vec2(floor(U),floor(Y)),f=vec2(fract(U),fract(Y));float fu=fwidth(U),fv=fwidth(Y),far=smoothstep(.35,1.1,max(fu,fv));
float mx=smoothstep(.03-fu,.03+fu,f.x)*smoothstep(.97+fu,.97-fu,f.x),my=smoothstep(.05-fv,.05+fv,f.y)*smoothstep(.96+fv,.96-fv,f.y);float g=mix(mx*my,.86,far);float sp=step(f.y,.20)*(1.-far);
float h=h21(c+7.),fl=h21(vec2(c.y,3.));float band=step(.955,fract(Y/12.));                      // plant floors
vec3 gl=mix(vec3(.030,.048,.066),vec3(.055,.075,.095),h*(1.-far)+.5*far);gl*=1.-.5*sp;vec3 fr=vec3(.34,.36,.39);
diffuseColor.rgb=mix(fr,gl,g);diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.03),band);tR=mix(.34,.07+.05*h,g);tM=mix(.85,.78,g);tR=mix(tR,.5,band);
float on=step(.60,mix(h,fl,.45));on=mix(on,.40,smoothstep(.6,1.6,max(fu,fv)));vec3 lc=mix(vec3(1.,.74,.46),vec3(.72,.88,1.),step(.45,fract(h*9.)));
tE=lc*on*g*(1.-sp)*(1.-band)*(.35+.65*fract(h*31.))*uNight*.85+vec3(.25,.65,1.)*band*(.12+1.6*uNight)*step(.35,f.y)*step(f.y,.62);tT=vec3(h-.5,h21(c.yx+3.)-.5,fract(h*17.)-.5)*.018*(1.-far)*g;}`)
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor=tR;').replace('#include <metalnessmap_fragment>', 'float metalnessFactor=tM;').replace('#include <normal_fragment_maps>', 'normal=normalize(normal+tT);').replace('#include <emissivemap_fragment>', 'totalEmissiveRadiance+=tE;');
  }, 'stark');
}
function shell(y0, y1, step) {
  const N = 72, pos = [], uv = [], ix = []; let r = 0; for (let y = y0; ; y = Math.min(y1, y + step), r++) {
    const [, cz, a, b, n] = towerAt(y); let u = 0, px, pz; for (let i = 0; i <= N; i++) { const t = i / N * TAU, c = Math.cos(t), s = Math.sin(t), x = Math.sign(c) * Math.pow(Math.abs(c), 2 / n) * a, z = Math.sign(s) * Math.pow(Math.abs(s), 2 / n) * b; if (i) u += Math.hypot(x - px, z - pz); px = x; pz = z; pos.push(x, y, cz + z); uv.push(u, y); }
    if (y >= y1) break; } const W = N + 1; for (let j = 0; j < r; j++) for (let i = 0; i < N; i++) { const a = j * W + i; ix.push(a, a + W, a + 1, a + 1, a + W, a + W + 1); }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('aU', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(ix); g.computeVertexNormals(); return g;
}

// block capitals drawn as strokes on a 4 x 6 grid
const GLYPH = { S: [[4, 6, 0, 6], [0, 6, 0, 3], [0, 3, 4, 3], [4, 3, 4, 0], [4, 0, 0, 0]], T: [[0, 6, 4, 6], [2, 6, 2, 0]], A: [[0, 0, 1.55, 6], [1.55, 6, 2.45, 6], [2.45, 6, 4, 0], [.6, 2, 3.4, 2]], R: [[0, 0, 0, 6], [0, 6, 4, 6], [4, 6, 4, 3], [4, 3, 0, 3], [1.9, 3, 4, 0]], K: [[0, 0, 0, 6], [4, 6, 0, 2.7], [1.3, 3.7, 4, 0]], I: [[.0, 0, .0, 6]], N: [[0, 0, 0, 6], [0, 6, 4, 0], [4, 0, 4, 6]], D: [[0, 0, 0, 6], [0, 6, 2.9, 6], [2.9, 6, 4, 4.8], [4, 4.8, 4, 1.2], [4, 1.2, 2.9, 0], [2.9, 0, 0, 0]], U: [[0, 6, 0, 0], [0, 0, 4, 0], [4, 0, 4, 6]], E: [[4, 6, 0, 6], [0, 6, 0, 0], [0, 0, 4, 0], [0, 3, 3.2, 3]] };
/** Raised metal letters with lit faces, centred on x. `turn` faces the sign another way (yaw). Returns its width. */
export function sign(k, text, x, y, z, h, turn = 0, col = [.80, .93, 1], e = 2.3) {
  const s = h / 6, t = h * .155, adv = c => c === ' ' ? 3 : c === 'I' ? 2.2 : 6.2; let w = -2.2; for (const c of text) w += adv(c); let u = -w / 2; const c0 = Math.cos(turn), s0 = Math.sin(turn);
  const bar = (ax, ay, bx, by, d, th, dz, c, o) => { const dx = bx - ax, dy = by - ay, L = Math.hypot(dx, dy), mx = ((ax + bx) / 2) * s, my = ((ay + by) / 2) * s; const g = new THREE.BoxGeometry(th, L * s + th, d); g.applyMatrix4(new THREE.Matrix4().makeRotationZ(-Math.atan2(dx, dy))); g.translate(mx, my, dz); g.rotateY(turn); k.add(g, [x, y, z], c, o); };
  for (const c of text) { for (const [a, b, d, f] of GLYPH[c] || []) { bar(a + u, b, d + u, f, h * .16, t, 0, ST, { m: .9, r: .3 }); bar(a + u, b, d + u, f, h * .03, t * .74, h * .09, col, { m: 0, r: .4, e }); } u += adv(c); } void c0; void s0; return w * s;
}

export class Tower {
  constructor(scene, col) {
    const { x, y, z } = TOWER, P = (cx, y0, cz, sx, sy, sz) => col.add(x + cx, y + y0, z + cz, sx, sy, sz, 'building'), g = this.g = new THREE.Group(); g.position.set(x, y, z); scene.add(g);
    const glass = glassMat(), mat = kitMaterial(), put = (geo, m) => { const q = new THREE.Mesh(geo, m); q.castShadow = q.receiveShadow = true; g.add(q); return q; }; put(shell(13, 462, 6), glass);
    for (let h = 0; h < 462; h += 14) { const [, cz, a, b] = towerAt(Math.max(14, h + 7)); if (h >= 14) P(0, h, cz, a * 1.93, 14.1, b * 1.93); }
    const k = new Kit(), m9 = { m: .85, r: .32 };
    // podium and entrance
    k.box(98, 14, 90, [0, 7, -1], [.26, .27, .29], { c: 1.2, m: .3, r: .5 }); P(0, 0, -1, 98, 14, 90); k.box(96, 1.2, 88, [0, 14.4, -1], DK, { c: .4 }); k.box(98.6, .35, 90.6, [0, 12.6, -1], CY, { e: 2.6, c: 0 });
    for (let i = -5; i <= 5; i++) if (Math.abs(i) > 1) k.box(5.4, 8.6, .5, [i * 8.4, 5, 44.2], [.10, .15, .20], { m: .8, r: .08, c: .1 }); k.box(24, 10.5, 1, [0, 5.2, 44.3], [.9, .78, .55], { e: .3, c: .1, m: .1, r: .3 }); k.box(30, .8, 9, [0, 11.2, 47], ST, m9); for (const s of [-1, 1]) k.box(1.1, 11, 1.1, [s * 14, 5.5, 50.6], ST, m9);
    sign(k, 'STARK INDUSTRIES', 0, 15.6, 43.2, 6.4); sign(k, 'STARK INDUSTRIES', 0, 15.6, -45.2, 6.4, Math.PI);
    // blades that frame the tower and carry its light lines
    for (const s of [-1, 1]) { const N = 26, top = 432; for (let i = 0; i < N; i++) { const y0 = lerp(14, top, i / N), y1 = lerp(14, top, (i + 1) / N), ym = (y0 + y1) / 2, [, cz, a, b] = towerAt(ym), [, za, aa] = towerAt(y0), [, zb, ab] = towerAt(y1), H = y1 - y0 + .5, rot = [Math.atan2(zb - za, H), 0, -Math.atan2(s * (ab - aa), H)], d = b * 1.05; k.box(2.2, H, d, [s * (a + .5), ym, cz + b * .30], ST, { ...m9, rot, c: .3 }); k.box(.5, H, .5, [s * (a + 1.4), ym, cz + b * .30 + d / 2 + .1], CY, { e: 4.6, rot, c: 0 }); k.box(1.2, H, d * .6, [s * (a + .2), ym, cz - b * .72], DK, { ...m9, rot, c: .2 }); } }
    for (const h of [58, 108, 158, 208, 258]) { const [, cz, a, b] = towerAt(h); k.box(a * 1.96, 1.6, 1.2, [0, h, cz + b + .15], ST, m9); k.box(a * 1.9, .35, .5, [0, h - 1, cz + b + .7], CY, { e: 2.4, c: 0 }); }
    // landing deck: a cantilevered disc facing the bay, reached through a glazed hall
    const D = TOWER.deck, pz = 33; k.cyl(20, 15, 4.5, [0, D - 2.6, pz], ST, { seg: 64, ...m9 }); k.cyl(19.6, 19.6, .5, [0, D - .25, pz], DK, { seg: 64, m: .5, r: .35 }); k.cyl(14, 5, 9, [0, D - 9, pz - 4], DK, { seg: 40, ...m9 }); k.box(26, 4.6, 32, [0, D - 2.6, 13], ST, { ...m9, c: .8 }); k.box(25, .5, 32, [0, D - .25, 13], DK, { m: .5, r: .35, c: 0 });
    k.add(new THREE.TorusGeometry(19.4, .22, 8, 90), [0, D + .02, pz], CY, { rot: [Math.PI / 2, 0, 0], e: 6 }); k.add(new THREE.TorusGeometry(8.6, .10, 6, 80), [0, D + .02, pz], [1, 1, 1], { rot: [Math.PI / 2, 0, 0], e: 2.6 }); k.add(new THREE.RingGeometry(9.4, 9.9, 60), [0, D + .03, pz], CY, { rot: [-Math.PI / 2, 0, 0], e: 1.4 });
    for (let i = 0; i < 24; i++) { const a = i / 24 * TAU; if (Math.sin(a) < -.75) continue; k.box(.5, .25, .25, [Math.cos(a) * 17.6, D + .1, pz + Math.sin(a) * 17.6], GO, { e: 5, c: 0 }); }
    for (const s of [-1, 1]) for (let i = 0; i < 5; i++) k.box(.25, .08, 1.8, [s * 6.4, D + .04, 4 + i * 4], CY, { e: 3, c: 0 });
    col.add(x, y + D - 5, z + pz, 28, 5, 39, 'building'); col.add(x, y + D - 5, z + pz, 39, 5, 22, 'building'); col.add(x, y + D - 5, z + pz, 34, 5, 33, 'building'); col.add(x, y + D - 5, z + 13, 26, 5, 32, 'building');
    const [, hz, ha, hb] = towerAt(D + 8), fz = hz + hb; k.box(34, 12, 1.2, [0, D + 6, fz + .7], [.10, .16, .21], { m: .8, r: .06, c: .1 }); k.box(35, .8, 6, [0, D + 12.4, fz + 3], ST, m9); k.box(34, .25, .4, [0, D + 11.8, fz + 5.8], CY, { e: 5, c: 0 }); for (const s of [-1, 0, 1]) k.box(.5, 12, 1.6, [s * 11.3, D + 6, fz + 1], ST, m9); for (const s of [-1, 1]) k.box(8, 9, .3, [s * 5.6, D + 4.5, fz + 1.5], [1, .85, .6], { e: .22, c: 0 }); void ha;
    // the name, twelve metres tall, standing clear of the glass above the deck
    { const [, cz, , b] = towerAt(348), zf = cz + b + 4.6; sign(k, 'STARK', 0, D + 31.5, zf, 11.5); sign(k, 'INDUSTRIES', 0, D + 22, zf, 5.6); for (const s of [-1, 1]) { k.box(.8, 26, .8, [s * 19, D + 33, zf - 2.4], DK, m9); k.box(.7, .7, 7, [s * 19, D + 43, zf - 5], DK, m9); k.box(.7, .7, 5, [s * 19, D + 22, zf - 4], DK, m9); } k.box(39, .5, .6, [0, D + 29.6, zf - 1.2], DK, m9); k.box(39, .5, .6, [0, D + 44.6, zf - 1.2], DK, m9); k.box(39, .5, .6, [0, D + 21, zf - 1.2], DK, m9);
      const [, c2, , b2] = towerAt(330); sign(k, 'STARK', 0, 334.5, c2 - b2 - 3, 11.5, Math.PI); sign(k, 'INDUSTRIES', 0, 325, c2 - b2 - 3, 5.6, Math.PI); k.box(39, .5, 3, [0, 332.6, c2 - b2 - 1.5], DK, m9); }
    for (const s of [-1, 1]) { const [, cz, a] = towerAt(236); sign(k, 'STARK', s * (a + 4.2), 232, cz + 4, 8, s * Math.PI / 2); k.box(3.4, .5, 32, [s * (a + 2.2), 231, cz + 4], DK, m9); }
    // crest: an arc reactor set into the crown, and the mast
    { const [, cz, , b] = towerAt(405), Z = cz + b; k.add(lathe([[8.6, 0], [9.4, .4], [9.4, 1.9], [8.4, 2.4], [7.2, 2.0], [7.2, 0]], 48), [0, 402, Z - .6], ST, { rot: [Math.PI / 2, 0, 0], ...m9 }); k.add(new THREE.TorusGeometry(5.6, .75, 12, 60), [0, 402, Z + 1.4], [.62, .88, 1], { e: 7 }); k.cyl(2.5, 2.5, .8, [0, 402, Z + 1.5], [.8, .95, 1], { rot: [Math.PI / 2, 0, 0], e: 9, seg: 30 }); for (let i = 0; i < 10; i++) { const a = i / 10 * TAU; k.box(1.7, .8, 1.2, [Math.cos(a) * 5.6, 402 + Math.sin(a) * 5.6, Z + 1.6], [.55, .40, .22], { rot: [0, 0, a], ...m9 }); } k.cyl(7.2, 7.2, .5, [0, 402, Z + .6], DK, { rot: [Math.PI / 2, 0, 0], seg: 40 }); }
    k.cyl(.9, 2.4, 60, [0, 490, -16.5], ST, { seg: 20, ...m9 }); k.cyl(.25, .8, 44, [0, 540, -16.5], ST, { seg: 14, ...m9 }); k.sph(.9, [0, 562, -16.5], [1, .1, .05], { e: 12 }); for (const h of [478, 498, 518]) k.add(new THREE.TorusGeometry(2.6, .16, 8, 40), [0, h, -16.5], CY, { rot: [Math.PI / 2, 0, 0], e: 5 }); P(0, 462, -16.5, 4, 55, 4);
    put(k.geo(), mat); this.pad = TOWER.pad; void smooth;
  }
}
