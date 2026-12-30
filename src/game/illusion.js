// Mysterio's stagecraft. None of it is solid: the drawn city folds, heaves or falls away while the real one stays put, a giant leans over the
// rooftops, missiles burst into smoke. Behind it all stands one machine, and breaking it breaks the spell.
import * as THREE from 'three';
import { V, UP, damp, rand, pick, smooth, TAU } from '../util.js';
import { G, patch } from '../glsl.js';
import { Human, POSE } from '../world/crowd.js';
import { Foe, FOES } from '../combat/foes.js';
import { Kit, kitMaterial } from '../kit.js';

const HEX = [.45, 2.6, .55], RED = [3.2, .3, .25];
export class Illusion {
  constructor(g) { this.g = g; this.want = { fold: 0, heave: 0, drop: 0, trip: 0, tilt: 0 }; this.k = { ...this.want }; this.rate = { fold: .8, heave: .7, drop: .55, trip: 1.2, tilt: 1.1 }; this.a = .6; this.giant = null; this.on = false; }
  set(o) { Object.assign(this.want, o); this.on = true; }
  off(shatter) { for (const n in this.want) this.want[n] = 0; if (shatter) { const g = this.g; g.sound.play('glass'); g.sound.play('burst'); g.pipe.fx.flash = .5; g.cam.shake(.9); g.slowmo(.6); for (const n in this.k) this.k[n] *= .35; g.fx.sphere(g.player.pos, 60, HEX, .7); } if (this.giant) this.dismiss(); }
  reset() { for (const n in this.want) this.want[n] = this.k[n] = 0; this.giant = null; this._apply(); this.on = false; }
  _apply() { const k = this.k, P = this.g.player.pos; G.uWarp.value.set(P.x, P.z, k.fold < .004 ? 0 : k.fold, 170); G.uWarpD.value.set(Math.cos(this.a), Math.sin(this.a), k.heave < .05 ? 0 : k.heave, k.drop < .05 ? 0 : k.drop); this.g.pipe.fx.trip = k.trip < .004 ? 0 : k.trip; this.g.cam.tilt = Math.abs(k.tilt) < .002 ? 0 : k.tilt; }
  /** Called between crowd.begin and crowd.end. */
  update(dt) {
    if (!this.on) return; let live = !!this.giant; for (const n in this.k) { this.k[n] = damp(this.k[n], this.want[n], this.rate[n], dt); if (Math.abs(this.k[n]) > .004 || this.want[n]) live = true; } this.a += dt * .035; this._apply(); if (this.giant) this._giant(dt); if (!live) this.on = false;
  }
  // --- the colossus
  summon(at) { const g = this.g, h = new Human({ ...FOES.mysterio.look(), h: 1 }); h.wear(g.crowd, 'mysterio'); h.look.h = 42; h.ghost = 1; h.pos.copy(at); this.giant = { h, t: 0, st: 'in', cd: 3.5, home: at.clone(), hits: [] }; this.on = true; g.sound.play('thunder', null, 1.2); g.sound.play('choir'); g.cam.shake(.8); }
  dismiss() { if (this.giant) { this.giant.st = 'out'; this.giant.t = 0; for (const q of this.giant.hits) this.g.fx.free(q.c); this.giant.hits.length = 0; } }
  _giant(dt) {
    const g = this.g, P = g.player, G1 = this.giant, h = G1.h; G1.t += dt; if (!h.cast) h.wear(g.crowd, 'mysterio'); if (G1.st === 'in') { h.ghost = Math.max(.03, 1 - G1.t / 3.4); if (G1.t > 3.6) G1.st = 'on'; } if (G1.st === 'out') { h.ghost = Math.min(1, .03 + G1.t / 1.6); if (G1.t > 1.7) { this.giant = null; return; } }
    const a = Math.atan2(P.pos.x - h.pos.x, P.pos.z - h.pos.z); h.yaw += Math.atan2(Math.sin(a - h.yaw), Math.cos(a - h.yaw)) * (1 - Math.exp(-1.2 * dt)); h.begin(dt * .35); h.set(POSE.cast, .5); h.root[0] = .16; h.solve(dt, 5); g.crowd.put(h);
    if (Math.random() < dt * 26) g.fx.alpha.spawn(1, V(h.pos.x + rand(-34, 34), h.pos.y + rand(0, 14), h.pos.z + rand(-34, 34)), V(rand(-3, 3), rand(1, 6), rand(-3, 3)), rand(3, 5), 9, rand(20, 34), .07, .36, .14, .34, .3, 0);
    if (G1.st === 'on' && (G1.cd -= dt) < 0) { G1.cd = rand(3.4, 5); h.play('slamD', .62); g.sound.play('whoosh', null, 2); const lead = V().copy(P.pos).addScaledVector(P.vel, 1.1), n = pick([1, 3, 3]); for (let i = 0; i < n; i++) { const p = lead.clone().add(i ? V(rand(-24, 24), 0, rand(-24, 24)) : V()); p.y = g.col.ground(p.x, p.z, P.pos.y + 2); G1.hits.push({ p, t: 0, c: g.fx.cord(33) }); } }
    G1.hits = G1.hits.filter(q => { q.t += dt; if (q.t < 1.35) { const r = 11 * smooth(0, .5, q.t), a1 = []; for (let i = 0; i < 33; i++) { const s = i / 32 * TAU; a1.push(V(q.p.x + Math.cos(s) * r, q.p.y + .3, q.p.z + Math.sin(s) * r)); } q.c.set(a1, .16, HEX, .5 + q.t, .6); return true; } g.fx.free(q.c); const hand = h.at3('elbowR', V(), 0, -.27 * 42, 0); g.fx.bolt(hand, q.p, HEX, 1.0, .5, .05); g.fx.explosion(q.p, 2.0, V(), { noDebris: true }); g.fx.ring(q.p, 20, UP, HEX, .6); g.fx.smoke(q.p, 14, 6, [.08, .42, .16], 2.2, V(0, 5, 0), 6); g.cam.shakeAt(q.p, 1.2); if (Math.hypot(P.pos.x - q.p.x, P.pos.z - q.p.z) < 12 && P.pos.y - q.p.y < 26) { const v = V().copy(P.pos).sub(q.p).setY(0).normalize().multiplyScalar(18); if (P.hurt(13, q.p)) { P.vel.add(v); P.vel.y = Math.max(P.vel.y, 12); } } return false; });
  }
  /** Missiles that are only light. A couple of them are not. */
  barrage(n = 14, real = 2) { const g = this.g, P = g.player; g.hud.warn('MISSILES EVERYWHERE  MOST ARE FAKE'); for (let i = 0; i < n; i++) g.later(i * .12, () => { const a = rand(TAU), p = V().copy(P.pos).add(V(Math.cos(a) * 190, rand(40, 90), Math.sin(a) * 190)); g.combat.missile(p, V().copy(P.pos).sub(p).normalize().multiplyScalar(60), P, 'enemy', { dmg: i < real ? 12 : 0, turn: 1.4, speed: 120, fake: i < real ? 0 : 1 }); }); }
}

FOES.mirror = { hp: 3000, r: 7, name: 'ILLUSION ENGINE', xp: 400, boom: 5, foe: true, robot: true, ghost: false, look: () => ({}) };
/** The contraption: six arched windows onto places that do not exist, round a cage of red light. */
export class Mirror extends Foe {
  _init(o) {
    const g = this.g; this.root = new THREE.Group(); this.pos.y = g.col.ground(this.pos.x, this.pos.z, this.pos.y + 2); this.root.position.copy(this.pos); this.root.rotation.y = o.yaw || 0; this.mat = kitMaterial(); g.pipe.scene.add(this.root); this.lit = { value: 1 }; this.cords = []; this.h = { look: { glowC: RED } }; this.hh = 0; this.sp0 = 2.5; this.fake = 0;
    const M = Mirror.asset; if (M) { const lit = this.lit, hitU = this.hitU = { value: 0 }, m = patch(new THREE.MeshStandardMaterial({ map: M.tex.c, normalMap: M.tex.n, roughness: 1, metalness: 1, side: THREE.DoubleSide }), sh => { Object.assign(sh.uniforms, { uM: { value: M.tex.m }, uLit: lit, uHitM: hitU }); sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nuniform sampler2D uM;uniform float uLit,uHitM;vec3 mM;').replace('#include <map_fragment>', '#include <map_fragment>\nmM=texture2D(uM,vMapUv).rgb;').replace('#include <roughnessmap_fragment>', 'float roughnessFactor=mM.r;').replace('#include <metalnessmap_fragment>', 'float metalnessFactor=mM.g;').replace('#include <emissivemap_fragment>', 'totalEmissiveRadiance+=diffuseColor.rgb*mM.b*(.75+.35*sin(uTime*3.))*uLit+vec3(1.5,.4,.3)*uHitM;'); }, 'mirror'); this.m2 = m; const q = new THREE.Mesh(M.geo, m); q.castShadow = q.receiveShadow = true; q.frustumCulled = false; this.root.add(q); }
    else { const k = new Kit(); for (let i = 0; i < 6; i++) { const a = i / 6 * TAU, x = Math.cos(a) * 6, z = Math.sin(a) * 6; for (const s of [-1, 1]) k.box(.7, 7, .7, [x - Math.sin(a) * s * 2.1, 3.5, z + Math.cos(a) * s * 2.1], [.05, .05, .06], { rot: [0, -a, 0] }); k.add(new THREE.TorusGeometry(2.1, .35, 8, 20, Math.PI), [x, 7, z], [.05, .05, .06], { rot: [0, Math.PI / 2 - a, 0] }); k.box(.1, 6.4, 3.6, [x, 3.4, z], i % 2 ? [.1, .5, .9] : [.9, .3, .1], { e: 1.6, rot: [0, -a, 0] }); k.cyl(.12, .12, 7, [x * .55, 10, z * .55], [.25, .03, .03], { rot: [z * .09, 0, -x * .09] }); } k.add(new THREE.IcosahedronGeometry(2.6, 1), [0, 13, 0], [1, .12, .08], { e: 3 }); const q = new THREE.Mesh(k.geo(), this.mat); q.castShadow = true; this.root.add(q); }
  }
  center(o = V()) { return o.set(this.pos.x, this.pos.y + 7.5, this.pos.z); }
  remove() { if (this.dead) return; this.dead = true; this._drop(); this.g.pipe.scene.remove(this.root); this.mat.dispose(); this.m2?.dispose(); }
  die(src) { if (this.dead) return; const g = this.g, c = this.center(); for (let i = 0; i < 9; i++) g.later(i * .10, () => g.fx.explosion(V().copy(c).add(V(rand(-6, 6), rand(-6, 6), rand(-6, 6))), rand(1, 2.4))); g.fx.debris(c, 60, 24, [.25, .03, .03], .9); this.remove(); if (src !== 'silent') this.cb.killed(this, src); }
  carried() { } thrown() { }
  update(dt) {
    if (this.dead) return; const g = this.g, P = g.player; this.t += dt; this.flash = Math.max(0, this.flash - dt * 7); this.hitT -= dt; if (this.hitU) this.hitU.value = this.flash; this.mat.userData.hit.value = this.flash; const c = this.center().setY(this.pos.y + 13), d = P.pos.distanceTo(c); this.dist = d; if (Math.random() < dt * 14) g.fx.bolt(c, V().copy(c).add(V(rand(-6, 6), rand(-9, 1), rand(-6, 6))), RED, .06, .2, .14); if (Math.random() < dt * 9) g.fx.smoke(this.pos, 1, 4, [.09, .42, .16], 2.4, V(0, 2, 0), 4);
    if ((this.sp0 -= dt) < 0 && d < 300) { this.sp0 = 3.4; const a = rand(TAU), p = V(this.pos.x + Math.cos(a) * 7, this.pos.y + 4, this.pos.z + Math.sin(a) * 7); if (this.cb.enemies.filter(e => e.stat.ghost && !e.dead).length < 9) { this.cb.spawn('decoy', p, { tag: this.tag }); g.fx.sphere(p, 3, HEX, .4); g.sound.play('magic', p); } } if ((this.fire -= dt) < 0 && d < 220) { this.fire = 1.5; const dir = V().copy(P.pos).addScaledVector(P.vel, d / 100).sub(c).normalize(); this.cb.projectile(c, dir.multiplyScalar(100), 6 * this.dk, 'enemy', { size: .4, col: RED, hom: 1.2, splash: 4, life: 5 }); g.sound.play('zap', c); }
  }
}
Mirror.load = async crowd => { Mirror.asset = await crowd.load('mirror', { raw: true }); };
FOES.mirror.cls = Mirror; void UP;
