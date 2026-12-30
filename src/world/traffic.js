// Instanced traffic with car-following and signalised junctions, plus strolling pedestrians.
import * as THREE from 'three';
import { V, rng, mergeGeos, rand } from '../util.js';
import { patch } from '../glsl.js';
import { CITY, SOUTH, DISTRICTS, PITCH, BRIDGE, height, inCity } from './terrain.js';

const tag = (g, id) => { g = g.index ? g.toNonIndexed() : g; const n = g.attributes.position.count, a = new Float32Array(n).fill(id); g.deleteAttribute('uv'); g.setAttribute('aI', new THREE.BufferAttribute(a, 1)); return g; };
function carGeo(kind) { // length along +Z
  const L = kind === 2 ? 9.4 : kind === 1 ? 5.1 : 4.5, W = kind === 2 ? 2.5 : 1.9, out = [];
  const prof = kind === 0 ? [[-2.2, .35], [-2.25, .8], [-1.9, .95], [-1.2, 1.0], [1, .92], [2.05, .72], [2.25, .5], [2.2, .3]] : kind === 1 ? [[-2.5, .4], [-2.55, 1], [-2.3, 1.12], [1.3, 1.1], [2.35, .95], [2.55, .6], [2.5, .4]] : [[-4.7, .4], [-4.7, 3], [4.2, 3], [4.65, 2.4], [4.7, .4]];
  const cab = kind === 0 ? [[-1.75, .92], [-.95, 1.42], [.25, 1.42], [1.15, .9]] : kind === 1 ? [[-2.35, 1.05], [-2.15, 1.75], [.5, 1.75], [1.4, 1.05]] : [[-4.3, 1.5], [-4.3, 2.5], [4.4, 2.5], [4.66, 1.5]];
  const ex = (pts, w, b) => { const s = new THREE.Shape(pts.map(p => new THREE.Vector2(p[0], p[1]))); const g = new THREE.ExtrudeGeometry(s, { depth: w - 2 * b, bevelEnabled: true, bevelSize: b, bevelThickness: b, bevelSegments: 1 }); g.translate(0, 0, -(w - 2 * b) / 2); g.rotateY(-Math.PI / 2); return g; };
  out.push(tag(ex(prof, W, .09), 0), tag(ex(cab, kind === 2 ? W + .04 : W * .84, .08), 1));
  if (kind === 0) out.push(tag(new THREE.BoxGeometry(W * .76, .05, 1.1).translate(0, 1.49, -.35), 0));
  for (const x of [-1, 1]) for (const z of [-L * .31, L * .31]) out.push(tag(new THREE.CylinderGeometry(.36, .36, .26, 10).rotateZ(Math.PI / 2).translate(x * (W / 2 - .1), .36, z), 2));
  for (const x of [-1, 1]) { out.push(tag(new THREE.BoxGeometry(.42, .16, .1).translate(x * W * .33, kind === 2 ? .9 : .68, L / 2 + .02), 3)); out.push(tag(new THREE.BoxGeometry(.42, .14, .1).translate(x * W * .33, kind === 2 ? 1 : .84, -L / 2 - .02), 4)); }
  return mergeGeos(out);
}
const COLS = [[.55, .56, .58], [.04, .045, .05], [.60, .62, .64], [.12, .13, .15], [.32, .03, .03], [.03, .08, .22], [.62, .40, .05], [.10, .16, .12]];

export class Traffic {
  constructor(scene, n = 760) {
    this.scene = scene; const r = rng(3); this.lanes = []; this.cars = [];
    for (const D of DISTRICTS) { const X0 = D.x0 * PITCH, X1 = D.x1 * PITCH, Z0 = D.z0 * PITCH, Z1 = D.z1 * PITCH, br = i => i * PITCH === BRIDGE.x;
      for (let i = D.x0; i <= D.x1; i++) { if (D === SOUTH && br(i)) continue; for (const [o, d] of [[2.6, -1], [6.6, -1], [-2.6, 1], [-6.6, 1]]) this.lanes.push({ ax: 'z', c: i * PITCH - o, d, a: Z0, b: br(i) ? SOUTH.z1 * PITCH : Z1, cars: [], br: br(i) }); }
      for (let j = D.z0; j <= D.z1; j++) for (const [o, d] of [[2.6, 1], [6.6, 1], [-2.6, -1], [-6.6, -1]]) this.lanes.push({ ax: 'x', c: j * PITCH - o, d, a: X0, b: X1, cars: [] }); }
    this.meshes = [0, 1, 2].map(k => {
      const m = new THREE.InstancedMesh(carGeo(k), this._mat(), k === 0 ? n : k === 1 ? (n * .5) | 0 : (n * .14) | 0);
      m.frustumCulled = false; m.castShadow = true; m.receiveShadow = true; m.count = 0; m.setColorAt(0, new THREE.Color()); scene.add(m); return m;
    });
    for (let i = 0; i < n; i++) {
      const L = this.lanes[(Math.pow(r(), 1.0) * this.lanes.length) | 0], q = r(), k = q < .68 ? 0 : q < .93 ? 1 : 2, m = this.meshes[k]; if (m.count >= m.instanceMatrix.count) continue;
      const c = { L, s: r() * (L.b - L.a), v: 10, k, i: m.count++, len: k === 2 ? 9.4 : 5, vmax: 12 + r() * 6, dead: 0, pos: V(), r: 2.6, col: COLS[(r() * COLS.length) | 0] };
      m.setColorAt(c.i, new THREE.Color(...(k === 2 ? [.55, .30, .05] : c.col))); L.cars.push(c); this.cars.push(c);
    }
    for (const L of this.lanes) L.cars.sort((a, b) => b.s - a.s);
    this.t = 0; this._peds(r);
  }
  _mat() {
    return patch(new THREE.MeshStandardMaterial({ roughness: .3, metalness: .5 }), sh => {
      sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nattribute float aI;varying float vI;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvI=aI;');
      sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying float vI;')
        .replace('#include <color_fragment>', '#include <color_fragment>\nif(vI>.5&&vI<1.5)diffuseColor.rgb=vec3(.02,.025,.03);else if(vI>1.5)diffuseColor.rgb=vec3(.03);')
        .replace('#include <roughnessmap_fragment>', 'float roughnessFactor=vI<.5?.28:vI<1.5?.06:.8;')
        .replace('#include <emissivemap_fragment>', 'if(vI>3.5)totalEmissiveRadiance+=vec3(1.,.03,.01)*(.4+3.2*uNight);else if(vI>2.5)totalEmissiveRadiance+=vec3(1.,.9,.72)*(.6+9.*uNight);');
    }, 'car');
  }
  _peds(r) {
    // low-poly walkers; the stride is animated in the vertex shader (aI: 0 body, 1/2 legs, 3/4 arms)
    const cap = (a, h, x, y, z) => new THREE.CapsuleGeometry(a, h, 2, 6).translate(x, y, z);
    const g = mergeGeos([tag(cap(.17, .42, 0, 1.15, 0), 0), tag(new THREE.SphereGeometry(.12, 8, 6).translate(0, 1.66, 0), 5), tag(cap(.075, .62, .09, .42, 0), 1), tag(cap(.075, .62, -.09, .42, 0), 2), tag(cap(.055, .5, .24, 1.12, 0), 3), tag(cap(.055, .5, -.24, 1.12, 0), 4)]);
    const mat = patch(new THREE.MeshStandardMaterial({ roughness: .9 }), sh => {
      sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nattribute float aI;uniform float uTime;varying float vI;')
        .replace('#include <begin_vertex>', `#include <begin_vertex>\nvI=aI;{float ph=uTime*6.5+instanceMatrix[3].x*.7+float(gl_InstanceID);float s=(aI==1.||aI==4.)?1.:-1.;if(aI>.5&&aI<4.5){float py=aI<2.5?.85:1.4;float a=sin(ph)*s*(aI<2.5?.55:.45);vec3 q=transformed;q.y-=py;transformed.y=py+q.y*cos(a);transformed.z=q.y*sin(a)+q.z;}transformed.y+=abs(sin(ph))*.03;}`);
      sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying float vI;').replace('#include <color_fragment>', '#include <color_fragment>\nif(vI>4.5)diffuseColor.rgb=vec3(.42,.27,.19);else if(vI>.5&&vI<2.5)diffuseColor.rgb=diffuseColor.rgb*.35+.02;');
    }, 'ped');
    const n = 160, m = this.ped = new THREE.InstancedMesh(g, mat, n); m.frustumCulled = false; m.castShadow = true; this.scene.add(m);
    this.peds = Array.from({ length: n }, (_, i) => { m.setColorAt(i, new THREE.Color(...[[.4, .1, .08], [.1, .2, .4], [.5, .5, .48], [.08, .08, .1], [.42, .34, .12], [.1, .3, .22]][(r() * 6) | 0])); return { x: 0, z: 0, d: 0, v: 1, on: false, flee: 0 }; });
  }
  destroy(c) { c.dead = 14; c.v = 0; }
  /** cars near a point, for blasts and collisions */
  near(p, r) { const o = []; for (const c of this.cars) if (!c.dead && Math.abs(c.pos.x - p.x) < r && Math.abs(c.pos.z - p.z) < r && Math.abs(c.pos.y - p.y) < r) o.push(c); return o; }
  update(dt, time, p, detail, deckAt) {
    const ph = (time / 24) % 1, goZ = ph < .46, goX = ph > .5 && ph < .96;
    const far = Math.hypot(p.x - 300, p.z - 700) > 6400; for (const m of this.meshes) m.visible = !far; this.ped.visible = p.y < 260 && !far; if (far) return;
    const m4 = this._m || (this._m = new THREE.Matrix4()), q = this._q || (this._q = new THREE.Quaternion()), e = this._e || (this._e = new THREE.Euler()), S = V(1, 1, 1), O = V(1e-4, 1e-4, 1e-4);
    for (const L of this.lanes) {
      const go = L.ax === 'z' ? goZ : goX, len = L.b - L.a; let ahead = null; const cs = L.cars;
      for (let i = 1; i < cs.length; i++) for (let j = i; j > 0 && cs[j].s > cs[j - 1].s; j--) { const t = cs[j]; cs[j] = cs[j - 1]; cs[j - 1] = t; }
      for (let i = 0; i < cs.length; i++) {
        const c = cs[i]; if (c.dead > 0) { if ((c.dead -= dt) <= 0) { c.dead = 0; c.s = 0; } this.meshes[c.k].setMatrixAt(c.i, m4.compose(c.pos, q.identity(), O)); continue; }
        let lim = c.vmax; if (ahead) lim = Math.min(lim, Math.max(0, (ahead.s - c.s - ahead.len / 2 - c.len / 2 - 2.5) * .9));
        // distance to the next stop line
        const w = L.d > 0 ? L.a + c.s : L.b - c.s, inG = !L.br || w < BRIDGE.z0 || w > BRIDGE.z1 + 24;
        if (!go && inG) { const u = L.d > 0 ? Math.ceil((w + 18) / PITCH - 1e-6) * PITCH - 18 - w : w - (Math.floor((w - 18) / PITCH + 1e-6) * PITCH + 18); const g = u - c.len / 2; if (g > -1 && g < 60) lim = Math.min(lim, Math.max(0, g * .8)); }
        c.v += Math.max(-9 * dt, Math.min(3.2 * dt, lim - c.v)); c.s += c.v * dt; if (c.s > len) c.s -= len;
        ahead = c;
        const ww = L.d > 0 ? L.a + c.s : L.b - c.s; let y = CITY.y, pit = 0; if (L.br && ww > BRIDGE.z0 && ww < BRIDGE.z1) { y = deckAt(ww); pit = -Math.atan((deckAt(ww + 2) - deckAt(ww - 2)) / 4) * L.d; }
        L.ax === 'z' ? c.pos.set(L.c, y, ww) : c.pos.set(ww, y, L.c); e.set(pit, L.ax === 'z' ? (L.d > 0 ? 0 : Math.PI) : (L.d > 0 ? Math.PI / 2 : -Math.PI / 2), 0, 'YXZ');
        c.yaw = e.y; this.meshes[c.k].setMatrixAt(c.i, m4.compose(c.pos, q.setFromEuler(e), S));
      }
    }
    for (const m of this.meshes) m.instanceMatrix.needsUpdate = true;
    // pedestrians recycle around the player along the pavements
    if (this.ped.visible) { this.peds.forEach((c, i) => {
      const R = 150; if (!c.on || Math.abs(c.x - p.x) > R * 1.2 || Math.abs(c.z - p.z) > R * 1.2) {
        const alongX = Math.random() < .5, side = Math.random() < .5 ? -1 : 1, off = side * rand(14.2, 16.4), x = p.x + rand(-R, R), z = p.z + rand(-R, R);
        if (alongX) { c.z = Math.round(z / PITCH) * PITCH + off; c.x = x; c.d = Math.random() < .5 ? Math.PI / 2 : -Math.PI / 2; } else { c.x = Math.round(x / PITCH) * PITCH + off; c.z = z; c.d = Math.random() < .5 ? 0 : Math.PI; }
        c.v = rand(1.1, 1.7); c.on = inCity(c.x, c.z);
      }
      c.x += Math.sin(c.d) * c.v * dt; c.z += Math.cos(c.d) * c.v * dt; e.set(0, c.d, 0); this.ped.setMatrixAt(i, m4.compose(V(c.x, CITY.y, c.z), q.setFromEuler(e), c.on ? S : O));
    }); this.ped.instanceMatrix.needsUpdate = true; }
    void detail; void height;
  }
}
