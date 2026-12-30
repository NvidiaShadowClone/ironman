// An empty suit with a mind of its own: stands guard where the pilot left it and flies in when called.
import * as THREE from 'three';
import { V, UP, clamp, damp, lerp, smooth, easeInOut, TAU } from '../util.js';
import { plant } from './clear.js';
import { SuitRig, JOINTS } from './suit.js';
import { Flame } from '../fx.js';

const E = new THREE.Euler(0, 0, 0, 'YXZ'), Q = new THREE.Quaternion(), FLY = { shoulderL: [.24, 0, .34], shoulderR: [.24, 0, -.34], elbowL: [-.16, 0, 0], elbowR: [-.16, 0, 0], ankleL: [.6, 0, 0], ankleR: [.6, 0, 0], hipL: [.04, 0, .03], hipR: [.04, 0, -.03], kneeL: [.1, 0, 0], kneeR: [.14, 0, 0], neck: [-.4, 0, 0], head: [-.5, 0, 0] };
export class Sentry {
  constructor(game, design, cols) {
    this.g = game; this.rig = new SuitRig(design, { physical: game.pipe.q.physical, cols }); this.design = design; this.root = this.rig.root; this.root.rotation.order = 'YXZ'; this.rig.setAssembly(1); if (this.rig.pilot) this.rig.under.length = 0, this.root.remove(this.rig.pilot);
    this.pos = V(); this.yaw = 0; this.open = 0; this.want = 0; this.k = 0; this.fly = null; this.rest = {}; const g = { value: this.rig.glow }, t = { value: this.rig.tail }, A = this.rig.anchors;
    this.flames = ['L', 'R'].map(s => new Flame(this.rig.j['ankle' + s], [A.boots[0][0] * (s === 'L' ? 1 : -1), A.boots[0][1], A.boots[0][2]], .036, [0, 0, 0], g, t)).concat([1, -1].map(m => new Flame(this.rig.j.chest, [A.back[0] * m, A.back[1], A.back[2]], A.back[3], [A.backRot[0], 0, A.backRot[2] * m], g, t))); game.pipe.scene.add(this.root);
  }
  /** Take over the exact pose and place of another rig. */
  copy(rig, pos, yaw) { for (const n of JOINTS) { this.rig.j[n].quaternion.copy(rig.j[n].quaternion); this.rest[n] = rig.j[n].quaternion.clone(); } this.root.position.copy(rig.root.position); this.root.quaternion.copy(rig.root.quaternion); this.lift = rig.root.position.y - pos.y; this.pos.copy(pos); this.yaw = yaw; }
  goTo(p, yaw, o = {}) { const a = this.pos.clone(), d = a.distanceTo(p); this.emb = null; this.air = !!o.air; this.fly = { a, b: p.clone(), yaw, t: 0, d: clamp(d / 75, 1.0, 3.6), h: o.h ?? clamp(d * .22, 5, 60) }; if (o.air) this.fly.b.y += .22; this.want = 0; this.g.sound.play('ignite', this.pos); this.g.fx.dust(V(a.x, a.y - 1, a.z), 1, 10, 7); }
  /** Used by the mid-air change: fly under direct control, holding the flight pose. */
  glide(dt, pos, quat, th, open) { this.root.visible = true; this.root.position.copy(pos); this.root.quaternion.copy(quat); this.pos.copy(pos); this.open = open; for (const n of JOINTS) { const p = FLY[n]; this.rig.j[n].quaternion.slerp(p ? Q.setFromEuler(E.set(p[0], p[1], p[2])) : Q.identity(), 1 - Math.exp(-6 * dt)); } this.rig.setOpen(open, 0, .25); this.flames.forEach((f, i) => f.set(i < 2 && this.rig.mat.userData.u.uPart?.value > 1.5 ? 0 : th, .15 + th * .8)); this.rig.mat.userData.u.uGlowI.value = 1; }
  /** Close in on the pilot, who stands still: the open suit steps (or drifts) forward and takes up exactly the pilot's pose. */
  embrace(rig, pos, yaw, k, walk) {
    if (!this.emb) this.emb = { a: this.pos.clone(), y: this.yaw, l: this.lift, q: Object.fromEntries(JOINTS.map(n => [n, this.rig.j[n].quaternion.clone()])) }; const E1 = this.emb, u = easeInOut(k), m = smooth(.35, 1, k), st = walk ? Math.sin(Math.PI * Math.min(1, k * 1.1)) : 0, ph = k * TAU; this.pos.lerpVectors(E1.a, pos, u); this.yaw = E1.y + Math.atan2(Math.sin(yaw - E1.y), Math.cos(yaw - E1.y)) * smooth(0, .7, k);
    for (const n of JOINTS) { const j = this.rig.j[n].quaternion.copy(E1.q[n]); if (st > .01) { const s = n.endsWith('L') ? 1 : -1, o = Math.sin(ph) * s; if (/^hip/.test(n)) j.multiply(Q.setFromEuler(E.set(-.42 * o * st, 0, 0))); else if (/^knee/.test(n)) j.multiply(Q.setFromEuler(E.set(Math.max(0, Math.cos(ph) * s) * .62 * st, 0, 0))); } j.slerp(rig.j[n].quaternion, m); }
    this.root.quaternion.setFromEuler(E.set(0, this.yaw, 0)).slerp(rig.root.quaternion, m); this.root.position.copy(this.pos); this.root.updateWorldMatrix(true, true); const l = plant(this.rig, pos.y - 1.012 + .006, false); this.root.position.y += lerp(E1.l + (walk ? 0 : E1.a.y - pos.y) * 0, l, walk ? 1 : smooth(.2, .9, k)); this.air = !walk && k < .8;
  }
  update(dt) {
    this.open = damp(this.open, this.want, 3.2, dt); if (Math.abs(this.open - this.want) < .004) this.open = this.want; const f = this.fly; let th = 0;
    if (f) {
      f.t = Math.min(1, f.t + dt / f.d); const u = easeInOut(f.t), was = this.pos.clone(); this.pos.lerpVectors(f.a, f.b, u); this.pos.y += Math.sin(Math.PI * Math.min(1, f.t * 1.04)) * f.h; const v = V().copy(this.pos).sub(was).divideScalar(Math.max(dt, 1e-3)), sp = Math.hypot(v.x, v.z); this.k = damp(this.k, smooth(8, 45, sp), 7, dt); if (sp > 4 && f.t < .8) this.yaw = Math.atan2(v.x, v.z); else this.yaw += Math.atan2(Math.sin(f.yaw - this.yaw), Math.cos(f.yaw - this.yaw)) * (1 - Math.exp(-7 * dt)); th = .9;
      this.root.quaternion.setFromEuler(E.set(this.k * 1.15, this.yaw, 0)); this.root.position.copy(this.pos); this.root.position.y += this.lift * (1 - this.k); if (this.air && f.t > .80) this.want = 1; if (f.t >= 1) { this.fly = null; this.k = 0; this.yaw = f.yaw; this.root.quaternion.setFromEuler(E.set(0, this.yaw, 0)); if (!this.air) this.g.sound.play('land', this.pos, .5); this.g.fx.dust(V(this.pos.x, this.pos.y - 1, this.pos.z), .4, 6, 4, undefined, .5); if (!this.air) this.g.cam.shake(.22); }
      for (const n of JOINTS) { const p = FLY[n]; if (!this.rest[n]) continue; this.rig.j[n].quaternion.copy(this.rest[n]).slerp(p ? Q.setFromEuler(E.set(p[0], p[1], p[2])) : Q.identity(), Math.max(this.k, smooth(0, .15, f.t) * smooth(1, .85, f.t) * .8)); }
    }
    if (!f && this.air) { th = .5; if (!this.emb) { this.root.position.copy(this.pos); this.root.position.y += this.lift + Math.sin(this.g.time * 5) * .012; } }
    this.rig.setOpen(this.open, 0, th * .8); for (const x of this.flames) x.set(th * (1 + Math.random() * .1), .2 + th * .5); this.rig.mat.userData.u.uGlowI.value = .55 + th * .5 + Math.sin(this.g.time * 2) * .1; void lerp; void UP;
  }
  dispose() { this.g.pipe.scene.remove(this.root); this.rig.dispose(); }
}
