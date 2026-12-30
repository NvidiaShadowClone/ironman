// First-person body: a steady eye, and the suit's own arms posed in view space with two-bone IK.
// The same skinned mesh is used for both views, so plates, damage, glow and jets always match.
import * as THREE from 'three';
import { V, UP, clamp, damp, lerp, smooth } from '../util.js';
import { CHAIN } from './clips.js';

// Hand targets in view space for the left hand (x outward, y up, z forward): position, finger direction, palm normal, finger curl.
const H = {
  idle: [[.27, -.335, .50], [-.12, -.10, .98], [-.80, -.58, -.10], .62],
  run: [[.25, -.30, .47], [-.22, .30, .93], [-.96, -.10, -.18], 1.35],
  hover: [[.41, -.325, .50], [.34, .10, .93], [.10, -.99, .06], .06],
  fly: [[.44, -.345, .47], [.30, -.42, .86], [-.10, -.80, -.55], .22],
  boost: [[.52, -.52, .30], [.10, -.30, .95], [-.60, -.75, -.20], 1.2],
  brake: [[.27, -.13, .47], [.24, .86, .44], [.02, -.44, .90], .02],
  aim: [[.175, -.150, .50], [.16, .86, .46], [-.03, -.46, .89], .14],
  fist: [[.20, -.20, .40], [-.12, .16, .98], [-.55, -.83, 0], 1.75],
  punch: [[.045, -.085, .74], [-.05, .04, 1], [-.12, -.99, 0], 1.75],
  hook: [[-.10, -.07, .58], [-.66, .10, .74], [-.06, -.99, 0], 1.75],
  upper: [[.07, .04, .54], [-.08, .86, .50], [-.05, .48, -.87], 1.75],
  shield: [[.02, -.175, .44], [-.86, .28, .42], [-.40, -.12, -.90], 1.6],
  cannon: [[.40, -.33, .40], [.10, .20, .97], [-.80, -.60, 0], 1.5],
  slam: [[.25, .02, .40], [-.10, .62, .78], [-.50, .30, -.40], 1.55],
  land: [[.15, -.33, .55], [-.10, -.95, .28], [-.30, -.10, -.95], 1.5],
  open: [[.36, -.15, .56], [.14, .26, .95], [-.30, .90, -.28], .08],
  carry: [[.20, -.30, .48], [-.30, .10, .95], [-.20, .97, -.10], .35],
};
const _m = new THREE.Matrix4(), _n = new THREE.Matrix4(), _q = new THREE.Quaternion(), _p = new THREE.Quaternion(), X = V(1, 0, 0), IDENT = new THREE.Quaternion();
/** Rotation that carries the orthonormalised pair (a, b) onto (c, d). */
const basis = (m, a, b) => { const x = V().copy(a).normalize(), z = V().crossVectors(x, b).normalize(), y = V().crossVectors(z, x); return m.makeBasis(x, y, z); };
const align = (o, a, b, c, d) => { basis(_m, a, b).transpose(); basis(_n, c, d); return o.setFromRotationMatrix(_n.multiply(_m)); };

export class FirstPerson {
  constructor(P) {
    this.P = P; this.eye = V(); this.quat = new THREE.Quaternion(); this.on = false; this.w = 0; this.sway = V(); this.swV = V(); this.push = V(); this.off = V(); this.offV = V(); this.wall = 0; this.dip = 0; this.dipV = 0; this.helm = 0; this.helmOff = new THREE.Vector2(); this.saved = null; this.t = 0; this.lv = V(); this.lastYaw = 0; this.lastPitch = 0;
    this.hand = [1, -1].map(m => ({ m, S: m > 0 ? 'L' : 'R', p: V(m * .3, -.6, .3), f: V(0, 0, 1), n: V(-m, 0, 0), curl: .5, rec: 0 }));
  }
  /** Give the arms back to the body animation. */
  release() { if (!this.saved) return; const j = this.P.rig.j; this.P.rig.thumb?.('L', 0); this.P.rig.thumb?.('R', 0); for (const S of ['L', 'R']) j['shoulder' + S].position.copy(this.saved[S]); this.saved = null; }
  kick(side, k = 1) { this.hand[side === 'L' ? 0 : 1].rec = Math.min(1.5, k); }

  /** Eye position and view rotation, free of the limb animation so the picture stays calm. */
  _head(dt) {
    const P = this.P, a = P.anim, rig = P.rig, L = rig.layout, gr = P.mode === 'ground', suit = P.suit || P.asm; this.t += dt;
    const eyeY = rig.M && suit ? rig.M.H.anchors.eye[1] : suit ? .80 : rig.pilot ? .67 : .78, lean = V(0, eyeY - .02, suit ? .13 : .10); void L;
    const q = _q.setFromEuler(new THREE.Euler(-P.bodyPitch, P.bodyYaw, 0, 'YXZ')); _p.setFromAxisAngle(X, clamp(P.lean, -.4, 1.5) * (P.flyW > .02 ? 1 : .35)); lean.applyQuaternion(q.multiply(_p));
    const sp = Math.hypot(P.vel.x, P.vel.z), run = gr ? smooth(.4, 6, sp) : 0, ph = a.ph; this.run = damp(this.run || 0, run, 9, dt);
    // a landing pushes the head down on a spring
    this.dipV += ((-(P.landK || 0) * .34 - (P.landT > .02 && P.landT < .2 ? .06 : 0) - this.dip) * 150 - this.dipV * 17) * Math.min(dt, .03); this.dip += this.dipV * Math.min(dt, .03);
    const bobY = -Math.abs(Math.cos(ph)) * .040 * this.run + Math.sin(this.t * 1.6) * .004, bobX = Math.sin(ph) * .020 * this.run, yaw = P.yaw, R = V(-Math.cos(yaw), 0, Math.sin(yaw));
    this.eye.copy(P.pos).add(lean).addScaledVector(R, bobX); this.eye.y += bobY + this.dip + clamp(a.root[0] || 0, -.6, .2) * (gr ? 1 : 0);
    const loc = V().copy(P.vel).applyAxisAngle(UP, -yaw), strafe = clamp(-loc.x * (gr ? .0035 : .0016), -.05, .05); this.tilt = damp(this.tilt || 0, strafe, 7, dt); const rollT = P.rollT > 0 ? P.rollDir * Math.sin(Math.PI * (1 - P.rollT / .62)) * .62 : 0;   // a tilt instead of a full turn: easier on the stomach
    const roll = -P.bank * P.flyW * .42 + this.tilt + Math.sin(ph) * .008 * this.run + rollT, pit = P.pitch - this.dip * .22 + Math.cos(ph * 2) * .004 * this.run;
    this.quat.setFromEuler(new THREE.Euler(-pit, yaw, 0, 'YXZ')).multiply(_p.setFromAxisAngle(V(0, 0, 1), roll));
  }
  update(dt, on) {
    const P = this.P; this.release(); this._head(dt); this.on = on;
    // inertia of the hands and helmet against the turning head
    const h = Math.min(dt, .033), dy = Math.atan2(Math.sin(P.yaw - this.lastYaw), Math.cos(P.yaw - this.lastYaw)) / Math.max(dt, .001), dp = (P.pitch - this.lastPitch) / Math.max(dt, .001); this.lastYaw = P.yaw; this.lastPitch = P.pitch;
    const acc = V().copy(P.vel).sub(this.lv).divideScalar(Math.max(dt, .001)); this.lv.copy(P.vel); acc.applyQuaternion(_q.copy(this.quat).invert()); if (acc.length() > 90) acc.setLength(90); this.push.lerp(acc, 1 - Math.exp(-7 * dt));
    const want = V(clamp(-dy * .016, -.075, .075) - this.push.x * .0007, clamp(-dp * .014, -.06, .06) - this.push.y * .0008, -this.push.z * .0010); this.offV.addScaledVector(want.sub(this.off), 120 * h).multiplyScalar(Math.exp(-15 * h)); this.off.addScaledVector(this.offV, h);
    this.helmOff.set(damp(this.helmOff.x, clamp(dy * .007 + this.push.x * .0004, -.045, .045), 9, dt), damp(this.helmOff.y, clamp(-dp * .008 - this.push.y * .0006 + this.dip * .10, -.06, .05), 9, dt));
    if (!on) { this.w = 0; return; }
    const cb = P.g.combat, a = P.anim, busy = a.playing('emote') || a.playing('climbIn'), down = P.mode === 'ground' && !(cb?.firing > 0) ? smooth(-.62, -1.0, P.pitch) : 0; this.w = damp(this.w, busy ? 0 : 1 - down, 9, dt); if (this.w < .02) return;
    this._hands(dt, cb); this._solve();
  }
  _hands(dt, cb) {
    const P = this.P, mode = P.mode, sp = P.speed, ph = P.anim.ph, t = this.t, gr = mode === 'ground', act = P.anim.act.filter(q => CHAIN.includes(q.name)).pop(), swap = P.swap ? 1 : 0;
    const near = P.col.ray(this.eye, V(0, 0, 1).applyQuaternion(this.quat), 1.1, true); this.wall = damp(this.wall, near ? smooth(.95, .35, near.t) : 0, 10, dt);
    for (const h of this.hand) {
      const L = h.m > 0, W = {}, add = (k, w) => { if (w > .001) W[k] = (W[k] || 0) + w; }; let rate = 11; const aim = P.suit && cb ? (L ? cb.armL : cb.armR) : 0, over = [];
      if (gr) { const r = smooth(2, 8, Math.hypot(P.vel.x, P.vel.z)); add('idle', 1 - r); add('run', r); } else if (mode === 'fly') { const b = P.boosting ? smooth(110, 240, sp) : 0; add('fly', 1 - b); add('boost', b); } else if (mode === 'hover') add('hover', 1); else if (mode === 'slam') add(L ? 'hover' : 'slam', 1); else add(P.suit ? 'hover' : 'idle', 1);
      if (P.brake > .05 && !gr) over.push(['brake', smooth(.05, .5, P.brake)]);
      if (P.carryK > .05) over.push(['carry', P.carryK]); if (cb && cb.cannonPose > .05) over.push(['cannon', cb.cannonPose]); if (P.landK > .05) over.push([L ? 'idle' : 'land', P.landK]);
      if (P.shield && L) over.push(['shield', 1]); if (swap) over.push(['open', smooth(0, .12, P.swap.t) * (1 - smooth(1.86, 2.1, P.swap.t))]); if (aim > .02) { over.push(['aim', aim]); rate = 24; }
      if (P.rush) { over.push([L ? 'fist' : 'punch', 1]); rate = 18; }
      if (act) { const i = CHAIN.indexOf(act.name), k = act.t / act.c.d, side = i % 2 ? 1 : -1, st = smooth(.10, .30, k) * (1 - smooth(.48, .85, k)); over.push(['fist', act.w]); if (h.m === side || i === 3) over.push([['punch', 'hook', 'upper', 'punch'][i] || 'punch', st]); rate = 34; }
      const p = V(), f = V(), n = V(); let curl = 0; const mix = (k, w) => { const q = H[k]; p.addScaledVector(V(...q[0]), w); f.addScaledVector(V(...q[1]), w); n.addScaledVector(V(...q[2]), w); curl += q[3] * w; }; for (const k in W) mix(k, W[k]);
      for (const [k, w0] of over) { const w = clamp(w0), q = 1 - w; p.multiplyScalar(q); f.multiplyScalar(q); n.multiplyScalar(q); curl *= q; mix(k, w); }
      p.x *= h.m; f.x *= h.m; n.x *= h.m; const s = Math.sin(ph + (L ? 0 : Math.PI)), r = this.run * (1 - aim);
      p.z += s * .13 * r; p.y += (s * .055 - Math.abs(Math.cos(ph)) * .014) * r; p.x -= h.m * s * .03 * r; p.y += Math.sin(t * 1.6 + h.m) * .0045 + (mode === 'hover' ? Math.sin(t * 2.3 + h.m * 1.4) * .008 : 0); p.x += Math.sin(t * 1.1 + h.m * 2) * .003;
      if (P.boosting || sp > 200) { const k = smooth(150, 400, sp) * .0035; p.x += Math.sin(t * 61 + h.m) * k; p.y += Math.cos(t * 53) * k; } if (cb && cb.charge > .05 && aim) { p.x += (Math.random() - .5) * .006 * cb.charge; p.y += (Math.random() - .5) * .006 * cb.charge; }
      p.z -= this.wall * .22; p.y -= this.wall * .05; const k = 1 - Math.exp(-rate * dt); h.p.lerp(p, k); h.f.lerp(f, k); h.n.lerp(n, k); h.curl = lerp(h.curl, curl, 1 - Math.exp(-18 * dt)); h.rec = damp(h.rec, 0, 12, dt);
    }
  }
  _solve() {
    const P = this.P, rig = P.rig, j = rig.j, k = (Math.tan(((P.cam.c.fov || 72) * Math.PI) / 360) / .7265 - 1) * .55 + 1; this.saved = { L: j.shoulderL.position.clone(), R: j.shoulderR.position.clone() }; rig.root.updateWorldMatrix(true, true);
    for (const h of this.hand) {
      const { S, m } = h, sh = j['shoulder' + S], el = j['elbow' + S], wr = j['wrist' + S], r1 = V().copy(el.position), r2 = V().copy(wr.position), l1 = r1.length(), l2 = r2.length();
      const T = V().copy(h.p).add(this.off); T.x *= k; T.y *= k; T.z -= h.rec * .115; T.y += h.rec * .030; const up = clamp(h.n.z * 1.2), A = V(m * (.20 + up * .02), -.27 - up * .25, -.07 + up * .06), d = V().copy(T).sub(A), max = (l1 + l2) * .985; let D = d.length(); if (D > max) { A.addScaledVector(d, (D - max) / D); d.setLength(max); D = max; } d.divideScalar(D || 1);
      const pole = V(m * .62, -.78, -.10), side = V().crossVectors(d, pole).normalize(), bend = V().crossVectors(side, d).normalize(), c = clamp((l1 * l1 + D * D - l2 * l2) / (2 * l1 * D), -1, 1), s = Math.sqrt(1 - c * c), E = V().copy(A).addScaledVector(d, l1 * c).addScaledVector(bend, l1 * s), a1 = V().copy(E).sub(A).normalize(), a2 = V().copy(T).sub(E).normalize();
      // elbow hinge is the joint's X axis; the forearm takes half of the hand's roll
      const hinge = V().copy(side).multiplyScalar(-1), f = V().copy(h.f).normalize(), n = V().copy(h.n).normalize(), palm = V(-m, 0, 0), ff = V().copy(f); if (h.rec > .01) ff.applyAxisAngle(X, -h.rec * .42), n.applyAxisAngle(X, -h.rec * .42);
      const qs = align(new THREE.Quaternion(), r1, X, a1, hinge), qh = align(new THREE.Quaternion(), V(0, -1, 0), palm, ff, n), qe = align(new THREE.Quaternion(), r2, X, a2, hinge), hx = V().copy(X).applyQuaternion(qh); hx.addScaledVector(a2, -hx.dot(a2)); if (hx.lengthSq() > .01) qe.slerp(align(new THREE.Quaternion(), r2, X, a2, hx.normalize()), .92);
      const w = this.w, Q = this.quat, par = sh.parent, pq = par.getWorldQuaternion(new THREE.Quaternion()).invert(), wp = V().copy(A).applyQuaternion(Q).add(this.eye); par.worldToLocal(wp); const ls = pq.clone().multiply(Q).multiply(qs), le = qs.clone().invert().multiply(qe), lw = qe.clone().invert().multiply(qh); { const an = 2 * Math.acos(Math.min(1, Math.abs(lw.w))); if (an > .62) lw.copy(IDENT.identity().slerp(lw, .62 / an)); }   // armoured cuffs stop the wrist at about 35 degrees
      rig.thumb?.(S, clamp(h.curl / 1.4) * w);
      if (w < .999) { sh.position.lerp(wp, w); sh.quaternion.slerp(ls, w); el.quaternion.slerp(le, w); wr.quaternion.slerp(lw, w); } else { sh.position.copy(wp); sh.quaternion.copy(ls); el.quaternion.copy(le); wr.quaternion.copy(lw); }
      for (const [b, g] of [['fingA', .92], ['fingB', 1.12]]) j[b + S].quaternion.slerp(_q.setFromAxisAngle(V(0, 0, 1), -m * h.curl * g), w);
    }
    rig.root.updateWorldMatrix(true, true);
  }
}
