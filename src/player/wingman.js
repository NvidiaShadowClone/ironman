// Rook: an AI pilot in a second suit. Flies formation, lands beside you, and fights what you fight.
import * as THREE from 'three';
import { V, UP, clamp, damp, lerp, smooth, rand, wrapPi, pick } from '../util.js';
import { height, waterAt } from '../world/terrain.js';
import { SuitRig, DESIGNS } from './suit.js';
import { MODELS } from './model.js';
import { Animator } from './anim.js';
import { plant } from './clear.js';
import { Flame } from '../fx.js';
import { Combat } from '../combat/combat.js';

const FEET = 1.012, E = new THREE.Euler(0, 0, 0, 'YXZ'), Q = new THREE.Quaternion(), SAY = {
  join: ['Rook here. I have your wing.', 'Rook on station. Lead the way.', 'Good to see you up here. Forming up.'], kill: ['Splash one.', 'That one is down.', 'Got him.', 'Scratch another.'], attack: ['Weapons free. Going in.', 'Engaging.'], form: ['Back on your wing.', 'Forming up.'],
  leave: ['Heading home. Call if you need me.'], boss: ['That is a big one. Keep moving.', 'I will draw its fire. Hit the weak spots.'], hurt: ['You are taking a beating. Get some distance.', 'Watch your armour.'], swap: ['Now that is a wardrobe.', 'Show-off.'], land: ['Quiet down here.', 'Taking a breather?'], sight: ['Contacts ahead.', 'I see them. Say the word.'],
};
// the wingman's own livery, so the two suits never get mixed up
const LIVERY = { strider: ['#5c97b4', '#5a6270', '#c4c2bc', '#59d8ff'], crimson7: ['#24364f', '#c4ccd6', '#8f959c', '#8fdcff'], gilded42: ['#24364f', '#c4ccd6', '#8f959c', '#a6e4ff'], vanguard: ['#3d5a72', '#d9dfe6', '#1c9fb8', '#59e0ff'] };

export class Wingman {
  constructor(g) { this.g = g; this.on = false; this.mode = 'fly'; this.pos = V(); this.vel = V(); this.dir = V(0, 0, 1); this.yaw = 0; this.bodyYaw = 0; this.bodyPitch = 0; this.bank = 0; this.lean = 0; this.flyW = 1; this.orders = 'attack'; this.tgt = null; this.think = 0; this.side = -1; this.hand = 1; this.fire = 1; this.burst = 0; this.said = 0; this.t = 0; this.aim = 0; this.thrust = 0; this.brake = 0; this.trail = V(); this.pv = V(); this.kills = 0; this.landT = 0; }
  get name() { return 'ROOK'; }
  _pick() { const worn = this.g.save.design; for (const id of ['strider', 'crimson7', 'gilded42', 'vanguard']) { const d = DESIGNS.find(q => q.id === id); if (id !== worn && (!d.model || MODELS[d.model]?.state === 'ready')) return d; } return DESIGNS.find(d => d.id === 'vanguard'); }
  _build() {
    const d = this._pick(); if (this.rig && this.rig.design === d) return; const g = this.g; if (this.rig) { g.pipe.scene.remove(this.root); this.rig.dispose(); }
    this.rig = new SuitRig(d, { physical: g.pipe.q.physical, cols: LIVERY[d.id] || d.cols }); this.root = this.rig.root; this.root.rotation.order = 'YXZ'; this.rig.setAssembly(1); if (this.rig.pilot) { this.root.remove(this.rig.pilot); this.rig.under.length = 0; } this.anim = new Animator(this.rig); this.anim.stepCb = f => { if (this.mode === 'ground' && this.root.visible) this.g.sound.play('step', this.pos, .5 + f * .4); };
    const A = this.rig.anchors, gl = { value: this.rig.glow }, tl = { value: this.rig.tail }, F = (j, p, r, q = [0, 0, 0]) => new Flame(this.rig.j[j], p, r, q, gl, tl); this.flames = [1, -1].map(m => F(m > 0 ? 'ankleL' : 'ankleR', [A.boots[0][0] * m, A.boots[0][1], A.boots[0][2]], .036)).concat([1, -1].map(m => F('chest', [A.back[0] * m, A.back[1], A.back[2]], A.back[3], [A.backRot[0], 0, A.backRot[2] * m])));
    if (!this.tr) this.tr = [0, 1].map(() => g.fx.trail({ n: 34, width: .12, life: .40 })); g.pipe.scene.add(this.root);
  }
  talk(k, gap = 14, force) { if (!force && this.g.time - this.said < gap) return; this.said = this.g.time; this.g.sound.say(pick(SAY[k]), false, this.name); }
  /** Drop in from behind the pilot. */
  join(quiet) {
    if (this.on) { this.order('form'); return; } this._build(); const P = this.g.player, F = V(Math.sin(P.yaw), 0, Math.cos(P.yaw)), R = V(-F.z, 0, F.x); this.pos.copy(P.pos).addScaledVector(F, -150).addScaledVector(R, 50).addScaledVector(UP, 60); this.pos.y = Math.max(this.pos.y, height(this.pos.x, this.pos.z) + 40); this.vel.copy(P.vel).addScaledVector(F, 60); this.dir.copy(F); this.bodyYaw = P.yaw; this.mode = 'fly'; this.on = true; this.gone = 0; this.tgt = null; this.root.visible = true; if (!quiet) this.talk('join', 0, true); this.g.hud.toast('ROOK ON YOUR WING', 'N: attack or form up, hold N: send home');
  }
  leave() { if (!this.on || this.gone) return; this.gone = .01; this.tgt = null; this.mode = 'fly'; this.talk('leave', 0, true); }
  order(o) { if (!this.on) { this.join(); return; } this.orders = o; this.tgt = null; this.think = 0; this.talk(o, 0, true); this.g.hud.toast(o === 'attack' ? 'ROOK: WEAPONS FREE' : 'ROOK: FORM UP'); }
  remove() { this.on = false; if (this.root) this.root.visible = false; for (const t of this.tr || []) t.clear(); }
  center(o = V()) { return o.copy(this.pos); }
  scored(e) { this.kills++; if (!e.stat.boss) this.talk('kill', 7); }

  update(dt, inp, ctl) {
    const g = this.g, P = g.player; if (ctl && inp) { if (inp.on('KeyN')) { if ((this.hold = (this.hold || 0) + dt) > .65 && this.hold < 9) { this.hold = 9; this.leave(); } } else { if (this.hold > 0 && this.hold < 9) this.order(this.on ? this.orders === 'attack' ? 'form' : 'attack' : 'form'); this.hold = 0; } }
    if (!this.on) return; this.t += dt; const far = this.pos.distanceTo(P.pos); if (this.gone) { if ((this.gone += dt) > 9 || far > 1200) { this.remove(); return; } } else if (far > 1700) { const F = V(Math.sin(P.yaw), 0, Math.cos(P.yaw)); this.pos.copy(P.pos).addScaledVector(F, -240).addScaledVector(UP, 50); this.vel.copy(P.vel); this.mode = 'fly'; }
    this._brain(dt, P, far); if (this.mode === 'ground') this._walk(dt, P); else this._air(dt, P, far); this._guns(dt, P); this._pose(dt, P); if (P.suit && P.armor < P.maxArmor * .3 && P.lastHurt < 2) this.talk('hurt', 40);
  }
  _brain(dt, P, far) {
    if ((this.think -= dt) > 0) return; this.think = .4; const g = this.g, cb = g.combat; if (this.tgt && (this.tgt.dead || this.tgt.untarget || far > 650)) this.tgt = null; let best = null, bd = 1e9, seen = 0;
    if (!this.gone && P.suit) for (const e of cb.enemies) { if (e.dead || e.untarget || e.armoured?.()) continue; const d = e.pos.distanceTo(P.pos); if (d < 1000) seen++; if (d > (P.speed > 90 ? 420 : 800)) continue; const s = d * .6 + e.pos.distanceTo(this.pos) * .4 - (e === cb.focus ? 160 : 0) - (e === this.tgt ? 60 : 0); if (s < bd) { bd = s; best = e; } }
    if (seen && !this.seen) this.talk(best?.stat.boss ? 'boss' : 'sight', 18); this.seen = seen; this.tgt = this.orders === 'attack' ? best : best && best.pos.distanceTo(this.pos) < 320 ? best : null;
    if (this.tgt) { const c = Combat.c(this.tgt), d = V().copy(c).sub(this.pos), L = d.length(); this.los = !g.col.ray(this.pos, d.divideScalar(L || 1), Math.max(0, L - (this.tgt.r || 2) - 2), true); }
    // land with the pilot, take off with the pilot
    const calm = P.mode === 'ground' && !this.tgt && !this.gone, spot = V().copy(P.pos).addScaledVector(this._right(P), 3.4 * this.side); this.spot = spot; spot.y = g.col.ground(spot.x, spot.z, P.pos.y + .8) + FEET; const ok = Math.abs(spot.y - P.pos.y) < 1.6 && spot.y - FEET > waterAt(spot.x, spot.z) && !g.col.sphere(V().copy(spot), .5, V());
    if (!ok && calm) this.side *= -1; if (calm && ok && far < 70 && this.mode !== 'ground') this.mode = 'land'; else if (!calm && this.mode === 'ground' || this.mode === 'land' && !calm || this.mode === 'ground' && (far > 60 || Math.abs(P.pos.y - this.pos.y) > 6)) { if (this.mode === 'ground') { this.anim.play('launch'); g.sound.play('ignite', this.pos); g.fx.dust(V(this.pos.x, this.pos.y - 1, this.pos.z), 1, 9, 7); this.vel.y = 14; } this.mode = 'fly'; }
    if (this.mode === 'fly' && P.flying && !this.tgt) { const h = g.col.ray(P.pos, V().copy(this._right(P)).multiplyScalar(this.side), 13, true); if (h) this.side *= -1; }
  }
  _right(P) { return V(-Math.cos(P.yaw), 0, Math.sin(P.yaw)); }
  _air(dt, P, far) {
    const g = this.g, sp = this.vel.length(), T = this.tgt && this.orders === 'attack' ? this.tgt : null, goal = V(), gv = V(); let hard = 1;
    if (this.gone) { goal.copy(this.pos).addScaledVector(V(P.pos.x > 0 ? -1 : 1, .5, .4), 400); gv.set(0, 0, 0); }
    else if (this.mode === 'land') { goal.copy(this.spot); goal.y += clamp(Math.hypot(this.pos.x - this.spot.x, this.pos.z - this.spot.z) * .5 - .2, 0, 12); if (this.pos.distanceTo(this.spot) < 1.1) { this.mode = 'ground'; this.pos.y = this.spot.y; this.vel.set(0, 0, 0); this.landT = .2; this.anim.play('touchdown'); g.sound.play('land', this.pos, .3); g.fx.dust(V(this.pos.x, this.pos.y - 1, this.pos.z), .7, 6, 4, undefined, .8); this.talk('land', 90); return; } }
    else if (T) { const c = Combat.c(T), R = T.stat.boss ? 120 : 62 + T.r * 3; this.orb = (this.orb ?? rand(6)) + dt * .55; goal.set(c.x + Math.cos(this.orb) * R, c.y + 16 + Math.sin(this.orb * 1.7) * 14, c.z + Math.sin(this.orb) * R); gv.copy(T.vel || gv); }
    else { const F = P.mode === 'fly' ? P.dir : V(Math.sin(P.yaw), 0, Math.cos(P.yaw)), wide = 6.5 + smooth(60, 330, P.speed) * 5; goal.copy(P.pos).addScaledVector(this._right(P), wide * this.side).addScaledVector(F, P.mode === 'fly' ? 5 + P.speed * .012 : 1.5).addScaledVector(UP, .7 + Math.sin(this.t * .8) * .5); gv.copy(P.vel); hard = 1.4; }
    const to = goal.sub(this.pos), D = to.length(), vmax = Math.max(130, P.vBoost * 1.12, P.speed * 1.25), close = Math.min(vmax, D * (D > 60 ? 1.1 : 1.8)); const want = to.divideScalar(D || 1).multiplyScalar(close).add(gv); if (want.length() > vmax) want.setLength(vmax);
    // stay out of hills, water and walls
    const la = clamp(sp * .7, 8, 160), nx = this.pos.x + this.vel.x / (sp || 1) * la, nz = this.pos.z + this.vel.z / (sp || 1) * la, fl = Math.max(height(this.pos.x, this.pos.z), height(nx, nz), waterAt(nx, nz)), low = this.mode === 'land' ? .6 : 5, need = fl + low - this.pos.y; if (need > 0) want.y = Math.max(want.y, Math.min(140, need * 2.4 + 6));
    if ((this.ray = (this.ray || 0) - dt) < 0) { this.ray = .16; const h = sp > 6 && this.mode !== 'land' ? g.col.ray(this.pos, V().copy(this.vel).divideScalar(sp), la, false) : null; this.av = h ? V().copy(h.n).multiplyScalar(60).addScaledVector(UP, 60) : null; } if (this.av) want.add(this.av);
    const acc = want.sub(this.vel).multiplyScalar(2.4 * hard), mx = 150 + P.speed * .5; if (acc.length() > mx) acc.setLength(mx); this.vel.addScaledVector(acc, dt); this.pos.addScaledVector(this.vel, dt); const n = V(); if (g.col.sphere(this.pos, .85, n)) { n.normalize(); const vn = this.vel.dot(n); if (vn < 0) this.vel.addScaledVector(n, -vn * 1.1); } const gy = Math.max(height(this.pos.x, this.pos.z), waterAt(this.pos.x, this.pos.z)) + .7; if (this.pos.y < gy) { this.pos.y = gy; this.vel.y = Math.max(0, this.vel.y); }
    this.acc = acc; const s2 = this.vel.length(); if (s2 > 14) this.dir.lerp(V().copy(this.vel).divideScalar(s2), 1 - Math.exp(-7 * dt)).normalize(); void far;
  }
  _walk(dt, P) {
    const to = V(this.spot.x - this.pos.x, 0, this.spot.z - this.pos.z), d = to.length(), go = this.moving ? d > 1.2 : d > 4.5; this.moving = go; const v = go ? Math.min(P.speed > 9 ? 16 : 7, 1.6 + d * .9) : 0; to.divideScalar(d || 1); this.vel.x = damp(this.vel.x, to.x * v, 7, dt); this.vel.z = damp(this.vel.z, to.z * v, 7, dt); this.vel.y = 0; this.pos.addScaledVector(this.vel, dt); this.pos.y -= .3; this.g.col.sphere(this.pos, .5, V()); this.pos.y += .3; const g = this.g.col.ground(this.pos.x, this.pos.z, this.pos.y - FEET, .65); if (g < this.pos.y - FEET - 1.4) { this.mode = 'fly'; return; } this.pos.y = damp(this.pos.y, g + FEET, 20, dt); this.landT = Math.max(0, this.landT - dt);
  }
  _guns(dt, P) {
    const T = this.tgt, g = this.g; let a = 0; if (T && this.los && P.suit) { const c = Combat.c(T), d = c.distanceTo(this.pos); if (d < 420) { a = 1; this.aimAt = c; this.fire -= dt; if (this.fire < 0 && this.burst <= 0) { this.burst = 5; this.bt = 0; }
      if (this.burst > 0 && (this.bt -= dt) < 0) { this.bt = .13; if (--this.burst <= 0) this.fire = rand(.7, 1.5); this.hand *= -1; const S = this.hand > 0 ? 'L' : 'R', A = this.rig.anchors.hand, m = this.rig.j['wrist' + S].localToWorld(V(A[0] * this.hand, A[1], A[2])), lead = V().copy(c).addScaledVector(T.vel || V(), d / 600); lead.x += rand(-1, 1) * d * .012; lead.y += rand(-1, 1) * d * .012; lead.z += rand(-1, 1) * d * .012; const dir = lead.sub(m).normalize(); g.combat.projectile(m, dir.clone().multiplyScalar(620).add(this.vel), 9 * (1 + g.save.up.weapons * .15), 'player', { size: .10, splash: 1.5, col: [.6, 3.2, 3.4], src: 'wing' }); this.anim['recoil' + S] = .8; g.fx.glow(m, .6, [.7, 2.6, 2.8], .07); g.sound.play('blast', m, .5); }
      this.mt = (this.mt ?? 6) - dt; if (this.mt < 0 && d > 60) { this.mt = rand(9, 14); for (let i = 0; i < 2; i++) { const m = g.combat.missile(V().copy(this.pos).addScaledVector(UP, .6), V().copy(dirTo(this.pos, c)).multiplyScalar(60).addScaledVector(UP, 18).add(this.vel), T, 'player', { dmg: 34 }); m.src = 'wing'; } } } }
    this.aim = damp(this.aim, a, 9, dt);
  }
  _pose(dt, P) {
    const g = this.g, S = this.vel.length(), gr = this.mode === 'ground', fast = !gr && S > 24 && !(this.aim > .4 && S < 60), rig = this.rig, dC = this.pos.distanceTo(g.pipe.camera.position); this.root.visible = dC < 900; if (rig.skin) rig.skin.castShadow = dC < 160; this.flyW = damp(this.flyW, fast ? 1 : 0, 5, dt);
    const wantYaw = this.aim > .4 && this.aimAt ? Math.atan2(this.aimAt.x - this.pos.x, this.aimAt.z - this.pos.z) : gr ? S > .8 ? Math.atan2(this.vel.x, this.vel.z) : Math.atan2(P.pos.x - this.pos.x, P.pos.z - this.pos.z) + (this.side > 0 ? .5 : -.5) : fast ? Math.atan2(this.dir.x, this.dir.z) : P.yaw, dy = wrapPi(wantYaw - this.bodyYaw); this.bodyYaw = wrapPi(this.bodyYaw + dy * (1 - Math.exp(-(fast ? 9 : 5) * dt)));
    this.bodyPitch = damp(this.bodyPitch, fast ? Math.asin(clamp(this.dir.y, -1, 1)) : 0, 8, dt); const lat = this.acc && !gr ? V().copy(this.acc).applyAxisAngle(UP, -this.bodyYaw) : V(); this.bank = damp(this.bank, fast ? clamp(-lat.x * .016, -1.2, 1.2) : 0, 4, dt); const loc = V().copy(this.vel).applyAxisAngle(UP, -this.bodyYaw); this.lean = damp(this.lean, gr ? clamp(S * .016, 0, .24) : fast ? lerp(.80, 1.24, smooth(60, 340, S)) : clamp(loc.z * .016, -.4, .7), 6, dt);
    this.root.quaternion.setFromEuler(E.set(-this.bodyPitch, this.bodyYaw, 0)); this.root.quaternion.multiply(Q.setFromEuler(E.set(0, 0, this.bank * 1.1 + (gr || fast ? 0 : clamp(-loc.x * .014, -.4, .4))))); this.root.quaternion.multiply(Q.setFromEuler(E.set(this.lean, 0, 0))); this.root.position.copy(this.pos);
    this.trail.x = damp(this.trail.x, clamp(lat.x * .008, -1, 1), 4, dt); const b = smooth(110, 260, S) * this.flyW, look = gr && S < .8 ? [wrapPi(Math.atan2(P.pos.x - this.pos.x, P.pos.z - this.pos.z) - this.bodyYaw), 0] : null;
    if (dC < 420) this.anim.update(dt, { base: { idle: gr ? 1 : 0, hover: gr ? 0 : 1 - this.flyW, fly: gr ? 0 : this.flyW * (1 - b), boost: gr ? 0 : b }, run: gr ? smooth(.4, 2, S) : 0, speed: S, bank: this.bank * this.flyW, trail: this.trail, fly: this.flyW, aimL: this.aim > .3 && this.burst > 0 ? 1 : this.aim * .6, aimR: this.aim > .3 ? 1 : 0, aimDir: this.aimAt ? dirTo(this.pos, this.aimAt) : this.dir, thrust: this.thrust, brake: 0, grounded: gr, look, rate: 10 });
    this.root.updateWorldMatrix(true, true); if (gr) this.root.position.y += clamp(plant(rig, this.pos.y - FEET + .006, this.landT > 0) + (this.anim.bob || 0) * .6, -.6, .5);
    this.thrust = damp(this.thrust, gr ? 0 : fast ? .6 + b * .5 : .45, 7, dt); const T = this.thrust; this.flames.forEach((f, i) => f.set(i < 2 ? T : fast ? T : T * .5, .08 + T * (.4 + b * 1.4))); rig.setOpen(0, 0, gr ? 0 : .12 + Math.abs(this.bank) * .3); rig.setEnv(P.rig.env); rig.showPods?.(0); const mu = rig.mat.userData.u; mu.uGlowI.value = 1 + T * .2; if (mu.uJet) mu.uJet.value.w = T * 1.6 * this.flyW;
    const tk = this.flyW * smooth(70, 260, S) * .5; ['ankleL', 'ankleR'].forEach((k, i) => { this.tr[i].tint(rig.glow, rig.tail); this.tr[i].push(rig.j[k].localToWorld(V(0, -.1, 0)), this.root.visible ? tk : 0, dt); });
  }
}
function dirTo(a, b) { return V().copy(b).sub(a).normalize(); }
