// The personal hangar, military island and enemy outposts.
import * as THREE from 'three';
import { Kit, kitMaterial, chamfer, lathe, loftZ, wing } from '../kit.js';
import { HANGAR, PADS, height, BRIDGE } from './terrain.js';
import { V, rng, TAU } from '../util.js';
import { LAYER, fxMat } from '../glsl.js';

const W = [.62, .65, .68], D = [.055, .062, .072], MD = [.20, .22, .25], BL = [.18, .55, 1], OR = [.95, .42, .08], CON = [.34, .33, .31], OL = [.16, .19, .13], RD = [1, .08, .04];

export class Structures {
  constructor(scene, col, env) {
    this.scene = scene; this.col = col; this.mat = kitMaterial(); this.inMat = kitMaterial({ env: env.studioEnv(), key: 'in', wear: .35 });
    this.destructibles = []; this.spawns = {};
    this._hangar(); this._canyon(); this._peak(); this._island(); this._forest(); this._isle();
  }
  solid(k, w, h, d, p, col, o = {}) { k.box(w, h, d, [p[0], p[1] + h / 2, p[2]], col, o); this.col.add(k.ox + p[0], k.oy + p[1], k.oz + p[2], w, h, d, o.tag || 'base'); }
  kit(x, y, z) { const k = new Kit(); k.ox = x; k.oy = y; k.oz = z; return k; }
  put(k, mat = this.mat) { const m = k.mesh(mat); m.position.set(k.ox, k.oy, k.oz); this.scene.add(m); return m; }

  /** Breakable prop: registered with combat through this.destructibles. */
  breakable(k, x, y, z, w, h, d, hp, name, boom = 1) {
    const m = this.put(k); m.position.set(x, y, z);
    const c = this.col.add(x, y, z, w, h, d, 'base');
    const o = { mesh: m, col: c, pos: V(x, y + h * .5, z), r: Math.max(w, d) * .55, hp, max: hp, name, boom, dead: false, y0: y };
    this.destructibles.push(o); return o;
  }

  _hangar() {
    const { x, y, z } = HANGAR, k = this.kit(x, y, z), kin = this.kit(x, y, z);
    // shell: x -30..20, z -17..17, opening faces +X towards the city
    const S = (w, h, d, p, c, o) => this.solid(k, w, h, d, p, c, { tag: 'hangar', ...o });
    S(54, .4, 38, [-4, -.3, 0], MD, { r: .3, m: .5, c: .05 });
    S(2, 14, 38, [-31, 0, 0], W, { c: .3 }); S(54, 14, 2, [-4, 0, -19], W, { c: .3 }); S(54, 14, 2, [-4, 0, 19], W, { c: .3 });
    S(58, 1.6, 42, [-3, 13.4, 0], W, { c: .5 }); S(8, 1, 30, [30, 13.8, 0], MD, { c: .2 });
    k.box(60, .5, 1.2, [-3, 15.2, 20.6], BL, { e: 2.5 }); k.box(60, .5, 1.2, [-3, 15.2, -20.6], BL, { e: 2.5 });
    for (const s of [-1, 1]) { S(5, 13.4, 2.4, [21, 0, s * 17], MD, { c: .4 }); k.box(.3, 11, .5, [23.6, 6.5, s * 16.6], BL, { e: 5 }); }
    for (let i = 0; i < 6; i++) k.box(2.4, 15.5, .6, [-26 + i * 9, 7, 20.4], MD, { c: .15 }), k.box(2.4, 15.5, .6, [-26 + i * 9, 7, -20.4], MD, { c: .15 });
    // office block + antenna on the roof
    S(16, 6, 20, [-20, 15, 0], W, { c: .5 }); k.box(.2, 3, 17, [-11.9, 18.4, 0], [.1, .3, .5], { e: 1.2, r: .1, m: .7 }); k.cyl(.2, .4, 16, [-22, 28, 6], MD); k.sph(.5, [-22, 36.3, 6], RD, { e: 9 });
    k.add(lathe([[0, 0], [3.4, 1.2], [3.6, 1.6], [0, .5]], 24), [-24, 22, -6], W, { rot: [.7, .5, 0] });
    // launch apron with chevrons and edge lights
    S(62, .4, 26, [53, -.35, 0], MD, { r: .6, m: .3, c: .05 });
    for (let i = 0; i < 7; i++) for (const s of [-1, 1]) k.box(4.6, .06, .5, [28 + i * 8, .06, s * 1.5], BL, { e: 1.8, rot: [0, s * .72, 0], c: .01 });
    for (let i = 0; i < 12; i++) for (const s of [-1, 1]) k.box(.5, .25, .5, [25 + i * 5.2, .15, s * 12.4], BL, { e: 6, c: .05 });
    k.cyl(9.6, 9.6, .12, [74, .02, 0], D, { seg: 40 }); k.add(new THREE.TorusGeometry(8.4, .16, 6, 60), [74, .1, 0], W, { rot: [Math.PI / 2, 0, 0], e: 1.6 });
    this.put(k);

    // --- interior ---
    const I = kin, b = (w, h, d, p, c, o) => I.box(w, h, d, p, c, o);
    b(50, .1, 34, [-5, .1, 0], [.05, .055, .06], { r: .22, m: .55, c: .02 });
    for (let i = -4; i <= 4; i++) b(.06, .03, 34, [-5 + i * 5.5, .165, 0], BL, { e: .4, c: 0 });
    for (const s of [-1, 1]) b(50, .04, .18, [-5, .165, s * 9.5], BL, { e: 1.7, c: 0 });
    for (let i = 0; i < 6; i++) { b(1.1, .22, 25, [-26 + i * 8.6, 13.1, 0], [1, 1, 1], { e: 1.5, c: 0 }); b(1.6, .5, 34, [-22 + i * 8.6, 12.9, 0], D, { c: .1 }); }
    for (const s of [-1, 1]) { for (let i = 0; i < 8; i++) { b(5.2, 9.4, .35, [-25 + i * 5.9, 5.6, s * 17.7], MD, { c: .12, r: .45, m: .5 }); b(4.4, .12, .2, [-25 + i * 5.9, 9, s * 17.45], W, { e: 1.4, c: 0 }); } b(48, .8, .7, [-6, .6, s * 17.5], D, { c: .1 }); }
    // suit gantry
    const g = this.gantry = V(x - 8, y + .55, z); for (const [a, c] of [[7.4, 3], [3, 7.4], [5.4, 5.4]]) this.col.add(g.x, y, g.z, a, .5, c, 'hangar'); this.col.add(g.x, y, g.z, 2.5, .55, 2.5, 'hangar');
    I.cyl(3.6, 4, .4, [-8, .3, 0], MD, { seg: 48, m: .7, r: .3 }); I.add(new THREE.TorusGeometry(3.3, .06, 8, 80), [-8, .52, 0], BL, { rot: [Math.PI / 2, 0, 0], e: 3.2 }); I.cyl(1.4, 1.4, .06, [-8, .52, 0], D, { seg: 40, r: .2 });
    I.add(new THREE.TorusGeometry(1.45, .03, 8, 60), [-8, .55, 0], W, { rot: [Math.PI / 2, 0, 0], e: 1.8 });
    I.add(new THREE.TorusGeometry(4.4, .28, 10, 64), [-8, 10.6, 0], MD, { rot: [Math.PI / 2, 0, 0], m: .8, r: .3 }); I.add(new THREE.TorusGeometry(3.8, .08, 8, 64), [-8, 10.45, 0], [1, 1, 1], { rot: [Math.PI / 2, 0, 0], e: 8 }); I.cyl(.7, .9, 2.4, [-8, 11.9, 0], MD);
    // armour bays on the back wall
    this.bays = [];
    for (let i = 0; i < 11; i++) { const zz = -15.6 + i * 3.12; b(1.6, .3, 2.7, [-28.6, .25, zz], MD); b(.3, 5.6, .5, [-28.8, 3, zz - 1.4], W, { c: .08 }); b(.3, 5.6, .5, [-28.8, 3, zz + 1.4], W, { c: .08 }); b(1.8, .35, 3.05, [-28.7, 5.9, zz], W, { c: .1 }); b(.1, .1, 2.3, [-27.9, 5.7, zz], [1, 1, 1], { e: 9, c: 0 }); b(.1, 4.8, 2.3, [-29.6, 3.1, zz], [.03, .06, .1], { e: .5, r: .2, c: 0 }); b(.06, .06, 2.3, [-27.75, .42, zz], BL, { e: 7, c: 0 }); this.bays.push(V(x - 28.6, y + .4, z + zz)); }
    // workbenches, tool chests, racks, crates, a parked hover-bike
    for (const [bx, bz, r] of [[-20, 14.6, 0], [-10, 14.6, 0], [2, 14.6, 0], [-20, -14.6, 0], [4, -14.6, 0]]) { b(6.5, .16, 1.9, [bx, 1.05, bz], W, { r: .3, m: .6 }); for (const s of [-1, 1]) b(.9, .9, 1.7, [bx + s * 2.6, .55, bz], D, { c: .06 }); b(1.2, .5, .5, [bx - 1.3, 1.4, bz], MD); I.cyl(.14, .2, .5, [bx + .6, 1.36, bz + .1], OR, { m: .6 }); b(.8, .22, .5, [bx + 1.6, 1.25, bz], MD); b(.3, .1, .3, [bx + .1, 1.18, bz - .4], BL, { e: 3 }); this.col.add(x + bx, y, z + bz, 6.5, 1.2, 1.9, 'hangar'); }
    for (let i = 0; i < 4; i++) { const px = 12 + (i % 2) * 2.6, pz = 13 + (i >> 1) * 2.4; b(2.1, 1.7, 2.1, [px, 1, pz], i % 3 ? OL : MD, { c: .1 }); b(2.15, .1, .5, [px, 1.3, pz], OR, { c: .02 }); this.col.add(x + px, y, z + pz, 2.1, 1.85, 2.1, 'hangar'); }
    for (let i = 0; i < 5; i++) { b(1.3, 4.4, 1.3, [-3 + i * 1.5, 2.3, -16.4], D, { c: .08 }); for (let j = 0; j < 8; j++) b(1.0, .04, .02, [-3 + i * 1.5, .8 + j * .48, -15.73], j % 3 ? BL : [.2, 1, .5], { e: 2.5 + (i * j % 3), c: 0 }); }
    { const h = [13, 1.3, -11]; I.add(loftZ([[-2.6, .05, .1], [-2.2, .45, .35], [-.8, .8, .5], [.6, .7, .55, .1], [2, .4, .3], [2.7, .08, .08]], 18), h, W, { m: .7, r: .25, rot: [0, .5, 0] }); b(3.4, .1, 1.2, [13, 1.2, -11], MD, { rot: [0, .5, .02] }); for (const s of [-1, 1]) I.cyl(.32, .42, 1.6, [13 + s * 1.3, 1.05, -11 - s * .7], D, { rot: [Math.PI / 2, 0, .5] }); I.cyl(1.9, 2.2, .3, [13, .3, -11], MD, { seg: 30 }); this.col.add(x + 13, y, z - 11, 3.5, 1.9, 4, 'hangar'); }
    this.interior = this.put(kin, this.inMat); this.interior.castShadow = false;
    // robotic arms, animated in the suit-up sequence
    this.arms = [];
    for (let i = 0; i < 4; i++) {
      const a = Math.PI / 4 + i * Math.PI / 2, root = new THREE.Group(); root.position.set(g.x + Math.cos(a) * 2.72, y + .45, g.z + Math.sin(a) * 2.72); root.rotation.y = -a + Math.PI; root.scale.setScalar(.80);     // +X towards the platform
      const seg = f => { const kk = new Kit(); f(kk); return kk.mesh(this.inMat); };
const Z = [Math.PI / 2, 0, 0], AR = [.52, .045, .035], TI = [.62, .64, .67], tor = (r, t) => new THREE.TorusGeometry(r, t, 8, 36);
      const base = seg(q => { q.cyl(.40, .52, .16, [0, .08, 0], D, { seg: 32, m: .8 }).cyl(.36, .40, .36, [0, .32, 0], TI, { seg: 32, m: .85, r: .32 }).add(tor(.385, .022), [0, .20, 0], BL, { rot: Z, e: 5 }).cyl(.34, .36, .14, [0, .56, 0], AR, { seg: 32, m: .6, r: .35 }).cyl(.27, .32, .16, [0, .70, 0], D, { seg: 28, m: .8 }); for (const s of [-1, 1]) q.box(.44, .56, .10, [0, .98, s * .25], TI, { c: .07, m: .85, r: .3 }).cyl(.17, .17, .05, [0, 1.1, s * .32], AR, { rot: Z, seg: 24 }).cyl(.06, .06, .08, [0, 1.1, s * .33], D, { rot: Z }); for (let i = 0; i < 8; i++) q.cyl(.022, .022, .05, [Math.cos(i * .785) * .45, .18, Math.sin(i * .785) * .45], TI, { seg: 6 }); }); const j1 = new THREE.Group(); j1.position.y = 1.1; base.add(j1);
      j1.add(seg(q => { q.cyl(.20, .20, .36, [0, 0, 0], D, { rot: Z, seg: 26, m: .8 }).cyl(.17, .17, .52, [0, 2.05, 0], D, { rot: Z, seg: 26, m: .8 }); for (const s of [-1, 1]) q.box(.26, 1.95, .06, [0, 1.02, s * .13], TI, { c: .05, m: .85, r: .32 }).box(.12, 1.25, .02, [.0, 1.0, s * .17], AR, { c: .008, m: .5, r: .4 }).cyl(.15, .15, .035, [0, 2.05, s * .27], AR, { rot: Z, seg: 24 }).add(tor(.115, .012), [0, 2.05, s * .29], BL, { e: 4 }); for (const y of [.42, .95, 1.5]) q.box(.16, .10, .24, [0, y, 0], D, { c: .02 }); q.cyl(.055, .055, .95, [-.21, .62, 0], D, { m: .8 }).cyl(.030, .030, .85, [-.19, 1.42, 0], [.8, .82, .85], { m: 1, r: .12 }); for (const z of [-.05, 0, .05]) q.cyl(.014, .014, 1.7, [.16, 1.0, z], z ? D : AR, { seg: 8, m: .1, r: .7 }); })); const j2 = new THREE.Group(); j2.position.y = 2.05; j1.add(j2);
      j2.add(seg(q => { q.cyl(.15, .15, .22, [0, 0, 0], TI, { rot: Z, seg: 26, m: .85, r: .3 }).cyl(.115, .15, .34, [0, .26, 0], TI, { m: .85, r: .3, seg: 24 }).cyl(.075, .105, 1.12, [0, .96, 0], TI, { m: .85, r: .3, seg: 24 }).cyl(.122, .122, .10, [0, .46, 0], AR, { seg: 24 }).cyl(.098, .098, .16, [0, 1.40, 0], D, { seg: 24, m: .8 }).add(tor(.10, .011), [0, 1.50, 0], BL, { rot: Z, e: 5 }).cyl(.02, .02, 1.2, [-.12, .86, 0], D, { seg: 8, m: .1, rot: [0, 0, -.03] }).cyl(.016, .016, 1.1, [-.10, .86, .06], AR, { seg: 8, m: .1, rot: [0, 0, -.03] }); for (const s of [-1, 1]) q.box(.13, .26, .035, [0, 1.70, s * .075], TI, { c: .015, m: .85 }); })); const j3 = new THREE.Group(); j3.position.y = 1.75; j2.add(j3);
      j3.add(seg(q => { q.cyl(.062, .062, .13, [0, 0, 0], D, { rot: Z, m: .8 }).cyl(.052, .06, .22, [0, .13, 0], TI, { m: .85, r: .3 }).cyl(.085, .07, .08, [0, .28, 0], AR, { seg: 24 }).add(tor(.082, .010), [0, .325, 0], BL, { rot: Z, e: 7 }); for (let i = 0; i < 3; i++) { const t = i * TAU / 3, c = Math.cos(t), z = Math.sin(t); q.box(.034, .19, .05, [c * .095, .41, z * .095], TI, { rot: [z * .42, -t, -c * .42], c: .01, m: .9, r: .25 }).box(.030, .17, .042, [c * .115, .56, z * .115], D, { rot: [-z * .30, -t, c * .30], c: .01, m: .8 }).sph(.02, [c * .128, .49, z * .128], AR, { seg: 10 }); } q.cyl(.03, .045, .09, [0, .36, 0], BL, { e: 6 }); }));
      root.add(base); this.scene.add(root); this.arms.push({ root, j1, j2, j3 }); this.col.add(root.position.x, y, root.position.z, 1, 2, 1, 'hangar');
    }
    this.armPose(0);
    // holographic wall screens
    const cv = document.createElement('canvas'); cv.width = 1024; cv.height = 512; this.scr = cv.getContext('2d'); this.scrT = new THREE.CanvasTexture(cv);
    const hm = fxMat({ uniforms: { t: { value: this.scrT } }, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, vertexShader: 'varying vec2 vUv;void main(){vUv=uv;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}', fragmentShader: 'uniform sampler2D t;uniform float uTime;varying vec2 vUv;void main(){vec3 c=texture2D(t,vUv).rgb;c*=c;c*=.8+.2*sin(vUv.y*700.+uTime*5.);gl_FragColor=vec4(c*1.5+vec3(.01,.03,.05),1.);}' });
    for (const [px, py, pz, ry, w] of [[-20, 3, 14, Math.PI, 5.4], [-10, 3, 14, Math.PI, 5.4], [2, 3, 14, Math.PI, 5.4], [-20, 3, -14, 0, 5.4], [4, 3, -14, 0, 5.4]]) { const m = new THREE.Mesh(new THREE.PlaneGeometry(w, w / 2), hm); m.position.set(x + px, y + py, z + pz); m.rotation.y = ry; m.layers.set(LAYER.FX); this.scene.add(m); }
    this.inLights = [];
    for (const [px, pz, c, i, d] of [[-8, 0, 0xdcebff, 62, 34], [8, 0, 0x9cc8ff, 60, 34], [-24, 0, 0xbfe0ff, 60, 26]]) { const l = new THREE.PointLight(c, i, d, 1.6); l.position.set(x + px, y + 9.5, z + pz); l.userData.i = i; l.layers.enableAll(); this.scene.add(l); this.inLights.push(l); }
    this.scrA = 0; this.drawScreens(0);
  }
  /** t 0..1: arms folded .. reaching the pilot */
  armPose(t, w = 0) { for (const [i, a] of this.arms.entries()) { const s = Math.sin(w * 3 + i * 1.7) * t; a.j1.rotation.z = -.15 - t * .75 + s * .16; a.j2.rotation.z = -2.2 + t * 1.15 - s * .22; a.j3.rotation.z = -.4 - t * .5 + s * .3; a.root.rotation.x = 0; } }
  drawScreens(t) {
    const c = this.scr; c.fillStyle = '#02060c'; c.fillRect(0, 0, 1024, 512); c.strokeStyle = c.fillStyle = '#7fd2ff'; c.lineWidth = 2; c.font = '600 30px Saira, sans-serif';
    c.fillText('ARC / FIELD TELEMETRY', 30, 50); c.globalAlpha = .35; for (let i = 0; i < 9; i++) { c.beginPath(); c.moveTo(30, 90 + i * 44); c.lineTo(620, 90 + i * 44); c.stroke(); } c.globalAlpha = 1;
    for (let k = 0; k < 3; k++) { c.beginPath(); for (let i = 0; i <= 118; i++) c.lineTo(30 + i * 5, 260 + k * 30 + Math.sin(i * .16 + t * (1.4 + k * .5) + k * 2) * 60 * Math.sin(i * .031 + k)); c.globalAlpha = 1 - k * .3; c.stroke(); } c.globalAlpha = 1;
    c.beginPath(); c.arc(820, 220, 130, 0, TAU); c.stroke(); c.lineWidth = 12; c.beginPath(); c.arc(820, 220, 104, t, t + 4.2); c.stroke(); c.lineWidth = 5; c.beginPath(); c.arc(820, 220, 78, -t * 1.6, -t * 1.6 + 2.6); c.stroke(); c.font = '700 52px Saira, sans-serif'; c.textAlign = 'center'; c.fillText((97 + Math.sin(t) * 2).toFixed(1), 820, 238); c.textAlign = 'left'; c.font = '500 24px Saira, sans-serif'; c.fillText('CORE OUTPUT', 752, 395); for (let i = 0; i < 12; i++) c.fillRect(700 + i * 20, 470 - Math.abs(Math.sin(t * 1.3 + i)) * 46, 13, Math.abs(Math.sin(t * 1.3 + i)) * 46);
    this.scrT.needsUpdate = true;
  }
  update(dt, cam, t) {
    const near = cam.distanceTo(V(HANGAR.x, HANGAR.y, HANGAR.z)) < 160; this.near = near;
    for (const l of this.inLights) l.intensity = near ? l.userData.i : 0;
    if (near && (this.scrA += dt) > .08) { this.scrA = 0; this.drawScreens(t); }
    if (this.radars) for (const r of this.radars) r.rotation.y += dt * .8;
    for (const o of this.destructibles) if (o.dead && o.mesh.visible && o.sink > 0) { o.sink -= dt; o.mesh.position.y -= dt * .8; if (o.sink <= 0) o.mesh.visible = false; }
  }
  tank(x, y, z, r = 3.4, h = 6) { const k = new Kit(); k.cyl(r, r, h, [0, h / 2, 0], W, { m: .5, r: .4, seg: 24 }).cyl(r * .5, r, 1, [0, h + .5, 0], W, { seg: 24 }).cyl(r * 1.02, r * 1.02, .8, [0, h * .7, 0], OR, { seg: 24 }).cyl(.12, .12, h + 1.4, [r + .3, h / 2 + .6, 0], MD); return this.breakable(k.o = Object.assign(k, { ox: 0, oy: 0, oz: 0 }), x, y, z, r * 2, h + 1, r * 2, 90, 'FUEL TANK', 2.2); }
  generator(x, y, z) { const k = new Kit(); k.box(6, 1, 6, [0, .5, 0], CON).cyl(1.9, 2.3, 6, [0, 4, 0], MD, { m: .8, r: .3 }).cyl(1.1, 1.1, 5.4, [0, 4.2, 0], [1, .22, .06], { e: 5 }); for (let i = 0; i < 4; i++) { const a = i * Math.PI / 2; k.box(.7, 7, 1.6, [Math.cos(a) * 2.2, 4.4, Math.sin(a) * 2.2], D, { rot: [0, -a, 0] }); } k.add(new THREE.TorusGeometry(2.4, .28, 8, 30), [0, 7.4, 0], OR, { rot: [Math.PI / 2, 0, 0], e: 1.5 }); return this.breakable(Object.assign(k, { ox: 0, oy: 0, oz: 0 }), x, y, z, 6, 8, 6, 420, 'SHIELD GENERATOR', 2.6); }
  _pad(id) { return PADS.find(p => p.id === id); }
  _wall(k, x0, z0, x1, z1, h = 6) { const n = Math.max(1, Math.round(Math.hypot(x1 - x0, z1 - z0) / 12)), hor = Math.abs(x1 - x0) > Math.abs(z1 - z0); for (let i = 0; i < n; i++) { const t = (i + .5) / n, L = Math.hypot(x1 - x0, z1 - z0) / n; this.solid(k, hor ? L : 1.4, h, hor ? 1.4 : L, [x0 + (x1 - x0) * t, 0, z0 + (z1 - z0) * t], CON, { c: .15 }); k.box(hor ? L * .9 : 1.6, .3, hor ? 1.6 : L * .9, [x0 + (x1 - x0) * t, h, z0 + (z1 - z0) * t], RD, { e: 1.2, c: 0 }); } }
  _bunker(k, x, z, w, d, h) { this.solid(k, w, h, d, [x, 0, z], MD, { c: .8 }); this.solid(k, w * .7, h * .4, d * .7, [x, h, z], D, { c: .4 }); k.box(w * .72, .5, d * .72, [x, h + h * .2, z], RD, { e: 2.4, c: 0 }); for (const s of [-1, 1]) for (let i = 0; i < 4; i++) k.box(1.2, h * 1.02, 1, [x + (i - 1.5) * w * .24, h / 2, z + s * d / 2], CON); }
  _tower(k, x, z, h) { this.solid(k, 3, h, 3, [x, 0, z], MD); this.solid(k, 8, 4, 8, [x, h, z], D, { c: .5 }); k.box(8.2, 1.2, 8.2, [x, h + 2.2, z], [1, .35, .1], { e: 1.8, c: 0 }); k.cyl(.12, .2, 9, [x, h + 8, z], MD); k.sph(.4, [x, h + 12.6, z], RD, { e: 9 }); }
  _canyon() {
    const p = this._pad('canyon'), k = this.kit(p.x, p.h, p.z), w = this.k0 = 150;
    this._wall(k, -w, -w, w, -w); this._wall(k, -w, w, -30, w); this._wall(k, 30, w, w, w); this._wall(k, -w, -w, -w, w); this._wall(k, w, -w, w, w);
    this._bunker(k, 0, -70, 60, 34, 14); this._bunker(k, -90, 30, 26, 44, 9); this._bunker(k, 95, 40, 30, 30, 9); for (const [a, b] of [[-140, -140], [140, -140], [-140, 140], [140, 140]]) this._tower(k, a, b, 18);
    k.cyl(24, 24, .3, [20, .1, 60], D, { seg: 40 }); k.add(new THREE.TorusGeometry(20, .5, 6, 50), [20, .3, 60], OR, { rot: [Math.PI / 2, 0, 0], e: 1.6, s: [1, 1, .4] });
    this.put(k); this.spawns.canyon = { gens: [], sams: [V(p.x - 60, p.h, p.z - 20), V(p.x + 60, p.h, p.z - 10), V(p.x - 40, p.h, p.z + 110), V(p.x + 100, p.h, p.z + 100)], c: V(p.x, p.h, p.z) };
    for (const [a, b] of [[-55, 60], [70, 90], [105, -100]]) this.spawns.canyon.gens.push(this.generator(p.x + a, p.h, p.z + b));
    for (const [a, b] of [[-120, -60], [-112, -60], [-120, -51], [-112, -51], [120, 0], [120, 9]]) this.tank(p.x + a, p.h, p.z + b);
  }
  _peak() {
    const p = this._pad('peak'), k = this.kit(p.x, p.h, p.z); this._bunker(k, 0, 0, 40, 40, 10); this._tower(k, 70, 40, 22); this._tower(k, -70, -40, 22); k.sph(13, [-60, 8, 50], W, { r: .5, seg: 24 }); k.sph(9, [55, 5, -60], W, { r: .5, seg: 24 }); this.put(k);
    this.radars = []; const r = new Kit(); r.add(lathe([[0, 0], [7, 2.2], [11, 6], [11.2, 6.2], [7, 3], [0, .6]], 30), [0, 6, 0], W, { rot: [1.1, 0, 0] }).cyl(.6, 1, 8, [0, 2, 0], MD).cyl(.1, .1, 7, [0, 9, 3.4], MD, { rot: [1.1, 0, 0] }); const m = r.mesh(this.mat); m.position.set(p.x, p.h + 16, p.z); this.scene.add(m); this.radars.push(m);
    this.spawns.peak = { gens: [this.generator(p.x + 40, p.h, p.z + 60), this.generator(p.x - 40, p.h, p.z - 70)], sams: [V(p.x + 90, p.h, p.z), V(p.x - 90, p.h, p.z + 10)], c: V(p.x, p.h, p.z) }; this.tank(p.x + 20, p.h, p.z - 80); this.tank(p.x + 30, p.h, p.z - 80);
  }
  _forest() { const p = this._pad('forest'), k = this.kit(p.x, p.h, p.z); this._bunker(k, 0, -30, 44, 24, 10); this._wall(k, -90, -80, 90, -80); this._wall(k, -90, 80, 90, 80); this._tower(k, -80, 60, 20); this._tower(k, 80, -60, 20); this.put(k); this.spawns.forest = { gens: [this.generator(p.x + 50, p.h, p.z + 30), this.generator(p.x - 55, p.h, p.z + 20)], sams: [V(p.x, p.h, p.z + 50), V(p.x + 60, p.h, p.z - 10)], c: V(p.x, p.h, p.z) }; this.tank(p.x - 60, p.h, p.z - 30); this.tank(p.x - 60, p.h, p.z - 39); }
  _island() { // friendly military facility: runway, hangars, control tower, parked aircraft
    const p = this._pad('island'), k = this.kit(p.x, p.h, p.z);
    k.box(760, .3, 46, [0, .05, 120], [.07, .07, .075], { r: .9, m: 0, c: 0 }); for (let i = -9; i <= 9; i++) k.box(18, .05, .9, [i * 38, .23, 120], W, { m: 0, c: 0 }); for (let i = -20; i <= 20; i++) for (const s of [-1, 1]) k.box(.5, .3, .5, [i * 18, .3, 120 + s * 24], [1, .8, .4], { e: 6, c: 0 });
    for (let i = 0; i < 4; i++) { const x = -150 + i * 78; this.solid(k, 56, 3, 40, [x, 0, 20], MD); k.add(new THREE.CylinderGeometry(28, 28, 40, 28, 1, false, 0, Math.PI), [x, 2, 20], OL, { rot: [Math.PI / 2, Math.PI / 2, 0], r: .7 }); this.col.add(p.x + x, p.h, p.z + 20, 44, 25, 40, 'base'); k.box(38, 17, .6, [x, 8.5, 40.4], [.03, .035, .04]); k.box(30, .5, .5, [x, 18.5, 40.6], [1, .8, .5], { e: 4, c: 0 }); }
    this.solid(k, 9, 34, 9, [190, 0, 20], W); this.solid(k, 17, 6, 17, [190, 34, 20], [.05, .09, .12], { r: .1, m: .8, c: 1 }); k.box(18, .8, 18, [190, 40.4, 20], W); k.sph(3.4, [190, 44, 20], W); for (let i = 0; i < 6; i++) this.solid(k, 26, 7, 12, [-220 + i * 40, 0, -90], OL, { c: .4 });
    for (let i = 0; i < 4; i++) { const x = -190 + i * 60; k.add(loftZ([[-7, .5, .5], [-4, .9, .8], [2, .8, .7], [6, .4, .4], [9, .03, .03]], 14), [x, 2, 78], MD); k.add(wing([[0, 2], [6, -4], [6, -6], [0, -5]], .25), [x, 2, 78], MD); k.add(wing([[0, 2], [-6, -4], [-6, -6], [0, -5]], .25), [x, 2, 78], MD); for (const s of [-1, 1]) k.add(wing([[0, 0], [2.6, -2.4], [2.6, -3.6], [0, -3]], .18), [x + s * .6, 2.3, 74], MD, { rot: [0, 0, s * 1.2 + (s < 0 ? Math.PI : 0)] }); }
    this.put(k); this.spawns.island = { c: V(p.x, p.h, p.z) };
  }
  _isle() { const p = this._pad('isle'), k = this.kit(p.x, p.h, p.z); k.cyl(4, 6, 38, [60, 19, 60], W, { seg: 24 }); k.cyl(4.3, 4.3, 5, [60, 28, 60], [.6, .1, .08], { seg: 24 }); k.cyl(3, 3, 5, [60, 41, 60], [1, .9, .6], { e: 5, seg: 16 }); k.cyl(.3, 4.6, 3, [60, 45, 60], [.4, .08, .06]); this.col.add(p.x + 60, p.h, p.z + 60, 9, 45, 9, 'base'); for (let i = 0; i < 9; i++) { const a = i * .7, r = 70 + (i % 3) * 25; this.solid(k, 9 + i % 3 * 3, 6, 9, [Math.cos(a) * r - 20, 0, Math.sin(a) * r + 20], [.55, .5, .44], { c: .1 }); k.add(new THREE.ConeGeometry(9.5, 4, 4), [Math.cos(a) * r - 20, 8, Math.sin(a) * r + 20], [.32, .12, .08], { rot: [0, Math.PI / 4, 0] }); } this.put(k); }
}
void rng; void height; void BRIDGE; void chamfer;
