// Player weapons, projectile / missile pools, lock-on, melee and damage routing.
import * as THREE from 'three';
import { V, UP, clamp, damp, lerp, rand, smooth, TAU } from '../util.js';
import { Enemy, STATS } from './enemies.js';
import { height, waterAt } from '../world/terrain.js';
import { LAYER, fxMat } from '../glsl.js';
import { Kit, kitMaterial } from '../kit.js';

export class Combat {
  constructor(g) {
    this.g = g; this.enemies = []; this.ps = []; this.ms = []; this.pool = []; this.mpool = []; this.wrecks = []; this.focus = null; this.locks = []; this.lockHold = 0; this.heat = 0; this.over = 0; this.cool = 0; this.rof = 0; this.side = 1; this.armL = this.armR = 0; this.firing = 0; this.pod = 0; this.podT = 0; this.charge = 0; this.cannon = 0; this.cannonT = 0; this.cannonCd = 0; this.cannonPose = 0; this.cannonGlow = 0; this.ammo = 6; this.reload = 0; this.meleeT = 0; this.aimPoint = V(); this.combo = 0; this.comboT = 0;
    // bolts: one instanced capsule batch
    const N = 220, geo = new THREE.CapsuleGeometry(1, 3.2, 3, 8).rotateX(Math.PI / 2); this.N = N; this.bm = new THREE.InstancedMesh(geo, fxMat({ blending: THREE.AdditiveBlending, vertexShader: 'varying vec3 vC,vN,vV;void main(){vC=instanceColor;vec4 p=modelViewMatrix*instanceMatrix*vec4(position,1.);vN=normalize(mat3(modelViewMatrix)*mat3(instanceMatrix)*normal);vV=normalize(-p.xyz);gl_Position=projectionMatrix*p;}', fragmentShader: 'varying vec3 vC,vN,vV;void main(){float f=abs(dot(normalize(vN),vV));gl_FragColor=vec4(vC*(.5+f)+vec3(2.2)*pow(f,3.),1.);}' }), N); this.bm.setColorAt(0, new THREE.Color()); this.bm.frustumCulled = false; this.bm.layers.set(LAYER.FX); this.bm.renderOrder = 21; this.bm.count = 0; g.pipe.scene.add(this.bm);
    const mk = new Kit(); mk.cyl(.09, .09, 1, [0, 0, 0], [.7, .72, .75], { rot: [Math.PI / 2, 0, 0], m: .6 }).add(new THREE.ConeGeometry(.09, .3, 12), [0, 0, .65], [.8, .2, .08], { rot: [Math.PI / 2, 0, 0] }).box(.5, .02, .22, [0, 0, -.38], [.2, .2, .22]).box(.02, .5, .22, [0, 0, -.38], [.2, .2, .22]); this.mm = new THREE.InstancedMesh(mk.geo(), kitMaterial(), 48); this.mm.frustumCulled = false; this.mm.count = 0; this.mm.castShadow = true; g.pipe.scene.add(this.mm);
    this._m = new THREE.Matrix4(); this._q = new THREE.Quaternion(); this._c = new THREE.Color(); this.Z = V(0, 0, 1);
  }
  spawn(type, pos, o) { const e = new Enemy(this, type, pos, o); this.enemies.push(e); return e; }
  spawnLeviathan(pos, tag) { const L = this.spawn('leviathan', pos, { tag }); L.parts = [[-30, -2, -6], [30, -2, -6], [-20, -1, -24], [20, -1, -24]].map(o => this.spawn('engine', pos, { tag, parent: L, off: V(...o) })); const core = this.spawn('core', pos, { tag, parent: L, off: V(0, -8.5, 6) }); core.armoured = () => L.parts.some(p => !p.dead); L.armoured = () => true; L.core = core; L.untarget = true; return L; }
  clear(tag) { for (const e of this.enemies) if (!e.dead && (!tag || e.tag === tag)) e.remove(); this.enemies = this.enemies.filter(e => !e.dead); if (!tag) this.ms.length = this.ps.length = 0; for (const i of [1, 2]) this.g.fx.beam(i, V(), V(0, 1, 0), 1, 0); }
  *targets() { for (const e of this.enemies) if (!e.dead && !e.untarget) yield e; for (const o of this.g.structs.destructibles) if (!o.dead && o.pos.distanceToSquared(this.g.player.pos) < 1.2e6) yield o; }
  static c(e, o = V()) { return e.center ? e.center(o) : o.copy(e.pos); }

  projectile(p, v, dmg, team, o = {}) { if (this.ps.length >= this.N) this.ps.shift(); const b = this.pool.pop() || { p: V(), v: V(), c: [0, 0, 0] }; b.p.copy(p); b.v.copy(v); b.d = dmg; b.team = team; b.t = o.life || 2.4; b.s = o.size || .12; b.c = o.col || [.5, 1.5, 4]; b.splash = o.splash || 0; b.big = o.big; b.src = o.src || 'player'; this.ps.push(b); return b; }
  missile(p, v, target, team, o = {}) { if (this.ms.length >= 48) this.ms.shift(); const m = { p: V().copy(p), v: V().copy(v), target, team, t: 8, d: o.dmg || 15, turn: o.turn || (team === 'enemy' ? 1.55 : 4.2), sp: o.speed || (team === 'enemy' ? 215 : 330), tr: 0, r: 1.3, warn: 0 }; this.ms.push(m); this.g.sound.play('missile', p); return m; }
  breakLocks(P) { for (const m of this.ms) if (m.team === 'enemy' && m.target === P && m.p.distanceTo(P.pos) < 260 && Math.random() < .85) m.target = null; }
  flares(e) { for (const m of this.ms) if (m.team === 'player' && m.target === e && Math.random() < .4) m.target = null; }
  wreck(e) { if (this.wrecks.length > 7) return; this.wrecks.push({ p: V().copy(e.pos), v: V().copy(e.vel), t: 6, tr: 0 }); }

  hitBox(b, d, p) { if (!b || b.tag !== 'base') return; const o = this.g.structs.destructibles.find(q => q.col === b); if (o) this.hurtProp(o, d, p); }
  hurtProp(o, d, p) { if (o.dead) return; o.hp -= d; this.g.hud.hitMark(o.hp <= 0); if (p) this.g.fx.sparks(p, 5, 10); if (o.hp <= 0) { o.dead = true; o.col.off = true; o.mesh.visible = false; this.g.fx.explosion(o.pos, o.boom); this.g.fx.decal(V(o.pos.x, o.y0, o.pos.z), 5 * o.boom); this.blast(o.pos, 12 * o.boom, 130, 'player', { skip: o }); this.g.reward(o.name === 'FUEL TANK' ? 15 : 80, o.name + ' DESTROYED'); this.g.missions?.event('prop', o); } }
  blast(p, r, dmg, team, o = {}) {
    if (team === 'player') { for (const e of this.enemies) { if (e.dead || e === o.skip) continue; const c = e.center(), d = c.distanceTo(p) - e.r * .7; if (d < r) { const k = 1 - clamp(d / r) * .65; e.hit(dmg * k, c, o.src || 'player'); if (o.push && !e.stat.ground && !e.parent) e.vel.addScaledVector(V().copy(c).sub(p).normalize(), o.push * k); if (e.sc === 1) e.stun = 1.2 * k; } } for (const q of this.g.structs.destructibles) if (!q.dead && q !== o.skip && q.pos.distanceTo(p) - q.r < r) this.hurtProp(q, dmg * .8); for (const m of this.ms) if (m.team === 'enemy' && m.p.distanceTo(p) < r) m.t = 0; }
    else { const P = this.g.player, d = P.pos.distanceTo(p); if (d < r) { if (P.hurt(dmg * (1 - clamp(d / r) * .7), p)) P.vel.addScaledVector(V().copy(P.pos).sub(p).normalize(), 7); } }
    if (dmg > 25) for (const c of this.g.traffic.near(p, r * .8)) { this.g.traffic.destroy(c); this.g.later(rand(.05, .35), () => { this.g.fx.explosion(V().copy(c.pos).addScaledVector(UP, 1), 1.0); this.g.fx.debris(c.pos, 8, 13, c.col, .8); }); }
  }
  killed(e, src) {
    if (src === 'wing') { this.g.wing.scored(e); this.g.reward(Math.round(e.stat.xp * .5), e.name + ' DOWN  (ROOK)'); }
    if (src === 'player' || (e.lastSrc === 'player' && src !== 'wing')) { this.combo = this.comboT > 0 ? this.combo + 1 : 1; this.comboT = 5; const x = Math.round(e.stat.xp * (1 + Math.min(this.combo - 1, 8) * .15)); this.g.stat('kills'); if (x) this.g.reward(x, e.name + ' DESTROYED' + (this.combo > 1 ? '  ×' + this.combo : '')); }
    if (e.type === 'core' && e.parent && !e.parent.dead) { e.parent.armoured = null; e.parent.hp = 0; e.parent.die('player'); } if (e.type === 'leviathan') for (const q of [...(e.parts || []), e.core]) if (q && !q.dead) q.die('silent'); if (e.type === 'engine' && e.parent && !e.parent.dead && e.parent.parts.every(p => p.dead)) this.g.say('All engines down. The reactor is exposed under the hull.', true);
    this.g.missions?.event('kill', e);
  }

  update(dt, inp, ctl) {
    const g = this.g, P = g.player, S = g.sound, cam = g.pipe.camera, on = P.suit && !P.dead && !P.swap; const o = cam.position, F = V(0, 0, -1).applyQuaternion(cam.quaternion); this.comboT -= dt;
    // --- what is under the reticle
    let best = null, bs = 1e9; const cone = P.aimT > .4 ? .10 : .055; if (on) for (const e of this.targets()) { const c = Combat.c(e), t = V().copy(c).sub(o), d = t.length(); if (d > 1500) continue; const a = Math.acos(clamp(t.dot(F) / d, -1, 1)) - (e.r || 2) / d; if (a < cone && a + d * .00006 < bs) { bs = a + d * .00006; best = e; } }
    this.focus = best; const hit = g.col.ray(o, F, 1400); const far = hit ? Math.max(hit.t, 6) : 1400; if (best) { const c = Combat.c(best), d = c.distanceTo(P.pos), tt = d / 620; c.addScaledVector(best.vel || V(), tt); this.aimPoint.copy(c); } else this.aimPoint.copy(o).addScaledVector(F, far);
    if (V().copy(this.aimPoint).sub(P.pos).dot(F) < 2) this.aimPoint.copy(P.pos).addScaledVector(F, 60);
    const L = ctl && inp.btn[0], RM = ctl && inp.btn[2]; P.aimT = damp(P.aimT, RM && on ? 1 : 0, 10, dt);

    // --- multi lock
    const maxL = 3 + g.save.up.missiles; if (on && RM) { this.lockHold = 5; for (const e of this.targets()) { const c = Combat.c(e), t = V().copy(c).sub(o), d = t.length(), ok = d < 1500 && t.dot(F) / d > .945; if (e.lock === undefined) e.lock = 0; if (ok && e.lock < 1 && (this.locks.includes(e) || this.locks.length < maxL)) { if (!this.locks.includes(e)) { this.locks.push(e); S.play('lock'); } const was = e.lock; e.lock = Math.min(1, e.lock + dt * 2.3); if (was < 1 && e.lock >= 1) S.play('lockdone'); } } } else this.lockHold -= dt;
    this.locks = this.locks.filter(e => { const d = Combat.c(e).distanceTo(P.pos); const k = !e.dead && d < 1900 && (this.lockHold > 0) && (e.lock >= 1 || RM); if (!k) e.lock = 0; return k; });

    // --- blasters: hold to fire, or aim + hold to charge
    this.rof -= dt; this.firing = Math.max(0, this.firing - dt); this.over = Math.max(0, this.over - dt); this.cool -= dt; if (this.cool < 0) this.heat = Math.max(0, this.heat - 34 * dt); const busy = this.cannonT > 0 || P.landT > .4 || P.rush;
    if (on && L && !busy && this.over <= 0) { if (P.aimT > .5 || this.charge > 0) { this.charge = Math.min(1.25, this.charge + dt); this.firing = .5; this.chArm = 1; } else if (this.rof <= 0) { this.rof = .115; this._bolt(15 * P.dmg, .115, false); } }
    if (this.charge > 0 && (!L || !on)) { if (on && this.charge > .28 && this.over <= 0) this._bolt(lerp(35, 175, clamp(this.charge / 1.15)) * P.dmg, .22 + this.charge * .32, true, this.charge); else if (on) this._bolt(15 * P.dmg, .115, false); this.charge = 0; }
    if (this.charge > .1) { const h = P.handPos(this.side > 0 ? 'R' : 'L'); g.fx.add.spawn(0, h, V(), .06, (.16 + this.charge * .26) * (P.fp.on ? .55 : 1), .12, .6, 1.4, 3.2, .8); if (Math.random() < .5) { const d = V(rand(-1, 1), rand(-1, 1), rand(-1, 1)).normalize(); g.fx.add.spawn(2, V().copy(h).addScaledVector(d, .8), V().copy(d).multiplyScalar(-4).add(P.vel), .18, .03, .02, .8, 2, 4, 1); } }
    const arm = this.firing > 0 ? 1 : 0, one = this.charge > 0; this.armR = arm && (!one || this.side > 0) ? 1 : 0; this.armL = arm && (!one || this.side < 0) ? 1 : 0; if (RM && on && !arm) this.armR = .9;

    // --- missiles
    const cap = 6 + g.save.up.missiles * 2; this.cap = cap; if (this.ammo < cap && (this.reload += dt) > 2.1) { this.reload = 0; this.ammo++; } this.podT = Math.max(0, this.podT - dt); this.pod = on && (this.podT > 0 || this.locks.length) ? 1 : 0;
    if (ctl && on && inp.pressed('KeyQ') && !this.salvo) { if (this.ammo < 1) S.play('empty'); else { const lk = this.locks.filter(e => e.lock >= 1), n = Math.min(this.ammo, Math.max(2, lk.length)); this.podT = 1.4; S.play('servo', P.pos); this.salvo = { n, i: 0, t: P.anim.pod > .6 ? 0 : .16, lk: lk.length ? lk : best ? [best] : [] }; } }
    if (this.salvo && (this.salvo.t -= dt) <= 0) { const s = this.salvo, sd = s.i % 2 ? 'L' : 'R', p = P.rig.j['pod' + sd].localToWorld(V(0, 0, .12)), v = V().copy(F).multiplyScalar(46).addScaledVector(UP, 15).addScaledVector(V().crossVectors(F, UP), (s.i % 2 ? -1 : 1) * rand(6, 14)).add(P.vel); const m = this.missile(p, v, s.lk.length ? s.lk[s.i % s.lk.length] : null, 'player', { dmg: 62 * P.dmg, speed: 330 + P.speed * .8 }); m.aim = V().copy(this.aimPoint); this.ammo--; g.fx.smoke(p, 3, .6, [.7, .7, .7], .8, P.vel); g.cam.shake(.1); s.i++; s.t = .085; if (s.i >= s.n || this.ammo < 1) this.salvo = null; }

    // --- chest cannon: hold E to charge, it discharges when full
    this.cannonCd = Math.max(0, this.cannonCd - dt); if (this.cannonT > 0) this._cannon(dt, F);
    else if (ctl && on && inp.on('KeyE') && this.cannonCd <= 0 && !P.rush) { if (P.energy < 30) { if (inp.pressed('KeyE')) { S.play('empty'); g.hud.toast('INSUFFICIENT ENERGY', 'Chest cannon needs 30'); } this.cannon = 0; } else { this.cannon += dt / 1.05; const c = P.corePos(); for (let i = 0; i < 2; i++) { const d = V(rand(-1, 1), rand(-1, 1), rand(-1, 1)).normalize(); g.fx.add.spawn(2, V().copy(c).addScaledVector(d, 1.6), V().copy(d).multiplyScalar(-8).add(P.vel), .2, .05, .02, .8, 2, 4.4, 1); } g.fx.add.spawn(0, c, P.vel, .05, .2 + this.cannon * .35, .2, .7, 1.5, 3.4, .8); if (this.cannon >= 1) { this.cannon = 0; this.cannonT = 1.75; this.cannonCd = 5; P.energy -= 30; S.play('cannon', c); g.cam.shake(.7); g.cam.kick = -.6; g.fx.ring(c, 5, F, [.6, 1.1, 2.2], .35); } } } else this.cannon = Math.max(0, this.cannon - dt * 2.5);
    if (!on) { this.cannonT = 0; this.cannon = 0; } if (this.cannonT <= 0) g.fx.beam(0, V(), V(0, 1, 0), 1, 0); this.cannonPose = damp(this.cannonPose, this.cannon > .05 || this.cannonT > 0 ? 1 : 0, 10, dt); this.cannonGlow = damp(this.cannonGlow, this.cannonT > 0 ? 1 : this.cannon * .8, 10, dt);

    // --- melee and tackle
    this.meleeT -= dt; if (ctl && on && inp.pressed('KeyF') && this.meleeT < 0 && !P.rush && P.landT < .3) this._melee(F); if (P.rush) this._rush(dt);
    this._ram(P);
    this._projectiles(dt, P); this._missiles(dt, P); for (const w of this.wrecks) { w.t -= dt; w.v.y -= 16 * dt; w.p.addScaledVector(w.v, dt); if ((w.tr -= dt) < 0) { w.tr = .03; g.fx.add.spawn(1, w.p, V(), .4, .8, 1.5, 2.6, 1.1, .3, 1); g.fx.alpha.spawn(1, w.p, V(0, 1, 0), 2, .9, 3, .06, .06, .06, .6); } if (w.p.y < g.col.ground(w.p.x, w.p.z, w.p.y + 2) + .5 || w.p.y < waterAt(w.p.x, w.p.z)) { w.t = 0; g.fx.explosion(w.p, .9); } } this.wrecks = this.wrecks.filter(w => w.t > 0);
    for (const e of this.enemies) e.update(dt); this.enemies = this.enemies.filter(e => !e.dead);
  }
  _bolt(d, size, big, ch = 0) {
    const g = this.g, P = g.player, s = this.side; this.side = -s; const h = P.handPos(s > 0 ? 'R' : 'L'); this.firing = .55; const dir = V().copy(this.aimPoint).sub(h).normalize(); this.projectile(h, dir.clone().multiplyScalar(620).add(V().copy(P.vel).multiplyScalar(.9)), d, 'player', { size, splash: big ? 4 + ch * 6 : 2.2, col: big ? [.9, 2.4, 6] : [.45, 1.5, 4.4], big }); P.anim['recoil' + (s > 0 ? 'R' : 'L')] = big ? 2 : .8; const near = P.fp.on ? .34 : 1; P.fp.kick(s > 0 ? 'R' : 'L', big ? 1.5 : .62); g.fx.add.spawn(0, h, P.vel, .07, (big ? 1.8 : .75) * near, .3 * near, 1.2, 2.8, 6, 1); g.fx.light(h, [.45, .75, 1], (big ? 240 : 60) * near * near, .1, 26); g.sound.play(big ? 'charged' : 'blast', big ? null : h); g.cam.shake(big ? .22 + ch * .12 : .035); if (big) { this.heat += 22 * ch + 6; P.vel.addScaledVector(dir, -5 * ch); g.fx.ring(h, 1.6 + ch, dir, [.5, 1, 2], .25); } else this.heat += 3.4 / (1 + g.save.up.weapons * .12); this.cool = .5; if (this.heat >= 100) { this.heat = 100; this.over = 1.7; this.cool = .2; g.sound.play('empty'); g.say('Emitters overheated.'); }
  }
  _cannon(dt, F) {
    const g = this.g, P = g.player; this.cannonT -= dt; const c = P.corePos(), dir = V().copy(this.aimPoint).sub(c).normalize(), h = g.col.ray(c, dir, 1100), L = h ? h.t : 1100, e = V().copy(c).addScaledVector(dir, L), k = smooth(0, .18, this.cannonT) * smooth(1.75, 1.62, this.cannonT); g.fx.beam(0, c, e, (.32 + Math.sin(g.time * 70) * .04) * (1 + k * .4), k * 1.1, [.6, 1.4, 3.6]); g.cam.shake(dt * 1.7); P.vel.addScaledVector(dir, -9 * dt); g.fx.add.spawn(0, c, P.vel, .05, .95, .6, .5, 1.1, 2.6, .8); g.fx.light(e, [.5, .8, 1], 900, .1, 60);
    this.ct = (this.ct || 0) - dt; const tick = this.ct < 0; if (tick) this.ct = .075; for (const t of this.targets()) { const q = Combat.c(t).sub(c), a = q.dot(dir); if (a < 0 || a > L + 8) continue; const off = q.addScaledVector(dir, -a).length(); if (off < (t.r || 2) + 1.6 && tick) { const p = V().copy(c).addScaledVector(dir, a); if (t.hit) t.hit(46 * P.dmg, p, 'player'); else this.hurtProp(t, 46 * P.dmg, p); g.fx.explosion(p, .5, V(), { noDebris: true }); } } for (const m of this.ms) if (m.team === 'enemy') { const q = V().copy(m.p).sub(c), a = q.dot(dir); if (a > 0 && a < L && q.addScaledVector(dir, -a).length() < 4) m.t = 0; }
    if (h && tick) { g.fx.sparks(e, 8, 22, [1.2, 2.4, 4.5], h.n); g.fx.smoke(e, 1, 2, [.4, .4, .4], 1.6); if (Math.random() < .3) g.fx.decal(e, 2.6, h.n, 1); if (Math.random() < .35) this.blast(e, 5, 30, 'player'); } void F;
  }
  _melee(F) {
    const g = this.g, P = g.player; this.meleeT = .30; let best = null, bd = 1e9; for (const e of this.targets()) { const t = Combat.c(e).sub(P.pos), d = t.length() - (e.r || 2), a = t.normalize().dot(F); if (d < 7 && a > -.2 && d < bd) { bd = d; best = e; } else if (d < 115 && a > .84 && d + (1 - a) * 200 < bd) { bd = d + (1 - a) * 200; best = e; } }
    P.anim.pSide *= -1; if (best && Combat.c(best).distanceTo(P.pos) - (best.r || 2) > 4.5) { P.rush = { e: best, t: 1.5 }; g.sound.play('ignite', P.pos); g.sound.play('whoosh', P.pos, 1.3); g.cam.kick = .9; P.iframes = .5; return; }
    const mv = P.anim.strike(), heavy = mv === 'kick' ? 1.7 : mv === 'upper' ? 1.3 : 1; this.meleeT = { cross: .27, hook: .29, upper: .36, kick: .60 }[mv]; g.sound.play('whoosh', P.pos, .6); if (P.mode !== 'ground') P.vel.addScaledVector(F, 14); else P.vel.addScaledVector(V(F.x, 0, F.z), 5); g.later({ cross: .13, hook: .15, upper: .19, kick: .26 }[mv], () => { const c = V().copy(P.pos).addScaledVector(F, 1.6).addScaledVector(UP, .4); if (best && !best.dead) this._strike(best, 78 * heavy, c, F); else for (const q of g.traffic.near(c, 3.5)) { this.blast(c, 4, 40, 'player'); break; } });
  }
  _strike(e, d, p, F) { const g = this.g, P = g.player; if (e.hit) { e.hit(d * P.dmg * P.meleeK, p, 'player'); if (!e.stat.ground && !e.parent) e.vel.addScaledVector(F, 55); else e.stun = .7; } else this.hurtProp(e, d * P.dmg * P.meleeK, p); g.sound.play('punch', p); g.cam.shake(.42); g.fx.sphere(p, 3.6, [.8, 1.1, 1.8], .25); g.fx.sparks(p, 28, 22, [3, 2, 1], F); g.fx.ring(p, 4, F, [.7, 1, 1.6], .25); g.hitstop(.055); }
  _rush(dt) {
    const g = this.g, P = g.player, r = P.rush, e = r.e; r.t -= dt; if (e.dead || r.t < 0) { P.rush = null; return; } const c = Combat.c(e), to = V().copy(c).sub(P.pos), d = to.length(); to.divideScalar(d || 1); P.mode = 'fly'; P.dir.lerp(to, 1 - Math.exp(-16 * dt)).normalize(); const sp = Math.max(120, (e.vel?.length() || 0) + 105, P.speed * .98), cur = Math.max(P.speed, 45); P.vel.copy(P.dir).multiplyScalar(damp(cur, sp, 12, dt)); P.iframes = Math.max(P.iframes, .12);
    if (d < (e.r || 2) + 2.6 + sp * dt) { P.rush = null; P.anim.punch = .92; this._strike(e, 150, V().copy(P.pos).addScaledVector(to, 1.2), to); if (e.dead) { P.vel.copy(to).multiplyScalar(60); g.style('FLYING TACKLE', 25); } else { P.vel.copy(to).multiplyScalar(-26).addScaledVector(UP, 12); P.mode = 'hover'; } this.meleeT = .2; }
  }
  _ram(P) { if (P.speed < 120 || !P.suit || P.rush) return; for (const e of this.enemies) if (!e.dead && !e.stat.ground && !e.parent && e.type !== 'leviathan') { const d = e.pos.distanceTo(P.pos); if (d < e.r + 1.8) { const n = V().copy(P.vel).normalize(); this._strike(e, P.speed * .55, V().copy(e.pos), n); if (!P.shield) P.hurt(7, e.pos); if (e.dead) this.g.style(P.speed > 343 ? 'SUPERSONIC RAM' : 'RAM', 40); P.iframes = .25; break; } } }

  _projectiles(dt, P) {
    const g = this.g, m4 = this._m, q = this._q, sc = V(); let n = 0; const out = [];
    for (const b of this.ps) {
      b.t -= dt; const sp = b.v.length(), d = V().copy(b.v).divideScalar(sp || 1), L = sp * dt; let hitT = L, he = null, hm = null, hp = false; const seg = c => { const t = clamp(V().copy(c).sub(b.p).dot(d), 0, L); return [t, V().copy(b.p).addScaledVector(d, t).distanceTo(c)]; };
      if (b.team === 'player') { for (const e of this.enemies) { if (e.dead) continue; const c = e.center(), [t, dd] = seg(c), R = e.r + (e.stat.boss ? 0 : 1.1) + b.s; if (dd < R && t <= hitT) { if (e.type === 'leviathan' && e.core && !e.core.dead) { /* hull shrugs shots off; parts are separate targets */ } hitT = Math.max(0, t - e.r * .5); he = e; } else if (dd < e.r + 9) e.threat = true; } for (const m of this.ms) if (m.team === 'enemy') { const [t, dd] = seg(m.p); if (dd < 3 && t < hitT) { hitT = t; hm = m; he = null; } } }
      else { const [t, dd] = seg(P.pos); if (dd < (P.shield ? 1.7 : 1.15) + b.s * .5 && P.suit) { hitT = t; hp = true; } else if (dd < 5 && !b.wh) { b.wh = 1; g.sound.play('whoosh', b.p, .4); } }
      const w = g.col.ray(b.p, d, hitT, false); let hn = null; if (w && w.t < hitT) { hitT = w.t; he = hm = null; hp = false; hn = w.n; } const e = V().copy(b.p).addScaledVector(d, hitT); if (!hn && e.y < height(e.x, e.z)) { hn = V(0, 1, 0); he = hm = null; hp = false; e.y = height(e.x, e.z); } let wet = false; if (!hn && e.y < waterAt(e.x, e.z)) { hn = V(0, 1, 0); wet = true; he = hm = null; }
      if (he || hm || hp || hn) { b.t = 0; if (he) he.hit(b.d, e, b.src || 'player'); if (hm) hm.t = 0; if (hp) P.hurt(b.d, V().copy(b.p).addScaledVector(d, -30)); if (hn && w?.box) this.hitBox(w.box, b.team === 'player' ? b.d : 0, e); const N = hn || V().copy(d).negate(); if (wet) { g.fx.spray(e, 6, 2, 5); g.water.ripple(e.x, e.z, .5); } else if (b.big || b.splash > 4) { g.fx.explosion(e, clamp(b.splash * .13, .5, 1.6), V(), { noDebris: !hn }); if (hn) g.fx.decal(e, b.splash * .6, N, 1); } else g.fx.impact(e, N, b.c); if (hn && !b.big && b.team === 'player' && Math.random() < .4) g.fx.decal(e, .7, N, .8); if (b.splash > 2) this.blast(e, b.splash, b.d * (he || hp ? .35 : .8), b.team, { skip: he }); }
      else { b.p.copy(e); if (b.t > 0) { q.setFromUnitVectors(this.Z, d); const l = b.s * (1 + sp * .004); this.bm.setMatrixAt(n, m4.compose(b.p, q, sc.set(b.s, b.s, l * 1.6))); this.bm.setColorAt(n, this._c.setRGB(...b.c)); n++; out.push(b); continue; } } this.pool.push(b);
    }
    this.ps = out; this.bm.count = n; if (n) { this.bm.instanceMatrix.needsUpdate = true; this.bm.instanceColor.needsUpdate = true; }
  }
  _missiles(dt, P) {
    const g = this.g, m4 = this._m, q = this._q, one = V(1, 1, 1); let n = 0; this.incoming = 0; this.nearest = 1e9; const out = [];
    for (const m of this.ms) {
      m.t -= dt; const en = m.team === 'enemy'; if (m.target && m.target.dead) m.target = null; let c = null; if (m.target === P) c = V().copy(P.pos).addScaledVector(P.vel, .25); else if (m.target) c = Combat.c(m.target).addScaledVector(m.target.vel || V(), .15); else if (!en && m.aim) c = m.aim; const age = 8 - m.t; const sp = Math.min(m.sp, m.v.length() + 260 * dt), dir = V().copy(m.v).normalize();
      if (c && age > (en ? .5 : .22)) { const to = V().copy(c).sub(m.p); const d = to.length(); to.divideScalar(d || 1); const a = dir.angleTo(to), st = Math.min(a, m.turn * (P.stealth < 1 && en ? P.stealth + .15 : 1) * dt * (d < 60 && !en ? 2.4 : 1)); if (a > 1e-4) dir.applyAxisAngle(V().crossVectors(dir, to).normalize(), st); if (!en && !m.target && d < 6) m.t = 0; if (en && m.target === P && d < 1600) { this.incoming++; this.nearest = Math.min(this.nearest, d); if (a > 1.9 && d < 60) m.target = null; } }
      m.v.copy(dir).multiplyScalar(sp); const L = sp * dt; let boom = m.t <= 0; const w = g.col.ray(m.p, dir, L, false); if (w) { boom = true; m.p.addScaledVector(dir, w.t - .2); if (w.box && !en) this.hitBox(w.box, m.d, m.p); } else m.p.addScaledVector(dir, L); const gy = Math.max(height(m.p.x, m.p.z), waterAt(m.p.x, m.p.z)); if (m.p.y < gy) { m.p.y = gy; boom = true; }
      if (en) { if (m.p.distanceTo(P.pos) < 3 + L * .5 && P.suit) boom = true; } else for (const e of this.enemies) if (!e.dead && e.center().distanceTo(m.p) < e.r + 1.5 + L * .5) { boom = true; break; }
      if ((m.tr -= dt) < 0) { m.tr = .018; const b = V().copy(m.p).addScaledVector(dir, -.7); g.fx.alpha.spawn(1, b, V(rand(-.6, .6), rand(-.6, .6), rand(-.6, .6)), 1.5, .28, 1.5, en ? .5 : .85, en ? .42 : .88, en ? .38 : .95, .5); g.fx.add.spawn(0, b, V().copy(m.v).multiplyScalar(.6), .09, .7, .2, en ? 4 : 1, en ? 1.2 : 2.2, en ? .3 : 5, 1); }
      if (boom) { g.fx.explosion(m.p, en ? .8 : 1.0, V(), { noDebris: false }); this.blast(m.p, en ? 6 : 9, m.d, m.team, { src: m.src }); if (gy === m.p.y) g.fx.decal(m.p, 3); continue; } q.setFromUnitVectors(this.Z, dir); if (n < 48) this.mm.setMatrixAt(n++, m4.compose(m.p, q, one)); out.push(m);
    }
    this.ms = out; this.mm.count = n; if (n) this.mm.instanceMatrix.needsUpdate = true;
  }
}
void TAU; void STATS;
